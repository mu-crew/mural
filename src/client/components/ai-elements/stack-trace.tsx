import { ChevronRight } from "lucide-react";
import { useContext, useState } from "react";
import { cn } from "@/lib/utils";
import type { FileRef } from "../../lib/links";
import { FileLinksContext } from "../Markdown";

export interface StackFrame {
  raw: string;
  fn?: string | undefined;
  ref?: FileRef | undefined;
  /** node_modules / node: internals / framework frames: collapsed by default. */
  internal: boolean;
}

export interface ParsedStack {
  title: string;
  frames: StackFrame[];
}

const FRAME_RE = /^\s*(?:at|❯)\s+(?:(.*?)\s+\()?(.+?):(\d+)(?::(\d+))?\)?\s*$/;
const NATIVE_RE = /^\s*(?:at|❯)\s+(.+?)\s+\(native\)\s*$/;
const INTERNAL_RE = /node_modules[\\/]|^node:|^internal\/|^<anonymous>|\(native\)/;

const IS_FRAME_RE = /^\s*(?:at|❯)\s/;

/** Parse a V8/Node style stack: leading non-`at` lines are the title, `at ...` lines are frames. */
export function parseStackTrace(text: string): ParsedStack {
  const title: string[] = [];
  const frames: StackFrame[] = [];
  for (const line of text.split("\n")) {
    if (IS_FRAME_RE.test(line)) {
      const m = FRAME_RE.exec(line);
      if (m) {
        const cleaned = (m[2] ?? "").replace(/^async\s+/, "");
        let fn = m[1];
        let rawPath = cleaned;
        if (!fn && /^\s*❯/.test(line)) {
          const named = /^(.+?)\s+(\S+)$/.exec(cleaned);
          if (named) {
            fn = named[1];
            rawPath = named[2] ?? cleaned;
          }
        }
        const path = rawPath.replace(/^file:\/\//, "");
        const ref: FileRef = { path, line: Number(m[3]) };
        if (m[4]) ref.col = Number(m[4]);
        frames.push({ raw: line.trim(), fn, ref, internal: INTERNAL_RE.test(path) });
      } else frames.push({ raw: line.trim(), fn: NATIVE_RE.exec(line)?.[1], internal: true });
    } else if (frames.length === 0) title.push(line);
  }
  return { title: title.join("\n").trim(), frames };
}

export const looksLikeStackTrace = (text: string) => /^\s*(?:at|❯)\s.+:\d+/m.test(text);

/** Error title, clickable app frames, collapsed node_modules/framework frames. */
export function StackTrace({
  text,
  onOpenFile,
  className,
}: {
  text: string;
  /** Defaults to FileLinksContext.openFile; without either, frames render as plain text. */
  onOpenFile?: ((ref: FileRef) => void) | undefined;
  className?: string | undefined;
}) {
  const files = useContext(FileLinksContext);
  const open = onOpenFile ?? files?.openFile;
  const [showInternal, setShowInternal] = useState(false);
  const { title, frames } = parseStackTrace(text);
  const app = frames.filter((f) => !f.internal);
  const internal = frames.length - app.length;
  const renderFrame = (f: StackFrame, i: number) => (
    <li key={`${i}:${f.raw}`} data-frame={f.internal ? "internal" : "app"} className="truncate">
      {f.ref && open && !f.internal ? (
        <button
          type="button"
          data-file-link={f.ref.path}
          title={`Open ${f.ref.path}:${f.ref.line}`}
          onClick={() => f.ref && open(f.ref)}
          className="text-left text-blue-300 hover:underline"
        >
          {f.raw}
        </button>
      ) : (
        <span className={f.internal ? "text-zinc-600" : "text-zinc-300"}>{f.raw}</span>
      )}
    </li>
  );
  return (
    <div
      data-slot="stack-trace"
      className={cn(
        "rounded-md border border-red-900/50 bg-red-950/20 p-2 font-mono text-xs",
        className,
      )}
    >
      {title ? (
        <div data-stack-title className="whitespace-pre-wrap break-words text-red-300">
          {title}
        </div>
      ) : null}
      <ul className="mt-1 space-y-0.5">{app.map(renderFrame)}</ul>
      {internal > 0 ? (
        <>
          <button
            type="button"
            data-stack-toggle
            aria-expanded={showInternal}
            onClick={() => setShowInternal((v) => !v)}
            className="mt-1 flex items-center gap-1 text-zinc-500 hover:text-zinc-300"
          >
            <ChevronRight
              className={cn("size-3 transition-transform", showInternal && "rotate-90")}
              aria-hidden="true"
            />
            {showInternal ? "Hide" : "Show"} {internal} internal frame{internal === 1 ? "" : "s"}
          </button>
          {showInternal ? (
            <ul className="mt-1 space-y-0.5">
              {frames.filter((f) => f.internal).map(renderFrame)}
            </ul>
          ) : null}
        </>
      ) : null}
      <details data-stack-raw className="mt-1">
        <summary className="cursor-pointer text-zinc-500 hover:text-zinc-300">Raw output</summary>
        <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap text-zinc-400">{text}</pre>
      </details>
    </div>
  );
}
