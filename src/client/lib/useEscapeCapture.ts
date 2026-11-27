import { useCallback, useEffect, useRef } from "react";

// One window capture listener for every Esc layer. The most recently opened layer is on top
// and gets Esc; the event is then hidden from every other handler (views, App).
const stack: { current: () => void }[] = [];
function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  const top = stack[stack.length - 1];
  if (!top) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  top.current();
}
// Installed at module load, before any view mounts its own capture listener, so the topmost
// Esc layer always runs first (window listeners fire in registration order).
globalThis.window?.addEventListener("keydown", onKey, true);

/**
 * While `active`, Esc runs `onEscape` if this is the topmost open layer (latest opened).
 * Returns `isTop()`: whether this layer is currently the topmost one (for its own keys).
 */
export function useEscapeCapture(active: boolean, onEscape: () => void): () => boolean {
  const cb = useRef(onEscape);
  cb.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const entry = cb;
    stack.push(entry);
    return () => {
      const i = stack.lastIndexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
  return useCallback(() => stack[stack.length - 1] === cb, []);
}

/** True while any Esc layer (popup, menu, modal) is open. */
export const escapeLayerOpen = (): boolean => stack.length > 0;

/** Popup dismissal: Esc (when topmost) or a pointerdown outside `root` closes it. */
export function useDismiss(
  open: boolean,
  root: { current: Element | null },
  onClose: () => void,
): void {
  useEscapeCapture(open, onClose);
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target))
        cb.current();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [open, root]);
}
