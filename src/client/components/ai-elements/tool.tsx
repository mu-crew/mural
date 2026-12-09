import { Maximize2 } from "lucide-react";
import { useState } from "react";
import type { ToolCall } from "../../../shared/types";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "../ui/sheet";
import { Trace, TraceSection, type TraceStatus } from "../ui/trace";

/** Outputs longer than this get an inline preview plus a Sheet with the full text. */
export const LARGE_OUTPUT_CHARS = 4000;

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

export function toolStatus(call: ToolCall): TraceStatus {
  if (call.isError) return "error";
  if (call.status === "running" || call.status === "pending") return "running";
  return "done";
}

const PRE =
  "max-h-64 overflow-auto rounded bg-black/30 p-2 font-mono text-[11px] whitespace-pre-wrap text-zinc-300";

/** One tool call as a compact Trace line; failed calls open automatically. */
export function Tool({ call }: { call: ToolCall }) {
  const status = toolStatus(call);
  const output = call.output ?? "";
  const large = output.length > LARGE_OUTPUT_CHARS;
  // Untouched calls follow status (failed => open); a manual toggle sticks.
  const [manual, setManual] = useState<boolean | null>(null);
  const open = manual ?? status === "error";
  return (
    <div data-tool={call.name} data-status={status}>
      <Trace
        title={
          <>
            <span className="font-medium text-zinc-300">{call.name}</span>
            {call.summary ? <span className="ml-2 text-zinc-500">{call.summary}</span> : null}
          </>
        }
        status={status}
        detail={call.durationMs !== undefined ? formatDuration(call.durationMs) : undefined}
        open={open}
        onOpenChange={setManual}
      >
        <div className="flex flex-col gap-2">
          {call.input ? (
            <TraceSection label="Input">
              <pre className={PRE}>{call.input}</pre>
            </TraceSection>
          ) : null}
          {output ? (
            <TraceSection label="Output">
              <pre className={PRE}>{large ? output.slice(0, LARGE_OUTPUT_CHARS) : output}</pre>
              {large && (
                <Sheet>
                  <SheetTrigger
                    data-tool-sheet-trigger
                    className="inline-flex items-center gap-1 self-start text-[11px] text-blue-300 hover:underline"
                  >
                    <Maximize2 className="size-3" aria-hidden="true" />
                    View full output ({output.length.toLocaleString()} chars)
                  </SheetTrigger>
                  <SheetContent className="w-[48rem]">
                    <SheetTitle>{call.name} output</SheetTitle>
                    <SheetDescription>{call.summary ?? "Full tool output"}</SheetDescription>
                    <pre className={`${PRE} max-h-none flex-1`}>{output}</pre>
                  </SheetContent>
                </Sheet>
              )}
              {call.truncated && (
                <span className="text-[10px] text-zinc-500">output truncated</span>
              )}
            </TraceSection>
          ) : null}
          {!call.input && !output && <span className="text-zinc-500">No input or output.</span>}
        </div>
      </Trace>
    </div>
  );
}
