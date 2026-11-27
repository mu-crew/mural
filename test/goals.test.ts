import { describe, expect, it } from "vitest";
import { buildGoal, dependencyCone, rankGoals } from "../src/server/goals.js";
import { createApp } from "../src/server/http.js";
import { createProjector } from "../src/server/projector.js";
import type { WorkEdge, WorkGraph, WorkNode } from "../src/shared/types.js";
import { fakes, muOverview } from "./fakes.js";

const U1 = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
const CALL = (n: number) => `pi:${U1}:2524ed-${n}`;

const node = (id: string, o: Partial<WorkNode> = {}): WorkNode => ({
  key: `w/${id}`,
  id,
  title: `Task ${id}`,
  kind: "task",
  status: "OPEN",
  substate: "todo",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 0,
  ...o,
});
const blocks = (from: string, to: string): WorkEdge => ({
  from: `w/${from}`,
  to: `w/${to}`,
  kind: "blocks",
});

// root <- a <- c ; root <- b <- c (diamond); x unrelated; z isolated; p parked
const graph: WorkGraph = {
  workstream: "w",
  latestSeq: 1,
  nodes: [
    node("root", { unblocksCount: 0 }),
    node("a", { unblocksCount: 2 }),
    node("b", { unblocksCount: 2 }),
    node("c", { status: "CLOSED", substate: "done", unblocksCount: 3 }),
    node("x"),
    node("z"),
    node("p", { substate: "parked" }),
    node("d_chk", { kind: "delegate", key: "scratch/d_chk", id: "d_chk" }),
  ],
  edges: [
    blocks("a", "root"),
    blocks("b", "root"),
    blocks("c", "a"),
    blocks("c", "b"),
    blocks("x", "z"),
    { from: "scratch/d_chk", to: "w/a", kind: "judges" },
  ],
};

const row = (callId: string, task: string, o: Record<string, unknown> = {}) =>
  ({
    callId,
    task,
    workstream: "scratch",
    caller: `pi:${U1}`,
    state: "done",
    wave: "review",
    record: { workstream: "w", task: "a", label: null },
    request: { model: "m1" },
    agent: null,
    verdict: "REFUTED",
    error: null,
    updatedAt: "",
    ...o,
  }) as never;

describe("dependencyCone", () => {
  it("is the goal plus all transitive blockers, once each (diamond)", () => {
    expect([...dependencyCone(graph.edges, "w/root")].sort()).toEqual([
      "w/a",
      "w/b",
      "w/c",
      "w/root",
    ]);
    expect([...dependencyCone(graph.edges, "w/z")].sort()).toEqual(["w/x", "w/z"]);
    expect(dependencyCone([blocks("a", "b"), blocks("b", "a")], "w/a").size).toBe(2);
  });
});

describe("rankGoals", () => {
  it("ranks tasks with blockers first, excludes parked/closed/delegates, keeps isolated", () => {
    const r = rankGoals([graph]).map((g) => `${g.id}:${g.blockers}`);
    expect(r.slice(0, 4)).toEqual(["root:3", "a:1", "b:1", "z:1"]);
    expect(r).toContain("x:0");
    expect(r).not.toContain("p:0");
    expect(r).not.toContain("c:0");
    expect(r.some((s) => s.startsWith("d_chk"))).toBe(false);
    expect(rankGoals([graph])[0]).toMatchObject({ key: "w/root", openBlockers: 2 });
  });
});

describe("buildGoal", () => {
  const transcript = {
    calls: [
      {
        callId: CALL(1),
        callerTurnId: "a1",
        workstream: "scratch",
        wave: "review",
        record: { workstream: "w", task: "a" },
        delegateTask: "scratch/d1",
        returnEntryId: "s1",
        returnTurnId: "a2",
        returnKind: "delegate_settle" as const,
        verdict: "REFUTED",
        summary: "d1 refuted",
      },
      {
        // pruned from the DB: only the transcript still knows it
        callId: CALL(2),
        callerTurnId: "a1",
        workstream: "scratch",
        wave: "review",
        record: { workstream: "w", task: "b" },
        delegateTask: "scratch/d2",
        returnEntryId: "b9",
        returnKind: "branch_summary" as const,
      },
      {
        callId: CALL(3),
        callerTurnId: "a1",
        workstream: "scratch",
        wave: "review",
        record: { workstream: "w", task: "x" }, // outside the cone
      },
    ],
  };
  const goal = buildGoal({
    graph,
    id: "root",
    delegates: [row(CALL(1), "d1")],
    agents: [
      {
        id: "mu:w/worker-1",
        name: "worker-1",
        source: "mu",
        harness: "pi",
        state: "working",
        workstream: "w",
        taskKey: "w/b",
        sessionKey: `pi:${U1}`,
        updatedAt: "",
      },
    ],
    linksOf: (k) => (k === `pi:${U1}` ? transcript : undefined),
    forkOf: (k) =>
      k === `pi:${U1}`
        ? {
            parentSessionKey: "pi:parent",
            childSessionKey: k,
            originEntryId: "e1",
            receipt: { source: "t", precision: "entry", durability: "durable" },
          }
        : undefined,
  });

  it("keeps provenance of cone tasks only", () => {
    const rcpt = { source: "mu:ops", precision: "entry" as const, durability: "durable" as const };
    const mk = (taskKey: string) => ({
      sessionKey: "pi:s",
      taskKey,
      verb: "task.note",
      at: "t",
      receipt: rcpt,
    });
    const g = buildGoal({
      graph,
      id: "root",
      delegates: [],
      agents: [],
      linksOf: () => undefined,
      forkOf: () => undefined,
      provenance: [mk("w/a"), mk("w/x")],
    });
    expect(g?.provenance.map((p) => p.taskKey)).toEqual(["w/a"]);
    expect(goal?.provenance).toEqual([]);
  });

  it("returns the cone, judging delegate and downstream counts only", () => {
    expect(goal?.nodes.map((n) => n.key).sort()).toEqual([
      "scratch/d_chk",
      "w/a",
      "w/b",
      "w/c",
      "w/root",
    ]);
    expect(goal?.edges.some((e) => e.kind === "judges" && e.from === "scratch/d_chk")).toBe(true);
    expect(goal?.blocksDownstream).toMatchObject({ "w/a": 2, "w/c": 3 });
    expect(goal?.blocksDownstream["scratch/d_chk"]).toBeUndefined();
    expect(
      buildGoal({
        graph,
        id: "nope",
        delegates: [],
        agents: [],
        linksOf: () => undefined,
        forkOf: () => undefined,
      }),
    ).toBeNull();
  });

  it("builds one wave with a caller turn, a pruned call and an exact tally", () => {
    expect(goal?.waves).toHaveLength(1);
    const w = goal?.waves[0];
    expect(w).toMatchObject({
      workstream: "scratch",
      wave: "review",
      callerSessionKey: `pi:${U1}`,
      callerTurnId: "a1",
      tally: { confirmed: 0, refuted: 1, pending: 0, refused: 0, pruned: 1 },
      receipt: { precision: "tool_call", durability: "durable" },
    });
    expect(w?.calls.map((c) => [c.callId, c.state, c.pruned ?? false, c.targetTaskKey])).toEqual([
      [CALL(1), "done", false, "w/a"],
      [CALL(2), "pruned", true, "w/b"],
    ]);
  });

  it("labels the delegate and its report length; an off-branch delivery is not a return port", () => {
    const g = buildGoal({
      graph,
      id: "root",
      delegates: [row(CALL(1), "d1")],
      agents: [],
      reportLengthOf: (k) => (k === "scratch/d1" ? 42 : undefined),
      linksOf: () => ({
        calls: [{ callId: CALL(1), callerTurnId: "a1", offBranchEntryId: "k9" }],
      }),
      forkOf: () => undefined,
    });
    expect(g?.returns).toEqual([]);
    expect(g?.waves[0]?.calls[0]).toMatchObject({ reportLength: 42, offBranchDelivery: true });
  });

  it("exposes exact return ports, forks and live-only owners", () => {
    expect(goal?.returns).toEqual([
      expect.objectContaining({
        callId: CALL(1),
        sourceTaskKey: "scratch/d1",
        targetSessionKey: `pi:${U1}`,
        targetEntryId: "a2",
        kind: "delegate_settle",
        verdict: "REFUTED",
        receipt: expect.objectContaining({ precision: "entry", durability: "durable" }),
      }),
      expect.objectContaining({
        callId: CALL(2),
        targetEntryId: "b9",
        kind: "branch_summary",
      }),
    ]);
    expect(goal?.forks).toEqual([expect.objectContaining({ originEntryId: "e1" })]);
    expect(goal?.liveOwners).toEqual({
      "w/b": expect.objectContaining({
        agent: "worker-1",
        receipt: expect.objectContaining({ durability: "live_only" }),
      }),
    });
  });
});

describe("GET /api/goals", () => {
  const f = fakes({ ov: muOverview({ delegates: [row(CALL(1), "d1")] }) });
  f.mu.readWorkstreamGraph = async (ws) => ({
    health: { status: "ok" },
    data: ws === "w" ? graph : null,
  });
  const projector = createProjector({
    mu: f.mu,
    murmur: f.murmur,
    session: f.session,
    actions: f.actions,
    env: {},
    resolveSessionFile: () => undefined,
  });
  const app = createApp({ projector });
  const get = (path: string) =>
    app.request(`http://127.0.0.1${path}`, { headers: { host: "127.0.0.1" } });

  it("lists candidates and serves a goal; 404s an unknown task", async () => {
    const list = (await (await get("/api/goals")).json()) as { id: string }[];
    expect(list[0]?.id).toBe("root");
    expect(((await (await get("/api/goals?limit=1")).json()) as unknown[]).length).toBe(1);
    const g = await get("/api/goals/w/root");
    expect(g.status).toBe(200);
    const data = await g.json();
    expect(data).toMatchObject({ goalKey: "w/root", waves: [{ wave: "review" }] });
    expect((await get("/api/goals/w/nope")).status).toBe(404);
    expect((await get("/api/goals/zz/root")).status).toBe(404);
  });
});

describe("buildGoal tally and forks", () => {
  const base = { graph, id: "root", agents: [], linksOf: () => undefined };
  it("keeps pending for unfinished calls; done+UNVERIFIED is not pending", () => {
    const g = buildGoal({
      ...base,
      delegates: [
        row(CALL(1), "d1", { verdict: "UNVERIFIED" }),
        row(CALL(2), "d2", { verdict: null }),
        row(CALL(3), "d3", { state: "running", verdict: null }),
      ],
      forkOf: () => undefined,
    });
    expect(g?.waves[0]?.tally).toMatchObject({ confirmed: 0, refuted: 0, pending: 1 });
    expect(g?.waves[0]?.calls.find((c) => c.callId === CALL(1))?.verdict).toBe("UNVERIFIED");
  });

  it("forks only come from sessions that touched the cone", () => {
    const inside = `pi:${U1}`;
    const outside = "pi:11111111-2222-4333-8444-555555555555";
    const g = buildGoal({
      ...base,
      delegates: [
        row(CALL(1), "d1"),
        row(CALL(9), "d9", {
          caller: outside,
          record: { workstream: "w", task: "x", label: null },
        }),
      ],
      forkOf: (k) => ({
        parentSessionKey: "pi:parent",
        childSessionKey: k,
        originEntryId: "e1",
        receipt: { source: "t", precision: "entry", durability: "durable" },
      }),
    });
    expect(g?.forks.map((f) => f.childSessionKey)).toEqual([inside]);
  });
});

describe("report length is independent of call state", () => {
  it("a failed call with a readable 28K report projects its length", () => {
    const g = buildGoal({
      graph,
      id: "root",
      delegates: [row(CALL(1), "d1", { state: "failed", verdict: null })],
      agents: [],
      reportLengthOf: (k) => (k === "scratch/d1" ? 28254 : undefined),
      linksOf: () => undefined,
      forkOf: () => undefined,
    });
    expect(g?.waves[0]?.calls[0]).toMatchObject({ state: "failed", reportLength: 28254 });
  });

  it("the projector asks mu for the report of a failed call", async () => {
    const f = fakes({
      ov: muOverview({ delegates: [row(CALL(1), "d1", { state: "failed", verdict: null })] }),
    });
    f.mu.readWorkstreamGraph = async (ws) => ({
      health: { status: "ok" },
      data: ws === "w" ? graph : null,
    });
    const asked: string[] = [];
    f.mu.readReportLengths = async (keys) => {
      asked.push(...keys);
      return { health: { status: "ok" }, data: { "scratch/d1": 28254 } };
    };
    const projector = createProjector({
      mu: f.mu,
      murmur: f.murmur,
      session: f.session,
      actions: f.actions,
      env: {},
      resolveSessionFile: () => undefined,
    });
    const r = await projector.goal("w", "root");
    expect(asked).toEqual(["scratch/d1"]);
    expect(r.ok && r.data?.waves[0]?.calls[0]?.reportLength).toBe(28254);
  });
});
