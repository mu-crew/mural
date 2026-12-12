import { useState } from "react";
import type { StripLayout, StripNode } from "../lib/goal-layout";
import { BAND_COLORS, type TaskBand, threadHref } from "../lib/provenance";
import { GlyphLegend, type LegendLine, type LegendSwatch } from "./Vocab";

interface Props {
  strip: StripLayout;
  /** Brushing: hovering/selecting a node highlights it in the outline too. */
  onBrush?: (key: string) => void;
  /** Open a bundle: drill into its outline rows. */
  onOpenBundle?: (members: string[], name: string) => void;
  onToggleExpand?: () => void;
  /** Thread bands: sessions that ran mu verbs on each task (exact provenance). */
  bands?: Map<string, TaskBand[]>;
  /** Open a band's session (and the turn that ran the verb). */
  onOpenThread?: (sessionKey: string, turn?: string) => void;
}

interface NodePalette {
  fill: string;
  stroke: string;
  bar: string;
  text: string;
  sub: string;
}

function nodePalette(n: StripNode): NodePalette {
  if (n.kind === "bundle") {
    return {
      fill: "#23193b",
      stroke: "#8b5cf6",
      bar: "#a78bfa",
      text: "#ede9fe",
      sub: "#c4b5fd",
    };
  }
  const s = (n.status ?? "").toLowerCase();
  if (s === "in_progress" || s === "active" || s === "busy" || s === "working" || s === "running") {
    return {
      fill: "#0c2b44",
      stroke: "#0ea5e9",
      bar: "#38bdf8",
      text: "#e0f2fe",
      sub: "#7dd3fc",
    };
  }
  if (s === "blocked" || s === "human_needed" || s === "needs_input" || s === "permission") {
    return {
      fill: "#3d1d0a",
      stroke: "#f97316",
      bar: "#fb923c",
      text: "#ffedd5",
      sub: "#fdba74",
    };
  }
  if (s === "stalled" || s === "parked") {
    return {
      fill: "#362408",
      stroke: "#f59e0b",
      bar: "#fbbf24",
      text: "#fef3c7",
      sub: "#fcd34d",
    };
  }
  if (s === "dead" || s === "error" || s === "crashed" || s === "refuted" || s === "refused") {
    return {
      fill: "#3d1018",
      stroke: "#ef4444",
      bar: "#f87171",
      text: "#fee2e2",
      sub: "#fca5a5",
    };
  }
  if (s === "closed" || s === "done" || s === "confirmed") {
    return {
      fill: "#0c2b20",
      stroke: "#10b981",
      bar: "#34d399",
      text: "#d1fae5",
      sub: "#6ee7b7",
    };
  }
  return {
    fill: "#1b1f29",
    stroke: "#52525b",
    bar: "#71717a",
    text: "#e4e4e7",
    sub: "#a1a1aa",
  };
}

const LEGEND_KEY = "mural.goal.legend";
const swatch = (label: string, status: string, kind?: "bundle"): LegendSwatch => {
  const p = nodePalette({ status, kind: kind ?? "task" } as StripNode);
  return { label, fill: p.fill, stroke: p.stroke };
};
/** Exactly the palette this strip draws with. */
const STRIP_SWATCHES: LegendSwatch[] = [
  swatch("open / todo", "open"),
  swatch("in progress", "in_progress"),
  swatch("blocked · human needed", "blocked"),
  swatch("stalled · parked", "parked"),
  swatch("closed · done · confirmed", "closed"),
  swatch("dead · error · refuted", "dead"),
  swatch("bundle (folded nodes)", "", "bundle"),
];
const STRIP_LINES: LegendLine[] = [
  { label: "on the path to the goal", className: "border-t-2 border-sky-400" },
  { label: "other dependency (blocks)", className: "border-zinc-600" },
  { label: "inferred link (dashed; never recorded)", className: "border-dashed border-zinc-400" },
];
function loadLegend(): boolean {
  try {
    return globalThis.localStorage?.getItem(LEGEND_KEY) === "1";
  } catch {
    return false;
  }
}

/** Stateless, comparison-scoped Topology Strip: no pan/zoom, layout comes in via props. */
export function TopologyStrip({
  strip,
  onBrush,
  onOpenBundle,
  onToggleExpand,
  bands,
  onOpenThread,
}: Props) {
  const [legend, setLegendState] = useState(loadLegend);
  const setLegend = (v: boolean) => {
    setLegendState(v);
    try {
      window.localStorage.setItem(LEGEND_KEY, v ? "1" : "0");
    } catch {
      // storage unavailable
    }
  };
  const pos = new Map(strip.nodes.map((n) => [n.key, n]));
  const pad = 10;
  const maxChars = strip.expanded ? 24 : 18;
  return (
    <section
      aria-label="Topology strip"
      data-topology-strip
      data-expanded={strip.expanded ? "true" : "false"}
      className="border-b border-zinc-800 bg-[#101217] px-3 py-2"
    >
      <header className="mb-1.5 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
        <span className="font-medium text-zinc-300">
          Topology · {strip.nodes.length} nodes · {strip.edges.length} edges (≤{strip.budget.nodes}/
          ≤{strip.budget.edges})
        </span>
        {strip.hops !== null && (
          <span data-hops={strip.hops} className="text-sky-300">
            {strip.hops} hops to goal
          </span>
        )}
        {strip.hidden > 0 && (
          <span data-hidden={strip.hidden} className="text-violet-300">
            {strip.hidden} folded
          </span>
        )}
        <button
          type="button"
          data-action="legend"
          onClick={() => setLegend(!legend)}
          aria-pressed={legend}
          title="Explain the glyphs and colours"
          className="ml-auto rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-200 hover:bg-zinc-800"
        >
          ? Legend
        </button>
        <button
          type="button"
          onClick={onToggleExpand}
          aria-pressed={strip.expanded}
          title="Toggle compact / expanded strip (z)"
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-200 hover:bg-zinc-800"
        >
          z · {strip.expanded ? "Compact" : "Expand"}
        </button>
      </header>
      {legend && <GlyphLegend swatches={STRIP_SWATCHES} lines={STRIP_LINES} />}
      <div className="overflow-x-auto pb-1">
        <svg
          role="img"
          aria-label="Goal topology"
          width={strip.width + pad * 2}
          height={strip.height + pad * 2}
          className="block"
        >
          <g transform={`translate(${pad} ${pad})`}>
            {strip.edges.map((e) => {
              const a = pos.get(e.from);
              const b = pos.get(e.to);
              if (!a || !b) return null;
              return (
                <line
                  key={`${e.from}>${e.to}`}
                  data-edge={`${e.from}>${e.to}`}
                  x1={a.x + a.w / 2}
                  y1={a.y + a.h}
                  x2={b.x + b.w / 2}
                  y2={b.y}
                  className={a.onPath && b.onPath ? "stroke-sky-400" : "stroke-zinc-600"}
                  strokeWidth={a.onPath && b.onPath ? 2.2 : 1.3}
                />
              );
            })}
            {strip.nodes.map((n) => {
              const pal = nodePalette(n);
              const label =
                n.label.length > maxChars ? `${n.label.slice(0, maxChars - 1)}…` : n.label;
              return (
                // biome-ignore lint/a11y/useSemanticElements: SVG node; role=button keeps it keyboard-focusable
                <g
                  key={n.key}
                  role="button"
                  tabIndex={0}
                  aria-label={n.label}
                  data-strip-node={n.key}
                  data-kind={n.kind}
                  data-brushed={n.selected ? "true" : undefined}
                  data-on-path={n.onPath ? "true" : undefined}
                  transform={`translate(${n.x} ${n.y})`}
                  className="cursor-pointer"
                  onMouseEnter={() => n.kind === "task" && onBrush?.(n.key)}
                  onClick={() =>
                    n.members ? onOpenBundle?.(n.members, n.label) : onBrush?.(n.key)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      n.members ? onOpenBundle?.(n.members, n.label) : onBrush?.(n.key);
                  }}
                >
                  <title>
                    {n.members
                      ? `${n.label} (${n.members.length})`
                      : `${n.key} [${n.status ?? "open"}]`}
                  </title>
                  <rect
                    width={n.w}
                    height={n.h}
                    rx={n.kind === "bundle" ? 10 : 4}
                    fill={pal.fill}
                    stroke={n.selected ? "#38bdf8" : pal.stroke}
                    strokeWidth={n.selected ? 2.5 : 1.25}
                  />
                  <rect
                    x={0}
                    y={0}
                    width={4}
                    height={n.h}
                    rx={2}
                    fill={n.selected ? "#38bdf8" : pal.bar}
                  />
                  <text
                    x={10}
                    y={strip.expanded ? 21 : n.h / 2 + 4}
                    fill={pal.text}
                    className="font-mono"
                    fontSize={strip.expanded ? 13 : 12}
                    fontWeight={n.selected ? 600 : 500}
                  >
                    {n.kind === "bundle" ? label : `${n.convergence ? "◆" : "▭"} ${label}`}
                  </text>
                  {strip.expanded && (
                    <text
                      x={10}
                      y={39}
                      fill={pal.sub}
                      className="font-mono uppercase"
                      fontSize={10}
                    >
                      {n.kind === "bundle"
                        ? `${n.members?.length ?? 0} tasks`
                        : (n.status ?? "open")}
                    </text>
                  )}
                </g>
              );
            })}
            {strip.nodes.flatMap((n) =>
              (bands?.get(n.key) ?? []).slice(0, 6).map((b, i) => (
                <a
                  key={`${n.key}:${b.sessionKey}`}
                  href={threadHref(b.sessionKey, b.turnId)}
                  data-strip-band={b.sessionKey}
                  data-task={n.key}
                  onClick={(e) => {
                    if (!onOpenThread) return;
                    e.preventDefault();
                    onOpenThread(b.sessionKey, b.turnId);
                  }}
                >
                  <title>{`${b.sessionKey}: ${b.verbs.join(", ")}`}</title>
                  <rect
                    x={n.x + 4 + i * 14}
                    y={n.y + n.h + 2}
                    width={12}
                    height={5}
                    rx={2}
                    fill={BAND_COLORS[b.color]}
                    className="cursor-pointer"
                  />
                </a>
              )),
            )}
          </g>
        </svg>
      </div>
    </section>
  );
}
