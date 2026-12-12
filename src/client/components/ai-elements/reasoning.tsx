import { useState } from "react";
import { cn } from "@/lib/utils";
import { TraceContent, TraceItem, TraceTrigger } from "../ui/trace";
import { formatDuration } from "./tool";

/**
 * Thinking text on the shared Trace primitive. Open + shimmer while streaming, folds to
 * "Thought for Xs" when done; once the user toggles it by hand the automatic open/fold stops.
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
    <TraceItem
      open={open}
      onOpenChange={setManual}
      status={streaming ? "running" : "done"}
      data-reasoning={streaming ? "streaming" : "done"}
    >
      <TraceTrigger className="text-zinc-500">
        <span className={cn("truncate", streaming && "shimmer")}>{label}</span>
      </TraceTrigger>
      <TraceContent>
        <p className="border-t border-zinc-800 p-2 whitespace-pre-wrap text-zinc-400">{text}</p>
      </TraceContent>
    </TraceItem>
  );
}
