/** Hash routes + in-memory navigation history + preserved Graph viewport/selection. */

export type Route =
  | { kind: "next" }
  | { kind: "agents" }
  | { kind: "graph"; workstream?: string }
  | { kind: "thread"; sessionKey: string; turn?: string; branch?: string }
  | { kind: "goal"; workstream: string; id: string; selected?: string }
  | { kind: "task"; workstream: string; id: string };

const enc = encodeURIComponent;

function query(p: Record<string, string | undefined>): string {
  const q = Object.entries(p)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${enc(v as string)}`);
  return q.length ? `?${q.join("&")}` : "";
}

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
      return `/thread/${enc(r.sessionKey)}${query({ turn: r.turn, branch: r.branch })}`;
    case "goal":
      return `/goal/${enc(r.workstream)}/${enc(r.id)}${query({ selected: r.selected })}`;
    case "task":
      return `/task/${enc(r.workstream)}/${enc(r.id)}`;
  }
}

/** Parse `#/...` (or `/...`); unknown/malformed input falls back to `next`. */
export function parseRoute(hash: string): Route {
  const [path = "", qs = ""] = hash.replace(/^#/, "").split("?", 2);
  const params = new URLSearchParams(qs);
  const parts = path.split("/").filter(Boolean);
  try {
    const dec = parts.map(decodeURIComponent);
    const [kind, a, b] = dec;
    if (kind === "agents") return { kind: "agents" };
    if (kind === "graph") return a ? { kind: "graph", workstream: a } : { kind: "graph" };
    if (kind === "thread" && a) {
      const turn = params.get("turn");
      const branch = params.get("branch");
      return {
        kind: "thread",
        sessionKey: a,
        ...(turn ? { turn } : {}),
        ...(branch ? { branch } : {}),
      };
    }
    if (kind === "goal" && a && b) {
      const selected = params.get("selected");
      return { kind: "goal", workstream: a, id: b, ...(selected ? { selected } : {}) };
    }
    if (kind === "task" && a && b) return { kind: "task", workstream: a, id: b };
  } catch {
    // malformed percent-encoding
  }
  return { kind: "next" };
}

export interface NavEntry {
  route: string;
  turnId?: string;
  branchId?: string;
  selection?: string;
  scrollTop?: number;
}
type EntryExtra = Omit<NavEntry, "route">;
export interface NavHistory {
  entries: NavEntry[];
  index: number;
}

export const NAV_CAP = 50;

export function createHistory(route: string): NavHistory {
  return { entries: [entryFor(route)], index: 0 };
}

/** Push, truncating forward entries; no-op if same as current. Caps at NAV_CAP (drops oldest). */
export function pushEntry(h: NavHistory, route: string, extra: EntryExtra = {}): NavHistory {
  if (h.entries[h.index]?.route === route) return h;
  const entries = [...h.entries.slice(0, h.index + 1), { ...entryFor(route), ...extra }].slice(
    -NAV_CAP,
  );
  return { entries, index: entries.length - 1 };
}

/** Derive turn/branch/selection from the route's own query so entries restore without App help. */
function entryFor(route: string): NavEntry {
  const r = parseRoute(route);
  const e: NavEntry = { route };
  if (r.kind === "thread") {
    if (r.turn) e.turnId = r.turn;
    if (r.branch) e.branchId = r.branch;
  } else if (r.kind === "goal" && r.selected) e.selection = r.selected;
  return e;
}

/** Record view state (e.g. scrollTop) on the current entry. */
export function updateEntry(h: NavHistory, extra: EntryExtra): NavHistory {
  const entries = h.entries.map((e, i) => (i === h.index ? { ...e, ...extra } : e));
  return { ...h, entries };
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
