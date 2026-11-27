// fix_join: server review findings 1, 6, 8 (fsj Slice 1a). Each `it` is a reviewer repro.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildGoal } from "../src/server/goals.js";
import { createApp } from "../src/server/http.js";
import { createProjector } from "../src/server/projector.js";
import { formatJoin, formatLanded, formatLaunch } from "../src/shared/conventions.js";
import type {
  AgentSummary,
  GoalFork,
  TaskDetail,
  WorkGraph,
  WorkNode,
} from "../src/shared/types.js";
import { fakes, OK } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

const gitRepo = () => {
  const repo = mkTmp("mural-joinfix-");
  const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@t");
  sh("config", "user.name", "t");
  writeFileSync(join(repo, "f"), "x");
  sh("add", "f");
  sh("commit", "-q", "-m", "c");
  return repo;
};

const tnode = (id: string, owner: string | null = null): WorkNode => ({
  key: `w/${id}`,
  id,
  title: `Task ${id}`,
  kind: "task",
  status: "IN_PROGRESS",
  substate: "",
  owner,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 0,
});
const g3: WorkGraph = {
  workstream: "w",
  latestSeq: 3,
  nodes: [tnode("g"), tnode("a", "worker-a"), tnode("b", "worker-b")],
  edges: [
    { from: "w/a", to: "w/g", kind: "blocks" },
    { from: "w/b", to: "w/g", kind: "blocks" },
  ],
};
const LAUNCH = formatLaunch({
  set: "s1",
  kind: "subtasks",
  source: "task:w/g",
  checkout: { kind: "none" },
  slots: ["task:w/a", "task:w/b"],
});
const joinText = (o: { supersedes?: number; verdict?: "keep" | "drop" } = {}) =>
  formatJoin({
    set: "s1",
    ...(o.supersedes !== undefined ? { supersedes: o.supersedes } : {}),
    entries: ["task:w/a", "task:w/b"].map((ref) => ({
      verdict: o.verdict ?? "keep",
      ref,
      reason: "ok",
    })),
    evidence: [],
    rationale: "r",
  });
type Note = TaskDetail["notes"][number];

/** A real projector over fakes: Goal w/g with set s1 (task:w/a owned by worker-a, task:w/b by worker-b). */
function stack(o: {
  worktrees?: Record<string, string | null | "error">;
  notes?: Note[];
  detailFails?: () => boolean;
}) {
  const f = fakes();
  const notes: Note[] = o.notes ?? [
    { seq: 1, kind: "note", author: "mural", at: "", text: LAUNCH },
  ];
  f.mu.readWorkstreamGraph = async (ws) => ({ health: OK, data: ws === "w" ? g3 : null });
  f.mu.readTaskDetail = async (ws, id) =>
    o.detailFails?.()
      ? { health: { status: "io_error" }, data: null }
      : {
          health: OK,
          data:
            ws === "w" && id === "g"
              ? {
                  key: "w/g",
                  workstream: "w",
                  id: "g",
                  title: "Goal",
                  status: "IN_PROGRESS",
                  substate: "",
                  owner: null,
                  notes,
                  verdicts: [],
                  delegates: [],
                  hints: [],
                }
              : null,
        };
  f.mu.readWorktree = async (_ws, agent) => {
    const w = o.worktrees?.[agent];
    if (w === "error") return { health: { status: "io_error" }, data: null };
    return { health: OK, data: w ? { path: w, root: w, base: "0".repeat(40) } : null };
  };
  // Like mu: stdin's trailing newlines are stripped; the stored note becomes visible.
  f.actions.taskNote = async (ws, id, text, opt) => {
    f.calls.push(`taskNote:${ws}/${id}:${opt?.review ? "review:" : ""}${text}`);
    notes.push({
      seq: notes.length + 1,
      kind: opt?.review ? "review" : "note",
      author: "mural",
      at: "",
      text: text.replace(/\n+$/, ""),
    });
    return { ok: true, code: "ok" };
  };
  const projector = createProjector({
    mu: f.mu,
    murmur: f.murmur,
    session: f.session,
    actions: f.actions,
    env: {},
  });
  const app = createApp({ projector });
  const post = async (path: string, body: unknown) =>
    (
      await app.request(`/api/actions/${path}`, {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).json() as Promise<{ ok: boolean; code: string; message?: string }>;
  const writes = () => f.calls.filter((c) => c.startsWith("taskNote"));
  return { f, projector, post, notes, writes };
}

describe("finding 1: ordinary notes cannot become decisions; JOIN checks the candidates' worktrees", () => {
  it("the generic note route refuses a body whose line 1 is a reserved sentinel", async () => {
    const s = stack({ worktrees: {} });
    const landed = formatLanded({
      unit: "w/a",
      sourceSha: "a".repeat(40),
      repo: "/r",
      ref: "main",
      landed: "a".repeat(40),
      verified: "attested",
    });
    for (const text of [joinText(), LAUNCH, landed, `${joinText()}\n`]) {
      const r = await s.post("task-note", { workstream: "w", task: "g", text });
      expect(r).toMatchObject({ ok: false, code: "refused" });
      const r2 = await s.post("task-note", { workstream: "w", task: "g", text, review: true });
      expect(r2).toMatchObject({ ok: false, code: "refused" });
    }
    for (const note of [LAUNCH, landed]) {
      expect(
        await s.post("split", {
          workstream: "w",
          parent: "g",
          tasks: [{ id: "x", title: "X" }],
          note,
        }),
      ).toMatchObject({ ok: false, code: "refused" });
      expect(
        await s.post("promote", { workstream: "w", goal: "g", id: "x", title: "X", note }),
      ).toMatchObject({ ok: false, code: "refused" });
    }
    expect(s.f.calls).toEqual([]);
    // ordinary prose (even quoting a sentinel later on) still goes through
    expect(
      await s.post("task-note", { workstream: "w", task: "g", text: `see:\n${joinText()}` }),
    ).toMatchObject({ ok: true });
    s.projector.close();
  });

  it("only a review-kind mural note is a decision; a plain mural note with JOIN text is prose", async () => {
    const s = stack({
      notes: [
        { seq: 1, kind: "note", author: "mural", at: "", text: LAUNCH },
        { seq: 2, kind: "note", author: "mural", at: "", text: joinText() },
      ],
    });
    const g = await s.projector.goal("w", "g");
    expect(g.ok && g.data.sets?.[0]?.decision).toBeFalsy();
    s.notes.push({ seq: 3, kind: "review", author: "mural", at: "", text: joinText() });
    const g2 = await s.projector.goal("w", "g");
    expect(g2.ok && g2.data.sets?.[0]?.decision?.seq).toBe(3);
    s.projector.close();
  });

  it("refuses when a candidate's worktree (resolved server-side) is dirty, even with a clean client repo", async () => {
    const dirty = gitRepo();
    writeFileSync(join(dirty, "wip"), "x");
    const clean = gitRepo();
    const s = stack({ worktrees: { "worker-a": dirty, "worker-b": null } });
    const r = await s.post("join", { workstream: "w", task: "g", text: joinText(), repo: clean });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${dirty}`);
    // and without any repo at all
    const r2 = await s.post("join", { workstream: "w", task: "g", text: joinText() });
    expect(r2).toMatchObject({ ok: false, code: "refused" });
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });

  it("'could not check' refuses; 'no worktree' passes", async () => {
    const unreadable = stack({ worktrees: { "worker-a": "error" } });
    const r = await unreadable.post("join", { workstream: "w", task: "g", text: joinText() });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/could not check/);
    unreadable.projector.close();

    const gone = stack({ worktrees: { "worker-a": "/nonexistent/mural-joinfix" } });
    const r2 = await gone.post("join", { workstream: "w", task: "g", text: joinText() });
    expect(r2).toMatchObject({ ok: false, code: "refused" });
    expect(r2.message).toMatch(/could not check/);
    gone.projector.close();

    const clean = gitRepo();
    const ok = stack({ worktrees: { "worker-a": clean, "worker-b": null } });
    expect(await ok.post("join", { workstream: "w", task: "g", text: joinText() })).toMatchObject({
      ok: true,
    });
    expect(ok.writes()).toEqual([`taskNote:w/g:review:${joinText()}`]);
    ok.projector.close();
  });
});

describe("finding 8: JOIN retries are canonical; supersedes must name the current decision", () => {
  it("the same JOIN with a trailing LF, sent twice, is stored once", async () => {
    const s = stack({ worktrees: {} });
    const t = `${joinText()}\n`;
    expect(await s.post("join", { workstream: "w", task: "g", text: t })).toMatchObject({
      ok: true,
    });
    expect(await s.post("join", { workstream: "w", task: "g", text: t })).toMatchObject({
      ok: true,
      message: "already recorded",
    });
    expect(s.writes()).toHaveLength(1);
    expect(s.notes.filter((n) => n.kind === "review")).toHaveLength(1);
    s.projector.close();
  });

  it("a failing dedupe read refuses the write", async () => {
    let fail = false;
    const s = stack({ worktrees: {}, detailFails: () => fail });
    await s.projector.goal("w", "g"); // goal readable first
    const orig = s.f.mu.readTaskDetail;
    let n = 0;
    s.f.mu.readTaskDetail = async (ws, id) => {
      // the goal read succeeds, the dedupe read (inside the serialisation) fails
      n++;
      fail = n > 1;
      return orig(ws, id);
    };
    const r = await s.post("join", { workstream: "w", task: "g", text: joinText() });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });

  it("supersedes must name the current decision's note (route), and the reducer ignores a wrong predecessor", async () => {
    const s = stack({ worktrees: {} });
    const first = await s.post("join", { workstream: "w", task: "g", text: joinText() });
    expect(first).toMatchObject({ ok: true });
    const cur = s.notes.at(-1)?.seq as number;
    for (const text of [
      joinText({ verdict: "drop", supersedes: 999 }),
      joinText({ verdict: "drop" }), // a re-record that names no predecessor
    ]) {
      const r = await s.post("join", { workstream: "w", task: "g", text });
      expect(r).toMatchObject({ ok: false, code: "refused" });
      expect(r.message).toContain(`#${cur}`);
    }
    // a first decision that claims a predecessor is refused too
    const fresh = stack({ worktrees: {} });
    expect(
      await fresh.post("join", { workstream: "w", task: "g", text: joinText({ supersedes: 1 }) }),
    ).toMatchObject({ ok: false, code: "refused" });
    fresh.projector.close();
    expect(
      await s.post("join", {
        workstream: "w",
        task: "g",
        text: joinText({ verdict: "drop", supersedes: cur }),
      }),
    ).toMatchObject({ ok: true });
    expect(s.writes()).toHaveLength(2);

    // reducer: a review note naming a nonexistent predecessor never becomes current
    s.notes.push({
      seq: 50,
      kind: "review",
      author: "mural",
      at: "",
      text: joinText({ supersedes: 999 }),
    });
    const g = await s.projector.goal("w", "g");
    expect(g.ok && g.data.sets?.[0]?.decision?.seq).toBe(cur + 1);
    s.projector.close();
  });
});

// ---- finding 6: LAUNCH slot observation is exact -----------------------------------------------

const SRC = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
const CHILD = "11a216a7-30ad-71c7-a551-ffc2af6e74de";
const OTHER = "21a216a7-30ad-71c7-a551-ffc2af6e74de";
const goalGraph: WorkGraph = {
  workstream: "w",
  latestSeq: 1,
  nodes: [
    {
      ...tnode("root"),
      sessionBindings: [{ sessionKey: `pi:${SRC}`, harness: "pi", active: true }] as never,
    },
    tnode("a"),
  ],
  edges: [{ from: "w/a", to: "w/root", kind: "blocks" }],
};
const call = (callId: string, wave: string, label: string) => ({
  callId,
  task: `d-${callId}`,
  workstream: "scratch",
  caller: `pi:${SRC}`,
  state: "done",
  wave,
  record: { workstream: "w", task: "a", label: null },
  request: { label },
  verdict: "CONFIRMED",
});
const mk = (o: {
  launch: string;
  delegates?: unknown[];
  agents?: AgentSummary[];
  forkOf?: (k: string) => GoalFork | undefined;
  hasEntry?: (s: string, e: string) => boolean;
}) =>
  buildGoal({
    graph: goalGraph,
    id: "root",
    delegates: (o.delegates ?? []) as never,
    agents: o.agents ?? [],
    linksOf: () => undefined,
    forkOf: o.forkOf ?? (() => undefined),
    hasEntry: o.hasEntry ?? (() => true),
    notes: [{ seq: 1, kind: "note", author: "mural", text: o.launch }],
  });
const wave = (set: string, slots: string[], source = `thread:pi:${SRC}@e1`) =>
  formatLaunch({ set, kind: "wave", source, checkout: { kind: "none" }, slots });
const forkLaunch = (slots: string[], source = `thread:pi:${SRC}@e1`) =>
  formatLaunch({ set: "f1", kind: "fork", source, checkout: { kind: "none" }, slots });
const fk = (child: string, parent = `pi:${SRC}`, origin = "e1"): GoalFork => ({
  parentSessionKey: parent,
  childSessionKey: child,
  originEntryId: origin,
  receipt: { source: "pi-jsonl:fork", precision: "entry", durability: "durable" },
});
const liveAgent = (sessionKey: string): AgentSummary => ({
  id: "mu:w/arm",
  sessionKey,
  name: "arm",
  source: "mu",
  harness: "pi",
  state: "running",
  workstream: "w",
  updatedAt: "",
});

describe("finding 6: LAUNCH slot observation is exact", () => {
  it("a delegate label matches only inside the set's uniquely evidenced wave", () => {
    const g = mk({
      launch: wave("new-wave", ["delegate:judge-1", "delegate:judge-2"]),
      delegates: [call("c-old", "old-wave", "judge-1"), call("c-new", "new-wave", "judge-2")],
    });
    const [a, b] = g?.sets?.[0]?.slots ?? [];
    expect(a).toEqual({ ref: "delegate:judge-1", observed: false });
    expect(b).toMatchObject({ observed: true, callId: "c-new" });
  });

  it("an ambiguous wave (two candidates, neither named by the set) observes no label", () => {
    const g = mk({
      launch: wave("s9", ["delegate:judge-1"]),
      delegates: [call("c1", "wave-a", "judge-1"), call("c2", "wave-b", "judge-1")],
    });
    expect(g?.sets?.[0]?.slots[0]).toEqual({ ref: "delegate:judge-1", observed: false });
  });

  it("a duplicated label inside the wave stays unobserved; a durable call id matches anywhere", () => {
    const g = mk({
      launch: wave("w1", ["delegate:judge-1", "delegate:c-old"]),
      delegates: [
        call("c1", "w1", "judge-1"),
        call("c2", "w1", "judge-1"),
        call("c-old", "other", "x"),
      ],
    });
    const [a, b] = g?.sets?.[0]?.slots ?? [];
    expect(a?.observed).toBe(false);
    expect(b).toMatchObject({ observed: true, callId: "c-old" });
  });

  it("a live agent never overrides contradictory or missing parentSession lineage", () => {
    const slots = [`thread:pi:${CHILD}`];
    const agents = [liveAgent(`pi:${CHILD}`)];
    const contradictory = mk({
      launch: forkLaunch(slots),
      agents,
      forkOf: (k) => (k === `pi:${CHILD}` ? fk(k, `pi:${OTHER}`) : undefined),
    });
    expect(contradictory?.sets?.[0]?.slots[0]?.observed).toBe(false);
    const missing = mk({ launch: forkLaunch(slots), agents });
    expect(missing?.sets?.[0]?.slots[0]?.observed).toBe(false);
  });

  it("entry-qualified thread refs resolve exactly (source and child entries must exist; origin must match)", () => {
    const has = (s: string, e: string) =>
      (s === `pi:${SRC}` && e === "e1") || (s === `pi:${CHILD}` && e === "c1");
    // nonexistent source entry: the LAUNCH does not resolve at all
    expect(
      mk({
        launch: forkLaunch([`thread:pi:${CHILD}@c1`], `thread:pi:${SRC}@nope`),
        hasEntry: has,
        forkOf: (k) => fk(k),
      })?.sets,
    ).toEqual([]);
    // nonexistent child entry, even with a live agent
    const g = mk({
      launch: forkLaunch([`thread:pi:${CHILD}@nope`]),
      hasEntry: has,
      agents: [liveAgent(`pi:${CHILD}`)],
      forkOf: (k) => fk(k),
    });
    expect(g?.sets?.[0]?.slots[0]?.observed).toBe(false);
    // fork taken from another entry than the source names
    const g2 = mk({
      launch: forkLaunch([`thread:pi:${CHILD}@c1`]),
      hasEntry: has,
      forkOf: (k) => fk(k, `pi:${SRC}`, "e7"),
    });
    expect(g2?.sets?.[0]?.slots[0]?.observed).toBe(false);
    // the exact case is observed
    const ok = mk({
      launch: forkLaunch([`thread:pi:${CHILD}@c1`]),
      hasEntry: has,
      forkOf: (k) => fk(k),
    });
    expect(ok?.sets?.[0]?.slots[0]).toMatchObject({ observed: true, via: "parentSession" });
  });
});

// ---- fix2_join: re-review repros (server 1, 6, 8; client 3.2) ---------------------------------

describe("fix2 server 1: an unreadable mu agent inventory is 'could not check', never 'no worktree'", () => {
  it("refuses JOIN without any worktree probe when mu's overview is unreadable", async () => {
    const s = stack({ worktrees: {} });
    const probes: string[] = [];
    s.f.mu.readWorktree = async (_ws, agent) => {
      probes.push(agent);
      return { health: OK, data: null };
    };
    s.f.mu.readOverview = async () => ({ health: { status: "io_error" }, data: null });
    const r = await s.post("join", { workstream: "w", task: "g", text: joinText() });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/could not check/);
    expect(r.message).toMatch(/agent inventory/);
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });
});

describe("fix2 server 8: current decision and supersedes come from the dedupe read", () => {
  it("an external append between the Goal read and the dedupe read is seen: no duplicate", async () => {
    const s = stack({ worktrees: {} });
    const orig = s.f.mu.readTaskDetail;
    let n = 0;
    s.f.mu.readTaskDetail = async (ws, id) => {
      n++;
      // the second read (the dedupe read) sees a JOIN another writer appended meanwhile
      if (n === 2)
        s.notes.push({ seq: 2, kind: "review", author: "mural", at: "", text: joinText() });
      return orig(ws, id);
    };
    const r = await s.post("join", { workstream: "w", task: "g", text: joinText() });
    expect(r).toMatchObject({ ok: true, message: "already recorded" });
    expect(s.writes()).toEqual([]);
    expect(s.notes.filter((x) => x.kind === "review")).toHaveLength(1);
    s.projector.close();
  });

  it("a competing replacement appended between the reads makes a stale supersedes refuse", async () => {
    const s = stack({
      worktrees: {},
      notes: [
        { seq: 1, kind: "note", author: "mural", at: "", text: LAUNCH },
        { seq: 2, kind: "review", author: "mural", at: "", text: joinText() },
      ],
    });
    const orig = s.f.mu.readTaskDetail;
    let n = 0;
    s.f.mu.readTaskDetail = async (ws, id) => {
      n++;
      if (n === 2)
        s.notes.push({
          seq: 3,
          kind: "review",
          author: "mural",
          at: "",
          text: joinText({ verdict: "drop", supersedes: 2 }),
        });
      return orig(ws, id);
    };
    const mine = joinText({ verdict: "keep", supersedes: 2 }).replace(
      "rationale: r",
      "rationale: mine",
    );
    const r = await s.post("join", { workstream: "w", task: "g", text: mine });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain("#3");
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });
});

describe("fix2 server 6: label matching is always scoped to the set's own wave", () => {
  it("one other wave present: its judge-1 never confirms a slot of a differently labelled set", () => {
    const g = mk({
      launch: wave("new-wave", ["delegate:judge-1"]),
      delegates: [call("c-old", "old-wave", "judge-1")],
    });
    expect(g?.sets?.[0]?.slots[0]).toEqual({ ref: "delegate:judge-1", observed: false });
  });

  it("a wave at a different (known) source turn does not match even with the set's label", () => {
    const g = buildGoal({
      graph: goalGraph,
      id: "root",
      delegates: [call("c1", "w1", "judge-1")] as never,
      agents: [],
      linksOf: () => ({ calls: [{ callId: "c1", callerTurnId: "e9:0" }] }) as never,
      forkOf: () => undefined,
      hasEntry: () => true,
      notes: [{ seq: 1, kind: "note", author: "mural", text: wave("w1", ["delegate:judge-1"]) }],
    });
    expect(g?.sets?.[0]?.slots[0]?.observed).toBe(false);
  });

  it("an explicit wave: slot aggregates every call: a mixed done/running wave is not done", () => {
    const running = { ...call("c2", "w1", "judge-2"), state: "running", verdict: null };
    const ref = `wave:pi:${SRC}/scratch/w1`;
    const g = mk({
      launch: wave("set", [ref], "task:w/root"),
      delegates: [call("c1", "w1", "judge-1"), running],
    });
    const slot = g?.sets?.[0]?.slots[0];
    expect(slot).toMatchObject({ observed: true, via: "delegate", state: "running" });
    expect(slot?.callId).toBeUndefined();
    expect(slot?.verdict).toBeUndefined();
    const done = mk({
      launch: wave("set", [ref], "task:w/root"),
      delegates: [call("c1", "w1", "judge-1"), { ...running, state: "done" }],
    });
    expect(done?.sets?.[0]?.slots[0]?.state).toBe("done");
  });
});

describe("fix2 client 3.2: fork slots always need parentSession lineage to the LAUNCH", () => {
  const taskSourced = (slots: string[]) =>
    [
      "LAUNCH [v1] set=f1 kind=fork",
      "source: task:w/root",
      "checkout: none",
      ...slots.map((s, i) => `slot ${i + 1}: ${s}`),
    ].join("\n");

  it("a kind=fork LAUNCH with a task source is not a set (spec §4: forks come from a thread)", () => {
    const g = mk({
      launch: taskSourced([`thread:pi:${CHILD}`]),
      agents: [liveAgent(`pi:${CHILD}`)],
      forkOf: (k) => (k === `pi:${CHILD}` ? fk(k, `pi:${OTHER}`) : undefined),
    });
    expect(g?.sets).toEqual([]);
  });

  it("a fork slot with no header lineage is never observed via a live agent spawn", () => {
    const g = mk({
      launch: forkLaunch([`thread:pi:${CHILD}`]),
      agents: [liveAgent(`pi:${CHILD}`)],
    });
    expect(g?.sets?.[0]?.slots[0]).toEqual({ ref: `thread:pi:${CHILD}`, observed: false });
  });

  it("a fork of another arm the LAUNCH names is lineage; a stranger parent is not", () => {
    const C2 = "31a216a7-30ad-71c7-a551-ffc2af6e74de";
    const g = mk({
      launch: forkLaunch([`thread:pi:${CHILD}`, `thread:pi:${C2}`, `thread:pi:${OTHER}`]),
      forkOf: (k) =>
        k === `pi:${CHILD}`
          ? fk(k)
          : k === `pi:${C2}`
            ? fk(k, `pi:${CHILD}`, "x")
            : k === `pi:${OTHER}`
              ? fk(k, "pi:41a216a7-30ad-71c7-a551-ffc2af6e74de")
              : undefined,
    });
    expect(g?.sets?.[0]?.slots.map((s) => s.observed)).toEqual([true, true, false]);
    expect(g?.forks.map((f) => f.childSessionKey)).not.toContain(`pi:${OTHER}`);
  });
});
