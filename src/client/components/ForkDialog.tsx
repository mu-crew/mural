// `f` Fork conversation (spec §3, §5, §8 Slices 1b and 3): fork into N arms from the active
// leaf or from any entry. The dialog states where the arms branch (at the leaf, at an entry, or
// before a user prompt: pi /tree semantics, reached with `mu agent navigate` after the spawn),
// what they copy and which mux the panes land on, and reports each arm. A pinned fork's slots
// stay "launch requested" (dashed) on the Goal until observed; an unpinned fork writes nothing
// to mu and shows on this thread's Context shelf.
import { useEffect, useId, useRef, useState } from "react";
import {
  DEFAULT_ARMS,
  type ForkContext,
  type ForkRequest,
  type ForkResultData,
} from "../../shared/fork";
import type { ActionResult, ConversationTree } from "../../shared/types";
import { postAction } from "../lib/api";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";

/** The Goal pinned in the App: App persists its pin to `mural.goal` (and clears a stale one). */
export function pinnedGoal(): { workstream: string; id: string } | null {
  try {
    const p = JSON.parse(globalThis.localStorage?.getItem("mural.goal") ?? "null");
    return typeof p?.workstream === "string" && typeof p?.id === "string"
      ? { workstream: p.workstream, id: p.id }
      : null;
  } catch {
    return null;
  }
}

const input =
  "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 disabled:opacity-50";

// ---- Context shelf (unpinned forks, by their pi header lineage) -----------------

const SHELF_KEY = "mural.fork-shelf";
interface ShelfItem {
  sessionKey: string;
  parent: string;
  at: string;
}
function loadShelf(): ShelfItem[] {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(SHELF_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function saveShelf(items: ShelfItem[]) {
  try {
    globalThis.localStorage?.setItem(SHELF_KEY, JSON.stringify(items.slice(-50)));
    globalThis.dispatchEvent?.(new Event("mural:fork-shelf"));
  } catch {
    // storage unavailable
  }
}
export function rememberUnpinned(parent: string, sessionKeys: string[]) {
  const at = new Date().toISOString();
  saveShelf([...loadShelf(), ...sessionKeys.map((sessionKey) => ({ sessionKey, parent, at }))]);
}

/** How often an unobserved shelf row re-reads its child (pi may flush the file late). */
export const SHELF_POLL_MS = 3000;
/** Polling stops this long after the launch; the refresh key still re-reads after that. */
const SHELF_POLL_FOR_MS = 10 * 60_000;

function ShelfRow({
  item,
  onOpen,
  refreshKey,
}: {
  item: ShelfItem;
  onOpen?: ((key: string) => void) | undefined;
  refreshKey?: string | number | undefined;
}) {
  // Until observed, re-read on the app's refresh key and on a slow poll (the child's
  // transcript appears some time after the spawn, and a miss is cached server-side briefly).
  const [poll, setPoll] = useState(0);
  const [seen, setSeen] = useState(false);
  const t = useJson<ConversationTree>(
    `/api/sessions/${encodeURIComponent(item.sessionKey)}`,
    seen ? "observed" : `${refreshKey ?? ""}:${poll}`,
  );
  // Observed only by the child's own header: its fork parent is this thread.
  const observed =
    t.state === "ok" && t.data.forkedFrom?.sessionKey?.toLowerCase() === item.parent.toLowerCase();
  useEffect(() => {
    if (observed) {
      setSeen(true);
      return;
    }
    const until = Date.parse(item.at) + SHELF_POLL_FOR_MS;
    if (!(Date.now() < until)) return;
    const id = setInterval(() => {
      if (Date.now() < until) setPoll((n) => n + 1);
      else clearInterval(id);
    }, SHELF_POLL_MS);
    return () => clearInterval(id);
  }, [observed, item.at]);
  return (
    <li data-shelf-fork={item.sessionKey} className="text-xs">
      {observed ? (
        <button
          type="button"
          onClick={() => onOpen?.(item.sessionKey)}
          className="font-mono text-sky-300 hover:underline"
          title="observed: the child's pi header names this thread as its parent"
        >
          ⑂ {item.sessionKey}
        </button>
      ) : (
        <span
          data-launch-requested
          title="launch requested; no transcript with lineage to this thread yet"
          className="rounded border border-dashed border-zinc-600 px-1 font-mono text-zinc-400"
        >
          ⑂ {item.sessionKey} · launch requested
        </span>
      )}
    </li>
  );
}

/** Unpinned forks of this thread (spec §5 Context shelf), until promoted. */
export function ForkShelf({
  sessionKey,
  onOpenSession,
  refreshKey,
}: {
  sessionKey: string;
  onOpenSession?: ((key: string) => void) | undefined;
  /** The app's refresh key (mu moved): unobserved rows re-read on it. */
  refreshKey?: string | number | undefined;
}) {
  const [items, setItems] = useState(() => loadShelf());
  useEffect(() => {
    const on = () => setItems(loadShelf());
    globalThis.addEventListener?.("mural:fork-shelf", on);
    return () => globalThis.removeEventListener?.("mural:fork-shelf", on);
  }, []);
  const mine = items.filter((i) => i.parent.toLowerCase() === sessionKey.toLowerCase());
  if (mine.length === 0) return null;
  return (
    <section
      aria-label="Context shelf — unpinned forks"
      data-fork-shelf
      className="border-b border-zinc-800 px-3 py-1"
    >
      <h3 className="text-[11px] text-zinc-500">
        Context shelf · unpinned forks (no Goal record; lineage from the pi header)
      </h3>
      <ul>
        {mine.map((i) => (
          <ShelfRow key={i.sessionKey} item={i} onOpen={onOpenSession} refreshKey={refreshKey} />
        ))}
      </ul>
      <button
        type="button"
        onClick={() => saveShelf(items.filter((i) => !mine.includes(i)))}
        className="text-[11px] text-zinc-500 hover:underline"
      >
        clear
      </button>
    </section>
  );
}

// ---- dialog --------------------------------------------------------------------

function newRequestId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

export function ForkDialog({
  sessionKey,
  entryId,
  workstream: wsDefault,
  onClose,
  post = postAction,
}: {
  sessionKey: string;
  /** The selected entry (Thread: the active turn, a Prompt Rail prompt, a historical branch's
   *  leaf, else the viewed head). null (Goal row): the session's active leaf as read now. */
  entryId: string | null;
  workstream?: string | null | undefined;
  onClose: () => void;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
}) {
  useEscapeCapture(true, onClose);
  // Focus the first control so Enter / Space never hit the button behind the dialog.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("input:not([disabled]), textarea")?.focus();
  }, []);
  const [goal] = useState(pinnedGoal);
  const qs = new URLSearchParams({ session: sessionKey });
  if (entryId) qs.set("entry", entryId);
  if (goal) {
    qs.set("goalWs", goal.workstream);
    qs.set("goalId", goal.id);
  }
  const res = useJson<ForkContext>(`/api/fork/context?${qs}`);
  const ctx = res.state === "ok" ? res.data : null;
  const [count, setCount] = useState(DEFAULT_ARMS);
  const [prompts, setPrompts] = useState<string[]>([]);
  const [worktree, setWorktree] = useState(false);
  const [ws, setWs] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  // The one submitted request: a retry re-posts it (same request id, `retry: true`), so a server
  // that dedupes by id re-spawns only the failed arms under the same LAUNCH.
  const sent = useRef<ForkRequest & { requestId: string }>(null);

  const pinned = !!goal && !!ctx?.pinned;
  const workstream = ws ?? (pinned && goal ? goal.workstream : (wsDefault ?? ""));
  const entry = entryId ?? ctx?.activeLeafId ?? null;
  const max = ctx?.maxArms ?? 4;
  const wtMax = ctx?.maxWorktreeArms ?? 2;
  const arms = Array.from({ length: count }, (_, i) => prompts[i] ?? "");
  const missingPrompt = arms.findIndex((p) => !p.trim());
  const requirementId = useId();
  const requirement =
    !ctx || !entry || ctx.unforkable || ctx.entryUnknown || busy || result
      ? null
      : !workstream.trim()
        ? "Enter a workstream to fork into."
        : missingPrompt >= 0
          ? `Enter a prompt for Arm ${missingPrompt + 1}.`
          : null;
  const ready =
    !!ctx &&
    !!entry &&
    !ctx.unforkable &&
    !ctx.entryUnknown &&
    !busy &&
    !result &&
    requirement === null &&
    (!worktree || count <= wtMax);

  const send = async (body: ForkRequest & { requestId: string }) => {
    setBusy(true);
    const r = await post("fork", body);
    setBusy(false);
    setResult(r);
    const d = r.data as Partial<ForkResultData> | undefined;
    // Unpinned (no LAUNCH at all): its started arms go on this thread's Context shelf.
    if (d && d.launch === undefined && Array.isArray(d.arms)) {
      const up = d.arms.filter((a) => a.status === "spawned").map((a) => `pi:${a.uuid}`);
      const known = new Set(loadShelf().map((i) => i.sessionKey));
      const fresh = up.filter((k) => !known.has(k));
      if (fresh.length) rememberUnpinned(sessionKey, fresh);
    }
  };
  const submit = async () => {
    if (!ready || !entry || sent.current) return;
    const body = {
      requestId: newRequestId(),
      sessionKey,
      entryId: entry,
      workstream: workstream.trim(),
      arms: arms.map((prompt) => ({ prompt })),
      ...(pinned && goal ? { goal } : {}),
      ...(worktree ? { worktree: true } : {}),
    };
    sent.current = body;
    await send(body);
  };
  const data = result?.data as (Partial<ForkResultData> & { requestId?: string }) | undefined;
  // A failure may carry no arms at all (the LAUNCH note was not written, or an older server).
  const resultArms = Array.isArray(data?.arms) ? data.arms : [];
  // Retry only when the server echoed this request id: proof it dedupes by it (an old server
  // would mint a second LAUNCH and re-spawn the arms that did start). A LAUNCH note that was not
  // written is retried too: the server re-asks it under the same action id.
  const retryable =
    !busy &&
    !!result &&
    !result.ok &&
    !!sent.current &&
    data?.requestId === sent.current.requestId &&
    (data.launch === false || resultArms.some((a) => a.status === "failed"));
  // Never a green "Launched" while any arm's prompt did not (or not surely) land.
  const unsent = resultArms.filter((a) => a.status === "spawned" && a.delivered !== true);
  const unsure = unsent.filter((a) => a.delivered === "unknown").length;
  const banner: { kind: "ok" | "partial" | "failed"; text: string } = !result
    ? { kind: "ok", text: "" }
    : !result.ok
      ? { kind: "failed", text: `Failed: ${result.message ?? result.code}` }
      : unsent.length > 0
        ? {
            kind: "partial",
            text: `Launched, but ${unsent.length} of ${resultArms.length} arms' prompts ${
              unsure === unsent.length ? "are unconfirmed" : "did not (or not surely) land"
            }: check each pane before re-sending`,
          }
        : { kind: "ok", text: "Launched" };
  // An explicit Retry says so: a server that no longer holds this request (it restarted)
  // refuses it instead of launching it afresh.
  const retry = async () => {
    if (retryable && sent.current) await send({ ...sent.current, retry: true });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50">
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label="Fork conversation"
        data-write-modal="fork"
        className="max-h-[90vh] w-[34rem] max-w-[95vw] space-y-2 overflow-y-auto rounded-lg border border-zinc-600 bg-zinc-900 p-4 text-xs text-zinc-200 shadow-2xl"
      >
        <h2 className="text-sm font-semibold">Fork conversation</h2>
        <p data-source className="font-mono text-[11px] text-zinc-500">
          from {sessionKey}
          {entry ? ` @ ${entry}` : ""}
        </p>
        <p data-fork-position className="text-zinc-300">
          {ctx?.position === "at" ? (
            <>
              Fork at entry <code>{entry}</code>: each arm continues right after it.
            </>
          ) : ctx?.position === "before" && ctx.beforeRole === "system" ? (
            <>
              Fork before entry <code>{entry}</code> (a system message)
              {ctx.fromRoot ? ", from the root" : ""}: each arm continues from just before it,
              without that entry.
            </>
          ) : ctx?.position === "before" ? (
            <>
              Fork before user prompt <code>{entry}</code>
              {ctx.fromRoot ? " (prompt 1: from the root)" : ""}: each arm re-asks from just before
              it.
            </>
          ) : ctx?.position === "leaf" ? (
            <>Whole-session fork at the active leaf: each arm continues the conversation.</>
          ) : (
            "…"
          )}
        </p>
        <p data-fork-copies>
          Each arm <strong>copies full history</strong> (pi --fork), moves to that point (pi /tree
          via mu agent navigate), then gets its own prompt.
        </p>
        <p data-fork-mux>Forks land on the mux mural runs under ({ctx?.mux ?? "…"}).</p>
        {res.state === "error" && <p className="text-red-300">fork context: {res.message}</p>}
        {ctx?.unforkable && (
          <p data-fork-refused className="text-red-300">
            Cannot fork: {ctx.unforkable}
          </p>
        )}
        {ctx?.entryUnknown && (
          <p data-fork-refused="entry" className="text-red-300">
            Cannot fork: {ctx.entryUnknown}.
          </p>
        )}
        <p data-fork-record className="text-zinc-400">
          {pinned && goal ? (
            <>
              Writes <code>LAUNCH [v1]</code> on goal {goal.workstream}/{goal.id} before launch;
              each arm shows there as "launch requested" (dashed) until observed.
            </>
          ) : goal && ctx?.pinReason ? (
            <span className="text-amber-300">
              Unpinned: {ctx.pinReason}. This fork writes nothing to mu and shows on this thread's
              Context shelf.
            </span>
          ) : (
            <>
              Unpinned: writes nothing to mu. The arms show on this thread's Context shelf by their
              pi header lineage.
            </>
          )}
        </p>
        <label className="block text-[11px] text-zinc-400">
          Workstream (mu agent spawn -w)
          <input
            aria-label="Workstream"
            className={input}
            value={workstream}
            disabled={pinned}
            onChange={(e) => setWs(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-[11px] text-zinc-400">
          Arms
          <input
            aria-label="Arms"
            type="number"
            min={1}
            max={max}
            value={count}
            onChange={(e) => setCount(Math.max(1, Math.min(max, Number(e.target.value) || 1)))}
            className="w-14 rounded border border-zinc-700 bg-zinc-950 px-1"
          />
          <span>max {max}</span>
        </label>
        {arms.map((p, i) => (
          <label
            // biome-ignore lint/suspicious/noArrayIndexKey: arms are positional
            key={i}
            className="block text-[11px] text-zinc-400"
          >
            Arm {i + 1} prompt
            <textarea
              aria-label={`Arm ${i + 1} prompt`}
              rows={2}
              className={input}
              value={p}
              onChange={(e) => {
                const next = [...arms];
                next[i] = e.target.value;
                setPrompts(next);
              }}
            />
          </label>
        ))}
        <label
          className="flex items-center gap-1.5"
          title={`Opt-in, capped at ${wtMax} arms: mu agent spawn --worktree --root <repo> --from <HEAD>`}
        >
          <input
            type="checkbox"
            aria-label="Own worktree per arm"
            checked={worktree}
            onChange={(e) => setWorktree(e.target.checked)}
          />
          Own git worktree per arm (opt-in, at most {wtMax} arms)
        </label>
        {worktree && count > wtMax && (
          <p data-fork-refused="worktree" className="text-amber-300">
            Worktrees are capped at {wtMax} arms.
          </p>
        )}
        {result && (
          <div data-fork-result className="space-y-0.5">
            <p
              data-fork-banner={banner.kind}
              className={
                banner.kind === "ok"
                  ? "text-emerald-300"
                  : banner.kind === "partial"
                    ? "text-amber-300"
                    : "text-red-300"
              }
            >
              {banner.text}
            </p>
            {resultArms.map((a) => (
              <p key={a.uuid} data-fork-arm={a.status} className="font-mono text-[11px]">
                arm {a.index + 1} · {a.status}
                {a.agent ? ` (${a.agent})` : ""} · pi:{a.uuid}
                {a.message ? ` · ${a.message}` : ""}
                {a.status === "spawned" && (
                  <span className="ml-1 rounded border border-dashed border-zinc-600 px-1 text-zinc-400">
                    launch requested
                  </span>
                )}
              </p>
            ))}
          </div>
        )}
        {requirement && (
          <p id={requirementId} role="status" className="text-zinc-300">
            {requirement}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 px-2 py-0.5 hover:bg-zinc-800"
          >
            {result ? "Close" : "Cancel"}
          </button>
          {retryable && (
            <button
              type="button"
              data-fork-retry
              onClick={() => void retry()}
              title="Re-send this fork (same request id): only the failed arms are spawned again"
              className="rounded border border-amber-600 px-2 py-0.5 text-amber-200 hover:bg-amber-900/40"
            >
              Retry failed arms
            </button>
          )}
          <button
            type="button"
            data-fork-submit
            aria-describedby={requirement ? requirementId : undefined}
            disabled={!ready}
            onClick={submit}
            className="rounded border border-sky-600 px-2 py-0.5 text-sky-200 hover:bg-sky-900/40 disabled:opacity-40"
          >
            {busy ? "Forking…" : `Fork ×${count}`}
          </button>
        </div>
      </div>
    </div>
  );
}
