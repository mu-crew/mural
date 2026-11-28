import { describe, expect, it } from "vitest";
import { buildGoal } from "../src/server/goals.js";
import { formatJoin, formatLaunch } from "../src/shared/conventions.js";
import type { GoalFork, WorkGraph, WorkNode } from "../src/shared/types.js";

const SRC = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
const A = "11a216a7-30ad-71c7-a551-ffc2af6e74de";
const B = "21a216a7-30ad-71c7-a551-ffc2af6e74de";
const STRANGER = "31a216a7-30ad-71c7-a551-ffc2af6e74de";

const node = (id: string): WorkNode => ({
  key: `w/${id}`,
  id,
  title: `Task ${id}`,
  kind: "task",
  status: "OPEN",
  substate: "todo",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: (id === "root"
    ? [{ sessionKey: `pi:${SRC}`, harness: "pi", active: true }]
    : []) as never,
  branchCount: 0,
});
const graph: WorkGraph = {
  workstream: "w",
  latestSeq: 1,
  nodes: [node("root"), node("a")],
  edges: [{ from: "w/a", to: "w/root", kind: "blocks" }],
};
const fork = (child: string, parent = `pi:${SRC}`): GoalFork => ({
  parentSessionKey: parent,
  childSessionKey: child,
  originEntryId: "e1",
  receipt: { source: "pi-jsonl:header", precision: "entity", durability: "durable" },
});
const launch = (set: string, slots: string[], kind: "fork" | "wave" = "fork") =>
  formatLaunch({
    set,
    kind,
    source: `thread:pi:${SRC}@e1`,
    checkout: { kind: "none" },
    slots,
  });
const build = (
  notes: { seq: number; author: string; kind?: string; text: string }[],
  forkOf: (k: string) => GoalFork | undefined = () => undefined,
  delegates: never[] = [],
) =>
  buildGoal({
    graph,
    id: "root",
    delegates,
    agents: [],
    linksOf: () => undefined,
    forkOf,
    hasEntry: () => true,
    notes,
  });

describe("LAUNCH [v1] indexing", () => {
  const slots = [`thread:pi:${A}`, `thread:pi:${B}`, "task:w/a"];
  it("slots stay 'launch requested' until a header parentSession is observed; unpinned forks are not invented", () => {
    const g = build([{ seq: 1, author: "mural", text: launch("s1", slots) }], (k) =>
      k === `pi:${A}` ? fork(k) : k === `pi:${STRANGER}` ? fork(k) : undefined,
    );
    const s = g?.sets?.[0];
    expect(s).toMatchObject({ id: "s1", kind: "fork", noteSeq: 1 });
    expect(s?.slots.map((x) => [x.ref, x.observed, x.via])).toEqual([
      [`thread:pi:${A}`, true, "parentSession"],
      [`thread:pi:${B}`, false, undefined],
      ["task:w/a", true, "task"],
    ]);
    // only the written slot joins the fork list; the stranger fork is never attributed
    expect(g?.forks.map((f) => f.childSessionKey)).toEqual([`pi:${A}`]);
  });

  it("a fork whose parent is not the launch source does not confirm the slot", () => {
    const g = build([{ seq: 1, author: "mural", text: launch("s1", slots) }], (k) =>
      k === `pi:${A}` ? fork(k, `pi:${STRANGER}`) : undefined,
    );
    expect(g?.sets?.[0]?.slots[0]?.observed).toBe(false);
  });

  it("ignores non-mural, unresolved-source and duplicate-set notes (plain prose)", () => {
    const g = build([
      { seq: 1, author: "worker", text: launch("s1", slots) },
      {
        seq: 2,
        author: "mural",
        text: formatLaunch({
          set: "s2",
          kind: "fork",
          source: `thread:pi:${STRANGER}`,
          checkout: { kind: "none" },
          slots,
        }),
      },
      { seq: 3, author: "mural", text: launch("s3", ["task:w/a"]) },
      { seq: 4, author: "mural", text: launch("s3", ["task:w/a", `thread:pi:${A}`]) },
    ]);
    expect(g?.sets?.map((s) => [s.id, s.slots.length])).toEqual([["s3", 1]]);
  });

  it("indexes the latest complete JOIN as a decision; partial or foreign JOINs are ignored", () => {
    const entries = (refs: string[]) =>
      refs.map((ref) => ({ verdict: "keep" as const, ref, reason: "ok" }));
    const j = (refs: string[], author = "mural") => ({
      seq: 0,
      author,
      kind: "review",
      text: formatJoin({ set: "s1", entries: entries(refs), evidence: [], rationale: "r" }),
    });
    const g = build([
      { seq: 1, author: "mural", text: launch("s1", slots) },
      { ...j(slots), seq: 2 },
      { ...j(slots.slice(0, 2)), seq: 3 }, // partial: not a decision
      { ...j(slots, "worker"), seq: 4 }, // wrong author
      { ...j([...slots.slice(0, 2), "task:w/zzz"]), seq: 5 }, // unknown ref
      { seq: 6, author: "pi", text: "ACCEPT: w/a — fine" },
    ]);
    expect(g?.sets?.[0]?.decision).toMatchObject({
      seq: 2,
      receipt: "mural-convention:review-note",
    });
    expect(g?.acceptances).toEqual([{ seq: 6, author: "pi", text: "ACCEPT: w/a — fine" }]);
  });
});

describe("wave slots", () => {
  const row = (callId: string, label: string, state = "done") => ({
    callId,
    task: `d-${callId}`,
    workstream: "scratch",
    caller: `pi:${SRC}`,
    state,
    wave: "w1",
    record: { workstream: "w", task: "a", label: null },
    request: { label },
    verdict: null,
  });
  const run = (slots: string[], rows: unknown[]) =>
    buildGoal({
      graph,
      id: "root",
      delegates: rows as never,
      agents: [],
      linksOf: () => undefined,
      forkOf: () => undefined,
      hasEntry: () => true,
      reportLengthOf: () => 28254,
      notes: [{ seq: 1, author: "mural", text: launch("w1", slots, "wave") }],
    });

  it("a delegate:<label> slot is never observed, even when its own wave has a call with that label", () => {
    const g = run(["delegate:judge-1"], [row("c1", "judge-1")]);
    expect(g?.sets?.[0]?.slots[0]).toEqual({ ref: "delegate:judge-1", observed: false });
  });

  it("a delegate:<callId> slot is observed by exact id, with report length; unknown ids stay requested", () => {
    const g = run(["delegate:c1", "delegate:c9"], [row("c1", "judge-1")]);
    const [a, b] = g?.sets?.[0]?.slots ?? [];
    expect(a).toMatchObject({
      observed: true,
      via: "delegate",
      callId: "c1",
      state: "done",
      reportLength: 28254,
    });
    expect(a?.verdict).toBeUndefined();
    expect(b).toEqual({ ref: "delegate:c9", observed: false });
  });

  it("a wave: slot aggregates all its calls", () => {
    const ref = `wave:pi:${SRC}/scratch/w1`;
    const g = run([ref], [row("c1", "judge-1"), row("c2", "judge-2", "running")]);
    expect(g?.sets?.[0]?.slots[0]).toMatchObject({
      observed: true,
      via: "delegate",
      label: "w1 · 2 calls",
      state: "running",
    });
  });
});
