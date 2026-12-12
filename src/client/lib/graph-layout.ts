import dagre from "@dagrejs/dagre";
import type { WorkEdge, WorkGraph, WorkNode } from "../../shared/types";
import { fuzzyScore } from "./fuzzy";

export const CARD_W = 272;
export const CARD_H = 116;
const DEFAULT_CARD_W = CARD_W;
const DEFAULT_CARD_H = CARD_H;
export const NODESEP = 40;
export const RANKSEP = 70;
export const GAP = 60;
export const UMBRELLA_FAN = 8;

export interface Pos {
  x: number;
  y: number;
}

export interface GraphLayout {
  positions: Map<string, Pos>;
  /** `blocks` edges that fed the layout (umbrella + judges/spawned excluded). */
  layoutEdges: WorkEdge[];
  /** Edges drawn only on hover/select. */
  onDemandEdges: WorkEdge[];
  /** Umbrella nodes: fan-in "blocked by N" / fan-out "blocks N". */
  umbrella: Map<string, { blockedBy: number; blocks: number }>;
  width: number;
  height: number;
}

/** Spike 2: dagre TB per connected component, shelf-packed, umbrella edges dropped. */
export interface LayoutOpts {
  cardW?: number;
  cardH?: number;
  nodesep?: number;
  ranksep?: number;
  /** Fan-in/out at which a node becomes an umbrella (default `UMBRELLA_FAN`). */
  umbrellaFan?: number;
}

export function layoutGraph(
  graph: Pick<WorkGraph, "nodes" | "edges">,
  opts: LayoutOpts = {},
): GraphLayout {
  const CARD_W = opts.cardW ?? DEFAULT_CARD_W;
  const CARD_H = opts.cardH ?? DEFAULT_CARD_H;
  const fan = opts.umbrellaFan ?? UMBRELLA_FAN;
  const keys = new Set(graph.nodes.map((n) => n.key));
  const blocks = graph.edges.filter(
    (e) => e.kind === "blocks" && keys.has(e.from) && keys.has(e.to),
  );
  const fanIn = new Map<string, number>();
  const fanOut = new Map<string, number>();
  for (const e of blocks) {
    fanOut.set(e.from, (fanOut.get(e.from) ?? 0) + 1);
    fanIn.set(e.to, (fanIn.get(e.to) ?? 0) + 1);
  }
  const umbrella = new Map<string, { blockedBy: number; blocks: number }>();
  for (const k of keys) {
    const i = fanIn.get(k) ?? 0;
    const o = fanOut.get(k) ?? 0;
    if (i >= fan || o >= fan) umbrella.set(k, { blockedBy: i, blocks: o });
  }
  const isUmb = (e: WorkEdge) => umbrella.has(e.from) || umbrella.has(e.to);
  const layoutEdges = blocks.filter((e) => !isUmb(e));
  const onDemandEdges = graph.edges.filter(
    (e) => keys.has(e.from) && keys.has(e.to) && !layoutEdges.includes(e),
  );

  // connected components over layout edges
  const parent = new Map<string, string>([...keys].map((k) => [k, k]));
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r) as string;
    parent.set(k, r);
    return r;
  };
  for (const e of layoutEdges) parent.set(find(e.from), find(e.to));
  const comps = new Map<string, string[]>();
  for (const n of graph.nodes) {
    const r = find(n.key);
    comps.set(r, [...(comps.get(r) ?? []), n.key]);
  }

  interface Placed {
    pos: Map<string, Pos>;
    w: number;
    h: number;
  }
  const placed: Placed[] = [];
  for (const members of comps.values()) {
    const g = new dagre.graphlib.Graph();
    g.setGraph({
      rankdir: "TB",
      nodesep: opts.nodesep ?? NODESEP,
      ranksep: opts.ranksep ?? RANKSEP,
      ranker: "network-simplex",
    });
    g.setDefaultEdgeLabel(() => ({}));
    const set = new Set(members);
    for (const k of members) g.setNode(k, { width: CARD_W, height: CARD_H });
    for (const e of layoutEdges) if (set.has(e.from) && set.has(e.to)) g.setEdge(e.from, e.to);
    dagre.layout(g);
    const pos = new Map<string, Pos>();
    let w = 0;
    let h = 0;
    for (const k of members) {
      const n = g.node(k);
      const x = n.x - CARD_W / 2;
      const y = n.y - CARD_H / 2;
      pos.set(k, { x, y });
      w = Math.max(w, x + CARD_W);
      h = Math.max(h, y + CARD_H);
    }
    placed.push({ pos, w, h });
  }

  // shelf pack
  placed.sort((a, b) => b.w * b.h - a.w * a.h);
  const total = placed.reduce((s, p) => s + (p.w + GAP) * (p.h + GAP), 0);
  const maxW = Math.sqrt(total * 1.6);
  const positions = new Map<string, Pos>();
  let x = 0;
  let y = 0;
  let rowH = 0;
  let width = 0;
  for (const p of placed) {
    if (x > 0 && x + p.w > maxW) {
      x = 0;
      y += rowH + GAP;
      rowH = 0;
    }
    for (const [k, q] of p.pos) positions.set(k, { x: q.x + x, y: q.y + y });
    x += p.w + GAP;
    width = Math.max(width, x - GAP);
    rowH = Math.max(rowH, p.h);
  }
  return { positions, layoutEdges, onDemandEdges, umbrella, width, height: y + rowH };
}

export function nodeSearchText(n: WorkNode): string {
  return [n.id, n.title, n.owner, n.status, n.substate, n.model].filter(Boolean).join(" ");
}

/** Matching node keys, best score first. Empty query => no search (null). */
export function searchNodes(nodes: WorkNode[], query: string): string[] | null {
  if (!query.trim()) return null;
  return nodes
    .map((n) => ({ key: n.key, s: fuzzyScore(query, nodeSearchText(n)) }))
    .filter((x): x is { key: string; s: number } => x.s !== null)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.key);
}

/** Card centre for setCenter. */
export function cardCenter(p: Pos): Pos {
  return { x: p.x + CARD_W / 2, y: p.y + CARD_H / 2 };
}
