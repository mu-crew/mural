// Pure Goal layout (graph-spec Q1): display-only transitive reduction, Git-log lane gutter,
// compressed depth rails, the bounded Topology Strip and the failure-first Wave Roster.
// Deterministic: every ordering is keyed on node id, nothing is persisted.

import type { GoalWave, ReturnPort, WorkEdge, WorkNode } from "../../shared/types";
import { layoutGraph } from "./graph-layout";

export const STRIP_BUDGET = { nodes: 16, edges: 24 } as const;
export const STRIP_BUDGET_EXPANDED = { nodes: 25, edges: 40 } as const;
export const GUTTER_LANES = 8;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** `blocks` edges between known keys, deduped and sorted (from = blocker, to = dependent). */
function blocksOnly(keys: ReadonlySet<string>, edges: readonly WorkEdge[]): WorkEdge[] {
  const seen = new Set<string>();
  const out: WorkEdge[] = [];
  for (const e of edges) {
    if (e.kind !== "blocks" || e.from === e.to || !keys.has(e.from) || !keys.has(e.to)) continue;
    const id = `${e.from}\0${e.to}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(e);
  }
  return out.sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to));
}

function adjacency(edges: readonly WorkEdge[]) {
  const dependents = new Map<string, string[]>();
  const blockers = new Map<string, string[]>();
  for (const e of edges) {
    const d = dependents.get(e.from);
    if (d) d.push(e.to);
    else dependents.set(e.from, [e.to]);
    const b = blockers.get(e.to);
    if (b) b.push(e.from);
    else blockers.set(e.to, [e.from]);
  }
  return { dependents, blockers };
}

/**
 * Display-only transitive reduction of the `blocks` DAG: an edge a→b is dropped when b is
 * still reachable from a another way. Full edges stay in the data (drill-down). Edges inside
 * a cycle are never dropped.
 */
export function reduceBlocks(
  keys: readonly string[],
  edges: readonly WorkEdge[],
): { reduced: WorkEdge[]; hidden: number } {
  const all = blocksOnly(new Set(keys), edges);
  const { dependents } = adjacency(all);
  const reaches = (from: string, to: string, skip: WorkEdge): boolean => {
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
      const k = stack.pop() as string;
      for (const n of dependents.get(k) ?? []) {
        if (k === skip.from && n === skip.to) continue;
        if (n === to) return true;
        if (!seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    return false;
  };
  const reduced = all.filter((e) => !(reaches(e.from, e.to, e) && !reaches(e.to, e.from, e)));
  return { reduced, hidden: all.length - reduced.length };
}

/** Shortest hops from every cone node to `goal` (following blocker → dependent). */
export function hopsToGoal(goal: string, edges: readonly WorkEdge[]): Map<string, number> {
  const { blockers } = adjacency(edges);
  const hops = new Map([[goal, 0]]);
  let frontier = [goal];
  while (frontier.length) {
    const next: string[] = [];
    for (const k of frontier)
      for (const b of blockers.get(k) ?? [])
        if (!hops.has(b)) {
          hops.set(b, (hops.get(k) as number) + 1);
          next.push(b);
        }
    frontier = next.sort(cmp);
  }
  return hops;
}

/** Compressed depth rail: up to 5 dots, then `·····+N`. */
export function depthRail(depth: number): string {
  return depth <= 5 ? "·".repeat(depth) : `·····+${depth - 5}`;
}

export interface GutterGeom {
  col: number;
  pass: number[];
  merged: number[];
  spawned: number[];
  incoming: boolean;
  outgoing: boolean;
  overflow: boolean;
}

export interface OutlineRow {
  key: string;
  node: WorkNode;
  /** Longest reduced path to the goal. */
  depth: number;
  rail: string;
  /** Fixed-width Git-log lane gutter (`GUTTER_LANES * 2` chars). */
  gutter: string;
  /** Vector lane geometry for crisp SVG Git-graph rendering. */
  gutterGeom: GutterGeom;
  /** Shortest hops to the goal. */
  hops: number;
  /** Direct reduced blockers / dependants. */
  blockers: number;
  dependants: number;
}

export interface Outline {
  rows: OutlineRow[];
  reduced: WorkEdge[];
  hiddenEdges: number;
  hops: Map<string, number>;
}

/** Goal first, then blockers; each task exactly once (a hub is one row, never nested copies). */
export function buildOutline(
  goalKey: string,
  nodes: readonly WorkNode[],
  edges: readonly WorkEdge[],
): Outline {
  const tasks = new Map(nodes.filter((n) => n.kind === "task").map((n) => [n.key, n]));
  const { reduced, hidden } = reduceBlocks([...tasks.keys()], edges);
  const { dependents, blockers } = adjacency(reduced);
  const hops = hopsToGoal(goalKey, reduced);

  // Kahn from the goal: a node is ready when all its dependents are placed.
  const pending = new Map<string, number>();
  for (const k of tasks.keys()) pending.set(k, (dependents.get(k) ?? []).length);
  const order: string[] = [];
  const depth = new Map<string, number>();
  const placed = new Set<string>();
  const ready: string[] = [...tasks.keys()].filter((k) => pending.get(k) === 0).sort(cmp);
  if (tasks.has(goalKey) && !ready.includes(goalKey)) ready.unshift(goalKey);
  const place = (k: string) => {
    placed.add(k);
    order.push(k);
    if (!depth.has(k)) depth.set(k, 0);
    for (const b of [...(blockers.get(k) ?? [])].sort(cmp)) {
      depth.set(b, Math.max(depth.get(b) ?? 0, (depth.get(k) as number) + 1));
      const left = (pending.get(b) as number) - 1;
      pending.set(b, left);
      if (left === 0 && !placed.has(b)) {
        ready.push(b);
        ready.sort(cmp);
      }
    }
  };
  while (ready.length) place(ready.shift() as string);
  for (const k of [...tasks.keys()].sort(cmp)) if (!placed.has(k)) place(k); // cycles

  // Git-log lanes: a lane holds the blocker it is waiting to reach.
  const lanes: (string | null)[] = [];
  const rows: OutlineRow[] = [];
  for (const key of order) {
    const before = lanes.map((l) => l !== null);
    const mine = lanes.flatMap((l, i) => (l === key ? [i] : []));
    let col = mine[0];
    if (col === undefined) {
      col = lanes.indexOf(null);
      if (col < 0) col = lanes.length;
      lanes[col] = null;
    }
    const merged = new Set(mine.slice(1));
    for (const i of mine) lanes[i] = null;
    const spawned = new Set<number>();
    let first = true;
    for (const b of [...(blockers.get(key) ?? [])].sort(cmp)) {
      if (lanes.includes(b)) continue;
      let slot: number = first && lanes[col] === null ? col : lanes.indexOf(null);
      if (slot < 0) slot = lanes.length;
      lanes[slot] = b;
      if (slot !== col) spawned.add(slot);
      first = false;
    }
    const reach = Math.max(col, ...spawned);
    let gutter = "";
    for (let i = 0; i < GUTTER_LANES; i++) {
      let c = " ";
      if (i === col) c = spawned.size ? "├" : merged.size ? "├" : "●";
      else if (spawned.has(i)) c = "╮";
      else if (merged.has(i)) c = "╯";
      else if (before[i]) c = "│";
      gutter += c + (i >= col && i < reach ? "─" : " ");
    }
    if (lanes.length > GUTTER_LANES) gutter = `${gutter.slice(0, -2)}… `;
    const pass: number[] = [];
    for (let i = 0; i < Math.min(lanes.length, GUTTER_LANES); i++) {
      if (i !== col && before[i] && !merged.has(i)) pass.push(i);
    }
    const gutterGeom: GutterGeom = {
      col: Math.min(col, GUTTER_LANES - 1),
      pass,
      merged: [...merged].filter((i) => i < GUTTER_LANES),
      spawned: [...spawned].filter((i) => i < GUTTER_LANES),
      incoming: Boolean(before[col]),
      outgoing: lanes[col] !== null,
      overflow: lanes.length > GUTTER_LANES,
    };
    const node = tasks.get(key) as WorkNode;
    const d = depth.get(key) ?? 0;
    rows.push({
      key,
      node,
      depth: d,
      rail: depthRail(d),
      gutter,
      gutterGeom,
      hops: hops.get(key) ?? 0,
      blockers: (blockers.get(key) ?? []).length,
      dependants: (dependents.get(key) ?? []).length,
    });
  }
  return { rows, reduced, hiddenEdges: hidden, hops };
}

// ---- Topology Strip --------------------------------------------------------

export interface StripNode {
  key: string;
  label: string;
  kind: "task" | "bundle";
  status?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  selected: boolean;
  onPath: boolean;
  convergence: boolean;
  /** Bundle: members hidden behind it (outline drill-down). */
  members?: string[];
}

export interface StripLayout {
  nodes: StripNode[];
  edges: { from: string; to: string }[];
  width: number;
  height: number;
  budget: { nodes: number; edges: number };
  expanded: boolean;
  /** Hops from the selection to the goal (null: no selection / unreachable). */
  hops: number | null;
  /** Cone tasks folded into bundles. */
  hidden: number;
}

const SW = 168;
const SH = 38;
const SW_EXPANDED = 220;
const SH_EXPANDED = 50;

const stub = (key: string): WorkNode => ({
  key,
  id: key,
  title: "",
  kind: "task",
  status: "",
  substate: "",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 0,
});

/**
 * Deterministic, comparison-scoped strip: the selection's path to the goal, convergence points
 * and fork siblings, capped at `≤16 nodes / ≤24 edges` (`≤25 / ≤40` expanded). Everything else
 * folds into counted bundles named after the kept task they block.
 */
export function buildStrip(
  goalKey: string,
  nodes: readonly WorkNode[],
  edges: readonly WorkEdge[],
  selected: string | null,
  expanded = false,
): StripLayout {
  const budget = expanded ? STRIP_BUDGET_EXPANDED : STRIP_BUDGET;
  const tasks = new Map(nodes.filter((n) => n.kind === "task").map((n) => [n.key, n]));
  const { reduced } = reduceBlocks([...tasks.keys()], edges);
  const { dependents, blockers } = adjacency(reduced);
  const hops = hopsToGoal(goalKey, reduced);
  const sel = selected && tasks.has(selected) ? selected : null;

  const path: string[] = [];
  if (sel && hops.has(sel)) {
    for (let k = sel; ; ) {
      path.push(k);
      if (k === goalKey) break;
      const h = hops.get(k) as number;
      const nx = (dependents.get(k) ?? []).filter((d) => hops.get(d) === h - 1).sort(cmp)[0];
      if (!nx) break;
      k = nx;
    }
  }
  const byHops = (a: string, b: string) => (hops.get(a) ?? 1e9) - (hops.get(b) ?? 1e9) || cmp(a, b);
  const convergence = [...tasks.keys()]
    .filter((k) => (dependents.get(k) ?? []).length >= 2 || (blockers.get(k) ?? []).length >= 2)
    .sort(byHops);
  const siblings = sel
    ? [...new Set((dependents.get(sel) ?? []).flatMap((d) => blockers.get(d) ?? []))]
        .filter((k) => k !== sel)
        .sort(byHops)
    : [];
  const priority = [
    ...new Set([
      goalKey,
      ...(sel ? [sel] : []),
      ...[...path].sort(byHops),
      ...convergence,
      ...siblings,
      ...(sel ? [...(blockers.get(sel) ?? [])].sort(byHops) : []),
      ...(blockers.get(goalKey) ?? []).slice().sort(byHops),
      ...[...tasks.keys()].sort(byHops),
    ]),
  ].filter((k) => tasks.has(k));

  /** Quotient graph for a kept set: unkept tasks fold into a bundle per nearest kept dependent. */
  const quotient = (kept: ReadonlySet<string>) => {
    const anchor = new Map<string, string>();
    let frontier = [...kept].sort(cmp);
    for (const k of frontier) anchor.set(k, k);
    while (frontier.length) {
      const next: string[] = [];
      for (const k of frontier)
        for (const b of [...(blockers.get(k) ?? [])].sort(cmp))
          if (!anchor.has(b)) {
            anchor.set(b, anchor.get(k) as string);
            next.push(b);
          }
      frontier = next;
    }
    const rep = (k: string) => (kept.has(k) ? k : `bundle:${anchor.get(k) ?? "?"}`);
    const bundles = new Map<string, string[]>();
    for (const k of tasks.keys())
      if (!kept.has(k)) {
        const r = rep(k);
        const l = bundles.get(r);
        if (l) l.push(k);
        else bundles.set(r, [k]);
      }
    const qe = new Map<string, { from: string; to: string }>();
    for (const e of reduced) {
      const f = rep(e.from);
      const t = rep(e.to);
      if (f !== t) qe.set(`${f}\0${t}`, { from: f, to: t });
    }
    return { bundles, edges: [...qe.values()] };
  };

  const kept = new Set<string>();
  for (const k of priority) {
    if (kept.size >= budget.nodes) break;
    const trial = new Set(kept).add(k);
    const q = quotient(trial);
    if (trial.size + q.bundles.size <= budget.nodes && q.edges.length <= budget.edges) {
      kept.add(k);
    } else if (kept.size < 2) kept.add(k); // goal/selection are never dropped
  }
  const q = quotient(kept);

  const keys = [...kept, ...q.bundles.keys()].sort(cmp);
  const cardW = expanded ? SW_EXPANDED : SW;
  const cardH = expanded ? SH_EXPANDED : SH;
  const lay = layoutGraph(
    {
      nodes: keys.map(stub),
      edges: q.edges.map((e) => ({ from: e.from, to: e.to, kind: "blocks" as const })),
    },
    {
      cardW,
      cardH,
      nodesep: expanded ? 24 : 18,
      ranksep: expanded ? 44 : 34,
      umbrellaFan: Number.POSITIVE_INFINITY,
    },
  );
  const onPath = new Set(path);
  const conv = new Set(convergence);
  const outNodes: StripNode[] = keys.map((k) => {
    const p = lay.positions.get(k) ?? { x: 0, y: 0 };
    const members = q.bundles.get(k);
    const task = tasks.get(k);
    return {
      key: k,
      label: members
        ? `+${members.length} blocking ${(k.split("bundle:")[1] ?? "").split("/").pop()}`
        : (task?.id ?? k),
      kind: members ? ("bundle" as const) : ("task" as const),
      ...(task
        ? { status: task.substate && task.substate !== task.status ? task.substate : task.status }
        : {}),
      x: p.x,
      y: p.y,
      w: cardW,
      h: cardH,
      selected: k === sel,
      onPath: onPath.has(k),
      convergence: conv.has(k),
      ...(members ? { members: [...members].sort(cmp) } : {}),
    };
  });
  return {
    nodes: outNodes,
    edges: q.edges,
    width: lay.width,
    height: lay.height,
    budget,
    expanded,
    hops: sel ? (hops.get(sel) ?? null) : null,
    hidden: [...q.bundles.values()].reduce((s, m) => s + m.length, 0),
  };
}

// ---- Wave Roster -----------------------------------------------------------

export type RosterBucket =
  | "refuted"
  | "refused"
  | "failed"
  | "pending"
  | "unverified"
  | "answered"
  | "pruned"
  | "confirmed";
export const BUCKET_LABEL: Record<RosterBucket, string> = {
  refuted: "Refuted",
  refused: "Refused",
  failed: "Failed",
  pending: "Pending",
  unverified: "Unverified",
  answered: "● answered",
  pruned: "Pruned",
  confirmed: "Confirmed",
};
/** Failure-first. */
const BUCKET_ORDER: RosterBucket[] = [
  "refuted",
  "refused",
  "failed",
  "pending",
  "unverified",
  "answered",
  "pruned",
  "confirmed",
];

export function rosterBucket(c: GoalWave["calls"][number]): RosterBucket {
  if (c.pruned || c.state === "pruned") return "pruned";
  if (c.state === "refused") return "refused";
  if (c.state === "failed" || c.state === "cancelled") return "failed";
  if (c.state === "done" && c.verdict === "REFUTED") return "refuted";
  if (c.state === "done" && c.verdict === "CONFIRMED") return "confirmed";
  // Finished without a CONFIRMED/REFUTED verdict: never "Pending". No verdict at all is an
  // answer that exists (●), not UNVERIFIED.
  if (c.state === "done") return c.verdict ? "unverified" : "answered";
  return "pending";
}

export const isFailure = (b: RosterBucket) => b === "refuted" || b === "refused" || b === "failed";

export interface RosterRow {
  wave: GoalWave;
  call: GoalWave["calls"][number];
  bucket: RosterBucket;
  target: string;
  /** Exact `⇠` return for this call, when the caller transcript proves one. */
  returned?: ReturnPort;
}

export type RosterSort = "state" | "task" | "model";

export function rosterRows(
  waves: readonly GoalWave[],
  returns: readonly ReturnPort[],
  opts: { filter?: string; buckets?: ReadonlySet<RosterBucket>; sort?: RosterSort } = {},
): RosterRow[] {
  const byCall = new Map(returns.flatMap((r) => (r.callId ? [[r.callId, r] as const] : [])));
  const q = (opts.filter ?? "").trim().toLowerCase();
  const rows: RosterRow[] = [];
  for (const wave of waves)
    for (const call of wave.calls) {
      const bucket = rosterBucket(call);
      if (opts.buckets && opts.buckets.size > 0 && !opts.buckets.has(bucket)) continue;
      const target = call.targetTaskKey ?? call.taskKey;
      if (q && !`${target} ${call.taskKey} ${call.model ?? ""} ${bucket}`.toLowerCase().includes(q))
        continue;
      const returned = byCall.get(call.callId);
      rows.push({ wave, call, bucket, target, ...(returned ? { returned } : {}) });
    }
  const sort = opts.sort ?? "state";
  return rows.sort(
    (a, b) =>
      (sort === "state"
        ? BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket)
        : sort === "model"
          ? cmp(a.call.model ?? "", b.call.model ?? "")
          : 0) ||
      cmp(a.target, b.target) ||
      cmp(a.call.callId, b.call.callId),
  );
}

export function pageRows<T>(rows: readonly T[], page: number, size = 25): T[] {
  return rows.slice(page * size, (page + 1) * size);
}

export interface WaveSummary {
  calls: number;
  targets: number;
  failures: number;
  tally: Record<RosterBucket, number>;
}

export function waveSummary(w: GoalWave): WaveSummary {
  const tally = Object.fromEntries(BUCKET_ORDER.map((b) => [b, 0])) as Record<RosterBucket, number>;
  for (const c of w.calls) tally[rosterBucket(c)]++;
  return {
    calls: w.calls.length,
    targets: new Set(w.calls.map((c) => c.targetTaskKey ?? c.taskKey)).size,
    failures: tally.refuted + tally.refused + tally.failed,
    tally,
  };
}
