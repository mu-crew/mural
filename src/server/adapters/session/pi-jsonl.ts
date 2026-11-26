import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import type {
  BranchPoint,
  ConversationTree,
  SessionBinding,
  ToolCall,
  ToolCallDiff,
  TurnNode,
} from "../../../shared/types.js";

export const INLINE_IMAGE_MAX_BYTES = 32 * 1024;
export const TOOL_OUTPUT_MAX_BYTES = 64 * 1024;

export interface ReaderState {
  sourceFile: string;
  size: number;
  mtimeMs: number;
  offset: number;
  partialTail: string;
}

// biome-ignore lint/suspicious/noExplicitAny: pi entries are untyped vendor JSON
type Json = any;

interface Cache {
  state: ReaderState;
  entries: Json[];
  malformed: number;
  tree?: ConversationTree;
  treeKey?: string;
  ino: number;
}

function cap(s: string): { text: string; truncated: boolean } {
  if (Buffer.byteLength(s) <= TOOL_OUTPUT_MAX_BYTES) return { text: s, truncated: false };
  return {
    text: Buffer.from(s).subarray(0, TOOL_OUTPUT_MAX_BYTES).toString("utf8"),
    truncated: true,
  };
}

function textOf(content: Json): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n");
}

function langOf(path: string): string | undefined {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext && ext !== path.toLowerCase() ? ext : undefined;
}

function editsToUnified(path: string, edits: Json): ToolCallDiff | undefined {
  if (!Array.isArray(edits) || edits.length === 0) return undefined;
  const hunks = edits
    .map((e) => {
      const o = String(e?.oldText ?? "").split("\n");
      const n = String(e?.newText ?? "").split("\n");
      return `@@ -1,${o.length} +1,${n.length} @@\n${o.map((l) => `-${l}`).join("\n")}\n${n
        .map((l) => `+${l}`)
        .join("\n")}`;
    })
    .join("\n");
  return {
    path,
    language: langOf(path),
    format: "unified",
    hunks: `--- a/${path}\n+++ b/${path}\n${hunks}\n`,
  };
}

function extractHtml(text: string): { title?: string; html: string }[] {
  const out: { title?: string; html: string }[] = [];
  for (const m of text.matchAll(/```html[^\n]*\n([\s\S]*?)```/g)) {
    const html = m[1] ?? "";
    if (!/<(html|body|svg|div|script|style|!doctype)/i.test(html)) continue;
    out.push({ title: /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() || undefined, html });
  }
  return out;
}

function headingsOf(text: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("```")) fence = !fence;
    else if (!fence) {
      const m = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
      if (m?.[1]) out.push(m[1]);
    }
  }
  return out;
}

function addImages(node: TurnNode, content: Json) {
  if (!Array.isArray(content)) return;
  for (const b of content) {
    if (b?.type !== "image" || typeof b.data !== "string") continue;
    const pad = b.data.endsWith("==") ? 2 : b.data.endsWith("=") ? 1 : 0;
    const bytes = Math.floor((b.data.length * 3) / 4) - pad;
    const img: NonNullable<TurnNode["images"]>[number] = { bytes, mimeType: b.mimeType };
    const n = node.images?.length ?? 0;
    if (bytes <= INLINE_IMAGE_MAX_BYTES) img.src = `data:${b.mimeType};base64,${b.data}`;
    else img.blobId = `${node.id}:${n}`;
    node.images = [...(node.images ?? []), img];
  }
}

export function buildTree(
  binding: SessionBinding,
  entries: Json[],
  sourceFile: string,
  degraded: string[],
): ConversationTree {
  const header = entries.find((e) => e?.type === "session");
  const nodes: Record<string, TurnNode> = {};
  const parentOf = new Map<string, string | null>(); // entry id -> raw parent
  const nodeOwner = new Map<string, string>(); // entry id -> nearest node id (self or ancestor)
  const callOwner = new Map<string, { node: TurnNode; call: ToolCall }>();
  const labels = new Map<string, string>();
  const order: string[] = []; // node ids, file order
  let lastEntryId: string | null = null;

  const resolve = (id: string | null | undefined): string | null => {
    let cur = id ?? null;
    const seen = new Set<string>();
    while (cur && !nodeOwner.has(cur)) {
      if (seen.has(cur) || !parentOf.has(cur)) return null;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return cur ? (nodeOwner.get(cur) ?? null) : null;
  };

  for (const e of entries) {
    if (!e || typeof e !== "object" || e.type === "session" || typeof e.id !== "string") continue;
    parentOf.set(e.id, e.parentId ?? null);
    lastEntryId = e.id;
    const parentNode = resolve(e.parentId);
    const ts = typeof e.timestamp === "string" ? e.timestamp : "";
    const make = (p: Partial<TurnNode> & Pick<TurnNode, "role" | "text">): TurnNode => {
      const node: TurnNode = {
        id: e.id,
        parentId: parentNode,
        headings: [],
        toolCalls: [],
        timestamp: ts,
        ...p,
      };
      nodes[e.id] = node;
      nodeOwner.set(e.id, e.id);
      order.push(e.id);
      return node;
    };

    if (e.type === "label" && typeof e.targetId === "string" && typeof e.label === "string") {
      labels.set(e.targetId, e.label);
    } else if (e.type === "compaction" || e.type === "branch_summary") {
      make({
        role: "summary",
        kind: e.type,
        text: typeof e.summary === "string" ? e.summary : "",
      });
    } else if (e.type === "message" && e.message) {
      const m = e.message;
      if (m.role === "user") {
        const text = textOf(m.content);
        const node = make({ role: "user", text, headings: headingsOf(text) });
        addImages(node, m.content);
      } else if (m.role === "assistant") {
        const text = textOf(m.content);
        const html = extractHtml(text);
        const node = make({ role: "assistant", text, headings: headingsOf(text) });
        if (html.length) node.htmlArtifacts = html;
        if (["stop", "toolUse", "error", "aborted", "length"].includes(m.stopReason))
          node.stopReason = m.stopReason;
        for (const b of Array.isArray(m.content) ? m.content : []) {
          if (b?.type !== "toolCall") continue;
          const input = cap(JSON.stringify(b.arguments ?? {}));
          const call: ToolCall = { id: b.id, name: String(b.name), input: input.text };
          if (input.truncated) call.truncated = true;
          node.toolCalls.push(call);
          if (typeof b.id === "string") callOwner.set(b.id, { node, call });
        }
      } else if (m.role === "toolResult") {
        // Not a node: fold into the owning assistant tool call.
        const own = callOwner.get(m.toolCallId);
        if (own) {
          nodeOwner.set(e.id, own.node.id);
          const { node, call } = own;
          const out = cap(textOf(m.content));
          call.output = out.text;
          if (out.truncated) call.truncated = true;
          call.isError = !!m.isError;
          call.status = m.isError ? "error" : "ok";
          if (typeof m.durationMs === "number") call.durationMs = m.durationMs;
          addImages(node, m.content);
          const path = (() => {
            try {
              return JSON.parse(call.input ?? "{}").path as string | undefined;
            } catch {
              return undefined;
            }
          })();
          const patch = m.details?.patch;
          let diff: ToolCallDiff | undefined;
          if (typeof patch === "string" && patch) {
            const p = path ?? /^\+\+\+ (?:b\/)?(.+)$/m.exec(patch)?.[1] ?? "";
            diff = { path: p, language: langOf(p), format: "unified", hunks: patch };
          } else if (path) {
            let edits: Json;
            try {
              edits = JSON.parse(call.input ?? "{}").edits;
            } catch {}
            diff = editsToUnified(path, edits);
          }
          if (diff) call.diffs = [...(call.diffs ?? []), diff];
        }
      }
      // role "system" and unknown roles: skipped
    }
    // other entry types never become nodes
    if (!nodeOwner.has(e.id) && parentNode) nodeOwner.set(e.id, parentNode);
  }

  // children (node-level) and subtree-last-index for leaf selection
  const children = new Map<string, string[]>();
  const rootIds: string[] = [];
  for (const id of order) {
    const p = nodes[id]?.parentId;
    if (p) children.set(p, [...(children.get(p) ?? []), id]);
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
    const heads = (children.get(id) ?? []).filter(
      (c) => nodes[c]?.role === "user" || nodes[c]?.kind === "branch_summary",
    );
    if (heads.length < 2) continue;
    const bp: BranchPoint = { nodeId: id, leafIds: heads.map((h) => lastLeaf.get(h) as string) };
    const label = labels.get(id);
    if (label) bp.label = label;
    branchPoints.push(bp);
  }

  const tree: ConversationTree = {
    sessionKey: binding.sessionKey,
    harness: binding.harness,
    capability: "tree",
    resolution: binding.resolution,
    sourceFile,
    rootIds,
    activeLeafId: resolve(lastEntryId),
    nodes,
    branchPoints,
  };
  if (typeof header?.id === "string") tree.sessionId = header.id;
  if (typeof header?.cwd === "string" && header.cwd) tree.cwd = header.cwd;
  if (typeof header?.parentSession === "string") {
    tree.forkedFrom = { sessionRef: header.parentSession };
  }
  if (degraded.length) tree.degraded = degraded;
  return tree;
}

/** Reads pi session JSONL with mtime + byte-offset incremental caching. */
export class PiJsonlReader {
  private cache = new Map<string, Cache>();

  read(binding: SessionBinding, sourceFile: string): ConversationTree {
    const st = statSync(sourceFile);
    let c = this.cache.get(sourceFile);
    if (c && c.state.size === st.size && c.state.mtimeMs === st.mtimeMs && c.tree) {
      return this.withBinding(c.tree, binding);
    }
    if (
      !c ||
      st.ino !== c.ino ||
      st.size < c.state.offset ||
      // atomic equal-size rewrite: content changed but nothing was appended
      (st.mtimeMs !== c.state.mtimeMs && st.size === c.state.offset)
    ) {
      c = {
        ino: st.ino,
        state: { sourceFile, size: 0, mtimeMs: 0, offset: 0, partialTail: "" },
        entries: [],
        malformed: 0,
      };
      this.cache.set(sourceFile, c);
    }
    this.advance(c, sourceFile);
    const degraded = c.malformed ? ["malformed_lines"] : [];
    c.tree = buildTree(binding, c.entries, sourceFile, degraded);
    return c.tree;
  }

  state(sourceFile: string): ReaderState | undefined {
    return this.cache.get(sourceFile)?.state;
  }

  private withBinding(tree: ConversationTree, b: SessionBinding): ConversationTree {
    return { ...tree, sessionKey: b.sessionKey, harness: b.harness, resolution: b.resolution };
  }

  private advance(c: Cache, file: string) {
    const fd = openSync(file, "r");
    try {
      const size = fstatSync(fd).size;
      const len = size - c.state.offset;
      const buf = Buffer.alloc(Math.max(len, 0));
      if (len > 0) readSync(fd, buf, 0, len, c.state.offset);
      // Work in bytes so offset stays exact with multibyte text.
      const chunk = buf;
      const lastNl = chunk.lastIndexOf(0x0a);
      const complete = lastNl >= 0 ? chunk.subarray(0, lastNl + 1) : Buffer.alloc(0);
      for (const line of complete.toString("utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          c.entries.push(JSON.parse(line));
        } catch {
          c.malformed++;
        }
      }
      c.state.offset += complete.length;
      c.state.partialTail = chunk.subarray(complete.length).toString("utf8");
      c.state.size = size;
      c.state.mtimeMs = statSync(file).mtimeMs;
    } finally {
      closeSync(fd);
    }
  }
}
