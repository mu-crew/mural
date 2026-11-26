import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { enrichThread, routeToState, stateToRoute } from "../src/client/App";
import { TopBar } from "../src/client/components/TopBar";
import {
  formatElapsed,
  runningToolOf,
  WorkNodeCardBody,
} from "../src/client/components/WorkNodeCard";
import {
  back,
  canBack,
  canForward,
  createHistory,
  formatRoute,
  forward,
  graphState,
  historyKey,
  NAV_CAP,
  parseRoute,
  pushEntry,
} from "../src/client/lib/history";
import type { WorkNode } from "../src/shared/types";

describe("hash routes", () => {
  it("round-trips every route", () => {
    for (const hash of [
      "/next",
      "/agents",
      "/graph",
      "/graph/mural-020",
      "/thread/pi%3Aa%2Fb",
      "/task/mural-020/v02_x",
    ]) {
      expect(formatRoute(parseRoute(`#${hash}`))).toBe(hash);
    }
    expect(parseRoute("#/thread/pi%3Aa%2Fb")).toEqual({ kind: "thread", sessionKey: "pi:a/b" });
    expect(parseRoute("#/task/ws/id")).toEqual({ kind: "task", workstream: "ws", id: "id" });
  });
  it("falls back to next on junk", () => {
    expect(parseRoute("")).toEqual({ kind: "next" });
    expect(parseRoute("#/task/ws")).toEqual({ kind: "next" });
    expect(parseRoute("#/thread/%E0%A4%A")).toEqual({ kind: "next" });
  });
  it("maps state <-> route", () => {
    const st = routeToState(parseRoute("#/graph/ws"));
    expect(st).toMatchObject({ view: "graph", workstream: "ws", detail: null });
    expect(stateToRoute("graph", "ws", null)).toEqual({ kind: "graph", workstream: "ws" });
    expect(stateToRoute("agents", undefined, { kind: "task", workstream: "w", id: "i" })).toEqual({
      kind: "task",
      workstream: "w",
      id: "i",
    });
  });
});

describe("nav history", () => {
  it("back/forward and forward truncation", () => {
    let h = createHistory("/next");
    h = pushEntry(h, "/graph/a");
    h = pushEntry(h, "/thread/x");
    expect(canBack(h)).toBe(true);
    expect(canForward(h)).toBe(false);
    h = back(back(h));
    expect(h.entries[h.index]?.route).toBe("/next");
    expect(back(h)).toBe(h);
    h = forward(h);
    expect(h.entries[h.index]?.route).toBe("/graph/a");
    h = pushEntry(h, "/agents");
    expect(h.entries.map((e) => e.route)).toEqual(["/next", "/graph/a", "/agents"]);
    expect(pushEntry(h, "/agents")).toBe(h);
  });
  it("caps entries", () => {
    let h = createHistory("/0");
    for (let i = 1; i < NAV_CAP + 10; i++) h = pushEntry(h, `/${i}`);
    expect(h.entries).toHaveLength(NAV_CAP);
    expect(h.index).toBe(NAV_CAP - 1);
  });
  it("matches Alt+[ / Alt+] by code", () => {
    expect(historyKey({ altKey: true, code: "BracketLeft" })).toBe("back");
    expect(historyKey({ altKey: true, code: "BracketRight" })).toBe("forward");
    expect(historyKey({ altKey: false, code: "BracketLeft" })).toBeNull();
    expect(historyKey({ altKey: true, metaKey: true, code: "BracketLeft" })).toBeNull();
  });
});

describe("graph viewport preservation", () => {
  beforeEach(() => graphState.clear());
  it("keeps viewport and selection per workstream", () => {
    graphState.setViewport("a", { x: 1, y: 2, zoom: 0.5 });
    graphState.setSelected("a", "a/t1");
    expect(graphState.getViewport("a")).toEqual({ x: 1, y: 2, zoom: 0.5 });
    expect(graphState.getSelected("a")).toBe("a/t1");
    expect(graphState.getViewport("b")).toBeUndefined();
    graphState.setSelected("a", null);
    expect(graphState.getSelected("a")).toBeNull();
  });
});

describe("TopBar history buttons", () => {
  const base = {
    view: "next" as const,
    onView: () => {},
    nextCount: 0,
    graphCount: 0,
    reconnecting: false,
    onPalette: () => {},
  };
  it("disables per canBack/canForward", () => {
    const html = renderToStaticMarkup(<TopBar {...base} canBack canForward={false} />);
    expect(html).not.toMatch(/aria-label="Back"[^>]*disabled=""/);
    expect(html).toMatch(/aria-label="Forward"[^>]*disabled=""/);
    expect(html).toContain("Alt+[");
  });
});

describe("runningTool pill", () => {
  const node = (o: object = {}): WorkNode =>
    ({
      key: "ws/a",
      id: "a",
      title: "T",
      kind: "task",
      status: "in_progress",
      substate: "active",
      owner: "w",
      model: null,
      unblocksCount: 0,
      sessionBindings: [],
      branchCount: 1,
      ...o,
    }) as WorkNode;
  const render = (n: WorkNode) =>
    renderToStaticMarkup(<WorkNodeCardBody node={n} dimmed={false} matched={false} />);
  it("shows tool name and elapsed", () => {
    const html = render(node({ runningTool: { name: "bash", elapsedMs: 65_000 } }));
    expect(html).toContain('data-field="running-tool"');
    expect(html).toContain("bash");
    expect(html).toContain("1m 05s");
  });
  it("is absent without runningTool", () => {
    expect(render(node())).not.toContain("running-tool");
    expect(runningToolOf(node({ runningTool: null }))).toBeUndefined();
  });
  it("formats elapsed", () => {
    expect(formatElapsed(900)).toBe("0s");
    expect(formatElapsed(14_000)).toBe("14s");
  });
});

describe("deep-linked thread enrichment", () => {
  const agent = {
    id: "mu:ws/w1",
    sessionKey: "pi:s1",
    name: "w1",
    source: "mu",
    harness: "pi",
    state: "permission",
    workstream: "ws",
    taskKey: "ws/t1",
    jumpTarget: "jt",
    updatedAt: "t",
  } as never;
  it("binds a bare #/thread route from the snapshot and is stable afterwards", () => {
    const bare = routeToState(parseRoute("#/thread/pi%3As1")).detail;
    if (bare?.kind !== "thread") throw new Error("expected thread");
    expect(enrichThread(bare, [], [])).toBe(bare);
    const d = enrichThread(bare, [agent], []);
    expect(d).toMatchObject({
      binding: { sessionKey: "pi:s1", taskKey: "ws/t1", active: true },
      target: { kind: "mu", workstream: "ws", agent: "w1" },
      jumpTarget: "jt",
      blocked: true,
      workstream: "ws",
      current: "t1",
    });
    expect(enrichThread(d, [agent], [])).toBe(d);
  });
});
