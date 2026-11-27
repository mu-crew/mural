/**
 * Lightweight per-session in-memory view state cache so Back / Esc / tab switches
 * restore the highlighted item and scroll position instead of snapping back to the top.
 */
export interface SavedViewState {
  index?: number;
  activeKey?: string;
  scrollTop?: number;
}

const store = new Map<string, SavedViewState>();

export function loadViewState(key: string): SavedViewState {
  return store.get(key) ?? {};
}

export function saveViewState(key: string, patch: SavedViewState): void {
  store.set(key, { ...store.get(key), ...patch });
}

export function clearViewState(): void {
  store.clear();
}
