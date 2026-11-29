import { useEffect, useRef, useState } from "react";
import type {
  ActionResult,
  ActionTarget,
  AgentTelemetry,
  CommentAnchor,
  InlineComment,
  ModelsResponse,
} from "../../shared/types";
import { describeResult, postAction, type Tone } from "../lib/api";
import type { PastedImage } from "../lib/clipboard";
import { sendStoredToAgent, storedOutboxIds } from "../lib/outbox";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { ModelSelector } from "./ModelSelector";
import { PastedImagePills, usePastedImages, withImageRefs } from "./PastedImages";

export const HISTORICAL_BANNER =
  "Viewing a historical /tree branch. Continue here moves a live idle pi agent onto it (pi /tree) and sends your message there; Fork from here starts new arms from it.";

export interface ComposerMode {
  send: boolean;
  answer: boolean;
  abort: boolean;
  jump: boolean;
}

/** Which actions apply (spec §9): hook harness blocked → Answer; pi → Send only; murmur → Send/Abort/Jump. */
export function composerMode(
  target: ActionTarget | undefined,
  blocked: boolean,
  jumpTarget?: string,
): ComposerMode {
  if (!target) return { send: false, answer: false, abort: false, jump: !!jumpTarget };
  if (target.kind === "murmur") return { send: true, answer: false, abort: true, jump: true };
  const hookBlocked = target.harness !== "pi" && blocked;
  return { send: !hookBlocked, answer: hookBlocked, abort: true, jump: !!jumpTarget };
}

const TONE: Record<Tone, string> = {
  success: "border-emerald-500/50 bg-zinc-950/95 text-emerald-300",
  warning: "border-amber-500/60 bg-zinc-950/95 text-amber-200",
  error: "border-red-500/60 bg-zinc-950/95 text-red-300",
  note: "border-zinc-700 bg-zinc-950/95 text-zinc-300",
};

const KINDS: NonNullable<InlineComment["kind"]>[] = ["issue", "suggestion", "question", "nit"];

/** Small inline comment form (used on turns, diff lines, artifacts). */
export function CommentBox({
  label,
  onSave,
  onSendNow,
  sendLabel = "Send now",
  busy = false,
  onCancel,
}: {
  label: string;
  onSave: (body: string, kind: InlineComment["kind"]) => void;
  /** Immediate send/post bypass (⌘↵); falls back to Outbox only on failure. */
  onSendNow?: ((body: string, kind: InlineComment["kind"]) => void) | undefined;
  sendLabel?: string | undefined;
  /** A send-now is in flight: no second send and no +Outbox copy of the same text. */
  busy?: boolean | undefined;
  onCancel: () => void;
}) {
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<InlineComment["kind"]>(null);
  const paste = usePastedImages();
  const area = useRef<HTMLTextAreaElement>(null);
  // An Esc layer while open: Esc cancels the comment even after focus moved to a kind chip.
  useEscapeCapture(true, onCancel);
  useEffect(() => {
    area.current?.focus();
  }, []);
  return (
    <div
      data-comment-box
      className="my-1 rounded border border-blue-400/40 bg-zinc-900 p-2 text-xs"
    >
      <div className="mb-1 text-zinc-500">{label}</div>
      <textarea
        ref={area}
        // biome-ignore lint/a11y/noAutofocus: comment box is explicitly user-triggered
        autoFocus
        aria-label="Comment"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onPaste={paste.onPaste}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            if (!busy && (body.trim() || paste.images.length > 0)) {
              e.preventDefault();
              const text = withImageRefs(body.trim(), paste.images);
              (onSendNow ?? onSave)(text, kind);
            }
          }
        }}
        rows={2}
        className="w-full rounded border border-zinc-700 bg-zinc-950 p-1 text-zinc-200"
      />
      <PastedImagePills images={paste.images} onRemove={paste.remove} notice={paste.notice} />
      <div className="mt-1 flex items-center gap-1">
        {KINDS.map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={kind === k}
            onClick={() => setKind(kind === k ? null : k)}
            className={`rounded border px-1.5 ${kind === k ? "border-blue-400 text-blue-300" : "border-zinc-700 text-zinc-400"}`}
          >
            {k}
          </button>
        ))}
        {onSendNow ? (
          <>
            <button
              type="button"
              data-action="add-outbox"
              disabled={busy || (!body.trim() && paste.images.length === 0)}
              onClick={() => onSave(withImageRefs(body.trim(), paste.images), kind)}
              className="ml-auto rounded border border-zinc-600 px-2 py-0.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
            >
              + Outbox
            </button>
            <button
              type="button"
              data-action="send-now"
              disabled={busy || (!body.trim() && paste.images.length === 0)}
              onClick={() => onSendNow(withImageRefs(body.trim(), paste.images), kind)}
              className="rounded bg-blue-600 px-2 py-0.5 text-white hover:bg-blue-500 disabled:opacity-40"
            >
              {sendLabel} ⌘↵
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy || (!body.trim() && paste.images.length === 0)}
            onClick={() => onSave(withImageRefs(body.trim(), paste.images), kind)}
            className="ml-auto rounded bg-blue-600 px-2 py-0.5 text-white disabled:opacity-40"
          >
            Add to review
          </button>
        )}
        <button type="button" onClick={onCancel} className="px-1 text-zinc-400">
          Cancel
        </button>
      </div>
    </div>
  );
}

const anchorLabel = (a: CommentAnchor) =>
  a.type === "diff"
    ? `${a.path}:${a.lines.start} (${a.side})`
    : a.type === "worktree"
      ? `worktree ${a.path}:${a.lines.start} (${a.side})`
      : `${a.type} · ${a.turnId}`;

interface Props {
  target?: ActionTarget | undefined;
  jumpTarget?: string | undefined;
  /** mu agent is waiting on a permission/input prompt. */
  blocked?: boolean;
  /**
   * Viewing a historical /tree branch: review Send, Abort and the model are disabled. A live pi
   * agent can be moved onto it ("Continue here & send": `mu agent navigate` to
   * `historicalEntry` with the message, never without one: pi writes nothing to the session
   * file for a bare move, so mural would go on showing the old branch as active); any session
   * can be forked from it (`onForkHere`).
   */
  historical?: boolean;
  /** The raw entry "Continue here & send" navigates to (the viewed branch's leaf). */
  historicalEntry?: string | undefined;
  /**
   * The viewed branch ends on a user prompt / custom message: pi's /tree lands BEFORE it, so
   * continuing (or forking) drops that entry from what the agent continues from.
   */
  historicalBefore?: { id: string; role: "user" | "system" } | undefined;
  /** Opens the fork dialog at the viewed branch's leaf. */
  onForkHere?: (() => void) | undefined;
  /** "Continue here & send" succeeded: the live branch now moves to the viewed one. */
  onContinued?: (() => void) | undefined;
  comments?: InlineComment[];
  /** Turn ids in the current view; comments whose turn is absent show as detached. */
  turnOrder?: string[];
  onRemoveComment?: (id: string) => void;
  /** `± N files` worktree pill (mu --worktree agents); hidden when absent or 0 files. */
  diffPill?: { files: number; additions: number; deletions: number } | undefined;
  onOpenDiff?: () => void;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
  /** Live agent telemetry: the current model/effort shown in the selector. */
  telemetry?: AgentTelemetry | undefined;
  /** Compact inline activity indicator (running tool / Working… spinner) rendered in the footer bar. */
  activity?: React.ReactNode;
  /** Test seam for `GET /api/models`. */
  models?: ModelsResponse | undefined;
  /** Test/initial-state hooks. */
  initialConfirmAbort?: boolean;
  /** Test seam: start as if this prompt was just sent. */
  initialLastSent?: string;
  initialTrayOpen?: boolean;
  /** Agent state; a busy -> idle transition ends the "Abort & edit" window. */
  agentState?: string | undefined;
}

const WORKING = /^(busy|working|running|starting)$/i;

/** The prompt (text + attachments) just sent. */
interface SentPrompt {
  text: string;
  images: PastedImage[];
}

export function Composer({
  target,
  jumpTarget,
  blocked = false,
  historical = false,
  historicalEntry,
  historicalBefore,
  onForkHere,
  onContinued,
  comments = [],
  turnOrder,
  onRemoveComment,
  diffPill,
  onOpenDiff,
  post = postAction,
  initialConfirmAbort = false,
  initialLastSent,
  initialTrayOpen = false,
  agentState,
  telemetry,
  activity,
  models,
}: Props) {
  const [text, setText] = useState("");
  /** The prompt just sent; enables one-click "Abort & edit" (no confirm) until the next send. */
  const [lastSent, setLastSent] = useState<SentPrompt | null>(
    initialLastSent === undefined ? null : { text: initialLastSent, images: [] },
  );
  const [keys, setKeys] = useState("");
  const [confirmAbort, setConfirmAbort] = useState(initialConfirmAbort);
  const [trayOpen, setTrayOpen] = useState(initialTrayOpen);
  const [busy, setBusy] = useState(false);
  const paste = usePastedImages();
  const [status, setStatus] = useState<{ tone: Tone; text: string; clients?: string[] } | null>(
    null,
  );
  const mode = composerMode(target, blocked, jumpTarget);
  const locked = historical || !target;
  // "Continue here": a pi agent mu drives over ctl is moved onto the viewed branch, then sent to.
  const canContinue =
    historical && target?.kind === "mu" && target.harness === "pi" && !!historicalEntry;

  // A different target/branch, or the agent finishing, ends every abort affordance: Esc or a
  // stale confirmation must never stop an unrelated run.
  const scope = `${JSON.stringify(target ?? null)}|${historical}`;
  const [seenScope, setSeenScope] = useState(scope);
  if (seenScope !== scope) {
    setSeenScope(scope);
    setLastSent(null);
    setConfirmAbort(false);
  }
  const working = !!agentState && WORKING.test(agentState);
  const sendLocked = historical ? !canContinue || working : !target;
  const [wasWorking, setWasWorking] = useState(working);
  if (wasWorking !== working) {
    setWasWorking(working);
    if (!working) {
      setLastSent(null);
      setConfirmAbort(false);
    }
  }
  const drafts = comments.filter((c) => c.state === "draft");

  const run = async (path: string, body: unknown, after?: (r: ActionResult) => void) => {
    setBusy(true);
    const r = await post(path, body);
    setBusy(false);
    const d = describeResult(r);
    const clients = (r.data as { clients?: string[] } | undefined)?.clients;
    setStatus({ ...d, ...(clients?.length && !r.ok ? { clients } : {}) });
    if (r.ok) after?.(r);
    return r;
  };

  const hasMessage = !!text.trim() || paste.images.length > 0;
  /** `mu agent navigate` to the viewed branch with the box's message, sent on that branch. */
  const continueHere = async () => {
    const msg = withImageRefs(text, paste.images);
    if (!msg.trim()) return;
    await run("navigate", { target, entryId: historicalEntry, text: msg }, () => {
      setText("");
      paste.clear();
      onContinued?.();
    });
  };
  const send = () => {
    if (historical) return continueHere();
    const sent: SentPrompt = { text, images: paste.images };
    return run("send", { target, text: withImageRefs(text, paste.images) }, () => {
      setText("");
      paste.clear();
      setLastSent(sent);
    });
  };
  /** Abort the run started by the last send and put that prompt back in the box for editing. */
  const abortAndEdit = async () => {
    setConfirmAbort(false);
    if (locked || busy || !mode.abort) return;
    const sent = lastSent;
    await run("abort", { target }, () => {
      if (sent !== null) {
        setText((cur) => (cur.trim() ? `${sent.text}\n\n${cur}` : sent.text));
        paste.restore(sent.images);
      }
      setLastSent(null);
    });
  };
  const answer = () =>
    run("answer", { target, keys: keys.split(/\s+/).filter(Boolean) }, () => setKeys(""));
  // Every abort puts the last sent prompt back in the box (if any), so abort -> edit -> resend is one flow.
  const abort = abortAndEdit;
  const jump = (client?: string) => run("jump", { jumpTarget, ...(client ? { client } : {}) });
  // Through the outbox state machine (draft -> sending -> sent), never a bare POST: the same
  // ids can then never be delivered twice from here and the Review Outbox.
  const sendReview = async () => {
    if (!target || drafts.length === 0) return;
    // Never a partial send reported as "Done": every tray draft must be durably stored first.
    const missing = drafts.length - storedOutboxIds(drafts.map((c) => c.id)).size;
    if (missing > 0) {
      setStatus({
        tone: "error",
        text: `${missing} comment${missing === 1 ? " is" : "s are"} not saved (browser storage unavailable): nothing sent`,
      });
      return;
    }
    setBusy(true);
    const r = await sendStoredToAgent(
      drafts.map((c) => c.id),
      target,
      { post },
    );
    setBusy(false);
    setStatus(
      describeResult(
        r ?? { ok: false, code: "failed", message: "nothing sendable (already in flight?)" },
      ),
    );
  };

  // Auto-dismiss non-error status toasts after 3.5s (errors & client-pickers stay until dismissed).
  useEffect(() => {
    if (!status || status.tone === "error" || status.clients?.length) return;
    const t = setTimeout(() => setStatus(null), 3500);
    return () => clearTimeout(t);
  }, [status]);

  const btn = "rounded px-3 py-1 text-sm disabled:opacity-40";
  return (
    <div data-composer className="relative border-t border-zinc-700 bg-zinc-900 p-2">
      <div className="mx-auto w-full max-w-[46rem]">
        {historical && (
          <div
            role="alert"
            data-banner="historical"
            className="mb-2 rounded border border-yellow-500/40 bg-yellow-500/10 px-2 py-1 text-xs text-yellow-300"
          >
            {HISTORICAL_BANNER}
            {historicalBefore && (
              <span data-historical-before className="mt-1 block text-amber-200">
                This branch ends on a{" "}
                {historicalBefore.role === "user" ? "user prompt" : "system message"} (
                {historicalBefore.id}): pi's /tree lands before it, so continuing or forking here
                goes on without that entry.
              </span>
            )}
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              {canContinue && (
                <button
                  type="button"
                  data-action="continue-here"
                  disabled={busy || working || !hasMessage}
                  onClick={() => void continueHere()}
                  title={
                    working
                      ? "The agent is busy: pi's /tree refuses while it runs"
                      : !hasMessage
                        ? "Type the message to send on this branch first (a bare move would not show here)"
                        : "mu agent navigate: move the agent onto this branch (pi /tree, no summary) and send your message there"
                  }
                  className="rounded border border-yellow-500/60 px-2 py-0.5 text-yellow-100 hover:bg-yellow-500/15 disabled:opacity-40"
                >
                  Continue here & send
                </button>
              )}
              {onForkHere && (
                <button
                  type="button"
                  data-action="fork-here"
                  onClick={onForkHere}
                  title="Fork new arms from this branch's leaf (f)"
                  className="rounded border border-yellow-500/60 px-2 py-0.5 text-yellow-100 hover:bg-yellow-500/15"
                >
                  ⑂ Fork from here
                </button>
              )}
            </span>
          </div>
        )}
        {!target && !historical && (
          <div
            data-banner="no-target"
            className="mb-2 rounded border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200"
          >
            No steerable agent is bound to this thread
            {jumpTarget ? "; jump is still available." : "."}
          </div>
        )}

        {(comments.length > 0 || trayOpen) && (
          <div data-review-tray className="mb-2 rounded border border-zinc-700 p-2 text-xs">
            <button
              type="button"
              aria-expanded={trayOpen}
              onClick={() => setTrayOpen((o) => !o)}
              className="font-medium text-zinc-200"
            >
              Review ({drafts.length})
            </button>
            {trayOpen && (
              <ul className="mt-1 space-y-1">
                {comments.map((c) => {
                  const detached =
                    !!turnOrder && "turnId" in c.anchor && !turnOrder.includes(c.anchor.turnId);
                  return (
                    <li
                      key={c.id}
                      data-comment={c.state}
                      className={`flex gap-2 ${c.state === "sent" ? "opacity-50" : ""}`}
                    >
                      <span className="text-zinc-500">{c.kind ?? "note"}</span>
                      <span className="text-zinc-400">{anchorLabel(c.anchor)}</span>
                      {detached && <span className="text-yellow-400">detached</span>}
                      <span className="min-w-0 flex-1 truncate text-zinc-200">{c.body}</span>
                      {c.state === "sent" ? (
                        <span className="text-zinc-500">sent</span>
                      ) : (
                        <button
                          type="button"
                          aria-label="Remove comment"
                          onClick={() => onRemoveComment?.(c.id)}
                          className="text-zinc-500 hover:text-red-400"
                        >
                          ×
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <button
              type="button"
              data-action="send-review"
              disabled={locked || busy || drafts.length === 0}
              onClick={sendReview}
              className={`mt-2 ${btn} bg-blue-600 text-white`}
            >
              Send review ({drafts.length})
            </button>
          </div>
        )}

        <PastedImagePills images={paste.images} onRemove={paste.remove} notice={paste.notice} />
        <div className="rounded-lg border border-zinc-700 bg-zinc-950 focus-within:border-sky-500/60">
          {mode.answer ? (
            <input
              aria-label="Keys to answer"
              placeholder="keys, space separated (e.g. y, Enter)"
              value={keys}
              disabled={locked}
              onChange={(e) => setKeys(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.blur();
              }}
              className="w-full bg-transparent px-3 py-2 text-sm text-zinc-200 outline-none disabled:opacity-50"
            />
          ) : (
            <textarea
              aria-label="Message"
              placeholder="Message the agent… (⌘↵ to send)"
              rows={2}
              value={text}
              disabled={sendLocked || !mode.send}
              // Read-only while a request is pending so success only clears what was submitted.
              readOnly={busy}
              onChange={(e) => setText(e.target.value)}
              onPaste={busy ? (e) => e.preventDefault() : paste.onPaste}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  (e.metaKey || e.ctrlKey) &&
                  (text.trim() || paste.images.length > 0) &&
                  !busy
                ) {
                  e.preventDefault();
                  void send();
                } else if (e.key === "Escape" && lastSent !== null && mode.abort && !busy) {
                  e.preventDefault();
                  e.stopPropagation();
                  void abortAndEdit();
                } else if (e.key === "Escape") {
                  // Never trap focus: Esc leaves the box, the next Esc peels the view.
                  e.currentTarget.blur();
                }
              }}
              className="w-full resize-none bg-transparent px-3 pt-2 pb-1 text-sm text-zinc-200 outline-none disabled:opacity-50"
            />
          )}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 px-2 py-1.5">
            {diffPill && diffPill.files > 0 && (
              <button
                type="button"
                data-action="worktree-diff"
                onClick={onOpenDiff}
                title={`+${diffPill.additions} −${diffPill.deletions} (d)`}
                className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                ± {diffPill.files} file{diffPill.files === 1 ? "" : "s"}
              </button>
            )}
            <ModelSelector
              target={target}
              telemetry={telemetry}
              models={models}
              post={post}
              disabled={locked || historical || busy}
            />
            {activity}
            <span className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                data-action="jump"
                disabled={busy || !mode.jump}
                onClick={() => jump()}
                className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
              >
                Jump
              </button>
              {lastSent !== null && mode.abort && !locked && (
                <button
                  type="button"
                  data-action="abort-edit"
                  disabled={busy}
                  onClick={abortAndEdit}
                  title="Abort the run you just started and put your prompt back to edit (Esc in the box)"
                  className="rounded bg-red-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-red-600 disabled:opacity-40"
                >
                  ⏹ Abort &amp; edit
                </button>
              )}
              {confirmAbort ? (
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    data-action="abort-confirm"
                    onClick={abort}
                    className="rounded bg-red-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-red-600"
                  >
                    Confirm abort
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAbort(false)}
                    className="rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:text-zinc-200"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  data-action="abort"
                  disabled={locked || busy || !mode.abort}
                  onClick={() => setConfirmAbort(true)}
                  className="rounded border border-red-500/50 px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/15 disabled:opacity-40"
                >
                  Abort
                </button>
              )}
              {mode.answer ? (
                <button
                  type="button"
                  data-action="answer"
                  disabled={locked || busy || !keys.trim()}
                  onClick={answer}
                  className="rounded bg-orange-600 px-3 py-0.5 text-xs font-medium text-white hover:bg-orange-500 disabled:opacity-40"
                >
                  Answer
                </button>
              ) : (
                <button
                  type="button"
                  data-action="send"
                  disabled={
                    sendLocked || busy || !mode.send || (!text.trim() && paste.images.length === 0)
                  }
                  onClick={send}
                  title={historical ? "Continue on this branch: navigate, then send" : undefined}
                  className="rounded bg-blue-600 px-3 py-0.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                >
                  {historical ? "Continue & send ↵" : "Send ↵"}
                </button>
              )}
            </span>
          </div>
        </div>

        {status && (
          <div
            role="status"
            data-status={status.tone}
            className={`pointer-events-auto absolute right-3 -top-9 z-20 flex max-w-[90vw] items-center gap-2 rounded-md border px-2.5 py-1 text-xs shadow-lg ${TONE[status.tone]}`}
          >
            <span className="truncate">{status.text}</span>
            {status.clients?.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => jump(c)}
                className="shrink-0 rounded border border-zinc-600 px-1.5 py-0.5 text-zinc-200 hover:bg-zinc-800"
              >
                {c}
              </button>
            ))}
            <button
              type="button"
              aria-label="Dismiss status"
              onClick={() => setStatus(null)}
              className="shrink-0 text-zinc-500 hover:text-zinc-200"
            >
              ×
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
