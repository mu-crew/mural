import type { View } from "../components/TopBar";

/** `g` + letter jumps between tabs. Plain `g` keeps its per-view meaning (e.g. Thread: scroll to top). */
export const CHORD_MS = 1000;
export const CHORD_TARGETS: Record<string, View> = {
  n: "next",
  a: "agents",
  g: "graph",
  o: "goal",
};

export interface ChordState {
  armedAt: number | null;
}
export const IDLE_CHORD: ChordState = { armedAt: null };

/**
 * Pure chord state machine. Feed it every unmodified, non-typing keydown.
 * `view` is set when the key completed a chord. The `g` that arms is never consumed.
 */
export function chordStep(
  state: ChordState,
  key: string,
  now: number,
): { state: ChordState; view?: View } {
  const live = state.armedAt !== null && now - state.armedAt <= CHORD_MS;
  if (live) {
    const view = CHORD_TARGETS[key];
    if (view) return { state: IDLE_CHORD, view };
  }
  // `g g` completes (graph); any other `g` (re)arms; everything else disarms.
  return key === "g" ? { state: { armedAt: now } } : { state: IDLE_CHORD };
}

const MODAL =
  '[role="dialog"][aria-label="Keyboard shortcuts"], [role="dialog"][aria-label="Command palette"], [data-write-modal], [data-review-outbox], [data-diff-modal]';
/**
 * True while the help, palette or write modal is mounted: view/drawer handlers (capture phase)
 * must stand down. The inline Join Review is not a modal (it is an Esc layer): `?` still works.
 */
export function modalOpen(doc: Pick<Document, "querySelector"> = document): boolean {
  return !!doc.querySelector(MODAL);
}

/** Esc peel-off order, innermost first. Used by tests and documented in the help. */
export const ESCAPE_ORDER = [
  "actions menu",
  "help / palette",
  "diff / drawer / artifact preview",
  "goal peek",
  "join review",
  "thread / task detail",
] as const;
