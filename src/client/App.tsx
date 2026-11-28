import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActionResult,
  ActionTarget,
  AgentSummary,
  GoalData,
  NextItem,
  SessionBinding,
  WorkNode,
} from "../shared/types";
import { CommandPalette, type PaletteItem } from "./components/CommandPalette";
import { FocusBar, type GoalPick } from "./components/FocusBar";
import { ReviewOutbox } from "./components/ReviewOutbox";
import { ShortcutHelp } from "./components/ShortcutHelp";
import { TopBar, type View } from "./components/TopBar";
import { useMuralSnapshot } from "./hooks/useMuralSnapshot";
import { postAction } from "./lib/api";
import {
  canBack,
  canForward,
  createHistory,
  formatRoute,
  graphState,
  historyKey,
  type NavHistory,
  parseRoute,
  pushEntry,
  type Route,
} from "./lib/history";
import { CHORD_MS, chordStep, IDLE_CHORD, modalOpen } from "./lib/keys";
import { isTypingTarget } from "./lib/nav";
import {
  addDraft,
  migrateLegacy,
  type OutboxItem,
  pendingCount,
  scopeOutbox,
  useOutbox,
} from "./lib/outbox";
import { type SetCard, useForkPoll, useSetCards } from "./lib/set-cards";
import { escapeLayerOpen, useEscapeCapture } from "./lib/useEscapeCapture";
import { muSeqKey, useJson } from "./lib/useJson";
import {
  filterAgentsByWs,
  filterGoalsByWs,
  filterNextByWs,
  loadWsFilter,
  saveWsFilter,
} from "./lib/workstream-filter";
import { AgentsView } from "./views/AgentsView";
import { GoalPicker, GoalView } from "./views/GoalView";
import { NextView } from "./views/NextView";
import { TaskDetailView } from "./views/TaskDetailView";
import { ThreadView } from "./views/ThreadView";

// Graph tab pulls in React Flow + d3 (~170 kB): load it only when the tab is first opened.
const GraphView = lazy(() => import("./views/GraphView").then((m) => ({ default: m.GraphView })));

type DetailTarget =
  | {
      kind: "thread";
      sessionKey: string;
      binding?: SessionBinding;
      target?: ActionTarget;
      jumpTarget?: string;
      blocked?: boolean;
      workstream?: string;
      current?: string;
      unblocks?: number;
      turn?: string;
      branch?: string;
    }
  | {
      kind: "task";
      workstream: string;
      id: string;
      bindings?: SessionBinding[];
    };

function actionTargetForAgent(agent: AgentSummary): ActionTarget | undefined {
  if (agent.target) return agent.target;
  if (agent.workstream && agent.name) {
    return {
      kind: "mu",
      workstream: agent.workstream,
      agent: agent.name,
      harness: agent.harness,
    };
  }
  if (agent.jumpTarget) {
    return { kind: "murmur", jumpTarget: agent.jumpTarget };
  }
  return undefined;
}

export interface ThreadSteer {
  binding?: SessionBinding;
  target?: ActionTarget;
  jumpTarget?: string;
  blocked: boolean;
}

export function lookupAgent(agents: AgentSummary[], key?: string): AgentSummary | undefined {
  return key ? agents.find((a) => a.sessionKey === key || a.id === key) : undefined;
}

export type NextActionPlan =
  | { kind: "post"; path: "jump" | "abort"; body: Record<string, unknown> }
  | { kind: "open_task" }
  | { kind: "open" };

/** What a Next-card button does. Jump only ever sends a real jumpTarget, never a raw pane id. */
export function planNextAction(
  item: NextItem,
  action: NextItem["actions"][number],
  target?: ActionTarget,
): NextActionPlan | null {
  switch (action) {
    case "jump":
      return item.jumpTarget
        ? { kind: "post", path: "jump", body: { jumpTarget: item.jumpTarget } }
        : null;
    case "abort":
      return target ? { kind: "post", path: "abort", body: { target } } : null;
    case "open_task":
      return item.taskKey ? { kind: "open_task" } : null;
    default:
      return { kind: "open" };
  }
}

function bindingFromAgent(agent: AgentSummary, sessionKey: string): SessionBinding {
  return {
    sessionKey,
    harness: agent.harness,
    host: agent.host ?? "local",
    ...(agent.placement ? { placement: agent.placement } : {}),
    resolution: agent.placement?.placement === "remote_loop" ? "remote" : "heuristic",
    taskKey: agent.taskKey ?? null,
    role: agent.workstream ? "worker" : "standalone",
    active: true,
  };
}

type ThreadDetail = Extract<DetailTarget, { kind: "thread" }>;

/**
 * Fill a thread detail (e.g. from a `#/thread/<key>` deep link) from the live snapshot: binding,
 * action target, jump target, blocked state and task crumbs. Returns the same object when
 * nothing changes.
 */
export function enrichThread(
  d: ThreadDetail,
  agents: AgentSummary[],
  next: NextItem[],
): ThreadDetail {
  const agent = lookupAgent(agents, d.sessionKey);
  const item = next.find((i) => i.sessionKey === d.sessionKey);
  if (!agent && !item) {
    // The session left the snapshot: never keep steering whatever its old agent became.
    if (!d.target) return d;
    const { target: _stale, ...rest } = d;
    return rest;
  }
  const binding = d.binding ?? (agent ? bindingFromAgent(agent, d.sessionKey) : undefined);
  // Always re-derive from the current snapshot so a rebound agent can't keep an old target.
  const target =
    (agent ? actionTargetForAgent(agent) : undefined) ??
    (item?.jumpTarget ? { kind: "murmur" as const, jumpTarget: item.jumpTarget } : undefined);
  const jumpTarget = d.jumpTarget ?? agent?.jumpTarget ?? item?.jumpTarget;
  const blocked = agent
    ? agent.state === "blocked" || agent.state === "permission" || agent.state === "input"
    : item
      ? item.kind === "permission" || item.kind === "input" || item.kind === "blocked"
      : d.blocked;
  const parsed = splitTaskKey(binding?.taskKey ?? item?.taskKey ?? agent?.taskKey);
  const workstream = d.workstream ?? parsed?.workstream;
  const current = d.current ?? parsed?.id;
  const out: ThreadDetail = {
    ...d,
    ...(binding ? { binding } : {}),
    ...(jumpTarget ? { jumpTarget } : {}),
    ...(blocked !== undefined ? { blocked } : {}),
    ...(workstream ? { workstream } : {}),
    ...(current ? { current } : {}),
  };
  if (target) out.target = target;
  else delete out.target;
  const same =
    (Object.keys(out) as (keyof ThreadDetail)[]).every(
      (k) => JSON.stringify(out[k]) === JSON.stringify(d[k]),
    ) && Object.keys(d).every((k) => k in out);
  return same ? d : out;
}

function splitTaskKey(taskKey?: string): { workstream: string; id: string } | null {
  if (!taskKey) return null;
  const idx = taskKey.indexOf("/");
  if (idx <= 0 || idx === taskKey.length - 1) return null;
  return { workstream: taskKey.slice(0, idx), id: taskKey.slice(idx + 1) };
}

/** Route -> App state. Thread bindings are enriched by the caller when the agent is known. */
export interface GoalPin {
  workstream: string;
  id: string;
  selected?: string;
  /** Open with this set's Join Review (`J` on a Next set card); never persisted. */
  review?: string;
}

export function routeToState(r: Route): {
  view: View;
  workstream?: string;
  detail: DetailTarget | null;
  goal?: GoalPin;
} {
  switch (r.kind) {
    case "agents":
      return { view: "agents", detail: null };
    case "graph":
      return { view: "graph", ...(r.workstream ? { workstream: r.workstream } : {}), detail: null };
    case "thread":
      return {
        view: "agents",
        detail: {
          kind: "thread",
          sessionKey: r.sessionKey,
          ...(r.turn ? { turn: r.turn } : {}),
          ...(r.branch ? { branch: r.branch } : {}),
        },
      };
    case "goal":
      return {
        view: "goal",
        detail: null,
        goal: {
          workstream: r.workstream,
          id: r.id,
          ...(r.selected ? { selected: r.selected } : {}),
        },
      };
    case "task":
      return { view: "graph", detail: { kind: "task", workstream: r.workstream, id: r.id } };
    default:
      return { view: "next", detail: null };
  }
}

export function stateToRoute(
  view: View,
  workstream: string | undefined,
  detail: DetailTarget | null,
  goal?: GoalPin | null,
): Route {
  if (detail?.kind === "thread")
    return {
      kind: "thread",
      sessionKey: detail.sessionKey,
      ...(detail.turn ? { turn: detail.turn } : {}),
      ...(detail.branch ? { branch: detail.branch } : {}),
    };
  if (detail?.kind === "task")
    return { kind: "task", workstream: detail.workstream, id: detail.id };
  if (view === "goal" && goal)
    return {
      kind: "goal",
      workstream: goal.workstream,
      id: goal.id,
      ...(goal.selected ? { selected: goal.selected } : {}),
    };
  if (view === "graph") return workstream ? { kind: "graph", workstream } : { kind: "graph" };
  return view === "goal" ? { kind: "next" } : { kind: view };
}

/** `u` returns to the pinned Goal from anywhere except the Goal board itself. */
export function canReturnToGoal(
  goal: GoalPin | null,
  view: View,
  detail: DetailTarget | null,
): boolean {
  return !!goal && !(view === "goal" && !detail);
}

const GOAL_KEY = "mural.goal";
function loadGoal(): GoalPin | null {
  try {
    const raw = window.localStorage.getItem(GOAL_KEY);
    const p = raw ? (JSON.parse(raw) as Partial<GoalPin>) : null;
    return p?.workstream && p.id ? { workstream: p.workstream, id: p.id } : null;
  } catch {
    return null;
  }
}
function clearSavedGoal() {
  try {
    window.localStorage.removeItem(GOAL_KEY);
  } catch {
    // storage unavailable
  }
}
function saveGoal(g: GoalPin) {
  try {
    window.localStorage.setItem(GOAL_KEY, JSON.stringify({ workstream: g.workstream, id: g.id }));
  } catch {
    // storage unavailable
  }
}

export function App() {
  const { snapshot, reconnecting } = useMuralSnapshot();
  const initial = useMemo(() => routeToState(parseRoute(window.location.hash)), []);
  const [view, setView] = useState<View>(initial.view);
  const [activeWorkstream, setActiveWorkstream] = useState<string | undefined>(
    () => initial.workstream ?? loadWsFilter() ?? undefined,
  );
  const [detail, setDetail] = useState<DetailTarget | null>(initial.detail);
  const [wsFilter, setWsFilterState] = useState<string | null>(loadWsFilter);
  const setWsFilter = useCallback((ws: string | null) => {
    setWsFilterState(ws);
    saveWsFilter(ws);
    if (ws) setActiveWorkstream(ws);
  }, []);

  const outbox = useOutbox();
  const [outboxOpen, setOutboxOpen] = useState(false);

  const [goal, setGoal] = useState<GoalPin | null>(() => initial.goal ?? loadGoal());
  const route = formatRoute(stateToRoute(view, activeWorkstream, detail, goal));
  const goalPicks = useJson<GoalPick[]>("/api/goals");
  // Feeds the persistent FocusBar (status + progress) while outside the Goal board.
  // Re-read when mu moves in ANY workstream (a Goal's waves, delegates and close records live
  // in scratch and elsewhere) or the Goal page wrote to it.
  const [goalRev, setGoalRev] = useState(0);
  const muKey = muSeqKey(snapshot?.workstreams);
  const [forkTick, setForkTick] = useState(0);
  const goalRes = useJson<GoalData>(
    goal
      ? `/api/goals/${encodeURIComponent(goal.workstream)}/${encodeURIComponent(goal.id)}`
      : null,
    `${muKey}:${goalRev}:${forkTick}`,
  );
  const goalData =
    goal && goalRes.state === "ok" && goalRes.data.goalKey === `${goal.workstream}/${goal.id}`
      ? goalRes.data
      : undefined;
  // A fork arm's answer moves no mu state: re-read the pinned Goal while it has fork sets.
  const forkPoll = useForkPoll(goalData);
  useEffect(() => setForkTick(forkPoll), [forkPoll]);
  const setCards = useSetCards(goalData);
  const allCandidates = goalPicks.state === "ok" ? goalPicks.data : [];
  const candidates = useMemo(
    () => filterGoalsByWs(allCandidates, wsFilter),
    [allCandidates, wsFilter],
  );
  useEffect(() => {
    if (goal) saveGoal(goal);
  }, [goal]);
  // Drop a stale pin (goal gone / workstream torn down: a confirmed 404 for *this* goal) or
  // one outside the active workstream filter. Transient errors (restart, 5xx) keep the pin.
  const goalGone = !!goal && goalRes.state === "error" && goalRes.status === 404;
  const goalFiltered = !!goal && !!wsFilter && goal.workstream !== wsFilter;
  useEffect(() => {
    if (!goalGone && !goalFiltered) return;
    clearSavedGoal();
    setGoal(null);
  }, [goalGone, goalFiltered]);
  const nav = useRef<NavHistory>(createHistory(route));
  const [, bump] = useState(0);

  // State -> history: record every route change (skipped when it came from popstate).
  useEffect(() => {
    const h = nav.current;
    if (h.entries[h.index]?.route === route) return;
    nav.current = pushEntry(h, route);
    window.history.pushState({ muralIdx: nav.current.index }, "", `#${route}`);
    bump((n) => n + 1);
  }, [route]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount only
  useEffect(() => {
    window.history.replaceState({ muralIdx: 0 }, "", `#${route}`);
  }, []);
  // One global dialog at a time: the palette and help can never stack.
  const [dialog, setDialog] = useState<"palette" | "help" | null>(null);
  const palette = dialog === "palette";
  const help = dialog === "help";
  // Help is an Esc layer too, so it closes before anything opened beneath it.
  useEscapeCapture(help, () => setDialog(null));
  const [uiScale, setUiScale] = useState<number>(() => {
    try {
      const saved = Number(globalThis.localStorage?.getItem("mural:ui-scale"));
      if (Number.isFinite(saved) && saved >= 90 && saved <= 150) return saved;
    } catch {
      // ignore storage errors
    }
    return 110;
  });

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.style.fontSize = `${uiScale}%`;
    }
    try {
      globalThis.localStorage?.setItem("mural:ui-scale", String(uiScale));
    } catch {
      // ignore storage errors
    }
  }, [uiScale]);

  const adjustUiScale = useCallback(
    (delta: number) => setUiScale((s) => Math.max(90, Math.min(150, s + delta))),
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialog((d) => (d === "palette" ? null : "palette"));
      } else if (e.key === "?" && !isTypingTarget(e.target) && (help || !modalOpen())) {
        setDialog((d) => (d === "help" ? null : "help"));
      } else if (e.key === "Escape" && !isTypingTarget(e.target)) {
        if (help) setDialog(null);
        else if (detail) setDetail(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help, detail]);

  const allNext = snapshot?.next ?? [];
  const allAgents = snapshot?.agents ?? [];
  const next = useMemo(() => filterNextByWs(allNext, wsFilter), [allNext, wsFilter]);
  const agents = useMemo(() => filterAgentsByWs(allAgents, wsFilter), [allAgents, wsFilter]);
  const scopedOutbox = useMemo(
    () => scopeOutbox(outbox.items, allAgents, wsFilter),
    [outbox.items, allAgents, wsFilter],
  );
  const workstreams = snapshot?.workstreams ?? [];
  const graphCount = workstreams.length;

  // Deep links / reloads: bind the thread as soon as (and while) the snapshot knows its agent.
  useEffect(() => {
    if (!snapshot) return;
    setDetail((d) => (d?.kind === "thread" ? enrichThread(d, snapshot.agents, snapshot.next) : d));
  }, [snapshot]);

  // Per-thread drafts move into the global outbox once their thread is no longer on screen.
  const threadOpen = detail?.kind === "thread";
  const { get: getOutbox, set: setOutbox } = outbox;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-check when leaving a thread or opening the outbox
  useEffect(() => {
    if (threadOpen) return;
    const before = getOutbox();
    const after = migrateLegacy(before);
    if (after !== before) setOutbox(after);
  }, [threadOpen, outboxOpen, getOutbox, setOutbox]);
  const addTaskComment = useCallback(
    (item: OutboxItem) => setOutbox(addDraft(getOutbox(), item)),
    [getOutbox, setOutbox],
  );

  const findAgent = useCallback((idOrKey?: string) => lookupAgent(allAgents, idOrKey), [allAgents]);

  /** Steering props for a thread (full view or Goal peek): target, jump, binding, blocked. */
  const steerFor = useCallback(
    (sessionKey: string, given?: SessionBinding): ThreadSteer => {
      const agent = findAgent(sessionKey);
      const target = agent ? actionTargetForAgent(agent) : undefined;
      const binding = given ?? (agent ? bindingFromAgent(agent, sessionKey) : undefined);
      return {
        ...(binding ? { binding } : {}),
        ...(target ? { target } : {}),
        ...(agent?.jumpTarget ? { jumpTarget: agent.jumpTarget } : {}),
        blocked:
          agent?.state === "blocked" || agent?.state === "permission" || agent?.state === "input",
      };
    },
    [findAgent],
  );

  const openSession = useCallback(
    (
      sessionKey: string,
      given?: SessionBinding,
      extra?: { workstream?: string; current?: string; turn?: string; branch?: string },
    ) => {
      const steer = steerFor(sessionKey, given);
      const parsed = splitTaskKey(steer.binding?.taskKey ?? undefined);
      setDetail({
        kind: "thread",
        sessionKey,
        ...steer,
        ...(extra?.workstream || parsed
          ? { workstream: extra?.workstream ?? (parsed?.workstream as string) }
          : {}),
        ...(extra?.current || parsed ? { current: extra?.current ?? (parsed?.id as string) } : {}),
        ...(extra?.turn ? { turn: extra.turn } : {}),
        ...(extra?.branch ? { branch: extra.branch } : {}),
      });
    },
    [steerFor],
  );

  // Browser Back/Forward (also what Alt+[ / Alt+] trigger): restore state from the hash.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const r = formatRoute(parseRoute(window.location.hash));
      const idx = (e.state as { muralIdx?: number } | null)?.muralIdx;
      let h = nav.current;
      if (typeof idx === "number" && h.entries[idx]?.route === r) h = { ...h, index: idx };
      else h = pushEntry(h, r);
      nav.current = h;
      const st = routeToState(parseRoute(window.location.hash));
      setView(st.view);
      setActiveWorkstream(st.workstream);
      if (st.goal) setGoal(st.goal);
      if (st.detail?.kind === "thread")
        openSession(st.detail.sessionKey, undefined, {
          ...(st.detail.turn ? { turn: st.detail.turn } : {}),
          ...(st.detail.branch ? { branch: st.detail.branch } : {}),
        });
      else setDetail(st.detail);
      bump((n) => n + 1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [openSession]);

  const goBack = useCallback(() => {
    if (canBack(nav.current)) window.history.back();
  }, []);
  const goForward = useCallback(() => {
    if (canForward(nav.current)) window.history.forward();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = historyKey(e);
      if (!k) return;
      e.preventDefault();
      if (k === "back") goBack();
      else goForward();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goBack, goForward]);

  const openTask = useCallback((taskKey: string) => {
    const parsed = splitTaskKey(taskKey);
    if (!parsed) return;
    setDetail({ kind: "task", workstream: parsed.workstream, id: parsed.id });
  }, []);

  const onOpenNext = useCallback(
    (item: NextItem) => {
      if (item.sessionKey) {
        const parsed = splitTaskKey(item.taskKey);
        const agent = findAgent(item.sessionKey);
        const target = agent
          ? actionTargetForAgent(agent)
          : item.jumpTarget
            ? { kind: "murmur" as const, jumpTarget: item.jumpTarget }
            : undefined;
        const binding = agent ? bindingFromAgent(agent, item.sessionKey) : undefined;
        setDetail({
          kind: "thread",
          sessionKey: item.sessionKey,
          ...(binding ? { binding } : {}),
          ...(target ? { target } : {}),
          ...(item.jumpTarget ? { jumpTarget: item.jumpTarget } : {}),
          blocked: item.kind === "permission" || item.kind === "input" || item.kind === "blocked",
          ...(parsed ? { workstream: parsed.workstream, current: parsed.id } : {}),
        });
        return;
      }
      if (item.taskKey) {
        openTask(item.taskKey);
      }
    },
    [findAgent, openTask],
  );

  const onOpenNode = useCallback(
    (node: WorkNode) => {
      const parsed = splitTaskKey(node.key);
      if (parsed) graphState.setSelected(parsed.workstream, node.key);
      const activeBinding = node.sessionBindings.find((b) => b.active) ?? node.sessionBindings[0];
      if (activeBinding) {
        const agent = findAgent(activeBinding.sessionKey);
        const target = agent ? actionTargetForAgent(agent) : undefined;
        setDetail({
          kind: "thread",
          sessionKey: activeBinding.sessionKey,
          binding: activeBinding,
          ...(target ? { target } : {}),
          ...(agent?.jumpTarget ? { jumpTarget: agent.jumpTarget } : {}),
          ...(parsed ? { workstream: parsed.workstream, current: node.id } : {}),
          unblocks: node.unblocksCount,
        });
        return;
      }
      if (parsed) {
        setDetail({
          kind: "task",
          workstream: parsed.workstream,
          id: parsed.id,
          bindings: node.sessionBindings,
        });
      }
    },
    [findAgent],
  );

  const onNextAction = useCallback(
    async (
      item: NextItem,
      action: NextItem["actions"][number],
    ): Promise<ActionResult | undefined> => {
      const agent = findAgent(item.sessionKey);
      const target = agent
        ? actionTargetForAgent(agent)
        : item.jumpTarget
          ? { kind: "murmur" as const, jumpTarget: item.jumpTarget }
          : undefined;
      const plan = planNextAction(item, action, target);
      if (!plan) return undefined;
      if (plan.kind === "post") return postAction(plan.path, plan.body);
      if (plan.kind === "open_task" && item.taskKey) openTask(item.taskKey);
      else onOpenNext(item);
      return undefined;
    },
    [findAgent, openTask, onOpenNext],
  );

  const onSwitchView = useCallback((nextView: View) => {
    setDetail(null);
    setView(nextView);
  }, []);

  const openGoal = useCallback((workstream: string, id: string) => {
    setGoal({ workstream, id });
    setDetail(null);
    setView("goal");
  }, []);
  const showAllGoals = useCallback(() => {
    clearSavedGoal();
    setGoal(null);
    setDetail(null);
    setView("goal");
  }, []);
  const openJoin = useCallback((c: SetCard) => {
    setGoal({ workstream: c.workstream, id: c.goal, review: c.set.id });
    setDetail(null);
    setView("goal");
  }, []);
  const returnToGoal = useCallback(() => {
    if (goal) openGoal(goal.workstream, goal.id);
  }, [goal, openGoal]);
  // `u`: back to the pinned Goal from anywhere (GoalView binds `u`/`g` itself).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "u" ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        isTypingTarget(e.target) ||
        modalOpen() ||
        escapeLayerOpen()
      )
        return;
      if (palette || help || !canReturnToGoal(goal, view, detail)) return;
      returnToGoal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette, help, goal, view, detail, returnToGoal]);

  // `g n|a|g|o`: direct tab switch (1s window). Plain `g` is never consumed, so Thread/Goal `g` still works.
  useEffect(() => {
    let chord = IDLE_CHORD;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || isTypingTarget(e.target)) return;
      // Behind any open Esc layer (a popup, a dialog, an open Join Review) the single-key
      // chords stand down: their second keys are that layer's own keys.
      if (e.key.length !== 1 || palette || help || modalOpen() || escapeLayerOpen()) {
        chord = IDLE_CHORD;
        return;
      }
      const step = chordStep(chord, e.key, Date.now());
      chord = step.state;
      clearTimeout(timer);
      if (chord.armedAt !== null) timer = setTimeout(() => (chord = IDLE_CHORD), CHORD_MS);
      if (!step.view) return;
      e.preventDefault();
      if (step.view === "goal" && goal) returnToGoal();
      else onSwitchView(step.view);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [palette, help, goal, returnToGoal, onSwitchView]);

  const onOpenGraph = useCallback(
    (ws: string, focus?: string) => {
      // Returning from a thread/task: highlight the node we came from.
      if (focus) graphState.setSelected(ws, focus);
      else if (detail?.kind === "thread" && detail.workstream === ws && detail.current)
        graphState.setSelected(ws, `${ws}/${detail.current}`);
      else if (detail?.kind === "task" && detail.workstream === ws)
        graphState.setSelected(ws, `${ws}/${detail.id}`);
      setActiveWorkstream(ws);
      setDetail(null);
      setView("graph");
    },
    [detail],
  );

  const items = useMemo<PaletteItem[]>(
    () => [
      { id: "v:next", label: "Go to Next", hint: "view", run: () => onSwitchView("next") },
      { id: "v:agents", label: "Go to Agents", hint: "view", run: () => onSwitchView("agents") },
      { id: "v:graph", label: "Go to Graph", hint: "view", run: () => onSwitchView("graph") },
      { id: "v:goal", label: "Go to Goal", hint: "view", run: () => onSwitchView("goal") },
      ...candidates.slice(0, 100).map((c) => ({
        id: `g:${c.key}`,
        label: `Goal: ${c.key} — ${c.title}`,
        hint: `goal · ${c.blockers} blockers`,
        type: "task" as const,
        keywords: c.title,
        run: () => openGoal(c.workstream, c.id),
      })),
      ...workstreams.map((w) => ({
        id: `wf:${w.name}`,
        label: `Filter workstream: ${w.name}`,
        hint: "filter",
        run: () => setWsFilter(w.name),
      })),
      ...(wsFilter
        ? [
            {
              id: "wf:clear",
              label: "Clear workstream filter",
              hint: "filter",
              run: () => setWsFilter(null),
            },
          ]
        : []),
      { id: "help", label: "Show keyboard shortcuts", hint: "?", run: () => setDialog("help") },
      ...workstreams.map((w) => ({
        id: `ws:${w.name}`,
        label: `Graph: ${w.name}`,
        hint: "workstream",
        run: () => onOpenGraph(w.name),
      })),
      ...next.map((i) => ({
        id: `n:${i.id}`,
        label: i.title,
        hint: `next · ${i.kind}`,
        keywords: `${i.summary} ${i.workstream ?? ""} ${i.taskKey ?? ""}`,
        run: () => onOpenNext(i),
      })),
      ...agents.map((a) => ({
        id: `a:${a.id}`,
        label: a.name,
        hint: `agent · ${a.harness} · ${a.state}`,
        keywords: `${a.host ?? ""} ${a.workstream ?? ""} ${a.taskKey ?? ""}`,
        run: () => openSession(a.sessionKey ?? a.id),
      })),
    ],
    [
      next,
      agents,
      workstreams,
      candidates,
      onSwitchView,
      onOpenGraph,
      onOpenNext,
      openSession,
      openGoal,
      wsFilter,
      setWsFilter,
    ],
  );

  const keysEnabled = !palette && !help && !outboxOpen;

  return (
    <div className="flex h-screen flex-col bg-[#0e0f12] bg-[radial-gradient(#2a2d35_1px,transparent_1px)] [background-size:20px_20px] text-zinc-200">
      <TopBar
        view={view}
        onView={(v) => (v === "goal" && goal ? returnToGoal() : onSwitchView(v))}
        nextCount={next.length + setCards.length}
        agentsCount={agents.length}
        graphCount={graphCount}
        health={snapshot?.health}
        reconnecting={reconnecting}
        onPalette={() => setDialog("palette")}
        canBack={canBack(nav.current)}
        canForward={canForward(nav.current)}
        onBack={goBack}
        onForward={goForward}
        uiScale={uiScale}
        onUiScale={adjustUiScale}
        workstreams={workstreams.map((w) => w.name)}
        wsFilter={wsFilter}
        onWsFilter={setWsFilter}
        outboxCount={pendingCount(scopedOutbox)}
        outboxOpen={outboxOpen}
        onOutbox={() => setOutboxOpen((o) => !o)}
      />
      {goal && (view !== "goal" || detail) && (
        <FocusBar
          workstream={goal.workstream}
          id={goal.id}
          data={goalData}
          onAllGoals={showAllGoals}
          onReturn={returnToGoal}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <main
          className={`min-w-0 flex-1 ${detail?.kind === "thread" || view === "graph" || view === "goal" ? "overflow-hidden" : "overflow-y-auto overflow-x-hidden"}`}
        >
          {detail?.kind === "thread" ? (
            <ThreadView
              key={detail.sessionKey}
              sessionKey={detail.sessionKey}
              binding={detail.binding}
              target={detail.target}
              jumpTarget={detail.jumpTarget}
              blocked={detail.blocked ?? false}
              telemetry={findAgent(detail.sessionKey)?.telemetry}
              agentState={findAgent(detail.sessionKey)?.state}
              agentRole={findAgent(detail.sessionKey)?.role}
              goal={goal ? { workstream: goal.workstream, id: goal.id } : undefined}
              refreshKey={muKey}
              crumbs={
                detail.workstream && detail.current
                  ? {
                      workstream: detail.workstream,
                      current: detail.current,
                      ...(detail.unblocks !== undefined ? { unblocks: detail.unblocks } : {}),
                    }
                  : undefined
              }
              onOpenTask={openTask}
              onOpenGraph={onOpenGraph}
              onOpenSession={openSession}
              turn={detail.turn}
              {...(detail.branch ? { initialLeafId: detail.branch } : {})}
              onTurnChange={(turn) => setDetail((d) => (d?.kind === "thread" ? { ...d, turn } : d))}
              onBack={() => (canBack(nav.current) ? goBack() : setDetail(null))}
            />
          ) : detail?.kind === "task" ? (
            <TaskDetailView
              workstream={detail.workstream}
              id={detail.id}
              refreshKey={muKey}
              {...(detail.bindings ? { bindings: detail.bindings } : {})}
              onOpenSession={openSession}
              onOpenGraph={onOpenGraph}
              onComment={addTaskComment}
            />
          ) : view === "goal" ? (
            goal ? (
              <GoalView
                key={`${goal.workstream}/${goal.id}`}
                workstream={goal.workstream}
                id={goal.id}
                review={goal.review}
                onReviewLeft={() =>
                  setGoal((g) => {
                    if (!g?.review) return g;
                    const { review: _r, ...rest } = g;
                    return rest;
                  })
                }
                selected={goal.selected}
                agents={allAgents}
                steerFor={steerFor}
                keysEnabled={keysEnabled}
                refreshKey={muKey}
                onChanged={() => setGoalRev((n) => n + 1)}
                onSelect={(selected) => setGoal((g) => (g ? { ...g, selected } : g))}
                onAllGoals={showAllGoals}
                onOpenTask={openTask}
                onOpenSession={(sessionKey, turn) =>
                  openSession(sessionKey, undefined, turn ? { turn } : undefined)
                }
              />
            ) : (
              <GoalPicker candidates={candidates} onPick={openGoal} keysEnabled={keysEnabled} />
            )
          ) : view === "next" ? (
            <NextView
              items={next}
              onOpen={onOpenNext}
              onAction={onNextAction}
              keysEnabled={keysEnabled}
              sets={setCards}
              onJoin={openJoin}
            />
          ) : view === "agents" ? (
            <AgentsView
              agents={agents}
              onOpen={(a) => openSession(a.sessionKey ?? a.id)}
              keysEnabled={keysEnabled}
            />
          ) : (
            <Suspense fallback={<p className="p-4 text-sm text-zinc-500">Loading graph…</p>}>
              <GraphView
                workstreams={workstreams}
                agents={agents}
                {...(wsFilter || activeWorkstream
                  ? { workstream: wsFilter ?? activeWorkstream }
                  : {})}
                onWorkstreamChange={(ws) => {
                  setActiveWorkstream(ws);
                  if (wsFilter) setWsFilter(ws);
                }}
                onOpen={onOpenNode}
                onBranch={onOpenNode}
                keysEnabled={keysEnabled}
              />
            </Suspense>
          )}
        </main>
        {outboxOpen && (
          <ReviewOutbox
            items={scopedOutbox}
            agents={allAgents}
            get={outbox.get}
            set={outbox.set}
            onClose={() => setOutboxOpen(false)}
          />
        )}
      </div>
      <CommandPalette open={palette} items={items} onClose={() => setDialog(null)} />
      <ShortcutHelp open={help} onClose={() => setDialog(null)} />
    </div>
  );
}
