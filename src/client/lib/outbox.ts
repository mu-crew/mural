// Global Review Outbox ("Comment Closet"): localStorage-backed, delivery state machine.
// Rules: never mark `sent` without a confirmed `ok`; never auto-resend `indeterminate`.
import { useCallback, useEffect, useRef, useState } from "react";
import { renderFeedback } from "../../shared/feedback";
import type { ActionResult, ActionTarget, AgentSummary, InlineComment } from "../../shared/types";
import { postAction } from "./api";

export type DeliveryState = "draft" | "sending" | "sent" | "indeterminate" | "failed";

export interface OutboxItem extends Omit<InlineComment, "state"> {
  state: DeliveryState;
  /** Intended destination task, when known. */
  taskKey?: string;
  /** Last failure / uncertainty reason. */
  error?: string;
  /** How a `sent` item was delivered. */
  via?: "agent" | "note";
  /** Original destination when redirected. */
  redirectedFrom?: string;
}

export const OUTBOX_KEY = "mural:outbox:v1";
/** Fired on `window` after every outbox write so same-tab readers (TopBar badge, threads) refresh. */
export const OUTBOX_EVENT = "mural:outbox-change";
/** Per-session draft stores written by `useComments` (and the briefed `mural:comments:` alias). */
export const LEGACY_PREFIXES = ["mural:review:", "mural:comments:"];

const DEAD_STATES = new Set(["dead", "closed", "exited", "crashed", "error", "gone"]);

// ---- persistence ----------------------------------------------------------

const store = () => globalThis.localStorage;

export function parseItems(raw: string | null | undefined): OutboxItem[] {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(v) ? (v as OutboxItem[]).filter((x) => x && typeof x.id === "string") : [];
  } catch {
    return [];
  }
}

/** A message that was `sending` when the page went away may or may not have arrived. */
export function recoverInterrupted(items: OutboxItem[]): OutboxItem[] {
  return items.map((i) =>
    i.state === "sending"
      ? { ...i, state: "indeterminate", error: "Interrupted while sending; delivery unknown" }
      : i,
  );
}

export function loadOutbox(): OutboxItem[] {
  try {
    return recoverInterrupted(parseItems(store()?.getItem(OUTBOX_KEY)));
  } catch {
    return [];
  }
}

export function saveOutbox(items: OutboxItem[]): boolean {
  try {
    store()?.setItem(OUTBOX_KEY, JSON.stringify(items));
    globalThis.dispatchEvent?.(new Event(OUTBOX_EVENT));
    return true;
  } catch {
    return false;
  }
}

/**
 * Move undelivered per-session drafts into the outbox (idempotent by id). Legacy keys are removed
 * only after the outbox write succeeded, so nothing is lost on a failing store.
 */
export function migrateLegacy(items: OutboxItem[]): OutboxItem[] {
  const s = store();
  if (!s) return items;
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k && LEGACY_PREFIXES.some((p) => k.startsWith(p))) keys.push(k);
  }
  if (keys.length === 0) return items;
  const seen = new Set(items.map((i) => i.id));
  const next = [...items];
  for (const k of keys) {
    const prefix = LEGACY_PREFIXES.find((p) => k.startsWith(p)) as string;
    for (const c of parseItems(s.getItem(k)) as unknown as InlineComment[]) {
      if (c.state === "sent" || seen.has(c.id)) continue;
      seen.add(c.id);
      next.push({ ...c, sessionKey: c.sessionKey || k.slice(prefix.length), state: "draft" });
    }
  }
  if (!saveOutbox(next)) return items;
  for (const k of keys) {
    try {
      s.removeItem(k);
    } catch {}
  }
  return next;
}

// ---- pure state machine ---------------------------------------------------

const mapIds = (
  items: OutboxItem[],
  ids: string[],
  fn: (i: OutboxItem) => OutboxItem,
): OutboxItem[] => items.map((i) => (ids.includes(i.id) ? fn(i) : i));

export const isPending = (i: OutboxItem) => i.state !== "sent";

export function addDraft(items: OutboxItem[], c: OutboxItem): OutboxItem[] {
  return items.some((i) => i.id === c.id) ? items : [...items, { ...c, state: "draft" }];
}

export function removeItems(items: OutboxItem[], ids: string[]): OutboxItem[] {
  return items.filter((i) => !ids.includes(i.id));
}

/**
 * draft|failed -> sending. `indeterminate` only moves when `confirmed` (explicit human retry);
 * `sent` and already-`sending` items never move.
 */
export function beginSend(
  items: OutboxItem[],
  ids: string[],
  opts: { confirmed?: boolean } = {},
): OutboxItem[] {
  return mapIds(items, ids, (i) => {
    const ok =
      i.state === "draft" ||
      i.state === "failed" ||
      (i.state === "indeterminate" && opts.confirmed === true);
    if (!ok) return i;
    const { error: _e, ...rest } = i;
    return { ...rest, state: "sending" };
  });
}

/** Classify a send result. Only `ok` is confirmed delivery. */
export function classifyResult(r: ActionResult): { state: DeliveryState; error?: string } {
  if (r.ok && r.code === "ok") return { state: "sent" };
  const why = `${r.code}${r.message ? `: ${r.message}` : ""}`;
  // Unknown whether the agent received it: must not be resent automatically.
  if (r.code === "unconfirmed" || r.code === "timeout")
    return { state: "indeterminate", error: why };
  return { state: "failed", error: why };
}

/** Apply a send result to items currently `sending`. */
export function resolveSend(
  items: OutboxItem[],
  ids: string[],
  r: ActionResult,
  via: "agent" | "note" = "agent",
): OutboxItem[] {
  const c = classifyResult(r);
  return mapIds(items, ids, (i) => {
    if (i.state !== "sending") return i;
    const { error: _e, ...rest } = i;
    return c.state === "sent"
      ? { ...rest, state: "sent", via, sentAt: new Date().toISOString() }
      : { ...rest, state: c.state, ...(c.error ? { error: c.error } : {}) };
  });
}

/** Re-point items at another agent. State is kept, so `indeterminate` still needs confirmation. */
export function redirect(
  items: OutboxItem[],
  ids: string[],
  to: { sessionKey: string; taskKey?: string },
): OutboxItem[] {
  return mapIds(items, ids, (i) => {
    if (i.state === "sent" || i.state === "sending") return i;
    const { taskKey: _t, ...rest } = i;
    return {
      ...rest,
      redirectedFrom: i.redirectedFrom ?? i.sessionKey,
      sessionKey: to.sessionKey,
      ...(to.taskKey ? { taskKey: to.taskKey } : {}),
    };
  });
}

// ---- destinations ---------------------------------------------------------

export interface OutboxGroup {
  key: string;
  sessionKey: string;
  taskKey?: string;
  items: OutboxItem[];
  /** Live agent for this destination, if any. */
  agent?: AgentSummary;
  live: boolean;
}

export const isLiveAgent = (a: AgentSummary) => !DEAD_STATES.has(a.state.toLowerCase());

export function findDestinationAgent(
  d: { sessionKey: string; taskKey?: string },
  agents: AgentSummary[],
): AgentSummary | undefined {
  const bySession = agents.find((a) => a.sessionKey === d.sessionKey);
  if (bySession) return isLiveAgent(bySession) ? bySession : undefined;
  return undefined;
}

/** Group undelivered items by destination, flagging gone ones. `sent` items are excluded. */
export function groupOutbox(items: OutboxItem[], agents: AgentSummary[]): OutboxGroup[] {
  const groups = new Map<string, OutboxGroup>();
  for (const i of items.filter(isPending)) {
    const key = `${i.sessionKey}\u0000${i.taskKey ?? ""}`;
    let g = groups.get(key);
    if (!g) {
      const agent = findDestinationAgent(i, agents);
      g = {
        key,
        sessionKey: i.sessionKey,
        ...(i.taskKey ? { taskKey: i.taskKey } : {}),
        items: [],
        ...(agent ? { agent } : {}),
        live: !!agent,
      };
      groups.set(key, g);
    }
    g.items.push(i);
  }
  return [...groups.values()];
}

/** Agents a group can be redirected to: live, addressable, and with a session identity. */
export const redirectTargets = (agents: AgentSummary[]) =>
  agents.filter((a) => isLiveAgent(a) && a.target && a.sessionKey);

const wsOfKey = (k?: string) => (k && k.indexOf("/") > 0 ? k.slice(0, k.indexOf("/")) : undefined);

/**
 * Scope items to a Workstream Filter. Destination workstream = task key, else the bound agent's.
 * Items whose workstream is unknowable stay visible: they can't be shown to be out of scope.
 */
export function scopeOutbox(
  items: OutboxItem[],
  agents: AgentSummary[],
  ws: string | null,
): OutboxItem[] {
  if (!ws) return items;
  return items.filter((i) => {
    const of =
      wsOfKey(i.taskKey) ??
      agents.find((a) => a.sessionKey === i.sessionKey)?.workstream ??
      wsOfKey(i.sessionKey.startsWith("task:") ? i.sessionKey.slice(5) : undefined);
    return of === undefined || of === ws;
  });
}

export const pendingCount = (items: OutboxItem[]) => items.filter(isPending).length;

/** A comment on a task (or one of its notes), destined for the global outbox. */
export function taskComment(
  t: { key: string },
  c: {
    body: string;
    kind: InlineComment["kind"];
    /** Session to deliver to; absent for a sessionless task (file as note only). */
    sessionKey?: string | undefined;
    note?: { seq: number; text: string } | undefined;
  },
): OutboxItem {
  return {
    id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    sessionKey: c.sessionKey ?? `task:${t.key}`,
    taskKey: t.key,
    anchor: { type: "turn", turnId: c.note ? `note-${c.note.seq}` : "task" },
    quote: c.note ? c.note.text.slice(0, 200) : "",
    body: c.body,
    kind: c.kind,
    createdAt: new Date().toISOString(),
    state: "draft",
  };
}

// ---- rendering + delivery -------------------------------------------------

export const toInline = ({
  state: _s,
  error: _e,
  via: _v,
  redirectedFrom: _r,
  taskKey: _t,
  ...c
}: OutboxItem): InlineComment => ({ ...c, state: "draft" });

export function groupMarkdown(g: Pick<OutboxGroup, "items" | "taskKey">): string {
  return renderFeedback(g.items.map(toInline), g.taskKey ? { taskKey: g.taskKey } : {});
}

function firstLine(s: string, max = 120): string {
  const line = s
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith("# ") && !l.startsWith("```"));
  if (!line) return "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function formatNoteItem(c: OutboxItem): string {
  const tag = c.kind ? `[${c.kind}] ` : "";
  const body = c.body.trim();
  const a = c.anchor;
  if (a.type === "turn" && a.turnId === "task") {
    return `${tag}${body}`;
  }
  const noteMatch = a.type === "turn" ? /^note-(\d+)$/.exec(a.turnId) : null;
  if (noteMatch) {
    const q = firstLine(c.quote);
    return q
      ? `${tag}Re: note #${noteMatch[1]}\n> ${q}\n\n${body}`
      : `${tag}Re: note #${noteMatch[1]}\n\n${body}`;
  }
  const loc =
    a.type === "diff" || a.type === "worktree"
      ? a.lines.start === a.lines.end
        ? `\`${a.path}:${a.lines.start}\``
        : `\`${a.path}:${a.lines.start}-${a.lines.end}\``
      : a.type === "artifact"
        ? `\`${a.title ?? a.src ?? a.kind}\``
        : `turn \`${a.turnId}\``;
  const q = firstLine(c.quote);
  return q ? `${tag}${loc}\n> ${q}\n\n${body}` : `${tag}${loc}\n\n${body}`;
}

/** Concise, human- and agent-readable Markdown for `mu task note --review` (no thread boilerplate). */
export function renderTaskReviewNote(items: OutboxItem[]): string {
  const [only] = items;
  if (!only) return "";
  if (items.length === 1) return formatNoteItem(only);
  return items.map((c, i) => `${i + 1}. ${formatNoteItem(c).replace(/\n/g, "\n   ")}`).join("\n\n");
}

export type Poster = (path: string, body: unknown) => Promise<ActionResult>;

/**
 * Delivery invariant: an item id is POSTed at most once, except a retry after a definite
 * failure (`failed`), or after an explicitly confirmed `indeterminate`; and nothing is POSTed
 * whose `sending` state was not durably saved.
 *
 * Claim `ids` for one delivery: only items this call moves into `sending` (never ones already
 * `sending` from another in-flight request) are sendable. A failed durable write reverts the
 * in-memory state and reports an error instead of posting.
 */
function claim(
  get: () => OutboxItem[],
  set: (items: OutboxItem[]) => unknown,
  ids: string[],
  opts: { confirmed?: boolean },
): { sendable: OutboxItem[]; error?: ActionResult } {
  const before = get();
  const inFlight = new Set(before.filter((i) => i.state === "sending").map((i) => i.id));
  // The durable store is the truth across tabs: another document may have just claimed an
  // item this view still shows as a draft. Never claim what is stored sending / sent, or
  // indeterminate without an explicit confirmation.
  for (const d of rawGet()) {
    if (!ids.includes(d.id)) continue;
    if (
      d.state === "sending" ||
      d.state === "sent" ||
      (d.state === "indeterminate" && opts.confirmed !== true)
    )
      inFlight.add(d.id);
  }
  const begun = beginSend(before, ids, opts);
  const sendable = begun.filter(
    (i) => ids.includes(i.id) && i.state === "sending" && !inFlight.has(i.id),
  );
  if (sendable.length === 0) return { sendable };
  // Never POST unless `sending` is durable: otherwise a reload could resend it as a draft.
  if (set(begun) === false) {
    set(before);
    return {
      sendable: [],
      error: {
        ok: false,
        code: "failed",
        message: "could not save the outbox (browser storage unavailable); nothing was sent",
      },
    };
  }
  return { sendable };
}

/** Send items to an agent. Marks `sending` first, and only `ok` becomes `sent`. */
export async function sendToAgent(
  get: () => OutboxItem[],
  set: (items: OutboxItem[]) => unknown,
  ids: string[],
  agent: Pick<AgentSummary, "target">,
  opts: { confirmed?: boolean; post?: Poster } = {},
): Promise<ActionResult | null> {
  if (!agent.target) return null;
  const { sendable, error } = claim(get, set, ids, opts);
  if (error) return error;
  if (sendable.length === 0) return null;
  const sentIds = sendable.map((i) => i.id);
  const post = opts.post ?? postAction;
  const r = await post("feedback", {
    target: agent.target,
    comments: sendable.map(toInline),
  }).catch(
    (e): ActionResult => ({
      ok: false,
      code: "timeout",
      message: e instanceof Error ? e.message : String(e),
    }),
  );
  set(resolveSend(get(), sentIds, r));
  return r;
}

// ---- send now (⌘↵) ---------------------------------------------------------

/** Raw outbox access with no interrupted-send recovery: safe to read while a send is in flight. */
const rawGet = (): OutboxItem[] => parseItems(store()?.getItem(OUTBOX_KEY));

export type SendNowOutcome =
  | { persisted: false }
  | { persisted: true; result: ActionResult | null; item: OutboxItem | undefined };

/**
 * ⌘↵: persist the comment to the outbox first, then deliver it through the normal outbox
 * path (draft → sending → sent | failed | indeterminate). A reload mid-flight recovers it
 * as `indeterminate` (never silently resent); a failure stays in the outbox with its error.
 * `persisted: false` means nothing was saved: the caller must keep the editor open.
 */
export async function sendNow(
  item: OutboxItem,
  to:
    | { kind: "note"; taskKey: string; workstream?: string | undefined }
    | { kind: "agent"; target: ActionTarget },
  opts: { post?: Poster } = {},
): Promise<SendNowOutcome> {
  const draft: OutboxItem = { ...item, state: "draft" };
  const before = rawGet();
  if (!saveOutbox([...before.filter((i) => i.id !== item.id), draft])) return { persisted: false };
  if (!rawGet().some((i) => i.id === item.id)) return { persisted: false };
  const post = opts.post ?? postAction;
  const result =
    to.kind === "note"
      ? await fileAsNote(rawGet, saveOutbox, [item.id], to.taskKey, {
          ...(to.workstream ? { workstream: to.workstream } : {}),
          post,
        })
      : await sendToAgent(rawGet, saveOutbox, [item.id], { target: to.target }, { post });
  return { persisted: true, result, item: rawGet().find((i) => i.id === item.id) };
}

/**
 * Send stored outbox items (by id) to a live agent through the durable path, reading and
 * writing the store directly. Used by the thread's "Send review" so it can never race the
 * Review Outbox: items move draft -> sending -> sent | failed | indeterminate exactly once.
 */
/** Which of `ids` are actually in the durable outbox (a tray draft may be memory-only). */
export function storedOutboxIds(ids: string[]): Set<string> {
  const have = new Set(rawGet().map((i) => i.id));
  return new Set(ids.filter((id) => have.has(id)));
}

export function sendStoredToAgent(
  ids: string[],
  target: ActionTarget,
  opts: { post?: Poster } = {},
): Promise<ActionResult | null> {
  return sendToAgent(rawGet, saveOutbox, ids, { target }, opts);
}

/** One-line status for a send-now outcome. */
export function sendNowNotice(o: SendNowOutcome, sentText: string): { ok: boolean; text: string } {
  if (!o.persisted)
    return { ok: false, text: "Could not save the comment; it is still in the box" };
  if (o.item?.state === "sent") return { ok: true, text: sentText };
  if (o.item?.state === "indeterminate")
    return { ok: false, text: "Delivery unknown; kept in the Outbox (confirm before resending)" };
  return { ok: false, text: `Not delivered (${o.item?.error ?? "failed"}); kept in the Outbox` };
}

/** File items as a durable review note on a task (works with zero live agents). */
export async function fileAsNote(
  get: () => OutboxItem[],
  set: (items: OutboxItem[]) => unknown,
  ids: string[],
  taskKey: string,
  opts: { workstream?: string; confirmed?: boolean; post?: Poster } = {},
): Promise<ActionResult | null> {
  const { sendable, error } = claim(get, set, ids, opts);
  if (error) return error;
  if (sendable.length === 0) return null;
  const post = opts.post ?? postAction;
  const slash = taskKey.indexOf("/");
  const workstream = slash > 0 ? taskKey.slice(0, slash) : opts.workstream;
  const r = await post("task-note", {
    ...(workstream ? { workstream } : {}),
    task: slash > 0 ? taskKey.slice(slash + 1) : taskKey,
    text: renderTaskReviewNote(sendable),
    review: true,
  }).catch(
    (e): ActionResult => ({
      ok: false,
      code: "timeout",
      message: e instanceof Error ? e.message : String(e),
    }),
  );
  set(
    resolveSend(
      get(),
      sendable.map((i) => i.id),
      r,
      "note",
    ),
  );
  return r;
}

// ---- hook -----------------------------------------------------------------

/** Global outbox state, persisted on every change. Call once near the app root. */
export function useOutbox() {
  const [items, setItems] = useState<OutboxItem[]>(() => migrateLegacy(loadOutbox()));
  const latest = useRef(items);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== OUTBOX_KEY) return;
      latest.current = loadOutbox();
      setItems(latest.current);
    };
    // Same-tab writes by other stores (thread comments): raw read, never `sending` recovery.
    const onChange = () => {
      const next = parseItems(store()?.getItem(OUTBOX_KEY));
      if (JSON.stringify(next) === JSON.stringify(latest.current)) return;
      latest.current = next;
      setItems(next);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(OUTBOX_EVENT, onChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(OUTBOX_EVENT, onChange);
    };
  }, []);
  // Returns whether the write persisted: dispatch must not POST if `sending` was not saved.
  const set = useCallback((next: OutboxItem[]): boolean => {
    latest.current = next;
    const ok = saveOutbox(next);
    setItems(next);
    return ok;
  }, []);
  const get = useCallback(() => latest.current, []);
  return { items, get, set };
}
