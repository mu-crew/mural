import type { StripLayout } from "../lib/goal-layout";
import { stateTone } from "./Vocab";

interface Props {
  strip: StripLayout;
  /** Brushing: hovering/selecting a node highlights it in the outline too. */
  onBrush?: (key: string) => void;
  /** Open a bundle: drill into its outline rows. */
  onOpenBundle?: (members: string[], name: string) => void;
  onToggleExpand?: () => void;
}

/** Stateless, comparison-scoped Topology Strip: no pan/zoom, layout comes in via props. */
export function TopologyStrip({ strip, onBrush, onOpenBundle, onToggleExpand }: Props) {
  const pos = new Map(strip.nodes.map((n) => [n.key, n]));
  const pad = 6;
  return (
    <section
      aria-label="Topology strip"
      data-topology-strip
      data-expanded={strip.expanded ? "true" : "false"}
      className="border-b border-zinc-800 px-3 py-1"
    >
      <header className="flex items-center gap-3 text-[11px] text-zinc-500">
        <span>
          Topology · {strip.nodes.length} nodes · {strip.edges.length} edges (≤{strip.budget.nodes}/
          ≤{strip.budget.edges})
        </span>
        {strip.hops !== null && <span data-hops={strip.hops}>{strip.hops} hops to goal</span>}
        {strip.hidden > 0 && <span data-hidden={strip.hidden}>{strip.hidden} folded</span>}
        <button
          type="button"
          onClick={onToggleExpand}
          aria-pressed={strip.expanded}
          title="Expand strip (z)"
          className="ml-auto rounded border border-zinc-700 px-1.5 text-zinc-400 hover:bg-zinc-800"
        >
          z {strip.expanded ? "compact" : "expand"}
        </button>
      </header>
      <div className="overflow-x-auto">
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
                  strokeWidth={a.onPath && b.onPath ? 1.5 : 1}
                />
              );
            })}
            {strip.nodes.map((n) => (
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
                onClick={() => (n.members ? onOpenBundle?.(n.members, n.label) : onBrush?.(n.key))}
                onKeyDown={(e) => {
                  if (e.key === "Enter")
                    n.members ? onOpenBundle?.(n.members, n.label) : onBrush?.(n.key);
                }}
              >
                <title>{n.members ? `${n.label} (${n.members.length})` : n.key}</title>
                <rect
                  width={n.w}
                  height={n.h}
                  rx={n.kind === "bundle" ? 10 : 0}
                  className={`fill-zinc-900 ${
                    n.selected
                      ? "stroke-sky-400"
                      : n.kind === "bundle"
                        ? "stroke-zinc-500"
                        : (stateTone(n.status ?? "").split(" ")[0] ?? "stroke-zinc-600").replace(
                            "border-",
                            "stroke-",
                          )
                  }`}
                  strokeWidth={n.selected ? 2 : 1}
                />
                <text x={6} y={n.h / 2 + 4} className="fill-zinc-300 font-mono" fontSize={10}>
                  {n.kind === "bundle"
                    ? n.label.slice(0, 16)
                    : `${n.convergence ? "◆" : "▭"} ${n.label.slice(0, 11)}`}
                </text>
              </g>
            ))}
          </g>
        </svg>
      </div>
    </section>
  );
}
