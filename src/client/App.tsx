import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ActionTarget,
  AgentSummary,
  NextItem,
  SessionBinding,
  WorkNode,
} from "../shared/types";
import { CommandPalette, type PaletteItem } from "./components/CommandPalette";
import { ShortcutHelp } from "./components/ShortcutHelp";
import { TopBar, type View } from "./components/TopBar";
import { useMuralSnapshot } from "./hooks/useMuralSnapshot";
import { postAction } from "./lib/api";
import { isTypingTarget } from "./lib/nav";
import { AgentsView } from "./views/AgentsView";
import { GraphView } from "./views/GraphView";
import { NextView } from "./views/NextView";
import { TaskDetailView } from "./views/TaskDetailView";
import { ThreadView } from "./views/ThreadView";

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

function splitTaskKey(taskKey?: string): { workstream: string; id: string } | null {
  if (!taskKey) return null;
  const idx = taskKey.indexOf("/");
  if (idx <= 0 || idx === taskKey.length - 1) return null;
  return { workstream: taskKey.slice(0, idx), id: taskKey.slice(idx + 1) };
}

export function App() {
  const { snapshot, reconnecting } = useMuralSnapshot();
  const [view, setView] = useState<View>("next");
  const [activeWorkstream, setActiveWorkstream] = useState<string | undefined>(undefined);
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "?" && !isTypingTarget(e.target)) {
        setHelp((h) => !h);
      } else if (e.key === "Escape" && !isTypingTarget(e.target)) {
        if (help) setHelp(false);
        else if (detail) setDetail(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help, detail]);

  const next = snapshot?.next ?? [];
  const agents = snapshot?.agents ?? [];
  const workstreams = snapshot?.workstreams ?? [];
  const graphCount = workstreams.length;

  const findAgent = useCallback((idOrKey?: string) => lookupAgent(agents, idOrKey), [agents]);

  const openSession = useCallback(
    (sessionKey: string, extra?: { workstream?: string; current?: string }) => {
      const agent = findAgent(sessionKey);
      const target = agent ? actionTargetForAgent(agent) : undefined;
      const binding = agent ? bindingFromAgent(agent, sessionKey) : undefined;
      setDetail({
        kind: "thread",
        sessionKey,
        ...(binding ? { binding } : {}),
        ...(target ? { target } : {}),
        ...(agent?.jumpTarget ? { jumpTarget: agent.jumpTarget } : {}),
        blocked:
          agent?.state === "blocked" || agent?.state === "permission" || agent?.state === "input",
        ...(extra?.workstream ? { workstream: extra.workstream } : {}),
        ...(extra?.current ? { current: extra.current } : {}),
      });
    },
    [findAgent],
  );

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
    (item: NextItem, action: NextItem["actions"][number]) => {
      const agent = findAgent(item.sessionKey);
      const target = agent
        ? actionTargetForAgent(agent)
        : item.jumpTarget
          ? { kind: "murmur" as const, jumpTarget: item.jumpTarget }
          : undefined;
      const plan = planNextAction(item, action, target);
      if (!plan) return;
      if (plan.kind === "post") void postAction(plan.path, plan.body);
      else if (plan.kind === "open_task" && item.taskKey) openTask(item.taskKey);
      else onOpenNext(item);
    },
    [findAgent, openTask, onOpenNext],
  );

  const onSwitchView = useCallback((nextView: View) => {
    setDetail(null);
    setView(nextView);
  }, []);

  const onOpenGraph = useCallback((ws: string) => {
    setActiveWorkstream(ws);
    setDetail(null);
    setView("graph");
  }, []);

  const items = useMemo<PaletteItem[]>(
    () => [
      { id: "v:next", label: "Go to Next", hint: "view", run: () => onSwitchView("next") },
      { id: "v:agents", label: "Go to Agents", hint: "view", run: () => onSwitchView("agents") },
      { id: "v:graph", label: "Go to Graph", hint: "view", run: () => onSwitchView("graph") },
      { id: "help", label: "Show keyboard shortcuts", hint: "?", run: () => setHelp(true) },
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
    [next, agents, workstreams, onSwitchView, onOpenGraph, onOpenNext, openSession],
  );

  const keysEnabled = !palette && !help;

  return (
    <div className="flex h-screen flex-col bg-[#0e0f12] bg-[radial-gradient(#2a2d35_1px,transparent_1px)] [background-size:20px_20px] text-zinc-200">
      <TopBar
        view={view}
        onView={onSwitchView}
        nextCount={next.length}
        agentsCount={agents.length}
        graphCount={graphCount}
        health={snapshot?.health}
        reconnecting={reconnecting}
        onPalette={() => setPalette(true)}
      />
      <main
        className={`flex-1 min-h-0 ${detail?.kind === "thread" || view === "graph" ? "overflow-hidden" : "overflow-y-auto overflow-x-hidden"}`}
      >
        {detail?.kind === "thread" ? (
          <ThreadView
            sessionKey={detail.sessionKey}
            binding={detail.binding}
            target={detail.target}
            jumpTarget={detail.jumpTarget}
            blocked={detail.blocked ?? false}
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
            onBack={() => setDetail(null)}
          />
        ) : detail?.kind === "task" ? (
          <TaskDetailView
            workstream={detail.workstream}
            id={detail.id}
            {...(detail.bindings ? { bindings: detail.bindings } : {})}
            onOpenSession={openSession}
            onOpenGraph={onOpenGraph}
          />
        ) : view === "next" ? (
          <NextView
            items={next}
            onOpen={onOpenNext}
            onAction={onNextAction}
            keysEnabled={keysEnabled}
          />
        ) : view === "agents" ? (
          <AgentsView
            agents={agents}
            onOpen={(a) => openSession(a.sessionKey ?? a.id)}
            keysEnabled={keysEnabled}
          />
        ) : (
          <GraphView
            workstreams={workstreams}
            {...(activeWorkstream ? { workstream: activeWorkstream } : {})}
            onOpen={onOpenNode}
            onBranch={onOpenNode}
            keysEnabled={keysEnabled}
          />
        )}
      </main>
      <CommandPalette open={palette} items={items} onClose={() => setPalette(false)} />
      <ShortcutHelp open={help} onClose={() => setHelp(false)} />
    </div>
  );
}
