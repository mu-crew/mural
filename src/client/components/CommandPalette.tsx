import { useEffect, useMemo, useRef, useState } from "react";
import { fuzzyFilter } from "../lib/fuzzy";
import { navIndex } from "../lib/nav";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { GLYPH } from "./Vocab";

export interface PaletteItem {
  id: string;
  label: string;
  /** Right-aligned hint, e.g. scope or shortcut. */
  hint?: string;
  /** Entity type; renders the canonical mark. */
  type?: "task" | "check" | "thread";
  /** Extra text matched by the fuzzy finder but not displayed. */
  keywords?: string;
  run: () => void;
}

interface Props {
  open: boolean;
  items: PaletteItem[];
  placeholder?: string;
  onClose: () => void;
}

export const paletteText = (i: PaletteItem) => `${i.label} ${i.hint ?? ""} ${i.keywords ?? ""}`;

/** Reusable fuzzy-finder modal; views contribute `items`. */
export function CommandPalette({
  open,
  items,
  placeholder = "Type a command or search…",
  onClose,
}: Props) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => fuzzyFilter(items, query, paletteText), [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      input.current?.focus();
    }
  }, [open]);

  useEscapeCapture(open, onClose);

  if (!open) return null;

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click-to-close; Esc handled by keyboard
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-label="Command palette"
        className="w-full max-w-xl rounded-lg border border-zinc-700 bg-[#14161b] shadow-xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={input}
          value={query}
          placeholder={placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(shown[index]);
            } else {
              const nav =
                e.key === "ArrowDown" ||
                e.key === "ArrowUp" ||
                (e.ctrlKey && (e.key === "n" || e.key === "p"))
                  ? navIndex(e.key === "ArrowUp" || e.key === "p" ? "k" : "j", index, shown.length)
                  : null;
              if (nav !== null) {
                e.preventDefault();
                setIndex(nav);
              }
            }
          }}
          className="w-full border-b border-zinc-800 bg-transparent px-4 py-3 text-sm outline-none"
        />
        <ul className="max-h-80 overflow-auto py-1">
          {shown.length === 0 && <li className="px-4 py-2 text-sm text-zinc-500">No matches</li>}
          {shown.map((item, i) => (
            <li key={item.id}>
              <button
                type="button"
                aria-current={i === index}
                onMouseEnter={() => setIndex(i)}
                onClick={() => choose(item)}
                className={`flex w-full justify-between px-4 py-1.5 text-left text-sm ${i === index ? "bg-zinc-800" : ""}`}
              >
                <span>
                  {item.type && (
                    <span
                      aria-hidden="true"
                      data-mark={item.type}
                      className="mr-2 font-mono text-zinc-400"
                    >
                      {GLYPH[item.type === "check" ? "check" : item.type]}
                    </span>
                  )}
                  {item.label}
                </span>
                {item.hint && <span className="text-xs text-zinc-500">{item.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
