import type { ReactNode } from "react";
import type { RunningTool } from "../../shared/types";
import { formatRunSummary, type WorkRun } from "../lib/work-runs";
import { ChainOfThought } from "./ai-elements/chain-of-thought";

/** Last non-empty narration line (≤120 chars), else the first failed call's summary. */
export function runSubtitle(run: WorkRun): string {
  for (const t of run.turns)
    for (const c of t.toolCalls)
      if (c.isError) return `failed: ${c.summary ?? c.name}`.slice(0, 120);
  for (let i = run.turns.length - 1; i >= 0; i--) {
    const line = run.turns[i]?.text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .pop();
    if (line) return line.slice(0, 120);
  }
  return "";
}

export function RunningToolPill({ tool, now }: { tool: RunningTool; now?: number }) {
  const elapsed = Math.max(
    0,
    Math.round((tool.elapsedMs ?? (now ?? Date.now()) - tool.since) / 1000),
  );
  return (
    <span data-running-tool={tool.name} className="text-[11px] text-blue-300">
      ⟳ {tool.name} · {elapsed}s
    </span>
  );
}

/** Collapsible summary bar for a run of intermediate tool turns. */
export function WorkRunCard({
  run,
  expanded,
  onToggle,
  runningTool,
  actions,
  hidden = 0,
  children,
  prominent,
}: {
  run: WorkRun;
  expanded: boolean;
  onToggle: () => void;
  runningTool?: RunningTool | undefined;
  /** Item-level actions (the `…` Thread Actions slot). */
  actions?: ReactNode;
  /** Earlier turns omitted from the live tail view. */
  hidden?: number;
  /** Expanded body: one TurnCard per run turn. */
  children?: ReactNode;
  /** Hoisted images / artifacts / latest diffs, shown while collapsed. */
  prominent?: ReactNode;
}) {
  const failed = run.stats.errorCount > 0;
  const subtitle = runSubtitle(run);
  const bodyId = `${run.id}-body`;
  return (
    <section
      data-work-run={run.id}
      data-expanded={expanded ? "true" : "false"}
      data-live={run.live ? "true" : undefined}
      className="group relative mt-2"
    >
      <ChainOfThought
        open={expanded}
        onOpenChange={onToggle}
        bodyId={bodyId}
        failed={failed}
        header={
          <>
            <span className="shrink-0 font-medium text-zinc-400">
              {formatRunSummary(run.stats, run.live)}
            </span>
            {failed && (
              <span data-run-failed className="shrink-0 rounded bg-red-500/15 px-1.5 text-red-300">
                {run.stats.errorCount} failed
              </span>
            )}
            {run.live && runningTool && <RunningToolPill tool={runningTool} />}
            {subtitle && <span className="min-w-0 flex-1 truncate text-zinc-600">{subtitle}</span>}
          </>
        }
        actions={
          <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
            {actions}
          </div>
        }
      >
        {hidden > 0 && (
          <p data-run-hidden className="text-xs text-zinc-500">
            {hidden} earlier turn{hidden === 1 ? "" : "s"} hidden while live — expand to show all
          </p>
        )}
        {children}
      </ChainOfThought>
      {!expanded && prominent && <div className="mt-2 space-y-2">{prominent}</div>}
    </section>
  );
}
