import { useEffect, useRef, useState } from "react";
import { copyText } from "../lib/clipboard";

export const COPIED_MS = 1500;

export function CopyButton({
  text,
  getText,
  onCopy,
  label = "Copy",
  showLabel = false,
  role,
  className = "",
}: {
  text?: string;
  /** Lazy source, used instead of `text` when set. */
  getText?: () => string | Promise<string>;
  /** Custom copy action (e.g. image); resolves true on success. */
  onCopy?: () => Promise<boolean>;
  label?: string;
  /** Render the label as visible text (menu items). */
  showLabel?: boolean;
  role?: "menuitem";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const click = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = onCopy ? await onCopy() : await copyText(getText ? await getText() : (text ?? ""));
    if (!ok) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <button
      type="button"
      data-copy-button
      role={role}
      title={copied ? "Copied" : label}
      aria-label={copied ? "Copied" : label}
      onClick={click}
      className={`inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 ${className}`}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {copied ? (
          <path d="M3 8.5l3.5 3.5L13 4.5" />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
            <path d="M10.5 5.5v-2a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3.5V9A1.5 1.5 0 0 0 4 10.5h1.5" />
          </>
        )}
      </svg>
      {copied ? <span role="status">Copied</span> : showLabel && <span>{label}</span>}
    </button>
  );
}
