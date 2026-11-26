/** Hash routes + in-memory navigation history + preserved Graph viewport/selection. */

export type Route =
  | { kind: "next" }
  | { kind: "agents" }
  | { kind: "graph"; workstream?: string }
  | { kind: "thread"; sessionKey: string }
  | { kind: "task"; workstream: string; id: string };

const enc = encodeURIComponent;

/** Serialize a route to a hash string without the leading '#'. */
export function formatRoute(r: Route): string {
  switch (r.kind) {
    case "next":
      return "/next";
    case "agents":
      return "/agents";
    case "graph":
      return r.workstream ? `/graph/${enc(r.workstream)}` : "/graph";
    case "thread":
      return `/thread/${enc(r.sessionKey)}`;
    case "task":
      return `/task/${enc(r.workstream)}/${enc(r.id)}`;
  }
}

/** Parse `#/...` (or `/...`); unknown/malformed input falls back to `next`. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "").split("?")[0] ?? "";
  const parts = path.split("/").filter(Boolean);
  try {
    const dec = parts.map(decodeURIComponent);
    const [kind, a, b] = dec;
    if (kind === "agents") return { kind: "agents" };
    if (kind === "graph") return a ? { kind: "graph", workstream: a } : { kind: "graph" };
    if (kind === "thread" && a) return { kind: "thread", sessionKey: a };
    if (kind === "task" && a && b) return { kind: "task", workstream: a, id: b };
  } catch {
    // malformed percent-encoding
  }
  return { kind: "next" };
}

export interface NavEntry {
  route: string;
}
export interface NavHistory {
  entries: NavEntry[];
  index: number;
}

export const NAV_CAP = 50;

export function createHistory(route: string): NavHistory {
  return { entries: [{ route }], index: 0 };
}

/** Push, truncating forward entries; no-op if same as current. Caps at NAV_CAP (drops oldest). */
export function pushEntry(h: NavHistory, route: string): NavHistory {
  if (h.entries[h.index]?.route === route) return h;
  const entries = [...h.entries.slice(0, h.index + 1), { route }].slice(-NAV_CAP);
  return { entries, index: entries.length - 1 };
}

export const canBack = (h: NavHistory) => h.index > 0;
export const canForward = (h: NavHistory) => h.index < h.entries.length - 1;
export const back = (h: NavHistory): NavHistory => (canBack(h) ? { ...h, index: h.index - 1 } : h);
export const forward = (h: NavHistory): NavHistory =>
  canForward(h) ? { ...h, index: h.index + 1 } : h;

/** Alt+[ / Alt+] (matched by code: macOS Option+[ yields a different character). */
export function historyKey(e: {
  altKey: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  code: string;
}): "back" | "forward" | null {
  if (!e.altKey || e.metaKey || e.ctrlKey) return null;
  if (e.code === "BracketLeft") return "back";
  if (e.code === "BracketRight") return "forward";
  return null;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** Module-level so unmounting GraphView (Graph -> Thread) never loses it. */
const viewports = new Map<string, Viewport>();
const selections = new Map<string, string>();

export const graphState = {
  getViewport: (ws: string) => viewports.get(ws),
  setViewport: (ws: string, v: Viewport) => void viewports.set(ws, v),
  getSelected: (ws: string) => selections.get(ws) ?? null,
  setSelected: (ws: string, key: string | null) =>
    void (key ? selections.set(ws, key) : selections.delete(ws)),
  clear: () => {
    viewports.clear();
    selections.clear();
  },
};
