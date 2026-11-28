import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FocusBar } from "../src/client/components/FocusBar";
import {
  buildOutline,
  buildStrip,
  GUTTER_LANES,
  pageRows,
  reduceBlocks,
  rosterBucket,
  rosterRows,
  waveSummary,
} from "../src/client/lib/goal-layout";
import { formatRoute, parseRoute } from "../src/client/lib/history";
import { GoalBody, orchestratorsOf, ROSTER_PAGE } from "../src/client/views/GoalView";
import type {
  AgentSummary,
  GoalData,
  GoalWave,
  ReturnPort,
  WorkEdge,
  WorkNode,
} from "../src/shared/types";

const task = (ws: string, id: string, status = "OPEN"): WorkNode => ({
  key: `${ws}/${id}`,
  id,
  title: `title ${id}`,
  kind: "task",
  status,
  substate: "",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 0,
});
const blocks = (ws: string, from: string, to: string): WorkEdge => ({
  from: `${ws}/${from}`,
  to: `${ws}/${to}`,
  kind: "blocks",
});
const goalData = (
  ws: string,
  id: string,
  nodes: WorkNode[],
  edges: WorkEdge[],
  extra: Partial<GoalData> = {},
): GoalData => ({
  goalKey: `${ws}/${id}`,
  workstream: ws,
  id,
  title: `title ${id}`,
  status: "OPEN",
  nodes,
  edges,
  blocksDownstream: {},
  waves: [],
  returns: [],
  forks: [],
  provenance: [],
  liveOwners: {},
  ...extra,
});
const render = (d: GoalData, selected?: string) =>
  renderToStaticMarkup(
    <GoalBody
      workstream={d.workstream}
      id={d.id}
      data={d}
      keysEnabled={false}
      selected={selected}
    />,
  );

// (1) crew-ladder/vocab: root R blocks 7 dependants that all block the goal (diamond), plus a
// redundant R -> goal shortcut that the display-only reduction must hide.
function vocab() {
  const ws = "crew-ladder";
  const deps = Array.from({ length: 7 }, (_, i) => `d${i + 1}`);
  const nodes = [task(ws, "vocab"), task(ws, "root"), ...deps.map((d) => task(ws, d))];
  const edges = [
    ...deps.flatMap((d) => [blocks(ws, "root", d), blocks(ws, d, "vocab")]),
    blocks(ws, "root", "vocab"),
  ];
  return goalData(ws, "vocab", nodes, edges, { blocksDownstream: { "crew-ladder/root": 7 } });
}

describe("goal replay: crew-ladder/vocab 7-dependant diamond", () => {
  const d = vocab();
  it("reduces the shortcut but keeps the full edges in the data", () => {
    const { reduced, hidden } = reduceBlocks(
      d.nodes.map((n) => n.key),
      d.edges,
    );
    expect(d.edges).toHaveLength(15);
    expect(reduced).toHaveLength(14);
    expect(hidden).toBe(1);
  });
  it("outline: goal first, hub is a single row, hop counts exact", () => {
    const o = buildOutline(d.goalKey, d.nodes, d.edges);
    expect(o.rows).toHaveLength(9);
    expect(o.rows[0]?.key).toBe("crew-ladder/vocab");
    expect(o.rows.filter((r) => r.key === "crew-ladder/root")).toHaveLength(1);
    expect(o.hops.get("crew-ladder/root")).toBe(2);
    expect(o.rows.find((r) => r.key === "crew-ladder/root")?.depth).toBe(2);
    for (const r of o.rows) expect(r.gutter).toHaveLength(GUTTER_LANES * 2);
  });
  it("strip fits the default budget with no bundles and marks the convergence", () => {
    const s = buildStrip(d.goalKey, d.nodes, d.edges, "crew-ladder/root");
    expect(s.nodes).toHaveLength(9);
    expect(s.edges).toHaveLength(14);
    expect(s.nodes.some((n) => n.kind === "bundle")).toBe(false);
    expect(s.hops).toBe(2);
    expect(s.nodes.find((n) => n.key === "crew-ladder/root")?.convergence).toBe(true);
    expect(buildStrip(d.goalKey, d.nodes, d.edges, "crew-ladder/root")).toEqual(s); // deterministic
  });
  it("renders outline, strip, dependants badge and the context shelf", () => {
    const html = render(d, "crew-ladder/root");
    expect(html).toContain("data-topology-strip");
    expect(html).toContain('data-outline-row="crew-ladder/root"');
    expect(html).toContain("7 dependants");
    expect(html).toContain("Context — not attributed");
    expect(html).toContain("2 hops to goal");
  });
});

// (2) vtmux-upstream/review: one wave of 12 calls -> 8 targets, 6 failures.
function review() {
  const ws = "vtmux-upstream";
  const targets = Array.from({ length: 8 }, (_, i) => `t${i + 1}`);
  const calls: GoalWave["calls"] = Array.from({ length: 12 }, (_, i) => {
    const target = `${ws}/${targets[i % 8]}`;
    const state = i < 4 ? "done" : i < 6 ? "refused" : i < 10 ? "done" : "running";
    const verdict = i < 4 ? "REFUTED" : i >= 6 && i < 10 ? "CONFIRMED" : undefined;
    return {
      callId: `c${String(i).padStart(2, "0")}`,
      taskKey: `${ws}/chk${i}`,
      targetTaskKey: target,
      state,
      ...(verdict ? { verdict } : {}),
      model: "m",
    };
  });
  const wave: GoalWave = {
    id: "pi:x|vtmux-upstream|w1",
    workstream: ws,
    wave: "w1",
    callerSessionKey: "pi:00000000-0000-0000-0000-000000000001",
    callerTurnId: "turn9",
    calls,
    tally: { confirmed: 4, refuted: 4, pending: 2, refused: 2, pruned: 0 },
    receipt: { source: "pi-jsonl:mu_delegate", precision: "tool_call", durability: "durable" },
  };
  const ret: ReturnPort = {
    callId: "c11",
    targetSessionKey: wave.callerSessionKey as string,
    targetEntryId: "e77",
    kind: "delegate_settle",
    summary: "done",
    receipt: {
      source: "pi-jsonl:custom_message/mu-delegate",
      precision: "entry",
      durability: "durable",
    },
  };
  const nodes = [task(ws, "review"), ...targets.map((t) => task(ws, t))];
  const edges = targets.map((t) => blocks(ws, t, "review"));
  return goalData(ws, "review", nodes, edges, { waves: [wave], returns: [ret] });
}

describe("goal replay: vtmux-upstream/review 12 calls -> 8 targets, 6 failures", () => {
  const d = review();
  const w = d.waves[0] as GoalWave;
  it("summarises the wave honestly", () => {
    const s = waveSummary(w);
    expect(s).toMatchObject({ calls: 12, targets: 8, failures: 6 });
    expect(s.tally).toMatchObject({ refuted: 4, refused: 2, confirmed: 4, pending: 2 });
  });
  it("roster is failure-first, filterable and paged", () => {
    const rows = rosterRows(d.waves, d.returns);
    expect(rows.slice(0, 6).every((r) => r.bucket === "refuted" || r.bucket === "refused")).toBe(
      true,
    );
    expect(rows.slice(0, 4).every((r) => r.bucket === "refuted")).toBe(true);
    expect(rows.at(-1)?.bucket).toBe("confirmed");
    expect(rosterRows(d.waves, d.returns, { buckets: new Set(["refused"]) })).toHaveLength(2);
    expect(
      rosterRows(d.waves, d.returns, { filter: "t3" }).every((r) => r.target.endsWith("t3")),
    ).toBe(true);
    expect(pageRows(rows, 0, ROSTER_PAGE)).toHaveLength(12);
    expect(pageRows(rows, 1, 5)).toHaveLength(5);
  });
  it("pairs the exact return port; others say return not recorded", () => {
    const rows = rosterRows(d.waves, d.returns);
    expect(rows.filter((r) => r.returned)).toHaveLength(1);
    const html = render(d);
    expect(html).toContain("⇠");
    expect(html).toContain("returned · acceptance not recorded");
    expect(html).toContain("return not recorded");
    expect(html).toContain("entry · durable");
    expect(html).toContain("12</"); // ❐ ×12
    expect(html).toContain("8 targets · 6 failures");
    expect(html).toContain("data-wave-turn");
  });
  it("strip folds 8 targets without exceeding the budget", () => {
    const s = buildStrip(d.goalKey, d.nodes, d.edges, "vtmux-upstream/t1");
    expect(s.nodes.length).toBeLessThanOrEqual(16);
    expect(s.edges.length).toBeLessThanOrEqual(24);
    expect(s.nodes).toHaveLength(9);
  });
});

// (3) 01a1aaf6: 18-deep chain with 21 leaves hanging off it.
function deepTree() {
  const ws = "vtmux";
  const chain = Array.from({ length: 18 }, (_, i) => `c${i + 1}`);
  const leaves = Array.from({ length: 21 }, (_, i) => `l${String(i + 1).padStart(2, "0")}`);
  const nodes = [...chain, ...leaves].map((id) => task(ws, id));
  const edges = [
    ...chain.slice(0, -1).map((c, i) => blocks(ws, c, chain[i + 1] as string)),
    ...leaves.map((l, i) => blocks(ws, l, chain[(i * 3) % 18] as string)),
  ];
  return goalData(ws, "c18", nodes, edges);
}

describe("goal replay: 01a1aaf6 18-deep tree with 21 leaves", () => {
  const d = deepTree();
  const deepest = "vtmux/l01"; // hangs off c1: 1 + 17 hops
  it("outline: one row per task, rails compress depth, gutter stays fixed-width", () => {
    const o = buildOutline(d.goalKey, d.nodes, d.edges);
    expect(o.rows).toHaveLength(39);
    expect(o.hops.get(deepest)).toBe(18);
    const row = o.rows.find((r) => r.key === deepest);
    expect(row?.depth).toBe(18);
    expect(row?.rail).toBe("·····+13");
    expect(new Set(o.rows.map((r) => r.gutter.length))).toEqual(new Set([GUTTER_LANES * 2]));
    expect(o.rows[0]?.gutter.trim().startsWith("●")).toBe(true);
  });
  it("default strip stays ≤16 nodes / ≤24 edges, with named counted bundles", () => {
    const s = buildStrip(d.goalKey, d.nodes, d.edges, deepest);
    expect(s.nodes.length).toBeLessThanOrEqual(16);
    expect(s.edges.length).toBeLessThanOrEqual(24);
    expect(s.hops).toBe(18);
    const bundles = s.nodes.filter((n) => n.kind === "bundle");
    expect(bundles.length).toBeGreaterThan(0);
    expect(
      bundles.every((b) => /^\+\d+ blocking /.test(b.label) && (b.members?.length ?? 0) > 0),
    ).toBe(true);
    expect(s.nodes.find((n) => n.key === deepest)?.selected).toBe(true);
    expect(s.nodes.find((n) => n.key === d.goalKey)).toBeDefined();
    // every cone task is either shown or inside exactly one bundle
    const covered =
      s.nodes.filter((n) => n.kind === "task").length +
      bundles.reduce((a, b) => a + (b.members?.length ?? 0), 0);
    expect(covered).toBe(39);
  });
  it("z expands to ≤25 nodes / ≤40 edges and shows more than the default", () => {
    const a = buildStrip(d.goalKey, d.nodes, d.edges, deepest);
    const b = buildStrip(d.goalKey, d.nodes, d.edges, deepest, true);
    expect(b.expanded).toBe(true);
    expect(b.nodes.length).toBeLessThanOrEqual(25);
    expect(b.edges.length).toBeLessThanOrEqual(40);
    expect(b.nodes.length).toBeGreaterThan(a.nodes.length);
    expect(b.hidden).toBeLessThan(a.hidden);
  });
  it("virtualizes the outline", () => {
    const html = render(d);
    const rows = html.match(/data-outline-row=/g)?.length ?? 0;
    expect(rows).toBeGreaterThan(0);
    expect(rows).toBeLessThan(39);
  });
});

describe("goal route", () => {
  it("round-trips #/goal/<ws>/<id>", () => {
    const r = { kind: "goal" as const, workstream: "crew-ladder", id: "vocab" };
    expect(parseRoute(`#${formatRoute(r)}`)).toEqual(r);
  });
});

describe("roster buckets: finished but unjudged", () => {
  const call = (o: Partial<GoalWave["calls"][number]>) => ({
    callId: "c",
    taskKey: "ws/t",
    state: "done",
    ...o,
  });
  it("never shows UNVERIFIED or verdict-less done as Pending", () => {
    expect(rosterBucket(call({ verdict: "UNVERIFIED" }))).toBe("unverified");
    expect(rosterBucket(call({}))).toBe("answered");
    expect(rosterBucket(call({ state: "running" }))).toBe("pending");
    expect(rosterBucket(call({ verdict: "CONFIRMED" }))).toBe("confirmed");
  });
  it("renders an answered-without-verdict delegate as ● answered, with label and report length", () => {
    const wave = {
      id: "w",
      workstream: "ws",
      wave: "1",
      calls: [
        call({ callId: "a", label: "rev-a", reportLength: 1234 }),
        call({ callId: "b", verdict: "UNVERIFIED" }),
      ],
    } as unknown as GoalWave;
    const d = goalData("ws", "g", [task("ws", "g")], [], { waves: [wave] });
    const html = renderToStaticMarkup(<GoalBody workstream="ws" id="g" data={d} agents={[]} />);
    const row = (id: string) => html.split(`data-roster-row="${id}"`)[1]?.split("</li>")[0] ?? "";
    expect(row("a")).toContain('data-bucket="answered"');
    expect(row("a")).toContain("● answered");
    expect(row("a")).not.toMatch(/unverified/i);
    expect(row("a")).toContain("rev-a");
    expect(row("a")).toContain("1234 chars");
    expect(row("b")).toContain('data-bucket="unverified"');
  });
  it("is its own filterable bucket", () => {
    const wave = {
      id: "w",
      workstream: "ws",
      wave: "1",
      calls: [call({ callId: "a", verdict: "UNVERIFIED" }), call({ callId: "b", state: "queued" })],
    } as unknown as GoalWave;
    expect(
      rosterRows([wave], [], { buckets: new Set(["pending"]) }).map((r) => r.call.callId),
    ).toEqual(["b"]);
    expect(waveSummary(wave).tally).toMatchObject({ pending: 1, unverified: 1 });
  });
});

describe("FocusBar outside the Goal board", () => {
  it("shows status and closed/total progress when given data", () => {
    const d = goalData("ws", "g", [task("ws", "g"), task("ws", "a", "CLOSED")], []);
    const html = renderToStaticMarkup(
      <FocusBar workstream="ws" id="g" data={d} onAllGoals={() => {}} onReturn={() => {}} />,
    );
    expect(html).toContain("data-goal-status");
    expect(html).toContain("1/2 closed");
    expect(html).toContain('data-action="all-goals"');
    expect(html).not.toContain("<select");
  });
});

describe("orchestratorsOf", () => {
  const prov = (sessionKey: string, verb: string, role?: "orchestrator" | "worker") =>
    ({
      sessionKey,
      verb,
      taskKey: "ws/a",
      turnId: "t",
      at: "2026-01-01T00:00:00Z",
      ...(role ? { role } : {}),
      receipt: { source: "mu:ops", precision: "tool_call", durability: "durable" },
    }) as GoalData["provenance"][number];
  const ag = (sessionKey: string, name: string, o: Partial<AgentSummary> = {}) =>
    ({ id: sessionKey, sessionKey, name, harness: "pi", state: "busy", ...o }) as AgentSummary;
  it("counts only ops mu recorded as orchestrator, by live non-owner sessions", () => {
    const data = {
      provenance: [
        prov("pi:orch", "task.add", "orchestrator"),
        prov("pi:orch", "task.note", "orchestrator"), // recorded role, whatever the intent
        prov("pi:orch", "task.close"), // no recorded role
        prov("pi:owner", "task.add", "orchestrator"), // owns a goal task
        prov("pi:w", "task.add", "worker"), // recorded worker: never inferred from the intent
        prov("pi:gone", "task.add", "orchestrator"), // not live
        prov("pi:dead", "task.add", "orchestrator"),
      ],
    };
    const out = orchestratorsOf(
      data,
      [
        ag("pi:orch", "lead"),
        ag("pi:owner", "w1"),
        ag("pi:w", "w2"),
        ag("pi:dead", "old", { state: "dead" }),
      ],
      new Set(["pi:owner"]),
    );
    expect(out.map((o) => [o.agent.name, o.ops, o.verbs])).toEqual([
      ["lead", 2, ["task.add", "task.note"]],
    ]);
  });
});

describe("Goal orchestrator pill", () => {
  const prov = {
    sessionKey: "pi:lead",
    verb: "task.add",
    taskKey: "ws/a",
    at: "2026-01-01T00:00:00Z",
    role: "orchestrator",
    receipt: { source: "mu:ops", precision: "entity", durability: "durable" },
  } as GoalData["provenance"][number];
  const lead = (role?: AgentSummary["role"]) =>
    ({
      id: "pi:lead",
      sessionKey: "pi:lead",
      name: "lead",
      harness: "pi",
      state: "busy",
      ...(role ? { role } : {}),
    }) as AgentSummary;
  const render = (a: AgentSummary) => {
    const d = {
      ...goalData("ws", "g", [task("ws", "g"), task("ws", "a")], []),
      provenance: [prov],
    };
    return renderToStaticMarkup(<GoalBody workstream="ws" id="g" data={d} agents={[a]} />);
  };
  it("is solid from goal ops mu recorded as orchestrator", () => {
    const h = render(lead());
    expect(h).toContain('data-orchestrator="pi:lead"');
    const pill = h.slice(
      h.indexOf('data-orchestrator="pi:lead"'),
      h.indexOf("</button>", h.indexOf('data-orchestrator="pi:lead"')),
    );
    expect(pill).toContain("recorded by mu (ops actor_role)");
    expect(pill).not.toContain("border-dashed");
  });
  it("a dead workstream-level orchestrator is not shown as active", () => {
    const d = goalData("ws", "g", [task("ws", "g")], []);
    const dead = {
      ...lead({ role: "orchestrator", source: "mu:ops", inferred: false, orchestrates: ["ws"] }),
      state: "dead",
    };
    const h = renderToStaticMarkup(<GoalBody workstream="ws" id="g" data={d} agents={[dead]} />);
    expect(h).not.toContain('data-orchestrator="pi:lead"');
  });
  it("shows a recorded workstream orchestrator with no goal ops", () => {
    const d = goalData("ws", "g", [task("ws", "g")], []);
    const h = renderToStaticMarkup(
      <GoalBody
        workstream="ws"
        id="g"
        data={d}
        agents={[
          lead({ role: "orchestrator", source: "mu:ops", inferred: false, orchestrates: ["ws"] }),
        ]}
      />,
    );
    expect(h).toContain('data-orchestrator="pi:lead"');
    expect(h).toContain("orchestrator of ws (recorded)");
  });
});

describe("GlyphLegend", () => {
  it("lists every canonical glyph, the given swatches and lines", async () => {
    const { GlyphLegend, GLYPH, CHECK_GLYPH } = await import("../src/client/components/Vocab");
    const h = renderToStaticMarkup(
      <GlyphLegend
        swatches={[{ label: "in progress", fill: "#000", stroke: "#0ea5e9" }]}
        lines={[{ label: "on the path to the goal", className: "border-sky-400" }]}
      />,
    );
    for (const g of [...Object.values(GLYPH), ...Object.values(CHECK_GLYPH)])
      expect(h).toContain(g);
    expect(h).toContain("in progress");
    expect(h).toContain("#0ea5e9");
    expect(h).toContain("on the path to the goal");
  });
});
