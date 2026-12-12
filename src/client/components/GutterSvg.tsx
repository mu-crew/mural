import { GUTTER_LANES, type GutterGeom } from "../lib/goal-layout";

const LANE_COLORS = [
  "#38bdf8", // sky
  "#a78bfa", // violet
  "#34d399", // emerald
  "#fbbf24", // amber
  "#fb7185", // rose
  "#22d3ee", // cyan
  "#818cf8", // indigo
  "#2dd4bf", // teal
];

function laneColor(i: number): string {
  return LANE_COLORS[i % LANE_COLORS.length] ?? "#71717a";
}

function statusDotColor(status: string): string {
  const s = status.toLowerCase();
  if (s === "in_progress" || s === "active" || s === "busy" || s === "working" || s === "running")
    return "#38bdf8";
  if (s === "blocked" || s === "human_needed" || s === "needs_input" || s === "permission")
    return "#fb923c";
  if (s === "stalled" || s === "parked") return "#fbbf24";
  if (s === "dead" || s === "error" || s === "crashed" || s === "refuted" || s === "refused")
    return "#f87171";
  if (s === "closed" || s === "done" || s === "confirmed") return "#34d399";
  return "#a1a1aa";
}

const LANE_W = 14;

/** Crisp vector SVG Git-graph lane gutter replacing ASCII box-drawing characters. */
export function GutterSvg({
  geom,
  status,
  height,
  selected,
}: {
  geom: GutterGeom;
  status: string;
  height: number;
  selected?: boolean;
}) {
  const maxLane = Math.max(geom.col, ...geom.pass, ...geom.merged, ...geom.spawned, 1);
  const cols = Math.min(GUTTER_LANES, maxLane + 1);
  const width = Math.max(cols, 3) * LANE_W + 6;
  const mid = height / 2;
  const x = (c: number) => c * LANE_W + LANE_W / 2 + 2;
  const cx = x(geom.col);
  const dot = statusDotColor(status);

  return (
    <svg aria-hidden="true" width={width} height={height} className="shrink-0 overflow-visible">
      {/* Pass-through vertical lanes */}
      {geom.pass.map((c) => (
        <line
          key={`p:${c}`}
          x1={x(c)}
          y1={0}
          x2={x(c)}
          y2={height}
          stroke={laneColor(c)}
          strokeOpacity={0.45}
          strokeWidth={2}
        />
      ))}

      {/* Incoming vertical segment on this node's lane */}
      {geom.incoming && (
        <line
          x1={cx}
          y1={0}
          x2={cx}
          y2={mid}
          stroke={laneColor(geom.col)}
          strokeOpacity={0.75}
          strokeWidth={2}
        />
      )}

      {/* Outgoing vertical segment on this node's lane */}
      {geom.outgoing && (
        <line
          x1={cx}
          y1={mid}
          x2={cx}
          y2={height}
          stroke={laneColor(geom.col)}
          strokeOpacity={0.75}
          strokeWidth={2}
        />
      )}

      {/* Smooth cubic bezier join curves (incoming merged lanes -> col) */}
      {geom.merged.map((c) => {
        const mx = x(c);
        return (
          <path
            key={`m:${c}`}
            d={`M ${mx} 0 C ${mx} ${mid * 0.65}, ${cx} ${mid * 0.35}, ${cx} ${mid}`}
            fill="none"
            stroke={laneColor(c)}
            strokeOpacity={0.7}
            strokeWidth={2}
          />
        );
      })}

      {/* Smooth cubic bezier fork curves (col -> spawned lanes) */}
      {geom.spawned.map((c) => {
        const sx = x(c);
        return (
          <path
            key={`s:${c}`}
            d={`M ${cx} ${mid} C ${cx} ${mid + (height - mid) * 0.35}, ${sx} ${mid + (height - mid) * 0.65}, ${sx} ${height}`}
            fill="none"
            stroke={laneColor(c)}
            strokeOpacity={0.75}
            strokeWidth={2}
          />
        );
      })}

      {/* Node dot */}
      {selected && <circle cx={cx} cy={mid} r={7.5} fill={dot} fillOpacity={0.22} />}
      <circle
        cx={cx}
        cy={mid}
        r={selected ? 5 : 4.2}
        fill={dot}
        stroke="#0e0f12"
        strokeWidth={1.5}
      />
    </svg>
  );
}
