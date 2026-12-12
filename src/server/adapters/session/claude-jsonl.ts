import type {
  BranchPoint,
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
  replacementHunk,
} from "./incremental.js";
import { INLINE_IMAGE_MAX_BYTES } from "./pi-jsonl.js";

function textOf(content: Json): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n");
}

function addImages(node: TurnNode, content: Json) {
  if (!Array.isArray(content)) return;
  for (const b of content) {
    const s = b?.source;
    if (b?.type !== "image" || s?.type !== "base64" || typeof s.data !== "string") continue;
    const bytes = base64Bytes(s.data);
    const img: NonNullable<TurnNode["images"]>[number] = { bytes, mimeType: s.media_type };
    if (bytes <= INLINE_IMAGE_MAX_BYTES) img.src = `data:${s.media_type};base64,${s.data}`;
    else img.blobId = `${node.id}:${node.images?.length ?? 0}`;
    node.images = [...(node.images ?? []), img];
  }
}

function diffsOf(name: string, input: Json): ToolCallDiff[] {
  const path = input?.file_path;
  if (typeof path !== "string") return [];
  const mk = (hunks: string, from = `a/${path}`): ToolCallDiff => ({
    path,
    language: langOf(path),
    format: "unified",
    hunks: `--- ${from}\n+++ b/${path}\n${hunks}`,
  });
  if (name === "Edit") {
    return [mk(replacementHunk(String(input.old_string ?? ""), String(input.new_string ?? "")))];
  }
  if (name === "MultiEdit" && Array.isArray(input.edits)) {
    const hunks = input.edits
      .map((e: Json) => replacementHunk(String(e?.old_string ?? ""), String(e?.new_string ?? "")))
      .join("");
    return hunks ? [mk(hunks)] : [];
  }
  if (name === "Write" && typeof input.content === "string") {
    return [mk(replacementHunk("", input.content), "/dev/null")];
  }
  return [];
}

export function buildClaudeTree(
  binding: SessionBinding,
  entries: Json[],
  sourceFile: string,
  degraded: string[],
): ConversationTree {
  const nodes: Record<string, TurnNode> = {};
  const order: string[] = [];
  const parentOf = new Map<string, string | null>(); // record uuid -> raw parent
  const owner = new Map<string, string>(); // record uuid -> node id
  const msgNode = new Map<string, string>(); // message.id -> node id
  const callOwner = new Map<string, ToolCall>();
  let sessionId: string | undefined;
  let cwd: string | undefined;
  let leafUuid: string | undefined;
  let forkedFrom: ConversationTree["forkedFrom"];

  const resolve = (uuid: string | null | undefined): string | null => {
    let cur = uuid ?? null;
    const seen = new Set<string>();
    while (cur && !owner.has(cur)) {
      if (seen.has(cur) || !parentOf.has(cur)) return null;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return cur ? (owner.get(cur) ?? null) : null;
  };

  for (const e of entries) {
    if (!e || typeof e !== "object") continue;
    if (!cwd && typeof e.cwd === "string" && e.cwd) cwd = e.cwd;
    if (e.type === "last-prompt" && typeof e.leafUuid === "string") leafUuid = e.leafUuid;
    if (e.type === "fork-context-ref" && typeof e.parentSessionId === "string" && !forkedFrom) {
      forkedFrom = { sessionRef: e.parentSessionId, nodeId: e.parentLastUuid };
    }
    if (e.forkedFrom?.sessionId && !forkedFrom) {
      forkedFrom = { sessionRef: e.forkedFrom.sessionId, nodeId: e.forkedFrom.messageUuid };
    }
    if (typeof e.uuid !== "string") continue; // bookkeeping lines
    if (typeof e.sessionId === "string") sessionId ??= e.sessionId;
    if (owner.has(e.uuid)) continue;
    const rawParent: string | null = e.parentUuid ?? e.logicalParentUuid ?? null;
    parentOf.set(e.uuid, rawParent);
    if (e.isSidechain) continue;
    const ts = typeof e.timestamp === "string" ? e.timestamp : "";
    const parentNode = resolve(rawParent);
    const make = (p: Partial<TurnNode> & Pick<TurnNode, "role" | "text">): TurnNode => {
      const node: TurnNode = {
        id: e.uuid,
        parentId: parentNode,
        headings: [],
        toolCalls: [],
        timestamp: ts,
        ...p,
      };
      nodes[e.uuid] = node;
      owner.set(e.uuid, e.uuid);
      order.push(e.uuid);
      return node;
    };

    if (e.type === "system" && e.subtype === "compact_boundary") {
      make({
        role: "summary",
        kind: "compaction",
        text: typeof e.content === "string" ? e.content : "",
      });
    } else if (e.type === "assistant" && e.message) {
      const mid: string | undefined = e.message.id;
      const existing = mid ? msgNode.get(mid) : undefined;
      const node = existing ? (nodes[existing] as TurnNode) : make({ role: "assistant", text: "" });
      if (existing) owner.set(e.uuid, existing);
      else if (mid) msgNode.set(mid, node.id);
      const content = Array.isArray(e.message.content) ? e.message.content : [];
      const text = textOf(content);
      if (text) {
        node.text = node.text ? `${node.text}\n${text}` : text;
        node.headings = headingsOf(node.text);
      }
      for (const b of content) {
        if (b?.type !== "tool_use") continue;
        const input = cap(JSON.stringify(b.input ?? {}));
        const call: ToolCall = { id: b.id, name: String(b.name), input: input.text };
        if (input.truncated) call.truncated = true;
        const diffs = diffsOf(call.name, b.input);
        if (diffs.length) call.diffs = diffs;
        node.toolCalls.push(call);
        if (typeof b.id === "string") callOwner.set(b.id, call);
        if (typeof b.id === "string") msgNode.set(`call:${b.id}`, node.id);
      }
    } else if (e.type === "user" && e.message && !e.isMeta) {
      const content = e.message.content;
      const results = Array.isArray(content)
        ? content.filter((b) => b?.type === "tool_result")
        : [];
      if (results.length) {
        // tool_result records are siblings off their tool_use, never branches: fold in.
        let nid: string | undefined;
        for (const r of results) {
          const call = callOwner.get(r.tool_use_id);
          if (!call) continue;
          nid ??= msgNode.get(`call:${r.tool_use_id}`);
          const out = cap(typeof r.content === "string" ? r.content : textOf(r.content));
          call.output = out.text;
          if (out.truncated) call.truncated = true;
          call.isError = !!r.is_error;
          call.status = r.is_error ? "error" : "ok";
          const n = nodes[msgNode.get(`call:${r.tool_use_id}`) ?? ""];
          if (n) addImages(n, r.content);
        }
        const target = nid ?? parentNode;
        if (target) owner.set(e.uuid, target);
      } else {
        const text = textOf(content);
        const node = make({ role: "user", text, headings: headingsOf(text) });
        addImages(node, content);
      }
    }
    if (!owner.has(e.uuid) && parentNode) owner.set(e.uuid, parentNode);
  }

  const children = new Map<string, string[]>();
  const rootIds: string[] = [];
  for (const id of order) {
    const p = nodes[id]?.parentId;
    if (p && p !== id) children.set(p, [...(children.get(p) ?? []), id]);
    else rootIds.push(id);
  }
  const idx = new Map(order.map((id, i) => [id, i]));
  const lastLeaf = new Map<string, string>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i] as string;
    let best = id;
    for (const c of children.get(id) ?? []) {
      const l = lastLeaf.get(c) as string;
      if ((idx.get(l) ?? 0) > (idx.get(best) ?? 0)) best = l;
    }
    lastLeaf.set(id, best);
  }
  const branchPoints: BranchPoint[] = [];
  for (const id of order) {
    const heads = (children.get(id) ?? []).filter((c) => nodes[c]?.role === "user");
    if (heads.length < 2) continue;
    branchPoints.push({ nodeId: id, leafIds: heads.map((h) => lastLeaf.get(h) as string) });
  }

  const tree: ConversationTree = {
    sessionKey: binding.sessionKey,
    harness: binding.harness,
    capability: "tree",
    resolution: binding.resolution,
    sourceFile,
    rootIds,
    activeLeafId: (leafUuid ? resolve(leafUuid) : null) ?? order[order.length - 1] ?? null,
    nodes,
    branchPoints,
  };
  if (sessionId) tree.sessionId = sessionId;
  if (cwd) tree.cwd = cwd;
  if (forkedFrom) tree.forkedFrom = forkedFrom;
  if (degraded.length) tree.degraded = degraded;
  return tree;
}

/** Reads Claude Code session JSONL (uuid/parentUuid tree) with incremental caching. */
export class ClaudeJsonlReader extends IncrementalJsonlReader {
  protected build = buildClaudeTree;
}
