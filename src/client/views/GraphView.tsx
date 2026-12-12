import {
  type Edge,
  type Node,
  type NodeMouseHandler,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentSummary, WorkGraph, WorkNode, WorkstreamSummary } from "../../shared/types";
import { WorkNodeCard, type WorkNodeData } from "../components/WorkNodeCard";
import { cardCenter, layoutGraph, searchNodes } from "../lib/graph-layout";
import { graphState } from "../lib/history";
import { modalOpen } from "../lib/keys";
import { blurStaleButton, isInteractiveTarget, isTypingTarget } from "../lib/nav";
import { escapeLayerOpen } from "../lib/useEscapeCapture";
import { muSeqKey } from "../lib/useJson";

export interface GraphViewProps {
  workstreams: WorkstreamSummary[];
  /** Live agents; their `runningTool` is overlaid on bound nodes between graph refetches. */
  agents?: AgentSummary[];
  /** Fired when the user picks another workstream in the selector. */
  onWorkstreamChange?: (workstream: string) => void;
  /** Initial workstream; defaults to the first. */
  workstream?: string;
  onSelect?: (node: WorkNode) => void;
  onOpen?: (node: WorkNode) => void;
  onBranch?: (node: WorkNode) => void;
  keysEnabled?: boolean;
  /** Injectable for tests. */
  fetchGraph?: (workstream: string, closed: boolean) => Promise<WorkGraph>;
}

const nodeTypes = { work: WorkNodeCard };

async function defaultFetch(ws: string, closed: boolean): Promise<WorkGraph> {
  const r = await fetch(`/api/graphs/${encodeURIComponent(ws)}?closed=${closed ? "1" : "0"}`);
  if (!r.ok) throw new Error(`graph ${r.status}`);
  return r.json();
}

/** Overlay each live agent's `runningTool` onto the node its session is bound to. */
export function overlayRunningTools(graph: WorkGraph, agents: AgentSummary[]): WorkGraph {
  if (!agents.length) return graph;
  const live = new Map(agents.map((a) => [a.sessionKey ?? a.id, a]));
  let changed = false;
  const nodes = graph.nodes.map((n) => {
    const b = n.sessionBindings.find((x) => x.active);
    const agent = b && live.get(b.sessionKey);
    if (!agent) return n;
    if (JSON.stringify(agent.runningTool) === JSON.stringify(n.runningTool)) return n;
    changed = true;
    const { runningTool: _drop, ...rest } = n;
    return agent.runningTool ? { ...rest, runningTool: agent.runningTool } : rest;
  });
  return changed ? { ...graph, nodes } : graph;
}

/** Pure projection of a graph + selection + search into React Flow nodes/edges. */
/** Recorded edges are solid; dashed is reserved for inferred relations. */
export function edgeStyle(k: WorkGraph["edges"][number]["kind"]): { stroke: string } {
  return k === "judges"
    ? { stroke: "#a78bfa" }
    : k === "spawned"
      ? { stroke: "#52525b" }
      : { stroke: "#71717a" };
}

export function buildFlow(
  graph: WorkGraph,
  query: string,
  selected: string | null,
  onBranch?: (n: WorkNode) => void,
) {
  const layout = layoutGraph(graph);
  const matches = searchNodes(graph.nodes, query);
  const hit = matches ? new Set(matches) : null;
  const nodes: Node[] = graph.nodes.map((n) => ({
    id: n.key,
    type: "work",
    position: layout.positions.get(n.key) ?? { x: 0, y: 0 },
    selected: n.key === selected,
    data: {
      node: n,
      dimmed: hit ? !hit.has(n.key) : false,
      matched: hit ? hit.has(n.key) : false,
      umbrella: layout.umbrella.get(n.key),
      onBranch,
    } satisfies WorkNodeData,
  }));
  const toEdge = (e: WorkGraph["edges"][number]): Edge => ({
    id: `${e.kind}:${e.from}>${e.to}`,
    source: e.from,
    target: e.to,
    style: edgeStyle(e.kind),
    animated: false,
  });
  const edges = layout.layoutEdges.map(toEdge);
  // on-demand (umbrella/judges) edges only for the selected node
  if (selected) {
    for (const e of layout.onDemandEdges) {
      if (e.from === selected || e.to === selected) edges.push(toEdge(e));
    }
  }
  return { nodes, edges, layout, matches };
}

export type SpatialDir = "up" | "down" | "left" | "right";

/**
 * Pick the nearest visible graph node in the given 2D direction from `currentKey`.
 * Prefers nodes aligned along the primary axis (`primary + 2.5 * perpendicular`),
 * and selects the top-leftmost node when nothing is selected yet.
 */
export function pickSpatialNeighbor(
  positions: Map<string, { x: number; y: number }>,
  currentKey: string | null,
  dir: SpatialDir,
): string | null {
  if (positions.size === 0) return null;
  const cur = currentKey ? positions.get(currentKey) : undefined;
  if (!cur) {
    let best: string | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const [k, p] of positions) {
      const s = p.y * 2 + p.x;
      if (s < bestScore) {
        bestScore = s;
        best = k;
      }
    }
    return best;
  }
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const [k, p] of positions) {
    if (k === currentKey) continue;
    const dx = p.x - cur.x;
    const dy = p.y - cur.y;
    let primary = 0;
    let perp = 0;
    if (dir === "right") {
      if (dx <= 10) continue;
      primary = dx;
      perp = Math.abs(dy);
    } else if (dir === "left") {
      if (dx >= -10) continue;
      primary = -dx;
      perp = Math.abs(dy);
    } else if (dir === "down") {
      if (dy <= 10) continue;
      primary = dy;
      perp = Math.abs(dx);
    } else {
      if (dy >= -10) continue;
      primary = -dy;
      perp = Math.abs(dx);
    }
    const score = primary + perp * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}

/** Resolve a React Flow node id to its WorkNode and fire the callback. */
export function selectNodeByKey(
  graph: WorkGraph | null,
  key: string,
  cb?: (n: WorkNode) => void,
): WorkNode | undefined {
  const n = graph?.nodes.find((x) => x.key === key);
  if (n) cb?.(n);
  return n;
}

/** Keep the current selection while listed (or while nothing is loaded); else default to the first. */
export function resolveWorkstream(current: string, workstreams: WorkstreamSummary[]): string {
  if (current && workstreams.some((w) => w.name === current)) return current;
  return workstreams[0]?.name ?? current;
}

function Canvas(props: GraphViewProps) {
  const { workstreams, agents, onSelect, onOpen, onBranch, keysEnabled = true } = props;
  const fetchRef = useRef(props.fetchGraph ?? defaultFetch);
  fetchRef.current = props.fetchGraph ?? defaultFetch;
  const [ws, setWs] = useState(props.workstream ?? workstreams[0]?.name ?? "");
  // Follow Cmd+K selection and the first SSE snapshot that populates workstreams.
  useEffect(() => {
    if (props.workstream) setWs(props.workstream);
  }, [props.workstream]);
  useEffect(() => {
    setWs((cur) => resolveWorkstream(cur, workstreams));
  }, [workstreams]);
  const [showClosed, setShowClosed] = useState(false);
  // Results are keyed by workstream so a previous workstream's graph never shows under a new one.
  const [loaded, setLoaded] = useState<{ ws: string; graph: WorkGraph } | null>(null);
  const [failed, setFailed] = useState<{ ws: string; message: string } | null>(null);
  const graph = loaded?.ws === ws ? loaded.graph : null;
  const error = failed?.ws === ws ? failed.message : null;
  const [selected, setSelectedState] = useState<string | null>(() => graphState.getSelected(ws));
  const setSelected = useCallback(
    (key: string | null) => {
      graphState.setSelected(ws, key);
      setSelectedState(key);
    },
    [ws],
  );
  // Restore per-workstream selection + viewport when switching workstreams.
  const firstWs = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only react to ws changes
  useEffect(() => {
    if (firstWs.current) {
      firstWs.current = false;
      return;
    }
    setSelectedState(graphState.getSelected(ws));
    const v = graphState.getViewport(ws);
    if (v) setViewport(v);
  }, [ws]);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const { setCenter, getViewport, setViewport, fitView, zoomIn, zoomOut, zoomTo } = useReactFlow();
  const initialViewport = useRef(graphState.getViewport(ws)).current;
  const savedViewport = useRef<ReturnType<typeof getViewport> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  // Any workstream: foreign delegate nodes and checks tallies live in scratch.
  const muKey = muSeqKey(workstreams);

  // biome-ignore lint/correctness/useExhaustiveDependencies: muKey is a refetch trigger
  useEffect(() => {
    if (!ws) return;
    let live = true;
    fetchRef.current(ws, showClosed).then(
      (g) => {
        if (!live) return;
        setLoaded({ ws, graph: g });
        setFailed(null);
      },
      (e) => live && setFailed({ ws, message: String(e.message ?? e) }),
    );
    return () => {
      live = false;
    };
  }, [ws, showClosed, muKey]);

  const flow = useMemo(
    () =>
      graph ? buildFlow(overlayRunningTools(graph, agents ?? []), query, selected, onBranch) : null,
    [graph, agents, query, selected, onBranch],
  );
  const matches = flow?.matches ?? null;

  // auto-enable show-closed when a search has no visible match
  useEffect(() => {
    if (searching && query.trim() && matches?.length === 0 && !showClosed) setShowClosed(true);
  }, [searching, query, matches, showClosed]);

  // pan to the current match, but only when the target or its position changed (not per live tick)
  const centered = useRef("");
  useEffect(() => {
    if (!flow || !matches?.length) {
      centered.current = "";
      return;
    }
    const key = matches[cursor % matches.length];
    const p = key && flow.layout.positions.get(key);
    if (!p) return;
    const sig = `${ws}|${query}|${cursor}|${key}|${p.x},${p.y}`;
    if (centered.current === sig) return;
    centered.current = sig;
    const c = cardCenter(p);
    setCenter(c.x, c.y, { zoom: Math.max(getViewport().zoom, 0.9), duration: 250 });
  }, [flow, matches, cursor, ws, query, setCenter, getViewport]);

  const closeSearch = () => {
    setSearching(false);
    setQuery("");
    setCursor(0);
    if (savedViewport.current) setViewport(savedViewport.current, { duration: 250 });
    savedViewport.current = null;
  };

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
      if (e.key === "/") {
        e.preventDefault();
        savedViewport.current = getViewport();
        setSearching(true);
        setTimeout(() => searchInput.current?.focus(), 0);
      } else if (e.key === "f" || e.key === "0") {
        e.preventDefault();
        fitView({ padding: 0.15, duration: 200 });
      } else if (e.key === "1") {
        e.preventDefault();
        zoomTo(1, { duration: 200 });
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomIn({ duration: 150 });
      } else if (e.key === "-") {
        e.preventDefault();
        zoomOut({ duration: 150 });
      } else if (
        e.key === "j" ||
        e.key === "ArrowDown" ||
        e.key === "k" ||
        e.key === "ArrowUp" ||
        e.key === "h" ||
        e.key === "ArrowLeft" ||
        e.key === "l" ||
        e.key === "ArrowRight"
      ) {
        if (!flow) return;
        const dir: SpatialDir =
          e.key === "j" || e.key === "ArrowDown"
            ? "down"
            : e.key === "k" || e.key === "ArrowUp"
              ? "up"
              : e.key === "h" || e.key === "ArrowLeft"
                ? "left"
                : "right";
        const next = pickSpatialNeighbor(flow.layout.positions, selected, dir);
        if (next) {
          e.preventDefault();
          blurStaleButton();
          setSelected(next);
          selectNodeByKey(graph, next, onSelect);
          const p = flow.layout.positions.get(next);
          if (p) {
            const c = cardCenter(p);
            setCenter(c.x, c.y, { zoom: getViewport().zoom, duration: 180 });
          }
        }
      } else if (e.key === "Enter" && selected && !isInteractiveTarget(e.target)) {
        e.preventDefault();
        selectNodeByKey(graph, selected, onOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    keysEnabled,
    getViewport,
    fitView,
    zoomIn,
    zoomOut,
    zoomTo,
    setCenter,
    selected,
    setSelected,
    flow,
    graph,
    onSelect,
    onOpen,
  ]);

  const onNodeClick: NodeMouseHandler = (_e, n) => {
    setSelected(n.id);
    selectNodeByKey(graph, n.id, onSelect);
  };
  const onNodeDoubleClick: NodeMouseHandler = (_e, n) => selectNodeByKey(graph, n.id, onOpen);

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-3 py-1.5 text-xs">
        <select
          aria-label="Workstream"
          value={ws}
          onChange={(e) => {
            setWs(e.target.value);
            props.onWorkstreamChange?.(e.target.value);
            e.currentTarget.blur();
          }}
          className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5"
        >
          {workstreams.map((w) => (
            <option key={w.name} value={w.name}>
              {w.name} ({w.openTasks} open)
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Fit & recenter (f or 0)"
            onClick={() => fitView({ padding: 0.15, duration: 200 })}
            className="rounded border border-zinc-700 px-1.5 py-0.5 text-zinc-300 hover:bg-zinc-800"
          >
            Fit (f)
          </button>
          <button
            type="button"
            title="Reset 100% zoom (1)"
            onClick={() => zoomTo(1, { duration: 200 })}
            className="rounded border border-zinc-700 px-1.5 py-0.5 text-zinc-300 hover:bg-zinc-800"
          >
            100%
          </button>
          <button
            type="button"
            title="Zoom in (+)"
            onClick={() => zoomIn({ duration: 150 })}
            className="rounded border border-zinc-700 px-1.5 py-0.5 text-zinc-300 hover:bg-zinc-800"
          >
            +
          </button>
          <button
            type="button"
            title="Zoom out (-)"
            onClick={() => zoomOut({ duration: 150 })}
            className="rounded border border-zinc-700 px-1.5 py-0.5 text-zinc-300 hover:bg-zinc-800"
          >
            −
          </button>
        </div>
        {selected && (
          <button
            type="button"
            data-action="open-selected-node"
            onClick={() => selectNodeByKey(graph, selected, onOpen)}
            className="rounded border border-blue-500/60 bg-blue-500/15 px-2 py-0.5 text-blue-200 hover:bg-blue-500/25"
          >
            Open {selected} (Enter)
          </button>
        )}
        <label className="flex items-center gap-1 text-zinc-400">
          <input
            type="checkbox"
            checked={showClosed}
            onChange={(e) => setShowClosed(e.target.checked)}
          />
          show closed
        </label>
        {!showClosed && graph?.collapsedClosed ? (
          <button
            type="button"
            onClick={() => setShowClosed(true)}
            className="rounded border border-zinc-700 px-1.5 text-zinc-400"
          >
            +{graph.collapsedClosed} closed
          </button>
        ) : null}
        {searching ? (
          <>
            <input
              ref={searchInput}
              aria-label="Search nodes"
              value={query}
              placeholder="search nodes…"
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") closeSearch();
                else if (e.key === "Enter" || e.key === "ArrowDown") {
                  e.preventDefault();
                  setCursor((c) => c + 1);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setCursor((c) => Math.max(0, c - 1 + (matches?.length ?? 1)));
                }
              }}
              className="w-56 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5"
            />
            <span data-field="match-count" className="text-zinc-500">
              {matches ? `${matches.length} match${matches.length === 1 ? "" : "es"}` : ""}
            </span>
          </>
        ) : (
          <span className="text-zinc-600">/ to search</span>
        )}
        {error && <span className="text-red-400">{error}</span>}
      </div>
      <div className="min-h-0 flex-1">
        <ReactFlow
          nodes={flow?.nodes ?? []}
          edges={flow?.edges ?? []}
          nodeTypes={nodeTypes}
          onNodeClick={onNodeClick}
          onNodeDoubleClick={onNodeDoubleClick}
          nodesDraggable={false}
          nodesConnectable={false}
          {...(initialViewport ? { defaultViewport: initialViewport } : {})}
          fitView={!initialViewport}
          onMoveEnd={(_e, v) => ws && graphState.setViewport(ws, v)}
          minZoom={0.1}
          colorMode="dark"
          proOptions={{ hideAttribution: true }}
        />
      </div>
    </div>
  );
}

export function GraphView(props: GraphViewProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
