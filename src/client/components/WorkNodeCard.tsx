import { Handle, type NodeProps, Position } from "@xyflow/react";
import type { WorkNode } from "../../shared/types";
import { CARD_H, CARD_W } from "../lib/graph-layout";
import { PlacementBadge } from "./Badges";

export interface WorkNodeData extends Record<string, unknown> {
  node: WorkNode;
  dimmed: boolean;
  matched: boolean;
  umbrella?: { blockedBy: number; blocks: number } | undefined;
  onBranch?: ((n: WorkNode) => void) | undefined;
}

export const statusTone = (status: string) =>
  STATUS_TONE[status.toLowerCase()] ?? "border-zinc-600 text-zinc-400";

const STATUS_TONE: Record<string, string> = {
  open: "border-sky-400/40 text-sky-300",
  in_progress: "border-sky-400/40 text-sky-300",
  human_needed: "border-orange-400/40 text-orange-400",
  blocked: "border-orange-400/40 text-orange-400",
  closed: "border-zinc-600 text-zinc-500",
};

export function WorkNodeCardBody({ node, dimmed, matched, umbrella, onBranch }: WorkNodeData) {
  const tally = node.checksTally;
  const binding = node.sessionBindings.find((b) => b.active) ?? node.sessionBindings[0];
  const closed = node.status.toLowerCase() === "closed";
  return (
    <div
      data-node={node.key}
      data-dimmed={dimmed}
      data-matched={matched}
      style={{ width: CARD_W, height: CARD_H }}
      className={`overflow-hidden rounded-md border bg-[#16181d] p-2 text-xs ${
        matched ? "border-amber-400 ring-2 ring-amber-400/60" : "border-zinc-700"
      } ${dimmed ? "opacity-30" : closed ? "opacity-70" : ""}`}
    >
      <div className="flex items-center gap-1.5">
        <span data-field="kind" className="text-[10px] uppercase text-zinc-500">
          {node.kind}
        </span>
        <span
          data-field="status"
          className={`rounded border px-1.5 text-[10px] uppercase ${statusTone(node.status)}`}
        >
          {node.substate && node.substate !== node.status ? node.substate : node.status}
        </span>
        <span className="ml-auto truncate text-[10px] text-zinc-500">{node.id}</span>
      </div>
      <div data-field="title" className="mt-1 line-clamp-2 font-medium leading-tight text-zinc-100">
        {node.title}
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-zinc-400">
        <span data-field="owner" className="truncate">
          {[node.owner, node.model].filter(Boolean).join(" · ") || "unassigned"}
        </span>
        {binding && <PlacementBadge placement={binding.placement} />}
      </div>
      <div className="mt-1 flex items-center gap-2 text-[10px]">
        {node.unblocksCount > 0 && (
          <span data-field="unblocks" className="text-zinc-300">
            unblocks {node.unblocksCount}
          </span>
        )}
        {tally && (
          <span data-field="checks" className="text-zinc-400">
            <span className="text-green-400">✓{tally.confirmed}</span>{" "}
            <span className="text-red-400">✗{tally.refuted}</span>{" "}
            <span className="text-zinc-300">…{tally.pending}</span>
            {tally.refused > 0 && <span className="text-orange-400"> ⊘{tally.refused}</span>}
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
            ⎇ {node.branchCount}
          </button>
        )}
      </div>
    </div>
  );
}

export function WorkNodeCard({ data }: NodeProps) {
  return (
    <>
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <WorkNodeCardBody {...(data as WorkNodeData)} />
      <Handle type="source" position={Position.Bottom} className="!opacity-0" />
    </>
  );
}
