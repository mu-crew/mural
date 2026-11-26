import type {
  ConversationTree,
  SessionBinding,
  ToolCall,
  ToolCallDiff,
  TurnNode,
} from "../../../shared/types.js";
import {
  base64Bytes,
  cap,
  headingsOf,
  IncrementalJsonlReader,
  type Json,
  langOf,
} from "./incremental.js";
import { INLINE_IMAGE_MAX_BYTES } from "./pi-jsonl.js";

/** Converts a Codex `*** Begin Patch` envelope into unified diffs (one per file). */
export function parseApplyPatch(input: string): ToolCallDiff[] {
  const lines = input.split("\n");
  const out: ToolCallDiff[] = [];
  let cur: { path: string; from: string; to: string; hunks: string[] } | undefined;
  let chunk: string[] | undefined;
  const flushChunk = () => {
    if (!cur || !chunk) return;
    const o = chunk.filter((l) => l[0] === " " || l[0] === "-").length;
    const n = chunk.filter((l) => l[0] === " " || l[0] === "+").length;
    if (chunk.length) {
      cur.hunks.push(`@@ -${o ? 1 : 0},${o} +${n ? 1 : 0},${n} @@\n${chunk.join("\n")}\n`);
    }
    chunk = undefined;
  };
  const flushFile = () => {
    flushChunk();
    if (!cur) return;
    out.push({
      path: cur.path,
      language: langOf(cur.path),
      format: "unified",
      hunks: `--- ${cur.from}\n+++ ${cur.to}\n${cur.hunks.join("")}`,
    });
    cur = undefined;
  };
  for (const line of lines) {
    const m = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);
    const mv = /^\*\*\* Move to: (.+)$/.exec(line);
    if (m) {
      flushFile();
      const path = (m[2] as string).trim();
      cur = {
        path,
        from: m[1] === "Add" ? "/dev/null" : `a/${path}`,
        to: m[1] === "Delete" ? "/dev/null" : `b/${path}`,
        hunks: [],
      };
      chunk = m[1] === "Add" ? [] : undefined;
    } else if (mv && cur) {
      cur.to = `b/${(mv[1] as string).trim()}`;
    } else if (line.startsWith("*** End Patch") || line.startsWith("*** Begin Patch")) {
      flushFile();
    } else if (cur && line.startsWith("@@")) {
      flushChunk();
      chunk = [];
    } else if (cur && chunk && /^[ +-]/.test(line)) {
      chunk.push(line);
    } else if (cur && !chunk && line.startsWith("+")) {
      chunk = [line];
    } else if (cur && line === "" && chunk && chunk.length) {
      chunk.push(" "); // blank context line
    }
  }
  flushFile();
  return out;
}

function stringify(v: Json): string {
  return typeof v === "string" ? v : JSON.stringify(v ?? "");
}

const INJECTED = /^\s*(<environment_context>|<user_instructions>|<INSTRUCTIONS>|# AGENTS\.md)/;

export function buildCodexTree(
  binding: SessionBinding,
  entries: Json[],
  sourceFile: string,
  degraded: string[],
): ConversationTree {
  const nodes: Record<string, TurnNode> = {};
  const order: string[] = [];
  const calls = new Map<string, { call: ToolCall; node: TurnNode }>();
  let meta: Json;
  let assistant: TurnNode | undefined; // open assistant node for the current turn

  const push = (id: string, p: Partial<TurnNode> & Pick<TurnNode, "role" | "text">) => {
    const node: TurnNode = {
      id,
      parentId: order[order.length - 1] ?? null,
      headings: [],
      toolCalls: [],
      timestamp: "",
      ...p,
    };
    nodes[id] = node;
    order.push(id);
    return node;
  };

  entries.forEach((e, i) => {
    if (!e || typeof e !== "object") return;
    if (e.type === "session_meta") meta ??= e.payload;
    if (e.type === "compacted") {
      assistant = undefined;
      push(`c${e.ordinal ?? i}`, {
        role: "summary",
        kind: "compaction",
        text: typeof e.payload?.message === "string" ? e.payload.message : "",
        timestamp: e.timestamp ?? "",
      });
      return;
    }
    if (e.type !== "response_item") return; // event_msg duplicates response_item
    const p = e.payload;
    const id = `${meta?.id ?? "codex"}:${e.ordinal ?? i}`;
    const ts = typeof e.timestamp === "string" ? e.timestamp : "";
    const ensureAssistant = () => {
      assistant ??= push(id, { role: "assistant", text: "", timestamp: ts });
      return assistant;
    };
    if (p?.type === "message" && (p.role === "user" || p.role === "assistant")) {
      const blocks: Json[] = Array.isArray(p.content) ? p.content : [];
      const text = blocks
        .filter((b) => typeof b?.text === "string")
        .map((b) => b.text)
        .join("\n");
      if (p.role === "assistant") {
        // A final answer after tool calls is its own turn so groupTurns keeps it outside the work run.
        if (assistant?.toolCalls.length) assistant = undefined;
        const n = ensureAssistant();
        n.text = n.text ? `${n.text}\n\n${text}` : text;
        n.headings = headingsOf(n.text);
        return;
      }
      assistant = undefined;
      const node = push(id, {
        role: INJECTED.test(text) ? "system" : "user",
        text,
        headings: headingsOf(text),
        timestamp: ts,
      });
      for (const b of blocks) {
        if (b?.type !== "input_image" || typeof b.image_url !== "string") continue;
        const url: string = b.image_url;
        const m = /^data:([^;,]+);base64,(.*)$/s.exec(url);
        const img: NonNullable<TurnNode["images"]>[number] = {};
        if (m) {
          img.mimeType = m[1];
          img.bytes = base64Bytes(m[2] as string);
          if (img.bytes <= INLINE_IMAGE_MAX_BYTES) img.src = url;
          else img.blobId = `${node.id}:${node.images?.length ?? 0}`;
        } else img.src = url;
        node.images = [...(node.images ?? []), img];
      }
    } else if (p?.type === "function_call" || p?.type === "custom_tool_call") {
      const n = ensureAssistant();
      const input = cap(stringify(p.type === "function_call" ? p.arguments : p.input));
      const call: ToolCall = { id: p.call_id, name: String(p.name), input: input.text };
      if (input.truncated) call.truncated = true;
      if (p.name === "apply_patch" || input.text.includes("*** Begin Patch")) {
        // function_call arguments are JSON-encoded, so unescape newlines there
        const src = p.type === "function_call" ? input.text.replace(/\\n/g, "\n") : input.text;
        const diffs = parseApplyPatch(src);
        if (diffs.length) call.diffs = diffs;
      }
      n.toolCalls.push(call);
      if (typeof p.call_id === "string") calls.set(p.call_id, { call, node: n });
    } else if (p?.type === "function_call_output" || p?.type === "custom_tool_call_output") {
      const own = calls.get(p.call_id);
      if (!own) return;
      const out = cap(stringify(p.output));
      own.call.output = out.text;
      if (out.truncated) own.call.truncated = true;
      own.call.status = "ok";
    }
  });

  const tree: ConversationTree = {
    sessionKey: binding.sessionKey,
    harness: binding.harness,
    capability: "linear",
    resolution: binding.resolution,
    sourceFile,
    rootIds: order.length ? [order[0] as string] : [],
    activeLeafId: order[order.length - 1] ?? null,
    nodes,
    branchPoints: [],
  };
  if (typeof meta?.id === "string") tree.sessionId = meta.id;
  if (typeof meta?.cwd === "string" && meta.cwd) tree.cwd = meta.cwd;
  const parent = meta?.forked_from_id ?? meta?.parent_thread_id;
  if (typeof parent === "string") tree.forkedFrom = { sessionRef: parent };
  if (degraded.length) tree.degraded = degraded;
  return tree;
}

/** Reads Codex rollout JSONL (linear, ordinal-sequenced) with incremental caching. */
export class CodexJsonlReader extends IncrementalJsonlReader {
  protected build = buildCodexTree;
}
