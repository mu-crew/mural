import { GitFork, RotateCcw } from "lucide-react";
import { Marker } from "../ui/marker";

/**
 * Turn-boundary checkpoint: a Marker rule with Restore / Fork actions. Mural pairs it with the
 * Prompt Rail — Fork starts a fork at this turn (same entry the rail's fork uses), Restore views
 * the conversation as of this turn.
 */
export function Checkpoint({
  turnId,
  onFork,
  onRestore,
}: {
  turnId: string;
  onFork?: ((turnId: string) => void) | undefined;
  onRestore?: ((turnId: string) => void) | undefined;
}) {
  if (!onFork && !onRestore) return null;
  const btn =
    "inline-flex items-center gap-1 rounded px-1 normal-case tracking-normal text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 focus-visible:bg-zinc-800 focus-visible:text-zinc-200";
  return (
    <Marker
      data-checkpoint={turnId}
      className="mb-1 opacity-0 transition-opacity focus-within:opacity-100 hover:opacity-100"
    >
      <span className="flex items-center gap-1">
        <span>Checkpoint</span>
        {onRestore && (
          <button
            type="button"
            data-checkpoint-restore
            title="View the conversation as of this turn"
            onClick={() => onRestore(turnId)}
            className={btn}
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            Restore
          </button>
        )}
        {onFork && (
          <button
            type="button"
            data-checkpoint-fork
            title="Fork the conversation at this turn"
            onClick={() => onFork(turnId)}
            className={btn}
          >
            <GitFork className="size-3" aria-hidden="true" />
            Fork
          </button>
        )}
      </span>
    </Marker>
  );
}
