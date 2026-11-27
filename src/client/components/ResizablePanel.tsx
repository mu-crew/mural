import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

export const MIN_WIDTH = 320;
export const DEFAULT_WIDTH = 480;
export const KEY_STEP = 24;
export const EXPANDED_VW = 0.82;

export const maxWidthFor = (viewport: number): number => Math.min(1200, viewport * 0.9);

export function clampWidth(w: number, viewport: number): number {
  const max = Math.max(MIN_WIDTH, maxWidthFor(viewport));
  return Math.round(Math.min(max, Math.max(MIN_WIDTH, w)));
}

const storeKey = (k: string) => `mural.panel.${k}`;

export function loadWidth(key: string, viewport: number, fallback = DEFAULT_WIDTH): number {
  try {
    const n = Number(globalThis.localStorage?.getItem(storeKey(key)));
    if (Number.isFinite(n) && n > 0) return clampWidth(n, viewport);
  } catch {}
  return clampWidth(fallback, viewport);
}

export function saveWidth(key: string, width: number): void {
  try {
    globalThis.localStorage?.setItem(storeKey(key), String(width));
  } catch {}
}

const vw = () => (typeof window === "undefined" ? 1440 : window.innerWidth);

const btn = "rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100";

export function ResizablePanel({
  storageKey,
  title,
  headerActions,
  onClose,
  onBack,
  children,
  defaultWidth = DEFAULT_WIDTH,
  label,
}: {
  storageKey: string;
  title?: ReactNode;
  headerActions?: ReactNode;
  onClose?: (() => void) | undefined;
  /** Sidebar history: shows a ← button that returns to the previous panel view. */
  onBack?: (() => void) | undefined;
  children: ReactNode;
  defaultWidth?: number;
  label?: string;
}) {
  const [saved, setSaved] = useState(() => loadWidth(storageKey, vw(), defaultWidth));
  const [expanded, setExpanded] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  useEffect(() => {
    setSaved(loadWidth(storageKey, vw(), defaultWidth));
  }, [storageKey, defaultWidth]);

  const width = expanded ? clampWidth(vw() * EXPANDED_VW, vw()) : (dragWidth ?? saved);

  const commit = (w: number) => {
    const c = clampWidth(w, vw());
    setSaved(c);
    saveWidth(storageKey, c);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (expanded || e.button !== 0) return;
    e.preventDefault();
    cleanup.current?.();
    const startX = e.clientX;
    const startW = saved;
    let last = startW;
    const move = (ev: globalThis.PointerEvent) => {
      last = clampWidth(startW + (startX - ev.clientX), vw());
      setDragWidth(last);
    };
    const end = () => {
      cleanup.current?.();
      setDragWidth(null);
      commit(last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    cleanup.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      cleanup.current = null;
    };
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (expanded) return;
    if (e.key === "ArrowLeft") commit(saved + KEY_STEP);
    else if (e.key === "ArrowRight") commit(saved - KEY_STEP);
    else return;
    e.preventDefault();
  };

  return (
    <aside
      data-resizable-panel={storageKey}
      aria-label={label}
      style={{ width }}
      className="relative flex h-full max-w-[90vw] shrink-0 flex-col border-l border-zinc-800 bg-zinc-950"
    >
      {/* biome-ignore lint/a11y/useSemanticElements: draggable splitter, <hr> cannot take focus/drag */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={Math.round(maxWidthFor(vw()))}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none hover:bg-sky-500/40 focus:bg-sky-500/60 focus:outline-none"
      />
      <header className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
        {onBack && (
          <button
            type="button"
            data-action="panel-back"
            aria-label="Back"
            title="Back (Backspace)"
            onClick={onBack}
            className="shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            ←
          </button>
        )}
        <div className="min-w-0 flex-1 truncate text-sm text-zinc-200">{title}</div>
        {headerActions}
        <button
          type="button"
          className={btn}
          aria-pressed={expanded}
          aria-label={expanded ? "Restore panel width" : "Expand panel"}
          title={expanded ? "Restore" : "Expand"}
          onClick={() => setExpanded((x) => !x)}
        >
          {expanded ? "Restore" : "Expand"}
        </button>
        {onClose && (
          <button
            type="button"
            className={btn}
            aria-label="Collapse panel"
            title="Collapse"
            onClick={onClose}
          >
            ×
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </aside>
  );
}
