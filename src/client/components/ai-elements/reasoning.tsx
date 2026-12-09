import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { formatDuration } from "./tool";

/**
 * Thinking text in Trace styling. Open + shimmer while streaming, folds to "Thought for Xs"
 * when done; once the user toggles it by hand the automatic open/fold stops.
 * (Trace itself is uncontrolled, so this drives a controlled Collapsible with the same look.)
 */
export function Reasoning({
  text,
  streaming = false,
  durationMs,
}: {
  text: string;
  streaming?: boolean;
  durationMs?: number | undefined;
}) {
  const [manual, setManual] = useState<boolean | null>(null);
  const open = manual ?? streaming;
  const label = streaming
    ? "Thinking…"
    : durationMs !== undefined
      ? `Thought for ${formatDuration(durationMs)}`
      : "Thought";
  return (
    <Collapsible
      open={open}
      onOpenChange={setManual}
      data-reasoning={streaming ? "streaming" : "done"}
      data-slot="trace"
      data-status={streaming ? "running" : "done"}
      className="rounded-md border border-zinc-800 bg-zinc-900/30 text-xs"
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-zinc-500">
        <ChevronRight
          className="size-3 transition-transform group-data-[panel-open]:rotate-90"
          aria-hidden="true"
        />
        <span className={cn("min-w-0 flex-1 truncate", streaming && "shimmer")}>{label}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <p className="border-t border-zinc-800 p-2 whitespace-pre-wrap text-zinc-400">{text}</p>
      </CollapsiblePanel>
    </Collapsible>
  );
}
