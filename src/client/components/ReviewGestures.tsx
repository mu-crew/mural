// Slice 1b review gestures (spec §3): `p` Promote an arm to an obligation and `R` relay
// results to the asking turn, from a Join Review row or a Thread; and the "relayed by mural"
// mark, drawn only once the relay is observed in the target transcript (never as `⇠`).
import { useEffect, useRef, useState } from "react";
import { latestAnswerNode, RELAY_RECEIPT, relayIdOf } from "../../shared/relay";
import type { ActionResult, ConversationTree } from "../../shared/types";
import { describeResult, postAction } from "../lib/api";
import { modalOpen } from "../lib/keys";
import { isTypingTarget } from "../lib/nav";
import { escapeLayerOpen, useEscapeCapture } from "../lib/useEscapeCapture";

type Post = (path: string, body: unknown) => Promise<ActionResult>;
const input = "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs";

/** A mu task id suggested from the arm's ref (`delegate:c1` -> `promote_c1`). */
export function suggestId(ref: string): string {
  const tail = ref.replace(/^[a-z]+:/, "").replace(/^pi:/, "");
  const s = tail
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^[-_]+/, "");
  return `promote_${s}`.slice(0, 40).replace(/[-_]+$/, "");
}

/** What `R` reports: sent is not observed; the mark shows only once the relay is seen. */
export function relayResultText(r: ActionResult, to?: string): string {
  if (!r.ok) return r.code === "refused" ? (r.message ?? "refused") : describeResult(r).text;
  const dest = to ?? (r.data as { to?: string } | undefined)?.to ?? "the asking thread";
  return `sent to ${dest} · shows as relayed by mural once observed in its transcript`;
}

export function PromoteArmDialog({
  workstream,
  goal,
  origin,
  title: initialTitle,
  onClose,
  post = postAction,
}: {
  workstream: string;
  goal: string;
  /** The arm's immutable ref; it goes in the task's first note (server-side). */
  origin: string;
  title?: string | undefined;
  onClose: (changed: boolean) => void;
  post?: Post;
}) {
  const [id, setId] = useState(() => suggestId(origin));
  const [title, setTitle] = useState(initialTitle ?? origin);
  const [note, setNote] = useState("");
  const [r, setR] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);
  useEscapeCapture(true, () => onClose(r?.ok === true));
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("input")?.focus();
  }, []);
  const ready = /^[a-z0-9_][a-z0-9_-]*$/.test(id) && title.trim() && !/[\r\n]/.test(title);
  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const res = await post("promote", {
      workstream,
      goal,
      id,
      title: title.trim(),
      origin,
      ...(note.trim() ? { note } : {}),
    });
    setBusy(false);
    setR(res);
  };
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50">
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={`Promote ${origin}`}
        data-write-modal="promote-arm"
        className="w-[30rem] max-w-[95vw] space-y-2 rounded-lg border border-zinc-600 bg-zinc-900 p-4 text-xs text-zinc-200 shadow-2xl"
      >
        <h2 className="text-sm font-semibold">Promote arm → obligation</h2>
        <p className="text-zinc-400">
          <code>{origin}</code> becomes a task blocking <code>{`${workstream}/${goal}`}</code>. The
          arm is recorded as its origin; no worker is dispatched.
        </p>
        <input
          aria-label="Task id"
          className={input}
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
        <input
          aria-label="Title"
          className={input}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          aria-label="Note"
          placeholder="why this is an obligation (optional)"
          className={input}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {r && (
          <p
            role={r.ok ? "status" : "alert"}
            className={r.ok ? "text-emerald-300" : "text-red-300"}
          >
            {r.ok
              ? `task ${workstream}/${id} added, blocking ${goal}`
              : r.code === "refused"
                ? (r.message ?? "refused")
                : describeResult(r).text}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onClose(r?.ok === true)}
            className="rounded border border-zinc-700 px-2 py-0.5"
          >
            {r?.ok ? "Done" : "Cancel"}
          </button>
          {!r?.ok && (
            <button
              type="button"
              data-submit
              disabled={!ready || busy}
              onClick={() => void submit()}
              className="rounded border border-sky-700 px-2 py-0.5 text-sky-300 disabled:opacity-40"
            >
              Promote
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** On a user entry whose line 1 is mural's relay sentinel: observed, but a convention. */
export function RelayMark({ text }: { text: string }) {
  const id = relayIdOf(text);
  if (!id) return null;
  return (
    <span
      data-relayed-by-mural={id}
      title={`${RELAY_RECEIPT} · relay ${id}`}
      className="ml-4 inline-block rounded border border-dashed border-violet-500/60 px-1.5 text-[11px] text-violet-300"
    >
      ↪ relayed by mural · {RELAY_RECEIPT}
    </span>
  );
}

/**
 * Thread-level `p` (promote this arm, at its answer entry, to the pinned Goal) and `R` (relay
 * its latest answer to the thread it was forked from). Its own key listener: stands down while
 * typing, under a modal, or under any Esc layer (it opens one itself).
 */
export function ThreadReviewBar({
  sessionKey,
  tree,
  goal,
  post = postAction,
}: {
  sessionKey: string;
  tree: Pick<ConversationTree, "harness" | "activeLeafId" | "nodes" | "forkedFrom">;
  goal?: { workstream: string; id: string } | undefined;
  post?: Post;
}) {
  const [promoting, setPromoting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const answer = latestAnswerNode(tree);
  const pi = tree.harness === "pi" && /^pi:[0-9a-f-]{36}$/i.test(sessionKey);
  const origin = pi && answer ? `thread:${sessionKey.toLowerCase()}@${answer.id}` : null;
  const asker = tree.forkedFrom?.sessionKey;
  const act = useRef({ promote: () => {}, relay: async () => {} });
  // One relay in flight at a time: a double tap must not deliver the answer twice.
  const relaying = useRef(false);
  act.current.promote = () => {
    if (!goal) return setStatus({ ok: false, text: "p: pin a Goal first (the arm blocks it)" });
    if (!origin)
      return setStatus({ ok: false, text: "p: no pi answer entry to promote from this thread" });
    setStatus(null);
    setPromoting(true);
  };
  act.current.relay = async () => {
    if (!asker)
      return setStatus({ ok: false, text: "R: no asking thread (no fork parent recorded)" });
    if (relaying.current) return;
    relaying.current = true;
    setStatus({ ok: true, text: `relaying to ${asker}…` });
    try {
      const r = await post("relay", { sessionKey });
      setStatus({ ok: r.ok, text: relayResultText(r, asker) });
    } finally {
      relaying.current = false;
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (modalOpen() || escapeLayerOpen()) return;
      if (e.key === "p") act.current.promote();
      else if (e.key === "R") {
        // A held key auto-repeats: never a second relay.
        if (!e.repeat) void act.current.relay();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      {status && (
        <p
          data-thread-review
          role={status.ok ? "status" : "alert"}
          className={`border-b border-zinc-800 px-3 py-1 text-xs ${status.ok ? "text-zinc-300" : "text-red-300"}`}
        >
          {status.text}
        </p>
      )}
      {promoting && goal && origin && (
        <PromoteArmDialog
          workstream={goal.workstream}
          goal={goal.id}
          origin={origin}
          post={post}
          onClose={() => setPromoting(false)}
        />
      )}
    </>
  );
}
