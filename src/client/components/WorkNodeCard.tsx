import { Handle, type NodeProps, Position } from "@xyflow/react";
import { useEffect, useState } from "react";
import type { RunningTool, WorkNode } from "../../shared/types";
import { CARD_H, CARD_W } from "../lib/graph-layout";
import { PlacementBadge } from "./Badges";
import { BranchMark, CHECK_GLYPH, CHECK_TONE, GLYPH, TaskMark } from "./Vocab";

export interface WorkNodeData extends Record<string, unknown> {
  node: WorkNode;
  dimmed: boolean;
  matched: boolean;
  selected?: boolean;
  umbrella?: { blockedBy: number; blocks: number } | undefined;
  onBranch?: ((n: WorkNode) => void) | undefined;
}

export type { RunningTool };

export const runningToolOf = (node: WorkNode): RunningTool | undefined => {
  const t = node.runningTool;
  return t && typeof t.name === "string" ? t : undefined;
};

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}

/** Live pill: ticks locally each second from the snapshot's elapsedMs, or from `since` when it is omitted. */
export function RunningToolPill({ tool }: { tool: RunningTool }) {
  const [now, setNow] = useState(() => Date.now());
  const [base, setBase] = useState(() => Date.now());
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-anchor on each snapshot value
  useEffect(() => {
    const t = Date.now();
    setBase(t);
    setNow(t);
  }, [tool.name, tool.elapsedMs]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span
      data-field="running-tool"
      title={`running ${tool.name}`}
      className="flex min-w-0 items-center gap-1 rounded-full border border-sky-400/60 bg-sky-500/20 px-1.5 text-[10px] text-sky-200"
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-400"
      />
      <span className="truncate">{tool.name}</span>
      <span data-field="elapsed" className="shrink-0 tabular-nums">
        {formatElapsed(
          tool.elapsedMs !== undefined ? tool.elapsedMs + (now - base) : now - tool.since,
        )}
      </span>
    </span>
  );
}

export const statusTone = (status: string) =>
  STATUS_TONE[status.toLowerCase()] ?? "border-zinc-600 bg-zinc-800/50 text-zinc-400";

const STATUS_TONE: Record<string, string> = {
  open: "border-zinc-500/60 bg-zinc-800/60 text-zinc-200",
  in_progress: "border-sky-400/70 bg-sky-500/20 text-sky-200",
  active: "border-sky-400/70 bg-sky-500/20 text-sky-200",
  human_needed: "border-orange-400/80 bg-orange-500/25 text-orange-200",
  blocked: "border-orange-400/80 bg-orange-500/25 text-orange-200",
  parked: "border-amber-400/70 bg-amber-500/20 text-amber-200",
  stalled: "border-amber-400/80 bg-amber-500/25 text-amber-200",
  dead: "border-red-400/80 bg-red-500/25 text-red-200",
  error: "border-red-400/80 bg-red-500/25 text-red-200",
  closed: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
  done: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
};

function cardSurface(node: WorkNode, matched: boolean): string {
  if (matched) {
    return "border-amber-400 bg-amber-950/50 border-l-4 border-l-amber-400 ring-2 ring-amber-400/60";
  }
  const s = node.status.toLowerCase();
  const sub = (node.substate ?? "").toLowerCase();
  const hasRefused = (node.checksTally?.refused ?? 0) > 0 || (node.checksTally?.refuted ?? 0) > 0;
  if (sub === "human_needed" || sub === "blocked" || s === "human_needed" || s === "blocked") {
    return "border-orange-500/80 bg-orange-950/45 border-l-4 border-l-orange-400";
  }
  if (sub === "stalled" || sub === "parked" || s === "stalled") {
    return "border-amber-500/75 bg-amber-950/40 border-l-4 border-l-amber-400";
  }
  if (sub === "dead" || sub === "error" || hasRefused) {
    return "border-red-500/80 bg-red-950/45 border-l-4 border-l-red-400";
  }
  if (s === "in_progress" || sub === "active") {
    return "border-sky-500/75 bg-sky-950/45 border-l-4 border-l-sky-400";
  }
  if (s === "closed" || sub === "done") {
    return "border-emerald-700/50 bg-emerald-950/25 border-l-4 border-l-emerald-500/70";
  }
  return "border-zinc-700/80 bg-[#171a21] border-l-4 border-l-zinc-500";
}

export function WorkNodeCardBody({
  node,
  dimmed,
  matched,
  selected = false,
  umbrella,
  onBranch,
}: WorkNodeData) {
  const tally = node.checksTally;
  const binding = node.sessionBindings.find((b) => b.active) ?? node.sessionBindings[0];
  const closed = node.status.toLowerCase() === "closed";
  const active = node.status.toLowerCase() === "in_progress";
  const runningTool = runningToolOf(node);
  const displayStatus =
    node.substate && node.substate.toLowerCase() !== node.status.toLowerCase()
      ? node.substate
      : node.status;
  return (
    <div
      data-node={node.key}
      data-dimmed={dimmed}
      data-matched={matched}
      data-selected={selected ? "true" : undefined}
      style={{ width: CARD_W, height: CARD_H }}
      className={`flex flex-col overflow-hidden ${node.kind === "delegate" ? "rounded-md" : "rounded-none"} border px-3 py-2.5 text-xs shadow-sm transition-colors ${cardSurface(
        node,
        matched,
      )} ${selected ? "ring-2 ring-blue-400 border-blue-400 shadow-[0_0_0_2px_rgba(96,165,250,0.25)]" : ""} ${dimmed ? "opacity-25" : closed ? "opacity-75" : ""}`}
    >
      <div className="flex items-center gap-1.5">
        {active && (
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-sky-400"
          />
        )}
        <span data-field="kind" className="text-[10px] uppercase text-zinc-400">
          {node.kind === "delegate" ? <span aria-hidden="true">{GLYPH.check} </span> : <TaskMark />}{" "}
          {node.kind}
        </span>
        <span
          data-field="status"
          className={`rounded border px-1.5 text-[10px] font-medium uppercase ${statusTone(displayStatus)}`}
        >
          {displayStatus}
        </span>
        <span className="ml-auto truncate text-[10px] text-zinc-500">{node.id}</span>
      </div>
      <div data-field="title" className="mt-1 line-clamp-2 font-medium leading-tight text-zinc-100">
        {node.title}
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-zinc-300">
        <span data-field="owner" className="truncate">
          {[node.owner, node.model].filter(Boolean).join(" · ") || "unassigned"}
        </span>
        {binding && <PlacementBadge placement={binding.placement} />}
        {runningTool && <RunningToolPill tool={runningTool} />}
      </div>
      <div className="mt-auto flex items-center gap-2 pt-1.5 text-[10px]">
        {node.unblocksCount > 0 && (
          <span data-field="unblocks" className="font-medium text-orange-300">
            unblocks {node.unblocksCount}
          </span>
        )}
        {tally && (
          <span data-field="checks" className="text-zinc-400">
            <span aria-hidden="true">{GLYPH.check} </span>
            <span className={CHECK_TONE.confirmed}>
              {CHECK_GLYPH.confirmed}
              {tally.confirmed}
            </span>{" "}
            <span className={CHECK_TONE.refuted}>
              {CHECK_GLYPH.refuted}
              {tally.refuted}
            </span>{" "}
            <span className={CHECK_TONE.pending}>
              {CHECK_GLYPH.pending}
              {tally.pending}
            </span>
            {tally.refused > 0 && (
              <span className={CHECK_TONE.refused}>
                {" "}
                {CHECK_GLYPH.refused}
                {tally.refused}
              </span>
            )}
          </span>
        )}
        {umbrella && umbrella.blockedBy > 0 && (
          <span data-field="umbrella" className="text-violet-300">
            blocked by {umbrella.blockedBy}
          </span>
        )}
        {umbrella && umbrella.blocks > 0 && (
          <span data-field="umbrella" className="text-violet-300">
            blocks {umbrella.blocks}
          </span>
        )}
        {node.branchCount > 1 && (
          <button
            type="button"
            data-field="branches"
            onClick={(e) => {
              e.stopPropagation();
              onBranch?.(node);
            }}
            className="ml-auto rounded border border-zinc-600 px-1 text-zinc-300 hover:bg-zinc-800"
          >
            <BranchMark count={node.branchCount} />
          </button>
        )}
      </div>
    </div>
  );
}

export function WorkNodeCard({ data, selected }: NodeProps) {
  return (
    <>
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <WorkNodeCardBody {...(data as WorkNodeData)} selected={selected} />
      <Handle type="source" position={Position.Bottom} className="!opacity-0" />
    </>
  );
}
