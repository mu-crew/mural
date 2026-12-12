import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { parseAnsi } from "../AnsiText";
import { CopyButton } from "../CopyButton";

export type TerminalStatus = "running" | "done" | "error";

/** Colored ANSI output; shared by Terminal and compact Trace bodies. */
export function AnsiOutput({ text, className }: { text: string; className?: string }) {
  let offset = 0;
  const spans = parseAnsi(text).map((s) => {
    const key = `s-${offset}`;
    offset += s.text.length;
    return { key, style: s.style, text: s.text };
  });
  return (
    <pre
      data-terminal-output
      className={cn(
        "overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-zinc-300",
        className,
      )}
    >
      {spans.map((s) => (
        <span key={s.key} style={s.style}>
          {s.text}
        </span>
      ))}
    </pre>
  );
}

export function ExitBadge({ exitCode }: { exitCode: number }) {
  return (
    <span
      data-exit-code={exitCode}
      className={cn(
        "rounded px-1 font-mono text-[10px]",
        exitCode === 0 ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300",
      )}
    >
      exit {exitCode}
    </span>
  );
}

/**
 * Shell command + (streaming) ANSI output. Auto-expands when output first arrives;
 * `compact` drops the chrome for use inside a Trace body.
 */
export function Terminal({
  command,
  output,
  exitCode,
  status,
  compact = false,
  defaultOpen,
  truncated = false,
  className,
}: {
  command?: string | undefined;
  output: string;
  exitCode?: number | null | undefined;
  /** Defaults from exitCode: undefined → running, 0 → done, else error. */
  status?: TerminalStatus | undefined;
  compact?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  /** The recorded output was cut short upstream. */
  truncated?: boolean | undefined;
  className?: string | undefined;
}) {
  const st: TerminalStatus =
    status ?? (exitCode == null ? "running" : exitCode === 0 ? "done" : "error");
  const [open, setOpen] = useState(defaultOpen ?? output.length > 0);
  const hadOutput = useRef(output.length > 0);
  useEffect(() => {
    if (!hadOutput.current && output.length > 0) {
      hadOutput.current = true;
      setOpen(true);
    }
  }, [output]);

  if (compact)
    return (
      <div data-slot="terminal" data-status={st} data-compact className={className}>
        <AnsiOutput text={output} />
        {truncated && <TruncatedNote />}
      </div>
    );

  const plain = parseAnsi(output)
    .map((s) => s.text)
    .join("");
  return (
    <div
      data-slot="terminal"
      data-status={st}
      className={cn("rounded-md border border-zinc-800 bg-[#0a0b0e] text-xs", className)}
    >
      <div className="flex items-center gap-2 px-2 py-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Collapse output" : "Expand output"}
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronRight
            className={cn(
              "size-3 shrink-0 text-zinc-500 transition-transform",
              open && "rotate-90",
            )}
            aria-hidden="true"
          />
          <code className={cn("min-w-0 flex-1 truncate font-mono", st === "running" && "shimmer")}>
            <span className="text-zinc-500">$ </span>
            {command ?? ""}
          </code>
        </button>
        {st === "running" ? (
          <span data-terminal-status="running" className="text-zinc-500">
            running
          </span>
        ) : exitCode != null ? (
          <ExitBadge exitCode={exitCode} />
        ) : null}
        {output ? <CopyButton text={plain} label="Copy output" /> : null}
      </div>
      {open && output ? (
        <div className="border-t border-zinc-800 p-2">
          <AnsiOutput text={output} />
        </div>
      ) : null}
      {truncated && (
        <div className="border-t border-zinc-800 px-2 py-1">
          <TruncatedNote />
        </div>
      )}
    </div>
  );
}

function TruncatedNote() {
  return (
    <p data-output-truncated className="text-[10px] text-zinc-500">
      output truncated
    </p>
  );
}
