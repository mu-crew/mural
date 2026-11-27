import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import type {
  AgentTelemetry,
  BranchPoint,
  ConversationTree,
  SessionBinding,
  ToolCall,
  ToolCallDiff,
  TurnNode,
} from "../../../shared/types.js";

import { uuidFromSessionFile, uuidSessionKey } from "./identity.js";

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
  links?: { size: number; value: SessionLinks };
  ino: number;
}

/** One `mu_delegate` call as the caller's transcript records it (survives delegate-row pruning). */
export interface CallLink {
  callId: string;
  /** Assistant node holding the `mu_delegate` toolCall. */
  callerTurnId?: string;
  /** Workstream / wave / record / label the call was made with (toolCall arguments). */
  workstream?: string;
  wave?: string;
  record?: { workstream: string; task: string };
  label?: string;
  /** `ws/task` of the delegate task, from the toolResult details. */
  delegateTask?: string;
  /** Raw entry id of the settle entry that delivered the answer. */
  returnEntryId?: string;
  /** Nearest conversation node at/above `returnEntryId` (what `?turn=` can address). */
  returnTurnId?: string;
  returnKind?: "delegate_settle" | "branch_summary";
  /**
   * First delivery entry that is NOT on the active branch (abandoned `/tree` arm). Never
   * `⇠ returned`: shown as an off-branch delivery only.
   */
  offBranchEntryId?: string;
  verdict?: string;
  summary?: string;
}

export interface SessionLinks {
  calls: CallLink[];
}

const RETURN_MESSAGES = new Set(["mu-delegate", "mu-keep-driving", "mu-return"]);
/** Delegate-related custom messages: addressable conversation nodes. */
export const isReturnMessage = (e: Json): boolean =>
  e.type === "custom_message" && RETURN_MESSAGES.has(e.customType);

const CALL_ID = /pi:[0-9a-f]{8}-[0-9a-f-]{27}:[A-Za-z0-9]+-\d+/.source;
/** mu's settle answer header (extension/settle-events.ts `answerBlock` / `unreadable`), a block's first line. */
const ANSWER_HEAD_RE = new RegExp(
  `^Delegate answer: call (${CALL_ID})(?:, task (\\S+), [a-z]+\\b|\\. Its row is unreadable here)`,
  "i",
);
/** Producer-owned id lines of a settle's head and wave summaries (settle-events.ts `lineOf`, `waveSummary`). */
const EVENT_LINE_RE = new RegExp(
  `^- delegate (?:call (${CALL_ID}): row unreadable|.*\\(call (${CALL_ID})\\) )`,
  "i",
);
const WAVE_ROW_RE = new RegExp(`^- \\S+: (.+) \\(call (${CALL_ID})\\)$`, "i");
/** A wave row not shown as an answer: pending or refused (settle-events.ts PENDING_STATES). */
const UNSHOWN_ROW_RE = /^(?:queued|starting|running|recording|REFUSED\b)/;
const VERDICT_RE = /\b(CONFIRMED|REFUTED|UNVERIFIED)\b/;

/**
 * The calls a `mu-keep-driving` settle without structured ids delivered, from its text
 * (mu extension/nudge.ts: lead, blank, `settleBody` head, then blank-separated blocks).
 * Everything before the first answer header is mu's own words (lead, head, wave
 * summaries); report bodies only follow it. So an answer header counts only when it
 * starts a block, names the call's own task, and that head names the same call as
 * consumed: an event line, the printed wait result's events / firing, or a finished wave
 * row. A header quoted inside another call's report never proves anything by itself.
 */
function keepDrivingDelivered(content: string, taskOf: (id: string) => string | undefined) {
  const lines = content.split("\n");
  const head = (i: number) =>
    (i === 0 || lines[i - 1] === "") && ANSWER_HEAD_RE.exec(lines[i] ?? "");
  const first = lines.findIndex((_, i) => head(i));
  if (first < 0) return [];
  const consumed = new Set<string>();
  for (const line of lines.slice(0, first)) {
    const ev = EVENT_LINE_RE.exec(line);
    const row = WAVE_ROW_RE.exec(line);
    const id =
      ev?.[1] ?? ev?.[2] ?? (row && !UNSHOWN_ROW_RE.test(row[1] ?? "") ? row[2] : undefined);
    if (id) consumed.add(id.toLowerCase());
    if (!line.startsWith("{")) continue;
    let d: Json;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    // mu's consumed events: `events` (the batch, already cut to what was consumed), else `firing`.
    const evs: Json[] = Array.isArray(d?.events) ? d.events : d?.firing ? [d.firing] : [];
    for (const e of evs)
      if (e?.kind === "delegate" && typeof e.ref === "string" && e.ref.startsWith("delegate:"))
        consumed.add(e.ref.slice("delegate:".length).toLowerCase());
  }
  const out: { id: string; line: string }[] = [];
  for (let i = first; i < lines.length; i++) {
    const h = head(i);
    const id = h ? h[1] : undefined;
    if (!h || !id || !consumed.has(id.toLowerCase())) continue;
    const task = taskOf(id);
    if (h[2] && task && h[2] !== task) continue;
    out.push({ id, line: lines[i] as string });
  }
  return out;
}

/**
 * Exact `call_id` -> caller turn / return links from a pi transcript: `mu_delegate`
 * toolCall + toolResult pairs, and deliveries only from producer-owned records: the
 * structured ids of `mu-delegate` messages (answers shown; wakes and "Interrupted ...
 * dropped" notices are not deliveries), a settle's structured `shown` / `calls` when it
 * has them, else mu's answer headers corroborated by the settle's own head
 * (`keepDrivingDelivered`). Report text, branch summaries and `mu-return` (a mural relay,
 * its own state) never deliver. Calls issued inside `codemode` get no caller turn: its
 * result records how many tools ran, never which call id each returned, and its output
 * is the script's own text. No timestamps, no heuristics.
 */
export function extractCallLinks(entries: Json[]): SessionLinks {
  const parentOf = new Map<string, string | null>();
  const isNode = new Set<string>();
  // Active branch = ancestor chain of the last entry in file order (pi's live leaf).
  let leaf: string | null = null;
  for (const e of entries) {
    if (!e || typeof e !== "object" || e.type === "session" || typeof e.id !== "string") continue;
    parentOf.set(e.id, e.parentId ?? null);
    leaf = e.id;
  }
  const active = new Set<string>();
  for (let cur = leaf; cur && !active.has(cur); cur = parentOf.get(cur) ?? null) active.add(cur);
  parentOf.clear();
  const callOwner = new Map<string, { turn: string; args: Json }>(); // toolCall id
  const calls = new Map<string, CallLink>();
  const turnOf = (id: string | null | undefined): string | undefined => {
    let cur = id ?? null;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      if (isNode.has(cur)) return cur;
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    return undefined;
  };
  const get = (callId: string): CallLink => {
    let l = calls.get(callId);
    if (!l) {
      l = { callId };
      calls.set(callId, l);
    }
    return l;
  };
  const deliver = (
    callId: string,
    e: Json,
    kind: NonNullable<CallLink["returnKind"]>,
    text: string,
  ) => {
    const l = get(callId);
    if (!active.has(e.id)) {
      l.offBranchEntryId ??= e.id;
      return;
    }
    if (l.returnEntryId) return; // first delivery wins
    l.returnEntryId = e.id;
    const turn = turnOf(e.id);
    if (turn) l.returnTurnId = turn;
    l.returnKind = kind;
    const line = text.split("\n").find((x) => x.includes(callId)) ?? "";
    const v = VERDICT_RE.exec(line)?.[1];
    if (v) l.verdict = v;
    l.summary = line.replace(/^-\s*/, "").trim().slice(0, 300);
  };

  for (const e of entries) {
    if (!e || typeof e !== "object" || typeof e.id !== "string") continue;
    parentOf.set(e.id, e.parentId ?? null);
    if (e.type === "compaction" || e.type === "branch_summary" || isReturnMessage(e))
      isNode.add(e.id);
    if (e.type === "message" && e.message) {
      const m = e.message;
      if (m.role === "user") isNode.add(e.id);
      else if (m.role === "assistant") {
        isNode.add(e.id);
        for (const b of Array.isArray(m.content) ? m.content : [])
          if (b?.type === "toolCall" && typeof b.id === "string" && b.name === "mu_delegate")
            callOwner.set(b.id, { turn: e.id, args: b.arguments ?? {} });
      } else if (m.role === "toolResult" && m.toolName === "mu_delegate") {
        const callId = m.details?.call_id;
        if (typeof callId !== "string") continue;
        const l = get(callId);
        const own = callOwner.get(m.toolCallId);
        if (own) {
          l.callerTurnId = own.turn;
          const a = own.args;
          l.workstream =
            typeof a.workstream === "string"
              ? a.workstream
              : typeof m.details?.workstream === "string"
                ? m.details.workstream
                : "scratch";
          if (typeof a.wave === "string") l.wave = a.wave;
          if (typeof a.label === "string") l.label = a.label;
          if (typeof a.record?.task === "string") {
            const t: string = a.record.task;
            const slash = t.indexOf("/");
            if (typeof a.record.workstream === "string" || slash < 0)
              l.record = {
                workstream:
                  typeof a.record.workstream === "string" ? a.record.workstream : l.workstream,
                task: t,
              };
            else l.record = { workstream: t.slice(0, slash), task: t.slice(slash + 1) };
          }
        }
        if (typeof m.details?.task === "string") l.delegateTask = m.details.task;
      }
    } else if (e.type === "custom_message" && e.customType === "mu-delegate") {
      const content = typeof e.content === "string" ? e.content : "";
      // A wake (`details.wake`) only POINTS at recorded answers; the settle carries them.
      // `details.call_id`: an unrecorded answer, shown whole in this message.
      const shown =
        typeof e.details?.wake === "number"
          ? []
          : Array.isArray(e.details?.calls)
            ? (e.details.calls as unknown[])
            : [e.details?.call_id];
      for (const id of shown)
        if (typeof id === "string") deliver(id, e, "delegate_settle", content);
    } else if (e.type === "custom_message" && e.customType === "mu-keep-driving") {
      // Settle deliveries ride the keep-driving nudge. A structured list of the calls it
      // showed (`details.shown` / `details.calls`, settleBody's `shown`) is the only record
      // when present; mu's entry carries none today, so its text is read (see above).
      const content = typeof e.content === "string" ? e.content : "";
      const listed = Array.isArray(e.details?.shown)
        ? (e.details.shown as unknown[])
        : Array.isArray(e.details?.calls)
          ? (e.details.calls as unknown[])
          : undefined;
      if (listed) {
        for (const id of listed)
          if (typeof id === "string") deliver(id, e, "delegate_settle", content);
      } else
        for (const d of keepDrivingDelivered(content, (id) => calls.get(id)?.delegateTask))
          deliver(d.id, e, "delegate_settle", d.line);
    }
  }
  return { calls: [...calls.values()] };
}

/** Pi's exact fork point: the last entry id (file order) the child shares with its parent file. */
export function forkOriginEntryId(childEntries: Json[], parentFile: string): string | undefined {
  let ids: Set<string>;
  try {
    ids = new Set<string>();
    for (const line of readFileSync(parentFile, "utf8").split("\n")) {
      if (!line.includes('"id"')) continue;
      try {
        const o = JSON.parse(line);
        if (o?.type !== "session" && typeof o?.id === "string") ids.add(o.id);
      } catch {}
    }
  } catch {
    return undefined;
  }
  let last: string | undefined;
  for (const e of childEntries)
    if (e?.type !== "session" && typeof e?.id === "string" && ids.has(e.id)) last = e.id;
  return last;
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
    } else if (isReturnMessage(e)) {
      make({
        role: "system",
        kind: e.customType,
        text: typeof e.content === "string" ? e.content : textOf(e.content),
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

  let telProvider: string | undefined;
  let telModel: string | undefined;
  let telEffort: string | undefined;
  let telContextTokens: number | undefined;
  let telCacheRead = 0;
  let telCacheWrite = 0;
  let telCostTotal = 0;
  let sawUsage = false;
  for (const e of entries) {
    if (e.type === "model_change") {
      if (typeof e.provider === "string" && e.provider) telProvider = e.provider;
      if (typeof e.modelId === "string" && e.modelId) telModel = e.modelId;
    } else if (e.type === "thinking_level_change") {
      if (typeof e.thinkingLevel === "string" && e.thinkingLevel) telEffort = e.thinkingLevel;
    } else if (e.type === "message" && e.message?.role === "assistant") {
      const m = e.message as {
        provider?: unknown;
        model?: unknown;
        usage?: {
          totalTokens?: unknown;
          cacheRead?: unknown;
          cacheWrite?: unknown;
          cost?: { total?: unknown };
        };
      };
      if (typeof m.provider === "string" && m.provider) telProvider = m.provider;
      if (typeof m.model === "string" && m.model) telModel = m.model;
      if (m.usage && typeof m.usage === "object") {
        sawUsage = true;
        if (typeof m.usage.totalTokens === "number") telContextTokens = m.usage.totalTokens;
        if (typeof m.usage.cacheRead === "number") telCacheRead += m.usage.cacheRead;
        if (typeof m.usage.cacheWrite === "number") telCacheWrite += m.usage.cacheWrite;
        if (typeof m.usage.cost?.total === "number") telCostTotal += m.usage.cost.total;
      }
    }
  }
  const tel: AgentTelemetry = {};
  if (typeof header?.cwd === "string" && header.cwd) tel.cwd = header.cwd;
  if (telProvider) tel.provider = telProvider;
  if (telModel) tel.model = telModel;
  if (telEffort) tel.effort = telEffort;
  if (telContextTokens !== undefined) tel.contextTokens = telContextTokens;
  if (sawUsage) {
    tel.cacheRead = telCacheRead;
    tel.cacheWrite = telCacheWrite;
    tel.costTotal = telCostTotal;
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
  if (Object.keys(tel).length > 0) tree.telemetry = tel;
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
      (st.mtimeMs !== c.state.mtimeMs && st.size === c.state.size)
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
    const ref = c.tree.forkedFrom?.sessionRef;
    if (c.tree.forkedFrom && ref && existsSync(ref)) {
      const parentUuid = uuidFromSessionFile(ref);
      const origin = forkOriginEntryId(c.entries, ref);
      c.tree.forkedFrom = {
        ...c.tree.forkedFrom,
        ...(parentUuid ? { sessionKey: uuidSessionKey("pi", parentUuid) } : {}),
        ...(origin ? { nodeId: origin } : {}),
      };
    }
    return c.tree;
  }

  /** `mu_delegate` call links for a transcript (cached per file size). */
  links(binding: SessionBinding, sourceFile: string): SessionLinks {
    this.read(binding, sourceFile);
    const c = this.cache.get(sourceFile) as Cache;
    if (!c.links || c.links.size !== c.state.size)
      c.links = { size: c.state.size, value: extractCallLinks(c.entries) };
    return c.links.value;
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
      const st = fstatSync(fd);
      const len = st.size - c.state.offset;
      const buf = Buffer.alloc(Math.max(len, 0));
      const bytesRead = len > 0 ? readSync(fd, buf, 0, len, c.state.offset) : 0;
      // Work in bytes so offset stays exact with multibyte text.
      const chunk = buf.subarray(0, bytesRead);
      const lastNl = chunk.lastIndexOf(0x0a);
      const complete = lastNl >= 0 ? chunk.subarray(0, lastNl + 1) : Buffer.alloc(0);
      for (const line of complete.toString("utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const o: unknown = JSON.parse(line);
          // Only objects are entries: a valid-JSON `null` / number / array degrades this
          // line (malformed_lines), never the whole transcript.
          if (o && typeof o === "object" && !Array.isArray(o)) c.entries.push(o as never);
          else c.malformed++;
        } catch {
          c.malformed++;
        }
      }
      c.state.offset += complete.length;
      c.state.partialTail = chunk.subarray(complete.length).toString("utf8");
      c.state.size = st.size;
      c.state.mtimeMs = st.mtimeMs;
    } finally {
      closeSync(fd);
    }
  }
}
