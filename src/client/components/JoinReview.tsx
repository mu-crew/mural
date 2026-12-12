// Join Review (spec §5): a keyboard-first, paged roster that resolves a candidate set into
// one recorded decision. Every candidate is decided explicitly (y keep / n drop / d defer);
// `a` stays disabled until kept ∪ dropped ∪ deferred = candidates, so an unread, hidden or
// untouched item is never an implicit drop (refutation r10). At most two full previews.
// Slice 4: the decision is sent structured, naming every head the review shows as its parents
// (one head: a successor; several: an explicit reconciliation). `a` also waits for a
// rationale, and never records while the set's decision history is unavailable. A typed
// decision (a mu record) is drawn solid; a legacy JOIN note dashed.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Verdict } from "../../shared/conventions";
import { latestAnswerNode } from "../../shared/relay";
import type {
  ActionResult,
  ConversationTree,
  DecisionSubmission,
  GoalDecision,
  GoalSet,
  SetSlot,
  TaskDetail,
} from "../../shared/types";
import { describeResult, postAction } from "../lib/api";
import { BUCKET_LABEL, pageRows, rosterBucket } from "../lib/goal-layout";
import { modalOpen } from "../lib/keys";
import { blurStaleButton, isInteractiveTarget, navIndex } from "../lib/nav";
import { decisionBorder, decisionLabel, decisionStateOf } from "../lib/set-cards";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";
import { AttestDialog, type GoalLanding, type UnitLanding } from "./LandingPanel";
import { PromoteArmDialog, relayResultText } from "./ReviewGestures";

export const JOIN_PAGE = 10;
export const MAX_PREVIEWS = 2;
const RECORDED_LABEL = "recorded by mural (note, unvalidated)";
const TYPED_LABEL = "recorded in mu (typed decision)";

/** What a new decision names as its parents: every head shown (a set read before slice 4:
 *  the legacy decision it supersedes, if any). */
export const parentsOf = (set: GoalSet): string[] =>
  set.decisionHeads ?? (set.decision ? [set.decision.id] : []);

const KEY_VERDICT: Record<string, Verdict> = { y: "keep", n: "drop", d: "defer" };
const TONE: Record<Verdict, string> = {
  keep: "border-emerald-500/60 text-emerald-300",
  drop: "border-red-500/60 text-red-300",
  defer: "border-amber-500/60 text-amber-300",
};

/** Wave slot aggregate states: a whole wave has no single verdict (spec §4 `wave:`). */
const WAVE_STATE: Record<string, string> = {
  done: "available",
  incomplete: "incomplete",
  running: "running",
};

/** Roster state label: delegate results use the roster buckets, `●` for answered. */
export function slotState(s: SetSlot): string {
  if (!s.observed) return "launch requested";
  if (s.ref.startsWith("wave:")) return WAVE_STATE[s.state ?? ""] ?? "unknown";
  if (s.via === "delegate")
    return BUCKET_LABEL[
      rosterBucket({
        callId: s.callId ?? "",
        taskKey: s.taskKey ?? "",
        state: s.state ?? "",
        ...(s.verdict ? { verdict: s.verdict } : {}),
      })
    ].toLowerCase();
  // A fork arm: answered once its own answer exists (spec §2.5), else just forked.
  if (s.via === "parentSession" && s.answer) return BUCKET_LABEL.answered.toLowerCase();
  return s.state ?? "observed";
}

/** Delegate call states that ended without a result (mu's settled states other than done). */
const ENDED_WITHOUT_RESULT = new Set(["failed", "cancelled", "refused", "pruned"]);

/** Settled without a result: a `wave:` slot not every call of which is done, or a `delegate:`
 *  call that failed, was cancelled, refused or pruned. Finished, never pending. */
export function slotIncomplete(s: SetSlot): boolean {
  if (!s.observed || s.via !== "delegate") return false;
  if (s.ref.startsWith("wave:")) return s.state === "incomplete";
  return ENDED_WITHOUT_RESULT.has(s.state ?? "");
}

const textOf = (s: SetSlot) => `${s.ref} ${s.label ?? ""} ${slotState(s)}`.toLowerCase();

/** Latest answer text at or above `from`, else on the active branch (see latestAnswerNode). */
export const latestAnswer = (
  t: Pick<ConversationTree, "activeLeafId" | "nodes">,
  from?: string,
): string | null => latestAnswerNode(t, from)?.text ?? null;

/** A task's frozen result: its latest report, else its close note (spec §5 preview). */
function useTaskResult(taskKey: string | undefined, refreshKey?: string) {
  const [ws, id] = (taskKey ?? "").split("/");
  const task = useJson<TaskDetail>(
    taskKey && ws && id ? `/api/tasks/${encodeURIComponent(ws)}/${encodeURIComponent(id)}` : null,
    refreshKey,
  );
  const notes = task.state === "ok" ? [...(task.data.notes ?? [])].reverse() : [];
  const report = notes.find((n) => n.kind === "report");
  const close = report ? undefined : notes.find((n) => n.kind === "close");
  const shown = report
    ? { text: report.text, from: "report", frozen: true }
    : close
      ? { text: close.text, from: "close note (no report)", frozen: true }
      : null;
  return { shown, loading: task.state === "loading" && !!taskKey };
}

function Preview({
  slot,
  onUnpin,
  onShown,
}: {
  slot: SetSlot;
  onUnpin: () => void;
  onShown: (key: string, text: string) => void;
}) {
  // A `wave:` slot (another launcher's LAUNCH note) is decided as one: no single source.
  const members = slot.members ?? [];
  // The slot's evidence: a pinned preview re-reads its source when it moves (a call finishes,
  // its report lands, an arm answers), not only when it is re-pinned.
  const evidence = JSON.stringify([
    slot.observed,
    slot.state,
    slot.verdict,
    slot.reportLength,
    slot.answer?.entryId,
    slot.answer?.length,
  ]);
  const task = useTaskResult(slot.taskKey, evidence);
  // A taskless fork arm: its answer lives in the session transcript.
  const session = useJson<ConversationTree>(
    !slot.taskKey && !members.length && slot.sessionKey && slot.observed
      ? `/api/sessions/${encodeURIComponent(slot.sessionKey)}`
      : null,
    evidence,
  );
  // `thread:<key>@<entry>` is immutable: preview (and hash) that entry, never the moving leaf.
  const entry = /^thread:[^@]+@(.+)$/.exec(slot.ref)?.[1];
  const answer = session.state === "ok" ? latestAnswer(session.data, entry) : null;
  const shown =
    task.shown ??
    (answer !== null
      ? entry
        ? { text: answer, from: `answer at entry ${entry}`, frozen: true }
        : {
            text: answer,
            from: "latest answer on the active branch (moving: the ref names no entry, not hashed)",
            frozen: false,
          }
      : null);
  // Only an excerpt of an immutable source is evidence: a moving leaf is shown, never hashed.
  const shownText = shown?.frozen ? shown.text : undefined;
  useEffect(() => {
    if (shownText !== undefined) onShown(slot.ref, shownText);
  }, [shownText, onShown, slot.ref]);
  const sessionLoading = session.state === "loading" && !slot.taskKey && !!slot.sessionKey;
  return (
    <article
      data-join-preview={slot.ref}
      className="flex min-h-0 min-w-0 flex-1 flex-col rounded border border-zinc-700 p-2 text-xs"
    >
      <header className="flex items-center gap-2">
        <span className="font-mono text-zinc-200">{slot.ref}</span>
        <span className="text-zinc-400">{slotState(slot)}</span>
        {shown && <span className="text-zinc-500">· {shown.from}</span>}
        <button
          type="button"
          onClick={onUnpin}
          className="ml-auto text-zinc-500 hover:text-zinc-200"
        >
          unpin
        </button>
      </header>
      {members.length > 0 ? (
        <div data-preview-members className="mt-1 max-h-72 overflow-auto text-zinc-400">
          <p>
            wave slot: its {members.length} calls are one candidate (no single report to show or
            hash); open a call's task to read it
          </p>
          <ul>
            {members.map((m) => (
              <li key={m.callId} className="font-mono">
                {m.callId} · {m.taskKey}
              </li>
            ))}
          </ul>
        </div>
      ) : shown ? (
        <pre
          data-preview-body
          className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap text-zinc-300"
        >
          {shown.text}
        </pre>
      ) : (
        <p data-preview-missing className="mt-1 text-zinc-500">
          {!slot.observed
            ? "launch requested, not observed: no source yet"
            : task.loading || sessionLoading
              ? "loading…"
              : slot.taskKey
                ? "source missing: no report or close note readable"
                : slot.sessionKey
                  ? entry
                    ? `source missing: no assistant answer at entry ${entry}`
                    : "source missing: no assistant answer on the active branch"
                  : `${slot.via ?? "slot"}: no source to show`}
        </p>
      )}
    </article>
  );
}

/** Verdict / "no verdict" and report length of one delegate result. */
function ResultFacts({
  verdict,
  state,
  reportLength,
  shownState,
  callId,
}: {
  verdict?: string | undefined;
  state?: string | undefined;
  reportLength?: number | undefined;
  shownState: string;
  callId?: string | undefined;
}) {
  return (
    <>
      {verdict && !shownState.includes(verdict.toLowerCase()) && (
        <span data-verdict-label>{verdict}</span>
      )}
      {!verdict && state === "done" && (
        <span data-verdict-label="none" title="the result has no VERDICT line">
          no verdict
        </span>
      )}
      {reportLength !== undefined ? (
        <span data-report-length className="text-zinc-500">
          {reportLength} chars
        </span>
      ) : state === "done" && callId ? (
        <span data-report-length className="text-zinc-500">
          report missing
        </span>
      ) : null}
    </>
  );
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function JoinReview({
  workstream,
  goal,
  set,
  onClose,
  onRecorded,
  onNextSet,
  keysEnabled = true,
  post = postAction,
  landing,
}: {
  workstream: string;
  goal: string;
  set: GoalSet;
  /** The Goal's landing read: `L` attests the focused row's code unit (spec §3, Slice 1b). */
  landing?: GoalLanding;
  onClose: () => void;
  onRecorded?: () => void;
  /** `v`: switch to the next candidate set on the Goal (decided or not). */
  onNextSet?: () => void;
  keysEnabled?: boolean;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
}) {
  const [cursor, setCursor] = useState(0);
  const [filter, setFilter] = useState("");
  const [decisions, setDecisions] = useState<ReadonlyMap<string, Verdict>>(new Map());
  const [pins, setPins] = useState<string[]>([]);
  const [rationale, setRationale] = useState("");
  const [result, setResult] = useState<{
    ok: boolean;
    text: string;
    kind: GoalDecision["kind"];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  // Dialogs opened over the review (Esc layers above it): `p` promote, `L` attest.
  const [promoting, setPromoting] = useState<SetSlot | null>(null);
  const [attesting, setAttesting] = useState<UnitLanding | null>(null);
  const [relayed, setRelayed] = useState<{ ok: boolean; text: string } | null>(null);
  const root = useRef<HTMLElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const rationaleInput = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? set.slots.filter((s) => textOf(s).includes(q)) : set.slots;
  }, [set.slots, filter]);
  const at = shown.length ? Math.min(cursor, shown.length - 1) : -1;
  const pages = Math.max(1, Math.ceil(shown.length / JOIN_PAGE));
  const page = at < 0 ? 0 : Math.floor(at / JOIN_PAGE);
  const pageSlots = pageRows(shown, page, JOIN_PAGE);
  const undecided = set.slots.filter((s) => !decisions.has(s.ref));
  const complete = undecided.length === 0;
  const state = decisionStateOf(set);
  const rationaleOk = rationale.trim() !== "";
  // Why `a` is off (null: it may record).
  const blocked =
    state === "unavailable"
      ? `decision history unavailable${set.decisionProblem ? `: ${set.decisionProblem}` : ""}`
      : !complete
        ? `${undecided.length} candidates still undecided`
        : !rationaleOk
          ? "a rationale is required (r)"
          : busy
            ? "recording…"
            : null;
  const prior = new Map(set.decision?.entries.map((e) => [e.ref, e.verdict]));
  // Excerpts actually shown in a preview, by ref: hashed into the JOIN's evidence lines.
  const excerpts = useRef(new Map<string, string>());
  const onShown = useCallback((k: string, text: string) => excerpts.current.set(k, text), []);

  // An Esc layer only while it has the keys: a peek opened over it (keysEnabled false) is
  // above it in the Esc order, and the review's keys are off until the peek closes.
  // Esc in any text field (the review's or one outside it, e.g. the roster filter) leaves
  // that field; only Esc outside a field closes the review.
  const isTop = useEscapeCapture(keysEnabled, () => {
    const a = document.activeElement;
    if (
      a instanceof HTMLElement &&
      (["INPUT", "TEXTAREA", "SELECT"].includes(a.tagName) || a.isContentEditable)
    )
      a.blur();
    else onClose();
  });

  const decide = (v: Verdict) => {
    const s = shown[at];
    if (!s) return;
    const n = new Map(decisions);
    if (n.get(s.ref) === v) n.delete(s.ref);
    else n.set(s.ref, v);
    setDecisions(n);
    setResult(null);
  };
  const pin = () => {
    const s = shown[at];
    if (!s) return;
    setPins((p) =>
      p.includes(s.ref) ? p.filter((x) => x !== s.ref) : [...p, s.ref].slice(-MAX_PREVIEWS),
    );
  };
  const record = async () => {
    if (blocked) return;
    setBusy(true);
    const evidence = [];
    for (const s of set.slots) {
      const t = excerpts.current.get(s.ref);
      if (t !== undefined) evidence.push({ ref: s.ref, sha256: await sha256(t) });
    }
    const submission: DecisionSubmission = {
      setId: set.id,
      parents: parentsOf(set),
      // Per-entry reasons are not collected yet (empty is valid): never copy the overall
      // rationale onto each.
      dispositions: set.slots.map((s) => ({
        verdict: decisions.get(s.ref) as Verdict,
        ref: s.ref,
        reason: "",
      })),
      evidence,
      rationale,
    };
    const r = await post("join", { workstream, task: goal, ...submission });
    setBusy(false);
    const d = describeResult(r);
    const label = set.decisionSource === "typed" ? TYPED_LABEL : RECORDED_LABEL;
    setResult({
      ok: r.ok,
      text: r.ok ? `${label}${r.message ? ` · ${r.message}` : ""}` : d.text,
      kind: set.decisionSource === "typed" ? "typed" : "legacy",
    });
    if (r.ok) onRecorded?.();
  };

  // `p`: an observed arm only; a launch never observed has nothing to promote.
  const promote = () => {
    const s = shown[at];
    if (s?.observed) setPromoting(s);
  };
  // `L`: the focused row's code unit (its task), when the landing read lists it.
  const attest = () => {
    const s = shown[at];
    const k = s?.taskKey ?? (s?.ref.startsWith("task:") ? s.ref.slice(5) : undefined);
    const u = k ? landing?.data?.units.find((x) => x.key === k) : undefined;
    if (u) setAttesting(u);
  };
  // `R`: the rows marked keep, else the focused row, to the set's asking thread.
  // One relay in flight at a time: a double tap must not deliver the digest twice.
  const relaying = useRef(false);
  const relay = async () => {
    if (relaying.current) return;
    const kept = set.slots.filter((s) => decisions.get(s.ref) === "keep").map((s) => s.ref);
    const refs = kept.length ? kept : shown[at] ? [(shown[at] as SetSlot).ref] : [];
    if (!refs.length) return;
    relaying.current = true;
    setRelayed({ ok: true, text: `relaying ${refs.length} result(s)…` });
    try {
      const r = await post("relay", { workstream, goal, set: set.id, refs });
      setRelayed({ ok: r.ok, text: relayResultText(r) });
    } finally {
      relaying.current = false;
    }
  };

  const act = useRef({ decide, pin, record, onNextSet, promote, attest, relay });
  act.current = { decide, pin, record, onNextSet, promote, attest, relay };
  const nav = useRef({ at, shown: shown.length, pages, keysEnabled });
  nav.current = { at, shown: shown.length, pages, keysEnabled };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Stand down under anything opened on top (modal, palette, help, another Esc layer).
      if (!nav.current.keysEnabled || modalOpen() || !isTop()) return;
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      const n = navIndex(e.key, Math.max(nav.current.at, 0), nav.current.shown);
      if (n !== null || e.key === "[" || e.key === "]") blurStaleButton();
      if (n !== null) setCursor(n);
      else if (e.key in KEY_VERDICT) act.current.decide(KEY_VERDICT[e.key] as Verdict);
      else if (e.key === "Enter" && !isInteractiveTarget(e.target)) act.current.pin();
      else if (e.key === "p") act.current.promote();
      else if (e.key === "R") {
        // A held key auto-repeats: never a second relay.
        if (!e.repeat) void act.current.relay();
      } else if (e.key === "L") act.current.attest();
      else if (e.key === "]" || e.key === "[") {
        const d = e.key === "]" ? JOIN_PAGE : -JOIN_PAGE;
        setCursor(Math.max(0, Math.min(nav.current.shown - 1, Math.max(nav.current.at, 0) + d)));
      } else if (e.key === "/") filterInput.current?.focus();
      else if (e.key === "r") rationaleInput.current?.focus();
      else if (e.key === "a") void act.current.record();
      else if (e.key === "v" && act.current.onNextSet) act.current.onNextSet();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isTop]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the cursor moves
  useEffect(() => {
    root.current
      ?.querySelector<HTMLElement>('[aria-current="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [at]);

  const pinned = pins
    .map((r) => set.slots.find((s) => s.ref === r))
    .filter((s): s is SetSlot => !!s);

  return (
    <section
      ref={root}
      data-join-review={set.id}
      aria-label={`Join review ${set.id}`}
      className="flex flex-col gap-2 border-b border-zinc-700 bg-zinc-950 p-3 text-xs text-zinc-300"
    >
      <header className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-zinc-100">
          Join review · {set.kind} set {set.id}
        </span>
        <span data-join-progress className="text-zinc-400">
          {set.slots.length - undecided.length}/{set.slots.length} decided
          {filter && undecided.length > 0 ? ` · ${undecided.length} undecided overall` : ""}
        </span>
        {set.decision && (
          <span
            data-join-prior={set.decision.kind}
            data-decision-id={set.decision.id}
            title={set.decision.receipt}
            className={`rounded border ${decisionBorder(set.decision)} border-zinc-600 px-1 text-zinc-400`}
          >
            earlier decision ·{" "}
            {set.decision.kind === "typed"
              ? `mu decision ${decisionLabel(set.decision)}`
              : RECORDED_LABEL}
          </span>
        )}
        {(set.lateLegacy ?? []).map((l) => (
          <span
            key={l.seq}
            data-join-late-legacy={l.seq}
            title="a JOIN [v1] note newer than the typed decision, never imported: history, not the decision"
            className="rounded border border-dashed border-amber-600/60 px-1 text-amber-300"
          >
            late JOIN note #{l.seq}
          </span>
        ))}
        <input
          ref={filterInput}
          type="search"
          aria-label="Filter candidates"
          placeholder="/ filter"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setCursor(0);
          }}
          className="w-32 rounded border border-zinc-700 bg-zinc-950 px-1"
        />
        <button
          type="button"
          onClick={onClose}
          className="ml-auto text-zinc-500 hover:text-zinc-200"
        >
          Esc close
        </button>
      </header>
      {state === "conflict" && (
        <div
          data-join-conflict
          role="alert"
          className="rounded border border-red-500/60 px-2 py-1 text-red-300"
        >
          Decision conflict on this set: {set.decisionHeads?.length ?? 0} head(s)
          {set.decisionProblem ? ` (${set.decisionProblem})` : ""}. Recording reconciles them: the
          new decision names every head as its parent.
          <ul className="mt-1 font-mono text-[11px]">
            {(set.decisionConflict ?? []).map((d) => (
              <li
                key={d.id}
                data-join-conflict-head={d.id}
                className={`rounded border ${decisionBorder(d)} border-red-500/40 px-1`}
              >
                {decisionLabel(d)} · {d.entries.map((e) => `${e.verdict} ${e.ref}`).join(", ")} ·{" "}
                {d.rationale}
              </li>
            ))}
          </ul>
        </div>
      )}
      {state === "unavailable" && (
        <p data-join-unavailable role="alert" className="text-red-400">
          This set's decision history could not be read
          {set.decisionProblem ? ` (${set.decisionProblem})` : ""}: nothing can be recorded.
        </p>
      )}
      <ul data-join-roster aria-label="Candidates" className="flex flex-col">
        {pageSlots.map((s) => {
          const v = decisions.get(s.ref);
          const cur = shown[at]?.ref === s.ref;
          return (
            <li
              key={s.ref}
              data-join-row={s.ref}
              data-decision={v}
              data-pinned={pins.includes(s.ref) ? "true" : undefined}
              aria-current={cur ? "true" : undefined}
              className={`flex items-center gap-2 border px-2 py-0.5 ${
                cur ? "border-sky-500/70 bg-sky-500/10" : "border-transparent"
              } ${s.observed ? "" : "border-dashed text-zinc-500"}`}
            >
              <span className="w-24 shrink-0 font-mono text-zinc-200">
                {v ? (
                  <span data-verdict={v} className={`mr-1 rounded border px-1 ${TONE[v]}`}>
                    {v}
                  </span>
                ) : null}
              </span>
              <span className="font-mono">{s.ref}</span>
              <span className="min-w-0 flex-1 truncate">{s.label ?? ""}</span>
              <span
                data-state
                className={`rounded border px-1 ${s.observed ? "border-zinc-600" : "border-dashed border-zinc-600"}`}
              >
                {slotState(s)}
              </span>
              {s.answer && (
                <span data-report-length className="text-zinc-500">
                  {s.answer.length} chars
                </span>
              )}
              {!s.members && (
                <ResultFacts
                  verdict={s.verdict}
                  state={s.via === "delegate" ? s.state : undefined}
                  reportLength={s.reportLength}
                  shownState={slotState(s)}
                  callId={s.callId}
                />
              )}
              <span data-receipts className="text-zinc-500">
                {s.observed ? `seen via ${s.via}` : "not observed"}
                {s.returned ? " · ⇠ returned" : ""}
                {prior.get(s.ref) ? ` · earlier: ${prior.get(s.ref)}` : ""}
              </span>
            </li>
          );
        })}
        {shown.length === 0 && <li className="text-zinc-500">No candidates match.</li>}
      </ul>
      <nav className="flex items-center gap-2 text-zinc-400" aria-label="Roster pages">
        <button
          type="button"
          disabled={page === 0}
          onClick={() => setCursor((page - 1) * JOIN_PAGE)}
          className="rounded border border-zinc-700 px-1 disabled:opacity-40"
        >
          Prev
        </button>
        <span data-join-page>
          {page + 1}/{pages}
        </span>
        <button
          type="button"
          disabled={page >= pages - 1}
          onClick={() => setCursor((page + 1) * JOIN_PAGE)}
          className="rounded border border-zinc-700 px-1 disabled:opacity-40"
        >
          Next
        </button>
        <span className="text-zinc-600">
          j/k move · y keep · n drop · d defer · Enter pin ({pins.length}/{MAX_PREVIEWS}) · [ ] page
          · a record · p promote · R relay{landing ? " · L attest" : ""}
          {onNextSet ? " · v next set" : ""}
        </span>
      </nav>
      {pinned.length > 0 && (
        <div data-join-previews className="flex gap-2">
          {pinned.map((s) => (
            <Preview
              key={s.ref}
              slot={s}
              onUnpin={() => setPins((p) => p.filter((x) => x !== s.ref))}
              onShown={onShown}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={rationaleInput}
          aria-label="Rationale"
          placeholder="r rationale"
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          className="min-w-64 flex-1 rounded border border-zinc-700 bg-zinc-950 px-1 py-0.5"
        />
        <button
          type="button"
          data-join-record
          disabled={blocked !== null}
          onClick={() => void record()}
          title={blocked ?? "Record decision (a)"}
          className="rounded border border-sky-500/60 px-2 py-0.5 text-sky-300 disabled:opacity-40"
        >
          a · Record decision
        </button>
        <span className="text-zinc-500">
          dirty check: the candidates' worktrees, by mural at record time
        </span>
      </div>
      {relayed && (
        <p
          data-relay-result
          role={relayed.ok ? "status" : "alert"}
          className={relayed.ok ? "text-zinc-300" : "text-red-400"}
        >
          {relayed.text}
        </p>
      )}
      {promoting && (
        <PromoteArmDialog
          workstream={workstream}
          goal={goal}
          origin={promoting.ref}
          title={promoting.label}
          post={post}
          onClose={(changed) => {
            setPromoting(null);
            if (changed) onRecorded?.();
          }}
        />
      )}
      {attesting && landing && (
        <AttestDialog
          workstream={workstream}
          unit={attesting}
          explicit={
            landing.data?.target
              ? { repo: landing.data.target.repo, target: landing.data.target.ref }
              : landing.explicit
          }
          post={post}
          onClose={(changed) => {
            setAttesting(null);
            if (changed) {
              landing.refresh();
              onRecorded?.();
            }
          }}
        />
      )}
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          data-join-result
          className={`${result.ok ? `rounded border ${decisionBorder(result)} border-zinc-600 px-1 text-zinc-300` : "text-red-400"}`}
        >
          {result.text}
        </p>
      )}
    </section>
  );
}
