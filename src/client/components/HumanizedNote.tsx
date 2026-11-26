import { useState } from "react";
import { humanize } from "../lib/humanize";
import { MarkdownBody } from "./Markdown";

export type NoteMode = "beautified" | "formatted" | "raw";

const LABEL: Record<NoteMode, string> = {
  beautified: "Beautified",
  formatted: "Formatted",
  raw: "Raw",
};

export function ModeToggle({
  modes,
  mode,
  onChange,
}: {
  modes: NoteMode[];
  mode: NoteMode;
  onChange: (m: NoteMode) => void;
}) {
  return (
    <div data-mode-toggle className="inline-flex gap-1 text-[11px]">
      {modes.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={m === mode}
          data-mode={m}
          onClick={() => onChange(m)}
          className={`rounded px-1.5 py-0.5 ${m === mode ? "bg-zinc-700 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
        >
          {LABEL[m]}
        </button>
      ))}
    </div>
  );
}

/** A note body with a `Formatted | Raw` toggle (default Formatted). Raw text is never altered. */
export function HumanizedNote({
  text,
  mode: forced,
}: {
  text: string;
  /** Controlled mode (hides the local toggle). */
  mode?: "formatted" | "raw";
}) {
  const [local, setMode] = useState<NoteMode>("formatted");
  const mode = forced ?? local;
  return (
    <div data-humanized-note>
      {!forced && (
        <div className="mb-1 flex justify-end">
          <ModeToggle modes={["formatted", "raw"]} mode={mode} onChange={setMode} />
        </div>
      )}
      {mode === "raw" ? (
        <pre data-raw className="whitespace-pre-wrap text-xs">
          {text}
        </pre>
      ) : (
        <MarkdownBody text={humanize(text)} />
      )}
    </div>
  );
}
