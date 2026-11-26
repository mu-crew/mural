// Pure DAG context for the Thread strip, Lineage tab and inline task-id linking.
import type { SessionBinding, WorkGraph, WorkNode } from "../../shared/types";

export interface DagLink {
  key: string;
  label: string;
  title: string;
  status: string;
  sessionKey?: string;
  kind: "task" | "delegate" | "attempt";
  verdict?: "confirmed" | "refuted" | "refused" | "pending";
  /** Binding of `sessionKey`, so the thread opens with its DAG context. */
  binding?: SessionBinding;
}

export interface DagContext {
  workstream: string | null;
  task: { key: string; id: string; title: string; status: string; substate: string } | null;
  blockedBy: DagLink[];
  unblocks: DagLink[];
  delegates: DagLink[];
  attempts: DagLink[];
}

const activeSession = (n: WorkNode) =>
  (n.sessionBindings.find((b) => b.active) ?? n.sessionBindings[0])?.sessionKey;

function link(n: WorkNode, kind: DagLink["kind"]): DagLink {
  const b = n.sessionBindings.find((x) => x.active) ?? n.sessionBindings[0];
  const sessionKey = b?.sessionKey;
  return {
    ...(b ? { binding: b } : {}),
    key: n.key,
    label: n.id,
    title: `${n.title} (${n.status})`,
    status: n.status,
    kind,
    ...(sessionKey ? { sessionKey } : {}),
  };
}

export function splitKey(taskKey: string | null | undefined) {
  if (!taskKey) return null;
  const i = taskKey.indexOf("/");
  return i > 0 && i < taskKey.length - 1
    ? { workstream: taskKey.slice(0, i), id: taskKey.slice(i + 1) }
    : null;
}

const VERDICTS = ["confirmed", "refuted", "refused"] as const;

/** Verdict of a delegate node: its settled substate/status, else pending while it is still running. */
function delegateVerdict(n: WorkNode): DagLink["verdict"] | undefined {
  for (const raw of [n.substate, n.status]) {
    const v = VERDICTS.find((x) => x === raw?.toLowerCase());
    if (v) return v;
  }
  return n.status.toLowerCase() === "closed" ? undefined : "pending";
}

export function buildDagContext(
  graph: WorkGraph | undefined,
  binding: SessionBinding | undefined,
): DagContext {
  const parsed = splitKey(binding?.taskKey);
  const empty: DagContext = {
    workstream: parsed?.workstream ?? graph?.workstream ?? null,
    task: null,
    blockedBy: [],
    unblocks: [],
    delegates: [],
    attempts: [],
  };
  if (!binding?.taskKey) return empty;
  const node = graph?.nodes.find((n) => n.key === binding.taskKey);
  if (!graph || !node) {
    return parsed
      ? {
          ...empty,
          task: { key: binding.taskKey, id: parsed.id, title: parsed.id, status: "", substate: "" },
        }
      : empty;
  }
  const byKey = new Map(graph.nodes.map((n) => [n.key, n]));
  const out: DagContext = {
    ...empty,
    task: {
      key: node.key,
      id: node.id,
      title: node.title,
      status: node.status,
      substate: node.substate,
    },
  };
  for (const e of graph.edges) {
    const other = byKey.get(e.to === node.key ? e.from : e.to);
    if (!other) continue;
    if (e.kind === "blocks" && e.to === node.key) out.blockedBy.push(link(other, "task"));
    else if (e.kind === "blocks" && e.from === node.key) out.unblocks.push(link(other, "task"));
    else if (
      (e.kind === "judges" && e.to === node.key) ||
      (e.kind === "spawned" && e.from === node.key)
    ) {
      const l = link(other, "delegate");
      const verdict = delegateVerdict(other);
      out.delegates.push(verdict ? { ...l, verdict } : l);
    }
  }
  out.attempts = node.sessionBindings
    .filter((b) => b.sessionKey !== binding.sessionKey)
    .map((b, i) => ({
      key: node.key,
      label: `#${i + 1}`,
      title: `${b.role} · ${b.harness}${b.active ? " (active)" : ""}`,
      status: b.active ? "running" : "closed",
      sessionKey: b.sessionKey,
      binding: b,
      kind: "attempt" as const,
    }));
  return out;
}

export interface LineageNode {
  key: string;
  id: string;
  title: string;
  status: string;
  depth: number;
  sessionKey?: string;
}
export interface LineageModel {
  focus: string;
  ancestors: LineageNode[];
  siblings: LineageNode[];
  children: LineageNode[];
}

function walk(graph: WorkGraph, start: string, dir: "up" | "down", maxDepth: number) {
  const byKey = new Map(graph.nodes.map((n) => [n.key, n]));
  const seen = new Set([start]);
  const out: LineageNode[] = [];
  let frontier = [start];
  for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
    const next: string[] = [];
    for (const k of frontier)
      for (const e of graph.edges) {
        if (e.kind !== "blocks") continue;
        const other = dir === "up" ? (e.to === k ? e.from : null) : e.from === k ? e.to : null;
        const n = other && !seen.has(other) ? byKey.get(other) : undefined;
        if (!n) continue;
        seen.add(n.key);
        next.push(n.key);
        const sk = activeSession(n);
        out.push({
          key: n.key,
          id: n.id,
          title: n.title,
          status: n.status,
          depth,
          ...(sk ? { sessionKey: sk } : {}),
        });
      }
    frontier = next;
  }
  return out;
}

export function buildLineage(graph: WorkGraph, taskKey: string): LineageModel {
  const ancestors = walk(graph, taskKey, "up", 3);
  const children = walk(graph, taskKey, "down", 3);
  const direct = new Set(ancestors.filter((a) => a.depth === 1).map((a) => a.key));
  const exclude = new Set([taskKey, ...ancestors.map((a) => a.key), ...children.map((c) => c.key)]);
  const siblings: LineageNode[] = [];
  for (const e of graph.edges)
    if (e.kind === "blocks" && direct.has(e.from) && !exclude.has(e.to)) {
      const n = graph.nodes.find((x) => x.key === e.to);
      if (n && !siblings.some((s) => s.key === n.key))
        siblings.push({ key: n.key, id: n.id, title: n.title, status: n.status, depth: 1 });
    }
  return { focus: taskKey, ancestors, siblings, children };
}

// ---- inline `<task_id>` linking ------------------------------------------

export interface TaskRefMap {
  /** token (bare id or `ws/id`) -> task key */
  tokens: Map<string, string>;
  /** task key -> tooltip */
  titles: Map<string, string>;
}

export function buildTaskRefMap(graph: WorkGraph | undefined): TaskRefMap {
  const tokens = new Map<string, string>();
  const titles = new Map<string, string>();
  for (const n of graph?.nodes ?? []) {
    if (n.kind !== "task") continue;
    tokens.set(n.id, n.key);
    tokens.set(n.key, n.key);
    titles.set(n.key, `${n.title} (${n.status})`);
  }
  return { tokens, titles };
}

export type RefPart = string | { ref: string; taskKey: string };

const MAX_LINKABLE = 20_000;
const TOKEN = /(?<![\w./-])[\w-]+(?:\/[\w-]+)?(?!\w|[/-]|\.\w)/g;

/** Splits prose into text and exact known task-id refs; never guesses. */
export function splitTaskRefs(text: string, tokens: Map<string, string>): RefPart[] {
  if (tokens.size === 0 || text.length > MAX_LINKABLE) return [text];
  const parts: RefPart[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const taskKey = tokens.get(m[0]);
    if (!taskKey) continue;
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push({ ref: m[0], taskKey });
    last = m.index + m[0].length;
  }
  if (last === 0) return [text];
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
