import type { AgentPlacement, NextItem, NextKind } from "../../shared/types";
import { placementLabel } from "../lib/placement";

export { ActorBadge } from "./Vocab";

export const KIND_TONE: Record<NextKind, string> = {
  blocked: "text-orange-400 border-orange-400/40",
  permission: "text-orange-400 border-orange-400/40",
  input: "text-orange-400 border-orange-400/40",
  human_needed: "text-orange-400 border-orange-400/40",
  done: "text-emerald-400 border-emerald-700/60",
  error: "text-red-400 border-red-400/40",
  crashed: "text-red-400 border-red-400/40",
  dead: "text-red-400 border-red-400/40",
  refused_delegate: "text-red-400 border-red-400/40",
  stalled: "text-amber-400 border-amber-400/40",
};

const chip = "rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wide";

export function KindBadge({ kind }: { kind: NextKind }) {
  return (
    <span data-badge="kind" className={`${chip} ${KIND_TONE[kind]}`}>
      {kind.replace("_", " ")}
    </span>
  );
}

export function SourceBadge({ source }: { source: NextItem["source"] }) {
  return (
    <span data-badge="source" className={`${chip} border-zinc-600 text-zinc-400`}>
      {source}
    </span>
  );
}

export function PlacementBadge({ placement }: { placement?: AgentPlacement | undefined }) {
  return (
    <span data-badge="placement" className={`${chip} border-blue-400/30 normal-case text-blue-300`}>
      {placementLabel(placement)}
    </span>
  );
}
