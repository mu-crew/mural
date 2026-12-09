import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { parseAnsi } from "../AnsiText";
import { CopyButton } from "../CopyButton";

export function CodeBlock({
  code,
  language,
  ansi = false,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  code: string;
  language?: string;
  /** Render ANSI SGR escapes as colour instead of raw text. */
  ansi?: boolean;
}) {
  return (
    <div
      data-slot="code-block"
      data-language={language}
      className={cn("rounded-md border border-zinc-800 bg-[#0a0b0e]", className)}
      {...props}
    >
      <div className="flex items-center justify-between px-2 pt-1">
        <span className="text-[10px] text-zinc-500">{language ?? ""}</span>
        <CopyButton text={code} />
      </div>
      <pre className="overflow-x-auto px-2 pb-2 font-mono text-xs whitespace-pre-wrap text-zinc-300">
        <code>
          {ansi
            ? parseAnsi(code).map((s, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static parsed ANSI span list
                <span key={i} style={s.style}>
                  {s.text}
                </span>
              ))
            : code}
        </code>
      </pre>
    </div>
  );
}
