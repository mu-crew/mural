// `f` Fork conversation (spec §3, §5, §8 Slice 1b): whole-session fork into N arms. The
// dialog states what a whole-session fork copies and which mux the panes land on, refuses a
// selected entry that is not the active leaf (entry-level fork waits on pi ask #12), and
// reports each arm. A pinned fork's slots stay "launch requested" (dashed) on the Goal until
// observed; an unpinned fork writes nothing to mu and shows on this thread's Context shelf.
import { useEffect, useState } from "react";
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

export const ENTRY_FORK_TOOLTIP =
  "Fork at this entry needs pi ask #12 (pi --fork --at-entry); only whole-session forks from the active leaf work today";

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

function ShelfRow({ item, onOpen }: { item: ShelfItem; onOpen?: (key: string) => void }) {
  const t = useJson<ConversationTree>(`/api/sessions/${encodeURIComponent(item.sessionKey)}`);
  // Observed only by the child's own header: its fork parent is this thread.
  const observed =
    t.state === "ok" && t.data.forkedFrom?.sessionKey?.toLowerCase() === item.parent.toLowerCase();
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
}: {
  sessionKey: string;
  onOpenSession?: ((key: string) => void) | undefined;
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
          <ShelfRow key={i.sessionKey} item={i} onOpen={onOpenSession} />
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

export function ForkDialog({
  sessionKey,
  entryId,
  workstream: wsDefault,
  onClose,
  post = postAction,
}: {
  sessionKey: string;
  /** The selected entry (Thread: the active turn, else the viewed branch head). null (Goal
   *  row): the session's active leaf as read now; the server refuses if it moves meanwhile. */
  entryId: string | null;
  workstream?: string | null | undefined;
  onClose: () => void;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
}) {
  useEscapeCapture(true, onClose);
  const [goal] = useState(pinnedGoal);
  const qs = new URLSearchParams({ session: sessionKey });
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

  const pinned = !!goal && !!ctx?.pinned;
  const workstream = ws ?? (pinned && goal ? goal.workstream : (wsDefault ?? ""));
  const entry = entryId ?? ctx?.activeLeafId ?? null;
  const leafMismatch = !!ctx && entry !== ctx.activeLeafId;
  const max = ctx?.maxArms ?? 4;
  const wtMax = ctx?.maxWorktreeArms ?? 2;
  const arms = Array.from({ length: count }, (_, i) => prompts[i] ?? "");
  const ready =
    !!ctx &&
    !!entry &&
    !ctx.unforkable &&
    !leafMismatch &&
    !busy &&
    !result?.ok &&
    workstream.trim() !== "" &&
    arms.every((p) => p.trim() !== "") &&
    (!worktree || count <= wtMax);

  const submit = async () => {
    if (!ready || !entry) return;
    setBusy(true);
    const body: ForkRequest = {
      sessionKey,
      entryId: entry,
      workstream: workstream.trim(),
      arms: arms.map((prompt) => ({ prompt })),
      ...(pinned && goal ? { goal } : {}),
      ...(worktree ? { worktree: true } : {}),
    };
    const r = await post("fork", body);
    setBusy(false);
    setResult(r);
    const d = r.data as ForkResultData | undefined;
    if (d && !d.launch) {
      const up = d.arms.filter((a) => a.status === "spawned").map((a) => `pi:${a.uuid}`);
      if (up.length) rememberUnpinned(sessionKey, up);
    }
  };
  const data = result?.data as ForkResultData | undefined;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50">
      <div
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
        <p data-fork-copies>
          Whole-session fork: each arm <strong>copies full history</strong> up to the active leaf
          (pi --fork), then gets its own prompt.
        </p>
        <p data-fork-mux>Forks land on the mux mural runs under ({ctx?.mux ?? "…"}).</p>
        {res.state === "error" && <p className="text-red-300">fork context: {res.message}</p>}
        {ctx?.unforkable && (
          <p data-fork-refused className="text-red-300">
            Cannot fork: {ctx.unforkable}
          </p>
        )}
        {leafMismatch && (
          <p data-fork-refused="leaf" className="text-red-300">
            Refused, leaf mismatch: the selected entry {entry ?? "(none)"} is not the session's
            active leaf ({ctx?.activeLeafId ?? "none"}). A whole-session fork copies the leaf.
          </p>
        )}
        <button
          type="button"
          disabled
          data-fork-entry
          title={ENTRY_FORK_TOOLTIP}
          className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-500"
        >
          Fork at this entry (disabled)
        </button>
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
            <p className={result.ok ? "text-emerald-300" : "text-red-300"}>
              {result.ok ? "Launched" : `Failed: ${result.message ?? result.code}`}
            </p>
            {data?.arms.map((a) => (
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
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 px-2 py-0.5 hover:bg-zinc-800"
          >
            {result?.ok ? "Close" : "Cancel"}
          </button>
          <button
            type="button"
            data-fork-submit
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
