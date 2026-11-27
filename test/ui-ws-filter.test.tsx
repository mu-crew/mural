import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TopBar } from "../src/client/components/TopBar";
import {
  filterAgentsByWs,
  filterGoalsByWs,
  filterNextByWs,
  loadWsFilter,
  saveWsFilter,
  WS_FILTER_KEY,
} from "../src/client/lib/workstream-filter";
import { GoalPicker } from "../src/client/views/GoalView";
import type { AgentSummary, NextItem } from "../src/shared/types";

const next = (id: string, o: Partial<NextItem> = {}): NextItem => ({
  id,
  source: "mu",
  kind: "blocked",
  urgency: 1,
  title: id,
  summary: "",
  actions: [],
  updatedAt: "t",
  ...o,
});
const agent = (id: string, o: Partial<AgentSummary> = {}): AgentSummary =>
  ({
    id,
    name: id,
    source: "mu",
    harness: "pi",
    state: "idle",
    updatedAt: "t",
    ...o,
  }) as AgentSummary;
const goal = (workstream: string, id: string) => ({
  key: `${workstream}/${id}`,
  workstream,
  id,
  title: `title-${id}`,
  blockers: 0,
});

describe("filter helpers", () => {
  const items = [next("a", { workstream: "w1" }), next("b", { taskKey: "w2/x" }), next("c")];
  it("null returns everything unchanged", () => {
    expect(filterNextByWs(items, null)).toBe(items);
  });
  it("matches workstream or taskKey prefix", () => {
    expect(filterNextByWs(items, "w1").map((i) => i.id)).toEqual(["a"]);
    expect(filterNextByWs(items, "w2").map((i) => i.id)).toEqual(["b"]);
    expect(filterNextByWs(items, "zz")).toEqual([]);
  });
  it("filters agents and goals", () => {
    const as = [agent("a", { workstream: "w1" }), agent("b", { taskKey: "w2/t" }), agent("c")];
    expect(filterAgentsByWs(as, "w2").map((a) => a.id)).toEqual(["b"]);
    const gs = [goal("w1", "g1"), goal("w2", "g2")];
    expect(filterGoalsByWs(gs, "w1").map((g) => g.id)).toEqual(["g1"]);
    expect(filterGoalsByWs(gs, null)).toBe(gs);
  });
});

describe("persistence", () => {
  const store = new Map<string, string>();
  const orig = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
  });
  afterEach(() => {
    if (orig) Object.defineProperty(globalThis, "localStorage", orig);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  it("defaults to All, saves and clears", () => {
    expect(loadWsFilter()).toBeNull();
    saveWsFilter("w1");
    expect(store.get(WS_FILTER_KEY)).toBe("w1");
    expect(loadWsFilter()).toBe("w1");
    saveWsFilter(null);
    expect(store.has(WS_FILTER_KEY)).toBe(false);
    expect(loadWsFilter()).toBeNull();
  });
});

describe("TopBar workstream pill", () => {
  const bar = (wsFilter: string | null) =>
    renderToStaticMarkup(
      <TopBar
        view="next"
        onView={() => {}}
        nextCount={0}
        graphCount={0}
        reconnecting={false}
        onPalette={() => {}}
        workstreams={["w1", "w2"]}
        wsFilter={wsFilter}
        onWsFilter={() => {}}
      />,
    );
  it("shows All workstreams without a clear button by default", () => {
    const h = bar(null);
    expect(h).toContain("All workstreams");
    expect(h).toContain('aria-label="Workstream filter"');
    expect(h).not.toContain("Clear workstream filter");
  });
  it("shows the clear button when scoped", () => {
    const h = bar("w2");
    expect(h).toContain("Clear workstream filter");
    expect(h).toContain("×");
  });
});

describe("GoalPicker scoping", () => {
  it("lists only the filtered goals", () => {
    const h = renderToStaticMarkup(
      <GoalPicker
        candidates={filterGoalsByWs([goal("w1", "g1"), goal("w2", "g2")], "w2")}
        onPick={() => {}}
      />,
    );
    expect(h).toContain("title-g2");
    expect(h).not.toContain("title-g1");
  });
});

describe("GoalPicker keyboard list", () => {
  it("marks the first goal as the active row", () => {
    const h = renderToStaticMarkup(
      <GoalPicker candidates={[goal("w1", "g1"), goal("w2", "g2")]} onPick={() => {}} />,
    );
    expect(h.match(/aria-current="true"/g)?.length).toBe(1);
    expect(h.indexOf('aria-current="true"')).toBeLessThan(h.indexOf("title-g2"));
  });
});
