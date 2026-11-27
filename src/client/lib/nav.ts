/** j/k/arrow/Home/End/0/G list navigation. Returns the new index, or null if not a nav key. */
export function navIndex(key: string, index: number, length: number): number | null {
  if (length === 0) return null;
  if (key === "j" || key === "ArrowDown") return Math.min(index + 1, length - 1);
  if (key === "k" || key === "ArrowUp") return Math.max(index - 1, 0);
  if (key === "G" || key === "End") return length - 1;
  if (key === "Home" || key === "0") return 0;
  return null;
}

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable);
}
