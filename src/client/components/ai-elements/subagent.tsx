import type { ToolCall } from "../../../shared/types";
import { Trace, TraceSection } from "../ui/trace";
import { formatDuration, Tool, toolStatus } from "./tool";

const PREVIEW_CHARS = 400;

/** A mu_delegate / subagent call: outer Trace (model, status, duration) → brief → inner calls → result. */
export function Subagent({
  call,
  brief,
  model,
  calls = [],
  result,
  markToolCall = true,
}: {
  call: ToolCall;
  /** Task brief handed to the delegate; falls back to the call input. */
  brief?: string | undefined;
  model?: string | undefined;
  /** Inner tool calls the delegate made. */
  calls?: ToolCall[];
  result?: string | undefined;
  /** Set false when wrapped in another container that already carries data-tool-call. */
  markToolCall?: boolean | undefined;
}) {
  const status = toolStatus(call);
  const task = brief ?? call.input;
  const out = result ?? call.output;
  return (
    <div
      data-subagent={call.name}
      data-tool-call={markToolCall ? call.name : undefined}
      data-status={status}
    >
      <Trace
        status={status}
        defaultOpen={status === "error"}
        title={
          <>
            <span className="font-medium text-zinc-300">{call.name}</span>
            {model ? (
              <span
                data-subagent-model
                className="ml-2 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400"
              >
                {model}
              </span>
            ) : null}
          </>
        }
        detail={call.durationMs !== undefined ? formatDuration(call.durationMs) : undefined}
      >
        <div className="flex flex-col gap-2">
          {task ? (
            <TraceSection label="Task">
              <p className="text-zinc-400 whitespace-pre-wrap">{task}</p>
            </TraceSection>
          ) : null}
          {calls.length > 0 && (
            <TraceSection label={`Tool calls (${calls.length})`}>
              <div className="flex flex-col gap-1">
                {calls.map((c, i) => (
                  <Tool key={c.id ?? `${c.name}-${i}`} call={c} />
                ))}
              </div>
            </TraceSection>
          )}
          {out ? (
            <TraceSection label="Result">
              <p data-subagent-result className="text-zinc-300 whitespace-pre-wrap">
                {out.length > PREVIEW_CHARS ? `${out.slice(0, PREVIEW_CHARS)}…` : out}
              </p>
              {out.length > PREVIEW_CHARS && (
                <details data-subagent-full className="mt-1">
                  <summary className="cursor-pointer text-zinc-500 hover:text-zinc-300">
                    Full output ({out.length.toLocaleString()} chars)
                  </summary>
                  <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-zinc-300">
                    {out}
                  </pre>
                </details>
              )}
              {call.truncated && (
                <p data-output-truncated className="text-xs text-zinc-500">
                  output truncated
                </p>
              )}
            </TraceSection>
          ) : null}
        </div>
      </Trace>
    </div>
  );
}
