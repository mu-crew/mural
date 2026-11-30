import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LAUNCH_WINDOW_MS } from "../../shared/conventions";
import type {
  ActionTarget,
  AgentRoleInfo,
  AgentSummary,
  GoalData,
  GoalSet,
  ReturnPort,
  SessionBinding,
  WorkNode,
} from "../../shared/types";
import { ArtifactPreview } from "../components/ArtifactPreview";
import { FocusBar, type GoalPick } from "../components/FocusBar";
import { ForkDialog } from "../components/ForkDialog";
import { GutterSvg } from "../components/GutterSvg";
import { JoinReview, slotIncomplete, slotState } from "../components/JoinReview";
import { LandingPanel, useGoalLanding } from "../components/LandingPanel";
import { FileLinksContext } from "../components/Markdown";
import { ProvenanceBands } from "../components/ProvenanceBands";
import { ResizablePanel } from "../components/ResizablePanel";
import { GoalSplitErrors, SplitLaunchModal } from "../components/SplitLaunchModal";
import { TopologyStrip } from "../components/TopologyStrip";
import {
  CheckChip,
  type CheckVerdict,
  ForkMark,
  GLYPH,
  harnessMark,
  ReturnPortMark,
  ROLE_STYLE,
  RoleBadge,
  roleOf,
  stateTone,
  TaskMark,
  WaveMark,
} from "../components/Vocab";
import { WRITE_LABEL, type WriteKind, WriteModal } from "../components/WriteModals";
import type { PreviewTarget } from "../lib/artifacts";
import { useComments } from "../lib/comments";
import {
  BUCKET_LABEL,
  buildOutline,
  buildStrip,
  isFailure,
  pageRows,
  type RosterBucket,
  type RosterRow,
  type RosterSort,
  rosterRows,
  waveSummary,
} from "../lib/goal-layout";
import { modalOpen } from "../lib/keys";
import { blurStaleButton, isInteractiveTarget, isTypingTarget, navIndex } from "../lib/nav";
import { bandsByTask, buildBands } from "../lib/provenance";
import { decisionBorder, decisionLabel, decisionStateOf, useForkPoll } from "../lib/set-cards";
import { escapeLayerOpen } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";
import { loadViewState, saveViewState } from "../lib/view-state";
import { ThreadView } from "./ThreadView";

export const ROW_H = 38;
const VIEW_H = 460;
const OVERSCAN = 6;
export const ROSTER_PAGE = 25;
const BUCKETS = Object.keys(BUCKET_LABEL) as RosterBucket[];

export interface Peek {
  sessionKey: string;
  turn?: string | undefined;
  /** An artifact opened from the peeked thread: shown in the peek slot, ← back to the thread. */
  preview?: PreviewTarget | undefined;
}

export interface GoalViewProps {
  workstream: string;
  id: string;
  selected?: string | undefined;
  /** Preloaded goal (otherwise fetched from `GET /api/goals/:ws/:id`). */
  data?: GoalData;
  agents?: AgentSummary[];
  keysEnabled?: boolean;
  onSelect?: (key: string) => void;
  /** Back to the Goal list page (unpins the Goal). */
  onAllGoals?: () => void;
  onOpenTask?: (taskKey: string) => void;
  onOpenSession?: (sessionKey: string, turn?: string) => void;
  /** Steering for the peek thread (target / jump / binding), so live agents stay steerable. */
  steerFor?: (sessionKey: string) => {
    binding?: SessionBinding;
    target?: ActionTarget;
    jumpTarget?: string;
    blocked: boolean;
  };
  /** Bumped when mu state moves in any workstream (latestSeq): the Goal re-fetches silently. */
  refreshKey?: string | number | undefined;
  /** Something on the Goal was written (JOIN, attest, close): re-fetch it now. */
  onChanged?: () => void;
  /** Open with this set's Join Review (`J` on a Next set card). */
  review?: string | undefined;
  /** The review opened from `review` was closed or left: the owner drops `review`, so a
   *  remount (Esc back from a task or thread) never reopens it. */
  onReviewLeft?: () => void;
}

/** A result exists (spec §2.5 available): a delegate is done, a task is closed, a fork arm
 *  has its own answer (after its fork point; inherited history is not one). */
function resultExists(x: NonNullable<GoalData["sets"]>[number]["slots"][number]): boolean {
  if (!x.observed) return false;
  if (x.via === "delegate") return x.state === "done";
  if (x.via === "task") return x.state === "closed";
  if (x.via === "parentSession") return !!x.answer;
  return false;
}

/**
 * The Close guard holds a LAUNCH set with unobserved slots for LAUNCH_WINDOW_MS after its note;
 * its expiry moves nothing in mu. Counts the windows that ended while mounted (a re-read key),
 * waking at the next one.
 */
function useLaunchWindowExpiry(sets: NonNullable<GoalData["sets"]>): number {
  const [n, setN] = useState(0);
  const ends = sets
    .filter((s) => s.slots.some((x) => !x.observed))
    .map((s) => Date.parse(s.launchedAt ?? "") + LAUNCH_WINDOW_MS)
    .filter(Number.isFinite)
    .join(",");
  useEffect(() => {
    void n; // re-armed after each expiry: the next window still ahead
    const now = Date.now();
    const next = ends
      .split(",")
      .map(Number)
      .filter((t) => t > now)
      .sort((a, b) => a - b)[0];
    if (next === undefined) return;
    // A little past the end: the server's guard compares its own clock against the same time.
    const t = setTimeout(() => setN((x) => x + 1), next - now + 500);
    return () => clearTimeout(t);
  }, [ends, n]);
  return n;
}

/** Everything the landing guard reads from the Goal: node state/owner (its exact incarnation),
 *  edges, waves, sets (and whether they could be read). */
export function goalRevision(d: GoalData): string {
  return JSON.stringify([
    d.nodes.map((n) => [
      n.key,
      n.status,
      n.substate,
      n.owner,
      n.ownerWorkstream,
      n.ownerIncarnation,
    ]),
    d.edges.map((e) => [e.from, e.to, e.kind]),
    d.wavesUnreadable ?? false,
    d.waves.map((w) => [
      w.id,
      w.tally,
      w.calls.map((c) => [c.callId, c.state, c.verdict, c.pruned]),
    ]),
    d.setsUnreadable ?? false,
    (d.sets ?? []).map((s) => [
      s.id,
      s.decision?.id,
      s.decisionState,
      s.decisionHeads,
      s.lateLegacy?.map((l) => l.seq),
      s.slots.map((x) => [x.ref, x.observed, x.state, x.unknown]),
    ]),
  ]);
}

/**
 * A set's decision state on the Goal: a typed decision solid (a mu record, by content id), a
 * legacy JOIN note dashed (by number), a conflict or an unreadable history in red, and any
 * late, never-imported JOIN note as dashed history beside it.
 */
function SetDecisionBadge({ set: s }: { set: GoalSet }) {
  const state = decisionStateOf(s);
  const late = s.lateLegacy ?? [];
  return (
    <>
      {state === "decided" && s.decision ? (
        <span
          data-set-decision={s.decision.kind}
          data-decision-id={s.decision.id}
          title={`${s.decision.receipt}${s.decision.legacyNote ? ` · imported from note put ${s.decision.legacyNote}` : ""}`}
          className={`rounded border ${decisionBorder(s.decision)} border-zinc-600 px-1 text-zinc-300`}
        >
          {s.decision.kind === "typed"
            ? `decided · mu decision ${decisionLabel(s.decision)}`
            : "decided · recorded by mural (note, unvalidated)"}
        </span>
      ) : state === "conflict" ? (
        <span
          data-set-decision-conflict
          title={s.decisionProblem ?? "several decision heads: a reconciling decision settles them"}
          className="rounded border border-red-500/60 px-1 text-red-300"
        >
          decision conflict · {s.decisionHeads?.length ?? 0} head(s) to reconcile
        </span>
      ) : state === "unavailable" ? (
        <span
          data-set-decision-unavailable
          title={s.decisionProblem}
          className="rounded border border-dashed border-red-500/60 px-1 text-red-300"
        >
          decision unavailable
        </span>
      ) : (
        <span className="text-zinc-500">undecided</span>
      )}
      {late.map((l) => (
        <span
          key={l.seq}
          data-late-legacy={l.seq}
          title="a JOIN [v1] note newer than the typed decision, never imported: history, not the decision"
          className="rounded border border-dashed border-amber-600/60 px-1 text-amber-300"
        >
          late JOIN note #{l.seq}
        </span>
      ))}
    </>
  );
}

/** Thread to peek at for a task: active binding first, then any binding, then a live owner. */
export function peekFor(node: WorkNode | undefined, data: GoalData): string | undefined {
  if (!node) return undefined;
  const b = node.sessionBindings.find((x) => x.active) ?? node.sessionBindings[0];
  return b?.sessionKey ?? data.liveOwners[node.key]?.sessionKey;
}

const CHECK_OF: Record<RosterBucket, CheckVerdict | null> = {
  refuted: "refuted",
  refused: "refused",
  failed: "refused",
  pending: "pending",
  unverified: null,
  answered: null,
  confirmed: "confirmed",
  pruned: null,
};

function ReceiptBadge({ r }: { r: ReturnPort["receipt"] }) {
  return (
    <span
      data-receipt
      title={`${r.source} · ${r.precision} · ${r.durability}`}
      className="rounded border border-zinc-700 px-1 text-[10px] text-zinc-400"
    >
      {r.precision} · {r.durability}
    </span>
  );
}

/** Artifact opened from a peeked thread: comments land in that thread's review outbox. */
function PeekArtifact({
  target,
  sessionKey,
  onClose,
  onBack,
}: {
  target: PreviewTarget;
  sessionKey: string;
  onClose: () => void;
  onBack: () => void;
}) {
  const { add } = useComments(sessionKey);
  return (
    <ArtifactPreview
      target={target}
      sessionKey={sessionKey}
      onClose={onClose}
      onBack={onBack}
      onAddComment={add}
    />
  );
}

const DEAD = new Set(["dead", "crashed", "exited", "gone"]);

/** Live sessions with goal-task ops mu recorded as `orchestrator` that own none of the tasks. */
export function orchestratorsOf(
  data: Pick<GoalData, "provenance">,
  agents: AgentSummary[],
  workerKeys: Set<string | undefined>,
): { agent: AgentSummary; ops: number; verbs: string[] }[] {
  const by = new Map<string, { ops: number; verbs: Set<string> }>();
  for (const p of data.provenance) {
    if (!p.sessionKey || workerKeys.has(p.sessionKey) || p.role !== "orchestrator") continue;
    const e = by.get(p.sessionKey) ?? { ops: 0, verbs: new Set<string>() };
    e.ops++;
    e.verbs.add(p.verb);
    by.set(p.sessionKey, e);
  }
  const out: { agent: AgentSummary; ops: number; verbs: string[] }[] = [];
  for (const [key, e] of by) {
    const agent = agents.find((a) => a.sessionKey === key || a.id === key);
    if (!agent || DEAD.has(agent.state.toLowerCase())) continue;
    out.push({ agent, ops: e.ops, verbs: [...e.verbs] });
  }
  return out.sort((a, b) => b.ops - a.ops);
}

export function GoalView(props: GoalViewProps) {
  const [localRev, setLocalRev] = useState(0);
  const [forkTick, setForkTick] = useState(0);
  const fetched = useJson<GoalData>(
    props.data
      ? null
      : `/api/goals/${encodeURIComponent(props.workstream)}/${encodeURIComponent(props.id)}`,
    `${props.refreshKey ?? ""}:${localRev}:${forkTick}`,
  );
  // A fork arm's answer moves no mu state: re-read the Goal (not its landing) while it has
  // fork sets.
  const forkPoll = useForkPoll(fetched.state === "ok" ? fetched.data : null);
  useEffect(() => setForkTick(forkPoll), [forkPoll]);
  const { onChanged } = props;
  const changed = useCallback(() => {
    setLocalRev((n) => n + 1);
    onChanged?.();
  }, [onChanged]);
  const data = props.data ?? (fetched.state === "ok" ? fetched.data : null);
  if (data)
    return (
      <GoalBody
        {...props}
        refreshKey={`${props.refreshKey ?? ""}:${localRev}`}
        data={data}
        onChanged={changed}
      />
    );
  return fetched.state === "error" ? (
    <p role="alert" className="p-4 text-sm text-red-400">
      Could not load goal: {fetched.message}
    </p>
  ) : (
    <p className="p-4 text-sm text-zinc-500">Loading goal…</p>
  );
}

/** Goal list page: j/k (G/0) move the active row, Enter opens it. */
export function GoalPicker({
  candidates,
  onPick,
  keysEnabled = true,
}: {
  candidates: GoalPick[];
  onPick: (ws: string, id: string) => void;
  keysEnabled?: boolean;
}) {
  const shown = candidates.slice(0, 50);
  const [index, setIndex] = useState(() => loadViewState("goal-picker").index ?? 0);
  const sel = shown.length ? Math.min(index, shown.length - 1) : -1;
  const listRef = useRef<HTMLUListElement>(null);
  const pickerRef = useRef<HTMLElement>(null);
  const mounted = useRef(false);
  // <main> is shared with Next/Agents: restore this list's scroll, or start at the top.
  useEffect(() => {
    const scroller = pickerRef.current?.closest("main");
    if (!scroller) return;
    scroller.scrollTop = loadViewState("goal-picker").scrollTop ?? 0;
    const onScroll = () => saveViewState("goal-picker", { scrollTop: scroller.scrollTop });
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (sel >= 0) saveViewState("goal-picker", { index: sel });
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    listRef.current
      ?.querySelector<HTMLElement>('[aria-current="true"]')
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [sel]);
  useEffect(() => {
    if (!keysEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        isTypingTarget(e.target) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        modalOpen() ||
        escapeLayerOpen()
      )
        return;
      const n = navIndex(e.key, Math.max(sel, 0), shown.length);
      if (n !== null) {
        e.preventDefault();
        blurStaleButton();
        setIndex(n);
      } else if (e.key === "Enter" && sel >= 0 && !isInteractiveTarget(e.target)) {
        const c = shown[sel];
        if (!c) return;
        e.preventDefault();
        onPick(c.workstream, c.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keysEnabled, sel, shown, onPick]);
  return (
    <section
      ref={pickerRef}
      data-goal-picker
      className="mx-auto max-w-3xl p-4 text-sm text-zinc-300"
    >
      <h2 className="mb-2 text-zinc-400">Pick a Goal</h2>
      {shown.length === 0 && <p className="text-zinc-500">No goal candidates.</p>}
      <ul ref={listRef} className="flex flex-col gap-1">
        {shown.map((c, i) => (
          <li key={c.key} aria-current={i === sel ? "true" : undefined}>
            <button
              type="button"
              onClick={() => {
                setIndex(i);
                onPick(c.workstream, c.id);
              }}
              className={`w-full rounded border px-2 py-1 text-left hover:bg-zinc-800 ${
                i === sel ? "border-blue-400 bg-blue-500/5" : "border-transparent"
              }`}
            >
              <TaskMark /> <span className="font-mono">{c.key}</span> — {c.title}{" "}
              <span className="text-zinc-500">({c.blockers})</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function GoalBody({
  workstream,
  id,
  selected,
  data,
  agents = [],
  keysEnabled = true,
  onSelect,
  onAllGoals,
  onOpenTask,
  onOpenSession,
  steerFor,
  onChanged,
  refreshKey,
  review,
  onReviewLeft,
}: GoalViewProps & { data: GoalData }) {
  const goalKey = data.goalKey;
  const goalStateKey = `goal:${goalKey}`;
  const [brushed, setBrushed] = useState<string>(
    () => selected ?? loadViewState(goalStateKey).activeKey ?? goalKey,
  );
  const goalMounted = useRef(false);
  useEffect(() => {
    saveViewState(goalStateKey, { activeKey: brushed });
    if (!goalMounted.current) {
      goalMounted.current = true;
      return;
    }
    document
      .querySelector<HTMLElement>('[data-goal-view] [aria-current="true"]')
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [brushed, goalStateKey]);
  // History (Alt+[ / Alt+]) can change `selected` while mounted: follow it. Skip the mount
  // run, or it would clobber the selection just restored from view state.
  // Compare with the previous value (not a "first run" flag): StrictMode re-runs mount effects.
  const prevSelected = useRef(selected);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follow `selected` changes only
  useEffect(() => {
    if (prevSelected.current === selected) return;
    prevSelected.current = selected;
    setBrushed(selected ?? goalKey);
  }, [selected]);
  const [peek, setPeek] = useState<Peek | null>(null);
  // Peek history: switching to another thread from inside the peek can go ← back.
  const [peekStack, setPeekStack] = useState<Peek[]>([]);
  const peekRef = useRef<Peek | null>(null);
  peekRef.current = peek;
  const stackRef = useRef<Peek[]>([]);
  stackRef.current = peekStack;
  const openPeek = useCallback((p: Peek) => {
    const cur = peekRef.current;
    if (cur && (cur.sessionKey !== p.sessionKey || cur.preview !== p.preview))
      setPeekStack((st) => [...st.slice(-19), cur]);
    setPeek(p);
  }, []);
  const peekAgent = peek
    ? agents.find((a) => a.sessionKey === peek.sessionKey || a.id === peek.sessionKey)
    : undefined;
  const closePeek = useCallback(() => {
    setPeek(null);
    setPeekStack([]);
  }, []);
  const peekBack = useCallback(() => {
    const st = stackRef.current;
    const prev = st[st.length - 1];
    if (!prev) return false;
    setPeekStack(st.slice(0, -1));
    setPeek(prev);
    return true;
  }, []);
  const [expanded, setExpanded] = useState(false);
  const [bundle, setBundle] = useState<{ name: string; members: Set<string> } | null>(null);
  const [filter, setFilter] = useState("");
  const [buckets, setBuckets] = useState<Set<RosterBucket>>(new Set());
  const [sort, setSort] = useState<RosterSort>("state");
  const [page, setPage] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);

  const outline = useMemo(
    () => buildOutline(goalKey, data.nodes, data.edges),
    [goalKey, data.nodes, data.edges],
  );
  const rows = useMemo(
    () => (bundle ? outline.rows.filter((r) => bundle.members.has(r.key)) : outline.rows),
    [outline, bundle],
  );
  const strip = useMemo(
    () => buildStrip(goalKey, data.nodes, data.edges, brushed, expanded),
    [goalKey, data.nodes, data.edges, brushed, expanded],
  );
  const bands = useMemo(() => buildBands(data.provenance), [data.provenance]);
  const taskBands = useMemo(() => bandsByTask(bands), [bands]);
  const [write, setWrite] = useState<WriteKind | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  // `f`: fork the selected row's thread (whole session, from its active leaf).
  const [forkKey, setForkKey] = useState<string | null>(null);
  const forkRow = useRef((_key: string) => {});
  const sets = data.sets ?? [];
  // One landing read: the Landing panel and the set-row "landed" tally share it.
  // Re-read when mu moves (refreshKey: latestSeq + local writes) or the Goal data does.
  const expired = useLaunchWindowExpiry(sets);
  const landing = useGoalLanding(
    workstream,
    id,
    `${refreshKey ?? ""}|${goalRevision(data)}|${expired}`,
  );
  const landedUnits = landing.data?.target
    ? new Set(landing.data.units.filter((u) => u.solid).map((u) => u.key))
    : null;
  const [reviewId, setReviewId] = useState<string | null>(review ?? null);
  const reviewSet = sets.find((s) => s.id === reviewId);
  const leftReview = useRef(onReviewLeft);
  leftReview.current = onReviewLeft;
  useEffect(() => {
    if (review && reviewId !== review) leftReview.current?.();
  }, [review, reviewId]);
  const setsRef = useRef(sets);
  setsRef.current = sets;
  // `v`: the next set after the last one reviewed (undecided first, else the next one), so
  // every set, decided or not, is reachable by keyboard; inside the review `v` cycles.
  const lastReview = useRef<string | null>(null);
  if (reviewId) lastReview.current = reviewId;
  const nextSet = useCallback((preferUndecided: boolean) => {
    const all = setsRef.current;
    const at = all.findIndex((s) => s.id === lastReview.current);
    const order = [...all.slice(at + 1), ...all.slice(0, at + 1)];
    return (
      (
        (preferUndecided ? order.find((s) => decisionStateOf(s) !== "decided") : undefined) ??
        order[0]
      )?.id ?? null
    );
  }, []);
  const nodeByKey = useMemo(() => new Map(data.nodes.map((n) => [n.key, n])), [data.nodes]);
  const waveCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of data.waves)
      for (const k of new Set(w.calls.map((c) => c.targetTaskKey ?? c.taskKey)))
        m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  }, [data.waves]);
  const roster = useMemo(
    () => rosterRows(data.waves, data.returns, { filter, buckets, sort }),
    [data.waves, data.returns, filter, buckets, sort],
  );
  const pages = Math.max(1, Math.ceil(roster.length / ROSTER_PAGE));
  const shownRoster = pageRows(roster, Math.min(page, pages - 1), ROSTER_PAGE);

  const select = useCallback(
    (key: string) => {
      setBrushed(key);
      onSelect?.(key);
    },
    [onSelect],
  );
  const brush = useCallback(
    (key: string) => {
      setBrushed(key);
      const i = rows.findIndex((r) => r.key === key);
      const el = list.current;
      if (i >= 0 && el) {
        if (i * ROW_H < el.scrollTop) el.scrollTop = i * ROW_H;
        else if ((i + 1) * ROW_H > el.scrollTop + VIEW_H) el.scrollTop = (i + 1) * ROW_H - VIEW_H;
        setScrollTop(el.scrollTop);
      }
    },
    [rows],
  );
  const openRow = useCallback(
    (key: string) => {
      onSelect?.(key);
      const s = peekFor(nodeByKey.get(key), data);
      if (s) openPeek({ sessionKey: s });
      else onOpenTask?.(key);
    },
    [nodeByKey, data, onSelect, onOpenTask, openPeek],
  );
  forkRow.current = (key) => {
    const s = peekFor(nodeByKey.get(key), data);
    if (s) setForkKey(s);
  };
  const toGoal = useCallback(() => {
    setBundle(null);
    brush(goalKey);
    if (list.current) {
      list.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [brush, goalKey]);

  useEffect(() => {
    if (!keysEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        isTypingTarget(e.target) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        modalOpen() ||
        escapeLayerOpen()
      )
        return;
      // While a peek is open it owns the keyboard (its ThreadView handles j/k/Enter/…); the
      // board only takes Escape (close the peek) and Backspace (peek ← back). ThreadView
      // consumes both first when they mean something inside it (overlay, side panel).
      if (peek) {
        if (e.key === "Escape") closePeek();
        else if (e.key === "Backspace" && stackRef.current.length > 0) {
          e.preventDefault();
          peekBack();
        }
        return;
      }
      if (/^(j|k|G|0|ArrowUp|ArrowDown|Home|End)$/.test(e.key)) blurStaleButton();
      const i = rows.findIndex((r) => r.key === brushed);
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        const r = rows[Math.min(rows.length - 1, i + 1)];
        if (r) brush(r.key);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        const r = rows[Math.max(0, i - 1)];
        if (r) brush(r.key);
      } else if (e.key === "G" || e.key === "End") {
        e.preventDefault();
        const r = rows[rows.length - 1];
        if (r) brush(r.key);
      } else if (e.key === "Home" || e.key === "0") {
        e.preventDefault();
        const r = rows[0];
        if (r) brush(r.key);
      } else if ((e.key === "Enter" || e.key === " ") && !isInteractiveTarget(e.target)) {
        e.preventDefault();
        openRow(brushed);
      } else if (e.key === "z") setExpanded((x) => !x);
      else if (e.key === "f") {
        e.preventDefault();
        forkRow.current(brushed);
      } else if (e.key === "u") toGoal();
      else if (e.key === "s") {
        e.preventDefault();
        setSplitOpen(true);
      } else if (e.key === "v" && setsRef.current.length > 0) {
        e.preventDefault();
        setReviewId(nextSet(true));
      } else if (e.key === "/") {
        e.preventDefault();
        filterInput.current?.focus();
      } else if (e.key === "Escape") {
        setBundle(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keysEnabled, rows, brushed, brush, openRow, toGoal, peek, closePeek, peekBack, nextSet]);

  const start = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const end = Math.min(rows.length, Math.ceil((scrollTop + VIEW_H) / ROW_H) + OVERSCAN);
  const toggleBucket = (b: RosterBucket) => {
    const n = new Set(buckets);
    if (n.has(b)) n.delete(b);
    else n.add(b);
    setBuckets(n);
    setPage(0);
  };
  const openReturn = (r: ReturnPort) =>
    openPeek({ sessionKey: r.targetSessionKey, turn: r.targetEntryId });

  const cone = new Set(data.nodes.map((n) => n.key));
  const liveOwnerList = Object.entries(data.liveOwners).map(([taskKey, info]) => {
    const node = data.nodes.find((n) => n.key === taskKey);
    const liveAgent = agents.find(
      (a) =>
        (info.sessionKey && a.sessionKey === info.sessionKey) ||
        (a.name === info.agent && a.workstream === workstream),
    );
    return { taskKey, taskId: node?.id ?? taskKey, info, liveAgent };
  });
  // Orchestrators: mu's recorded role, on this goal's ops or (no goal ops) on the workstream.
  const workerKeys = new Set(
    liveOwnerList.map((o) => o.liveAgent?.sessionKey ?? o.info.sessionKey).filter(Boolean),
  );
  const orchestrators = orchestratorsOf(data, agents, workerKeys);
  for (const a of agents) {
    if (
      roleOf(a.role) === "orchestrator" &&
      a.role?.orchestrates?.includes(workstream) &&
      !DEAD.has(a.state.toLowerCase()) &&
      !workerKeys.has(a.sessionKey) &&
      !orchestrators.some((o) => o.agent.id === a.id)
    )
      orchestrators.push({ agent: a, ops: 0, verbs: [] });
  }
  const orchestratorKeys = new Set(orchestrators.map((o) => o.agent.sessionKey));
  const context = agents.filter(
    (a) =>
      a.workstream === workstream &&
      !(a.taskKey && cone.has(a.taskKey)) &&
      !orchestratorKeys.has(a.sessionKey),
  );
  const unpaired = data.returns.filter((r) => !r.callId);

  const rosterRow = (r: RosterRow) => {
    const v = CHECK_OF[r.bucket];
    return (
      <li
        key={`${r.wave.id}:${r.call.callId}`}
        data-roster-row={r.call.callId}
        data-bucket={r.bucket}
        className="flex items-center gap-2 px-2 py-0.5 text-xs"
      >
        {v ? (
          <CheckChip verdict={v} label={isFailure(r.bucket) ? BUCKET_LABEL[r.bucket] : undefined} />
        ) : (
          <span
            data-bucket-label
            className="rounded border border-zinc-700 px-1 text-[10px] text-zinc-500"
          >
            {BUCKET_LABEL[r.bucket].toLowerCase()}
          </span>
        )}
        <span className="font-mono text-zinc-300">{r.target}</span>
        {r.call.label && <span className="text-zinc-400">{r.call.label}</span>}
        {r.call.reportLength !== undefined && (
          <span data-report-length className="text-zinc-500">
            {r.call.reportLength} chars
          </span>
        )}
        {r.call.model && <span className="text-zinc-500">{r.call.model}</span>}
        <span className="ml-auto flex items-center gap-2">
          {r.returned ? (
            <>
              <button
                type="button"
                data-return-port
                onClick={() => openReturn(r.returned as ReturnPort)}
                className="text-sky-300 hover:underline"
              >
                <ReturnPortMark
                  receipt={`${r.returned.receipt.source} · ${r.returned.receipt.precision} · ${r.returned.receipt.durability}`}
                />{" "}
                returned · acceptance not recorded
              </button>
              <ReceiptBadge r={r.returned.receipt} />
            </>
          ) : (
            <span className="text-zinc-600">
              {r.call.offBranchDelivery ? "delivered on another branch" : "return not recorded"}
            </span>
          )}
          {r.call.sessionKey && (
            <button
              type="button"
              onClick={() => openPeek({ sessionKey: r.call.sessionKey as string })}
              className="text-zinc-400 hover:underline"
            >
              {GLYPH.thread} thread
            </button>
          )}
        </span>
      </li>
    );
  };

  return (
    <div data-goal-view data-goal={goalKey} className="flex h-full min-h-0 flex-col">
      <FocusBar
        workstream={workstream}
        id={id}
        data={data}
        onAllGoals={() => onAllGoals?.()}
        onReturn={toGoal}
      />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          <TopologyStrip
            strip={strip}
            onBrush={brush}
            onOpenBundle={(members, name) => setBundle({ name, members: new Set(members) })}
            onToggleExpand={() => setExpanded((x) => !x)}
            bands={taskBands}
            onOpenThread={onOpenSession}
          />
          <ProvenanceBands bands={bands} forks={data.forks} onOpenThread={onOpenSession} />
          <div
            data-write-actions
            className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-3 py-1.5"
          >
            {(["promote", "split", "accept"] as const).map((k) => (
              <button
                key={k}
                type="button"
                data-write={k}
                onClick={() => (k === "split" ? setSplitOpen(true) : setWrite(k))}
                className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                {k === "split" ? "Split goal (s)…" : WRITE_LABEL[k]}
              </button>
            ))}
          </div>
          <LandingPanel
            workstream={workstream}
            id={id}
            landing={landing}
            brushed={brushed}
            keysEnabled={keysEnabled && !peek}
            {...(onChanged ? { onChanged } : {})}
          />
          {sets.length > 0 && (
            <section
              aria-label="Candidate sets"
              data-sets
              className="border-b border-zinc-800 px-3 py-1.5 text-xs"
            >
              {sets.map((s) => {
                const seen = s.slots.filter((x) => x.observed).length;
                const available = s.slots.filter(resultExists).length;
                // Settled without a result (a wave not all done, a failed / refused /
                // cancelled / pruned call): finished, not pending.
                const incomplete = s.slots.filter(slotIncomplete).length;
                const pending = seen - available - incomplete;
                const landed = landedUnits
                  ? s.slots.filter((x) => x.taskKey && landedUnits.has(x.taskKey)).length
                  : null;
                const answered = s.slots.filter(
                  (x) => x.observed && slotState(x) === BUCKET_LABEL.answered.toLowerCase(),
                ).length;
                const returned = s.slots.filter((x) => x.returned).length;
                return (
                  <div
                    key={s.id}
                    data-set={s.id}
                    className="flex flex-wrap items-center gap-2 py-0.5"
                  >
                    <span className="text-zinc-400">
                      {s.kind === "fork"
                        ? GLYPH.fork
                        : s.kind === "wave"
                          ? `❐ ×${s.slots.length}`
                          : "▭"}
                    </span>
                    <span className="font-mono text-zinc-200">{s.id}</span>
                    <span data-set-tally className="text-zinc-500">
                      {available} available · {answered} ● answered · {returned} ⇠ returned ·{" "}
                      {s.decision ? s.decision.entries.length : 0} decided ·{" "}
                      {landed === null ? (
                        <span
                          data-set-landed="unknown"
                          title="landing is a git fact: select a repo and target ref in Landing"
                          className="rounded border border-dashed border-zinc-700 px-1"
                        >
                          landed unknown
                        </span>
                      ) : (
                        <span data-set-landed={landed} title="verified on the selected target ref">
                          {landed} landed
                        </span>
                      )}
                      {pending > 0 ? (
                        <span
                          data-set-pending
                          title="observed, but no result exists yet (running, open, or a fork arm whose answer is not checked here)"
                          className="ml-1 rounded border border-dashed border-zinc-600 px-1"
                        >
                          {pending} pending
                        </span>
                      ) : null}
                      {incomplete > 0 ? (
                        <span
                          data-set-incomplete
                          title="settled without a result: a failed, refused, cancelled or pruned call (or a wave with one)"
                          className="ml-1 rounded border border-red-500/40 px-1 text-red-300"
                        >
                          {incomplete} incomplete
                        </span>
                      ) : null}
                      {seen < s.slots.length ? (
                        <span
                          data-launch-requested
                          className="ml-1 rounded border border-dashed border-zinc-600 px-1"
                        >
                          {s.slots.length - seen} launch requested
                        </span>
                      ) : null}
                    </span>
                    <SetDecisionBadge set={s} />
                    <button
                      type="button"
                      data-open-review={s.id}
                      onClick={() => setReviewId(s.id)}
                      className="rounded border border-zinc-700 px-1 text-zinc-300 hover:bg-zinc-800"
                    >
                      Join review (v)
                    </button>
                  </div>
                );
              })}
            </section>
          )}
          <GoalSplitErrors goalKey={goalKey} sets={sets} refreshKey={refreshKey} />
          {(data.acceptances ?? []).map((a) => (
            <p
              key={a.seq}
              data-untyped-acceptance
              title={`note #${a.seq} by ${a.author}`}
              className="border-b border-dashed border-zinc-800 px-3 py-0.5 text-xs text-zinc-500"
            >
              untyped acceptance · {a.text.slice(0, 120)}
            </p>
          ))}
          {reviewSet && (
            <JoinReview
              key={reviewSet.id}
              workstream={workstream}
              goal={id}
              set={reviewSet}
              keysEnabled={keysEnabled && !peek}
              landing={landing}
              onClose={() => setReviewId(null)}
              {...(onChanged ? { onRecorded: onChanged } : {})}
              {...(sets.length > 1 ? { onNextSet: () => setReviewId(nextSet(false)) } : {})}
            />
          )}
          {liveOwnerList.length + orchestrators.length > 0 && (
            <section
              aria-label="Active agents"
              data-active-agents
              className="flex flex-wrap items-center gap-2 border-b border-zinc-800 bg-sky-950/20 px-3 py-2 text-xs"
            >
              <span className="font-medium text-sky-300">
                Active agents ({liveOwnerList.length + orchestrators.length})
              </span>
              {orchestrators.map(({ agent, ops, verbs }) => {
                const role: AgentRoleInfo =
                  agent.role?.role === "orchestrator"
                    ? agent.role
                    : { role: "orchestrator", source: "mu:ops" };
                return (
                  <button
                    key={`orch:${agent.sessionKey ?? agent.id}`}
                    type="button"
                    data-orchestrator={agent.sessionKey ?? agent.id}
                    data-role="orchestrator"
                    title={
                      ops > 0
                        ? `orchestrator — ${ops} mu op${ops === 1 ? "" : "s"} on this goal (${verbs.join(", ")}) · mu:ops · durable`
                        : `orchestrator of ${workstream} (recorded)`
                    }
                    onClick={() => openPeek({ sessionKey: agent.sessionKey ?? agent.id })}
                    className={`inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-xs font-semibold hover:brightness-125 ${ROLE_STYLE.orchestrator.pill}`}
                  >
                    <RoleBadge role={role} />
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-violet-200"
                    />
                    <span className="font-mono">
                      {GLYPH.thread}
                      {harnessMark(agent.harness)} {agent.name}
                    </span>
                    {agent.state && (
                      <span className="rounded bg-white/15 px-1 text-[10px] uppercase text-violet-100">
                        {agent.state}
                      </span>
                    )}
                  </button>
                );
              })}
              {orchestrators.length > 0 && liveOwnerList.length > 0 && (
                <span aria-hidden="true" className="mx-1 h-5 w-px bg-zinc-700" />
              )}
              {liveOwnerList.map(({ taskKey, taskId, info, liveAgent }) => (
                <button
                  key={`${taskKey}:${info.agent}`}
                  type="button"
                  data-active-agent={info.agent}
                  title={`${info.receipt.source} · ${info.receipt.durability}`}
                  onClick={() => {
                    select(taskKey);
                    if (info.sessionKey) openPeek({ sessionKey: info.sessionKey });
                    else openRow(taskKey);
                  }}
                  data-role="worker"
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium hover:brightness-125 ${ROLE_STYLE.worker.pill}`}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-sky-400"
                  />
                  <span className="font-mono">
                    {GLYPH.thread}
                    {harnessMark(liveAgent?.harness ?? "pi")} {info.agent}
                  </span>
                  <span className="text-sky-300/80">→ {taskId}</span>
                  {liveAgent?.state && (
                    <span className="rounded bg-sky-500/20 px-1 text-[10px] uppercase text-sky-200">
                      {liveAgent.state}
                    </span>
                  )}
                </button>
              ))}
            </section>
          )}
          <section aria-label="Goal outline" data-outline className="border-b border-zinc-800">
            <header className="flex items-center gap-2 px-3 py-1 text-[11px] text-zinc-500">
              <span>
                Outline · {rows.length}/{outline.rows.length} tasks
              </span>
              {outline.hiddenEdges > 0 && (
                <span title="Transitively implied edges, hidden in this view only">
                  {outline.hiddenEdges} implied edges hidden
                </span>
              )}
              {bundle && (
                <button
                  type="button"
                  data-bundle-filter
                  onClick={() => setBundle(null)}
                  className="rounded border border-zinc-600 px-1 text-zinc-300"
                >
                  {bundle.name} ✕
                </button>
              )}
            </header>
            <div
              ref={list}
              data-outline-scroll
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              style={{ height: Math.min(VIEW_H, Math.max(rows.length, 1) * ROW_H) }}
              className="overflow-y-auto"
            >
              <ul style={{ height: rows.length * ROW_H, position: "relative" }}>
                {rows.slice(start, end).map((r, n) => {
                  const k = r.key;
                  const owner = data.liveOwners[k];
                  const t = r.node.checksTally;
                  const b =
                    r.node.sessionBindings.find((x) => x.active) ?? r.node.sessionBindings[0];
                  return (
                    <li
                      key={k}
                      style={{
                        position: "absolute",
                        top: (start + n) * ROW_H,
                        height: ROW_H,
                        left: 0,
                        right: 0,
                      }}
                    >
                      <button
                        type="button"
                        data-outline-row={k}
                        data-depth={r.depth}
                        aria-current={k === brushed ? "true" : undefined}
                        onClick={() => select(k)}
                        onDoubleClick={() => openRow(k)}
                        className={`flex h-full w-full items-center gap-2 px-3 text-left text-sm ${
                          k === brushed
                            ? "bg-sky-500/15 outline outline-1 outline-sky-500/60"
                            : "hover:bg-zinc-900"
                        }`}
                      >
                        <span data-gutter className="flex shrink-0 items-center">
                          <GutterSvg
                            geom={r.gutterGeom}
                            status={r.node.status}
                            height={ROW_H}
                            selected={k === brushed}
                          />
                        </span>
                        <span
                          data-rail
                          className="w-8 shrink-0 rounded bg-zinc-900 px-1 text-center font-mono text-[11px] text-zinc-500"
                          title={`Depth ${r.depth}`}
                        >
                          d{r.depth}
                        </span>
                        <TaskMark />
                        <span className="font-mono text-zinc-100">{r.node.id}</span>
                        <span className="min-w-0 flex-1 truncate text-zinc-300">
                          {r.node.title}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${stateTone(r.node.status)}`}
                        >
                          {r.node.status}
                        </span>
                        {(data.blocksDownstream[k] ?? 0) > 0 && (
                          <span data-downstream className="text-zinc-500">
                            {data.blocksDownstream[k]} dependants
                          </span>
                        )}
                        {t && (
                          <span className="flex gap-0.5">
                            {t.confirmed > 0 && (
                              <CheckChip verdict="confirmed" label={String(t.confirmed)} />
                            )}
                            {t.refuted > 0 && (
                              <CheckChip verdict="refuted" label={String(t.refuted)} />
                            )}
                            {t.pending > 0 && (
                              <CheckChip verdict="pending" label={String(t.pending)} />
                            )}
                            {t.refused > 0 && (
                              <CheckChip verdict="refused" label={String(t.refused)} />
                            )}
                          </span>
                        )}
                        {(waveCount.get(k) ?? 0) > 0 && (
                          <WaveMark size={waveCount.get(k) as number} />
                        )}
                        {b && (
                          <span
                            data-thread
                            title={b.sessionKey}
                            className="font-mono text-zinc-400"
                          >
                            {GLYPH.thread}
                            {harnessMark(b.harness)}
                          </span>
                        )}
                        {owner && (
                          <span
                            data-live-owner
                            title={`${owner.receipt.source} · ${owner.receipt.durability}`}
                            className="inline-flex items-center gap-1 rounded-full border border-sky-500/50 bg-sky-950/60 px-2 py-0.5 font-mono text-xs text-sky-200"
                          >
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400"
                            />
                            {owner.agent}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>

          <section aria-label="Wave roster" data-roster className="border-b border-zinc-800 pb-2">
            <header className="flex flex-wrap items-center gap-2 px-3 py-1 text-[11px] text-zinc-500">
              <span>Wave Roster · {roster.length} calls</span>
              <input
                ref={filterInput}
                type="search"
                aria-label="Filter roster"
                placeholder="/ filter"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") e.currentTarget.blur();
                }}
                className="w-32 rounded border border-zinc-700 bg-zinc-950 px-1 text-zinc-300"
              />
              {BUCKETS.map((b) => (
                <button
                  key={b}
                  type="button"
                  aria-pressed={buckets.has(b)}
                  onClick={() => toggleBucket(b)}
                  className={`rounded border px-1 ${buckets.has(b) ? "border-sky-400 text-sky-300" : "border-zinc-700"}`}
                >
                  {BUCKET_LABEL[b]}
                </button>
              ))}
              <select
                aria-label="Sort roster"
                value={sort}
                onChange={(e) => setSort(e.target.value as RosterSort)}
                className="rounded border border-zinc-700 bg-zinc-950 px-1 text-zinc-300"
              >
                <option value="state">failures first</option>
                <option value="task">task</option>
                <option value="model">model</option>
              </select>
            </header>
            {data.waves.map((w) => {
              const s = waveSummary(w);
              return (
                <div
                  key={w.id}
                  data-wave={w.id}
                  className="flex items-center gap-2 px-3 py-0.5 text-xs text-zinc-300"
                >
                  <WaveMark size={s.calls} />
                  <span className="text-zinc-500">
                    {s.targets} targets · {s.failures} failures · {s.tally.confirmed}✓{" "}
                    {s.tally.refuted}✗ {s.tally.pending}…
                    {s.tally.answered > 0 ? ` ${s.tally.answered}●` : ""}
                    {s.tally.unverified > 0 ? ` ${s.tally.unverified}?` : ""}
                    {s.tally.pruned > 0 ? ` · ${s.tally.pruned} pruned` : ""}
                  </span>
                  {w.callerSessionKey && w.callerTurnId ? (
                    <button
                      type="button"
                      data-wave-turn
                      title={`${w.receipt.source} · ${w.receipt.precision} · ${w.receipt.durability}`}
                      onClick={() =>
                        openPeek({ sessionKey: w.callerSessionKey as string, turn: w.callerTurnId })
                      }
                      className="ml-auto text-sky-300 hover:underline"
                    >
                      {GLYPH.thread} caller turn
                    </button>
                  ) : (
                    <span className="ml-auto text-zinc-600">caller turn not recorded</span>
                  )}
                </div>
              );
            })}
            <ul data-roster-list>{shownRoster.map(rosterRow)}</ul>
            {roster.length === 0 && (
              <p className="px-3 text-xs text-zinc-600">No delegate calls.</p>
            )}
            {pages > 1 && (
              <nav
                className="flex items-center gap-2 px-3 pt-1 text-xs text-zinc-400"
                aria-label="Roster pages"
              >
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                  className="rounded border border-zinc-700 px-1 disabled:opacity-40"
                >
                  Prev
                </button>
                <span data-page>
                  {Math.min(page, pages - 1) + 1}/{pages}
                </span>
                <button
                  type="button"
                  disabled={page >= pages - 1}
                  onClick={() => setPage(page + 1)}
                  className="rounded border border-zinc-700 px-1 disabled:opacity-40"
                >
                  Next
                </button>
              </nav>
            )}
            {unpaired.map((r) => (
              <div
                key={`${r.targetSessionKey}:${r.targetEntryId}`}
                data-return-unpaired
                className="px-3 py-0.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => openReturn(r)}
                  className="text-sky-300 hover:underline"
                >
                  <ReturnPortMark receipt={r.receipt.source} /> {r.kind} · {r.summary.slice(0, 80)}
                </button>{" "}
                <ReceiptBadge r={r.receipt} />
              </div>
            ))}
            {data.forks.map((f) => (
              <div key={f.childSessionKey} data-fork className="px-3 py-0.5 text-xs text-zinc-400">
                <ForkMark origin={f.originEntryId} root={f.originRoot === true} />{" "}
                <button
                  type="button"
                  onClick={() => openPeek({ sessionKey: f.childSessionKey })}
                  className="font-mono text-sky-300 hover:underline"
                >
                  {f.childSessionKey}
                </button>{" "}
                <ReceiptBadge r={f.receipt} />
              </div>
            ))}
          </section>

          <section aria-label="Context — not attributed" data-context-shelf className="px-3 py-2">
            <h3 className="text-[11px] text-zinc-500">Context — not attributed</h3>
            <p className="text-[11px] text-zinc-600">
              Sessions in {workstream} with no recorded link to this goal. Never part of its
              provenance.
            </p>
            <ul>
              {context.map((a) => (
                <li key={a.id} data-context-item={a.id} className="text-xs text-zinc-400">
                  <button
                    type="button"
                    onClick={() => onOpenSession?.(a.sessionKey ?? a.id)}
                    className="hover:underline"
                  >
                    {GLYPH.thread} {harnessMark(a.harness)} {a.name} · {a.state}
                  </button>{" "}
                  <RoleBadge role={a.role} />
                </li>
              ))}
              {context.length === 0 && <li className="text-xs text-zinc-600">none</li>}
            </ul>
          </section>
        </div>
        {forkKey && (
          <ForkDialog
            sessionKey={forkKey}
            entryId={null}
            workstream={workstream}
            onClose={() => setForkKey(null)}
          />
        )}
        {write && (
          <WriteModal
            kind={write}
            onClose={() => setWrite(null)}
            context={{
              workstream,
              goal: id,
              parent: nodeByKey.get(brushed)?.id ?? id,
              source: brushed === goalKey ? goalKey : brushed,
            }}
          />
        )}
        {splitOpen && (
          <SplitLaunchModal
            workstream={workstream}
            goal={id}
            onClose={() => setSplitOpen(false)}
            {...(onChanged ? { onChanged } : {})}
          />
        )}
        {peek?.preview && (
          <div data-peek data-peek-preview className="contents">
            <FileLinksContext.Provider
              value={{
                openFile: (r) => openPeek({ ...peek, preview: { type: "file", ...r } }),
                openHtml: (html, title) =>
                  openPeek({ ...peek, preview: { type: "html", html, title } }),
              }}
            >
              <PeekArtifact
                target={peek.preview}
                sessionKey={peek.sessionKey}
                onClose={closePeek}
                onBack={peekBack}
              />
            </FileLinksContext.Provider>
          </div>
        )}
        {peek && !peek.preview && (
          <div data-peek className="contents">
            <ResizablePanel
              label="Thread peek"
              storageKey="goal-peek"
              defaultWidth={640}
              title={<span className="font-mono text-xs text-zinc-400">{peek.sessionKey}</span>}
              headerActions={
                <button
                  type="button"
                  onClick={() => onOpenSession?.(peek.sessionKey, peek.turn)}
                  className="rounded border border-zinc-700 px-1 text-xs text-zinc-400 hover:bg-zinc-800"
                >
                  Open full
                </button>
              }
              onClose={closePeek}
              onBack={peekStack.length > 0 ? peekBack : undefined}
            >
              <ThreadView
                key={peek.sessionKey}
                sessionKey={peek.sessionKey}
                {...(steerFor?.(peek.sessionKey) ?? {})}
                telemetry={peekAgent?.telemetry}
                agentState={peekAgent?.state}
                agentRole={peekAgent?.role}
                refreshKey={refreshKey}
                {...(peek.turn ? { turn: peek.turn } : {})}
                onTurnChange={(t) => setPeek((p) => (p ? { ...p, turn: t } : p))}
                onOpenPreview={(t) => openPeek({ ...peek, preview: t })}
                goal={{ workstream, id }}
              />
            </ResizablePanel>
          </div>
        )}
      </div>
    </div>
  );
}
