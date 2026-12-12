import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WorkNodeCardBody } from "../src/client/components/WorkNodeCard";
import { CARD_H, CARD_W, layoutGraph, searchNodes } from "../src/client/lib/graph-layout";
import { buildFlow, overlayRunningTools, selectNodeByKey } from "../src/client/views/GraphView";
import type { WorkEdge, WorkGraph, WorkNode } from "../src/shared/types";

const node = (id: string, o: Partial<WorkNode> = {}): WorkNode => ({
  key: `ws/${id}`,
  id,
  title: `Title of ${id}`,
  kind: "task",
  status: "open",
  substate: "open",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 1,
  ...o,
});
const edge = (a: string, b: string, kind: WorkEdge["kind"] = "blocks"): WorkEdge => ({
  from: `ws/${a}`,
  to: `ws/${b}`,
  kind,
});

// umbrella "root" blocks 9 leaves; chain a->b->c; diamond d->{e,f}->g; two singletons
const leaves = Array.from({ length: 9 }, (_, i) => `leaf${i}`);
const ids = ["root", ...leaves, "a", "b", "c", "d", "e", "f", "g", "solo1", "solo2"];
const fixture: WorkGraph = {
  workstream: "ws",
  latestSeq: 7,
  nodes: ids.map((id) =>
    id === "b"
      ? node(id, {
          title: "Wire the parser",
          owner: "worker-2",
          model: "opus",
          unblocksCount: 2,
          branchCount: 3,
          checksTally: { confirmed: 1, refuted: 0, pending: 2, refused: 0 },
        })
      : node(id),
  ),
  edges: [
    ...leaves.map((l) => edge("root", l)),
    edge("a", "b"),
    edge("b", "c"),
    edge("d", "e"),
    edge("d", "f"),
    edge("e", "g"),
    edge("f", "g"),
    edge("a", "c", "judges"),
  ],
};

describe("layoutGraph", () => {
  const l = layoutGraph(fixture);
  it("positions every node without overlap", () => {
    expect(l.positions.size).toBe(ids.length);
    const ps = [...l.positions.values()];
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        const [p, q] = [ps[i], ps[j]] as [{ x: number; y: number }, { x: number; y: number }];
        const sep = Math.abs(p.x - q.x) >= CARD_W || Math.abs(p.y - q.y) >= CARD_H;
        expect(sep).toBe(true);
      }
  });
  it("lays chains top-to-bottom", () => {
    const y = (k: string) => l.positions.get(`ws/${k}`)?.y as number;
    expect(y("b")).toBeGreaterThan(y("a"));
    expect(y("c")).toBeGreaterThan(y("b"));
    expect(y("g")).toBeGreaterThan(y("e"));
  });
  it("drops umbrella and judges edges from layout, keeps them on demand", () => {
    expect(l.umbrella.get("ws/root")).toEqual({ blockedBy: 0, blocks: 9 });
    expect(l.layoutEdges).toHaveLength(6);
    expect(l.onDemandEdges).toHaveLength(10);
  });
  it("shelf-packs components to a bounded aspect", () => {
    expect(l.width / l.height).toBeLessThan(4);
  });
});

describe("search", () => {
  it("matches fuzzy over id/title/owner/model", () => {
    expect(searchNodes(fixture.nodes, "parser")).toEqual(["ws/b"]);
    expect(searchNodes(fixture.nodes, "worker-2")).toEqual(["ws/b"]);
    expect(searchNodes(fixture.nodes, "zzzz")).toEqual([]);
    expect(searchNodes(fixture.nodes, "  ")).toBeNull();
  });
  it("dims non-matches and highlights matches in the flow", () => {
    const f = buildFlow(fixture, "parser", null);
    const d = (id: string) =>
      f.nodes.find((n) => n.id === id)?.data as { dimmed: boolean; matched: boolean };
    expect(d("ws/b")).toMatchObject({ dimmed: false, matched: true });
    expect(d("ws/a")).toMatchObject({ dimmed: true, matched: false });
    const none = buildFlow(fixture, "", null);
    expect(none.nodes.every((n) => (n.data as { dimmed: boolean }).dimmed === false)).toBe(true);
  });
});

describe("flow edges + selection", () => {
  it("draws umbrella/judges edges only for the selected node", () => {
    expect(buildFlow(fixture, "", null).edges).toHaveLength(6);
    expect(buildFlow(fixture, "", "ws/root").edges).toHaveLength(15);
    expect(buildFlow(fixture, "", "ws/a").edges.some((e) => e.id.startsWith("judges:"))).toBe(true);
  });
  it("fires the selection callback with the WorkNode", () => {
    const cb = vi.fn();
    expect(selectNodeByKey(fixture, "ws/b", cb)?.id).toBe("b");
    expect(cb).toHaveBeenCalledWith(fixture.nodes.find((n) => n.id === "b"));
    selectNodeByKey(fixture, "nope", cb);
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe("WorkNodeCardBody", () => {
  const html = renderToStaticMarkup(
    <WorkNodeCardBody
      node={fixture.nodes.find((n) => n.id === "b") as WorkNode}
      dimmed={false}
      matched={false}
    />,
  );
  it("renders title, owner/model, unblocks, checks and branch pill", () => {
    expect(html).toContain("Wire the parser");
    expect(html).toContain("worker-2 · opus");
    expect(html).toContain("unblocks 2");
    expect(html).toContain("✓1");
    expect(html).toContain("⎇ 3");
  });
  it("hides branch pill for single branch and shows umbrella badge", () => {
    const h = renderToStaticMarkup(
      <WorkNodeCardBody
        node={node("x")}
        dimmed
        matched={false}
        umbrella={{ blockedBy: 31, blocks: 0 }}
      />,
    );
    expect(h).not.toContain("⎇");
    expect(h).toContain("blocked by 31");
    expect(h).toContain('data-dimmed="true"');
  });
});

describe("resolveWorkstream / status case", () => {
  it("defaults to first once workstreams populate; keeps valid selection", async () => {
    const { resolveWorkstream } = await import("../src/client/views/GraphView");
    const w = [{ name: "a" }, { name: "b" }] as never[];
    expect(resolveWorkstream("", w)).toBe("a");
    expect(resolveWorkstream("b", w)).toBe("b");
    expect(resolveWorkstream("gone", w)).toBe("a");
    expect(resolveWorkstream("x", [])).toBe("x");
  });
  it("uppercase mu statuses get exact tone and closed dimming", () => {
    const open = renderToStaticMarkup(
      <WorkNodeCardBody
        node={node("x", { status: "IN_PROGRESS", substate: "IN_PROGRESS" })}
        dimmed={false}
        matched={false}
      />,
    );
    expect(open).toContain("border-sky-500/75 bg-sky-950/45");
    expect(open).toContain("border-sky-400/70 bg-sky-500/20 text-sky-200");
    const closed = renderToStaticMarkup(
      <WorkNodeCardBody
        node={node("y", { status: "CLOSED", substate: "CLOSED" })}
        dimmed={false}
        matched={false}
      />,
    );
    expect(closed).toContain("border-emerald-700/50");
    expect(closed).toContain("opacity-75");
  });
});

describe("overlayRunningTools", () => {
  const bound: WorkGraph = {
    workstream: "ws",
    latestSeq: 1,
    nodes: [
      {
        key: "ws/a",
        id: "a",
        title: "A",
        kind: "task",
        status: "OPEN",
        substate: "",
        owner: null,
        model: null,
        unblocksCount: 0,
        sessionBindings: [
          {
            sessionKey: "pi:s1",
            harness: "pi",
            host: "h",
            resolution: "ctl",
            taskKey: "ws/a",
            role: "worker",
            active: true,
          },
        ],
        branchCount: 0,
      },
    ],
    edges: [],
  };
  const agent = (runningTool?: { name: string; since: string }) =>
    ({
      id: "x",
      sessionKey: "pi:s1",
      name: "a",
      source: "mu",
      harness: "pi",
      state: "working",
      updatedAt: "t",
      ...(runningTool ? { runningTool } : {}),
    }) as never;
  it("puts the live agent tool on the bound node and clears it when it stops", () => {
    const tool = { name: "bash", since: "2026-01-01T00:00:00Z" };
    const withTool = overlayRunningTools(bound, [agent(tool)]);
    expect(withTool.nodes[0]?.runningTool).toEqual(tool);
    expect(buildFlow(withTool, "", null).nodes[0]?.data.node).toMatchObject({ runningTool: tool });
    expect(overlayRunningTools(withTool, [agent()]).nodes[0]?.runningTool).toBeUndefined();
  });
  it("is a no-op for unbound agents", () => {
    expect(
      overlayRunningTools(bound, [{ ...(agent() as object), sessionKey: "other" } as never]),
    ).toBe(bound);
  });
});
