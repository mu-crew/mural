// fix5_server: round-3 server review repros (delegate_fsj1a-r3-server, findings 1-4 and 6) and
// client 2.2 / 2.4a (delegate_fsj1a-r3-client). Each case failed before its fix.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addTask,
  claimTask,
  closeTask,
  type Db,
  deleteAgent,
  emitEvent,
  ensureWorkstream,
  insertAgent,
  openDb,
  openTask,
  releaseTask,
} from "@mu-crew/mu";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { buildGoal } from "../src/server/goals.js";
import { createApp } from "../src/server/http.js";
import {
  type CloseRecord,
  closeGuard,
  defaultGit,
  goalLanding,
  type WorktreeFact,
} from "../src/server/landing.js";
import type { Projector } from "../src/server/projector.js";
import { createProjector } from "../src/server/projector.js";
import { formatJoin, formatLanded, formatLaunch } from "../src/shared/conventions.js";
import type {
  AgentSummary,
  GoalData,
  GoalFork,
  TaskDetail,
  WorkGraph,
  WorkNode,
} from "../src/shared/types.js";
import { fakes, muOverview, OK } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const HEAD = "a".repeat(40);
const OFF = "b".repeat(40);
const BASE = "c".repeat(40);
const closeJson = (name: string, head: string) =>
  JSON.stringify({
    text: `agent close ${name}`,
    name,
    landing: {
      repo_root: "/r",
      target_ref: "refs/heads/main",
      base_sha: BASE,
      head_sha: head,
      preserved_ref: null,
    },
  });

/** A real mu DB: run `setup`, then read `readCloseRecord("w", "merge_unit")`. */
async function closeRecordOf(setup: (db: Db) => Promise<void> | void) {
  const dir = mkdtempSync(join(tmpdir(), "mural-fix5-close-"));
  const path = join(dir, "mu.db");
  const db = openDb({ path });
  try {
    ensureWorkstream(db, "w");
    ensureWorkstream(db, "x");
    addTask(db, { localId: "merge_unit", workstream: "w", title: "merge" });
    await setup(db);
    const a = createMuAdapter({ dbPath: path });
    const r = await a.readCloseRecord?.("w", "merge_unit");
    a.close();
    return r?.data;
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
/** `mu agent close <ws>/<name>`: the row goes (its tasks' owner is nulled), then the op. */
const agentClose = (db: Db, ws: string, name: string, payload: string) => {
  deleteAgent(db, name, ws);
  emitEvent(db, ws, "agent.close", payload, "system");
};
/** `mu agent spawn <name> -w <ws>`: the agent row, then mu's agent.spawn op (prose payload). */
const spawn = (db: Db, ws: string, name: string, pane: string) => {
  insertAgent(db, { name, workstream: ws, paneId: pane });
  emitEvent(
    db,
    ws,
    "agent.spawn",
    `agent spawn ${name} (cli=pi, role=full-access, pane=${pane}, ctl=ok)`,
    "op",
  );
};
const finish = (db: Db) => closeTask(db, "merge_unit", { workstream: "w", evidence: "done" });

describe("server 1: readCloseRecord identifies the claimant exactly", () => {
  it("the exact case: the claimant's one typed close after its claim is the record", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      finish(db);
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r).toMatchObject({ agent: "worker", landing: { headSha: HEAD } });
  });

  it("a namesake in another workstream closing too is ambiguous: no record", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "x", "worker", "%1");
      spawn(db, "w", "worker", "%2");
      await claimTask(db, "merge_unit", {
        workstream: "w",
        agentName: "worker",
        agentWorkstream: "x",
      });
      finish(db);
      agentClose(db, "x", "worker", closeJson("worker", OFF));
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r).toBeNull();
  });

  it("a namesake's close while the claimant incarnation is still registered is not its record", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "x", "worker", "%1");
      spawn(db, "w", "worker", "%2");
      await claimTask(db, "merge_unit", {
        workstream: "w",
        agentName: "worker",
        agentWorkstream: "x",
      });
      finish(db);
      releaseTask(db, "merge_unit", { workstream: "w" });
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r).toBeNull();
  });

  it("a release (then --self) ends the claim: a later close of the name is not the record", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      releaseTask(db, "merge_unit", { workstream: "w" });
      await claimTask(db, "merge_unit", { workstream: "w", self: true, actor: "op" });
      finish(db);
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r).toBeNull();
  });

  it("a claim after the task closed is not the claimant; nor is the earlier owner's later close", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "w", "a", "%1");
      spawn(db, "w", "b", "%2");
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "a" });
      finish(db);
      releaseTask(db, "merge_unit", { workstream: "w" });
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "b" });
      agentClose(db, "w", "a", closeJson("a", OFF));
      agentClose(db, "w", "b", closeJson("b", HEAD));
    });
    expect(r).toBeNull();
  });

  it("a pre-v6 prose close of the name in the window, then name reuse: no record", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      finish(db);
      agentClose(db, "w", "worker", "agent close worker (pane=%1)");
      spawn(db, "w", "worker", "%3");
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r).toBeNull();
  });

  it("two typed closes of the name after the claim (name reuse): the re-spawn ends the window", async () => {
    // w2fix3 (S6): the re-spawned worker's close lies after its agent.spawn op, outside the
    // claimant's window; the one close before it is the claimant's.
    const r = await closeRecordOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      finish(db);
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
      spawn(db, "w", "worker", "%3");
      agentClose(db, "w", "worker", closeJson("worker", OFF));
    });
    expect(r).toMatchObject({ agent: "worker", landing: { headSha: HEAD } });
  });

  it("two typed closes of the name with no re-spawn between them are ambiguous", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      finish(db);
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
      insertAgent(db, { name: "worker", workstream: "w", paneId: "%3" }); // spawn unrecorded
      agentClose(db, "w", "worker", closeJson("worker", OFF));
    });
    expect(r).toBeNull();
  });
});

describe("S6: a reaped claimant's close record needs its name spawned in exactly one workstream", () => {
  it("two workers named `worker` in w and x: w's is ghost-reaped, x's close is not its record", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      spawn(db, "x", "worker", "%2");
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      finish(db);
      deleteAgent(db, "worker", "w"); // ghost reap: the row goes, no agent.close op
      agentClose(db, "x", "worker", closeJson("worker", HEAD));
    });
    expect(r).toBeNull();
  });

  it("no agent.spawn op of the name (spawn unrecorded): no record", async () => {
    const r = await closeRecordOf(async (db) => {
      insertAgent(db, { name: "worker", workstream: "w", paneId: "%1" });
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      finish(db);
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r).toBeNull();
  });

  it("spawned only in x, claiming in w: its close in x is the record; a close keyed elsewhere is not", async () => {
    const r = await closeRecordOf(async (db) => {
      spawn(db, "x", "worker", "%1");
      await claimTask(db, "merge_unit", {
        workstream: "w",
        agentName: "worker",
        agentWorkstream: "x",
      });
      finish(db);
      agentClose(db, "x", "worker", closeJson("worker", HEAD));
    });
    expect(r).toMatchObject({ agent: "worker", landing: { headSha: HEAD } });
  });
});

// ---- server 2 + client 2.2: attest refusals hold with or without a tip, also in the ladder ----

let repo = "";
let base = ""; // main's root commit
let ff = ""; // the unit's commit, on main past base
const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
const commit = (file: string) => {
  writeFileSync(join(repo, file), file);
  sh("add", file);
  sh("commit", "-q", "-m", file);
  return sh("rev-parse", "HEAD");
};
/** A linked worktree checked out (detached) at `sha`. */
const worktreeAt = (sha: string) => {
  const p = realpathSync(mkTmp("mural-fix5-wt-"));
  rmSync(p, { recursive: true, force: true });
  sh("worktree", "add", "-q", "--detach", p, sha);
  return p;
};
beforeAll(() => {
  repo = realpathSync(mkTmp("mural-fix5-"));
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@t");
  sh("config", "user.name", "t");
  sh("config", "commit.gpgsign", "false");
  base = commit("base");
  ff = commit("ff");
});
afterAll(cleanupTmp);

function attestApp(o: { owner?: string; wt?: WorktreeFact | null; close?: CloseRecord | null }) {
  const calls: string[] = [];
  const projector = {
    task: async () => ({
      ok: true,
      data: {
        owner: o.owner ?? null,
        ...(o.owner ? { ownerWorkstream: "w" } : {}),
        status: "CLOSED",
        substate: "done",
        notes: [],
      },
    }),
    agentWorktree: async () => o.wt ?? null,
    closeRecord: async () => o.close ?? null,
    landingWriteMode: async () => ({ mode: "legacy", reason: "a v14 test pair" }),
    landed: async (...a: unknown[]) => {
      calls.push(JSON.stringify(a));
      return { ok: true, code: "ok" };
    },
  } as unknown as Projector;
  const a = createApp({ projector });
  const post = async (b: Record<string, string>) =>
    (await (
      await a.request("/api/actions/attest-landed", {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify({ workstream: "w", task: "merge_x", repo, target: "main", ...b }),
      })
    ).json()) as { ok: boolean; code: string; message?: string };
  return { calls, post };
}

describe("server 2: attest refuses source == landed and source at/behind the base, tip or not", () => {
  it("a live worktree tip equal to the landed commit is refused", async () => {
    const p = worktreeAt(ff);
    const { calls, post } = attestApp({ owner: "m", wt: { path: p, root: repo, base: "" } });
    const r = await post({ source_sha: ff, landed_sha: ff });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(calls).toEqual([]);
  });

  it("a live worktree tip at its base (no code) is refused", async () => {
    const p = worktreeAt(base);
    const { calls, post } = attestApp({ owner: "m", wt: { path: p, root: repo, base } });
    const r = await post({ source_sha: base, landed_sha: ff });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain("base");
    expect(calls).toEqual([]);
  });

  it("no tip (worktree path gone) but the registry base is known: source = base is refused", async () => {
    const { calls, post } = attestApp({
      owner: "m",
      wt: { path: "/nonexistent/mural-fix5", root: repo, base },
    });
    const r = await post({ source_sha: base, landed_sha: ff });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(calls).toEqual([]);
  });

  it("a close-record tip with no base: source == landed is refused", async () => {
    const close: CloseRecord = {
      agent: "m",
      landing: {
        repoRoot: repo,
        targetRef: "refs/heads/main",
        baseSha: null,
        headSha: ff,
        preservedRef: null,
      },
    };
    const { calls, post } = attestApp({ close });
    expect(await post({ source_sha: ff, landed_sha: ff })).toMatchObject({ code: "refused" });
    expect(calls).toEqual([]);
  });
});

describe("client 2.2: the ladder never counts a receipt that violates the attest rules", () => {
  const receipt = (sourceSha: string) => ({
    author: "mural",
    kind: "note",
    text: formatLanded({
      unit: "w/merge_x",
      sourceSha,
      repo,
      ref: "main",
      landed: ff,
      verified: "attested",
    }),
  });
  const run = (sourceSha: string, landing: Partial<NonNullable<CloseRecord["landing"]>>) =>
    goalLanding(
      defaultGit,
      {
        task: async () => ({
          ok: true as const,
          data: { notes: [{ seq: 1, ...receipt(sourceSha) }] },
        }),
        agentWorktree: async () => null,
        closeRecord: async () => ({
          agent: "m",
          landing: {
            repoRoot: repo,
            targetRef: "refs/heads/main",
            baseSha: null,
            headSha: null,
            preservedRef: null,
            ...landing,
          },
        }),
      },
      mergeGoal(),
      { repo, target: "main" },
    );

  it("source == landed (tip = landed, base unknown) is not attested", async () => {
    const gl = await run(ff, { headSha: ff });
    expect(gl.units[0]).toMatchObject({ rung: "unverified", solid: false });
    expect(gl.guard.ok).toBe(false);
  });

  it("source = the recorded base (head unknown after close) is not attested", async () => {
    const gl = await run(base, { baseSha: base });
    expect(gl.units[0]).toMatchObject({ rung: "unverified", solid: false });
    expect(gl.guard.ok).toBe(false);
  });
});

function mergeGoal(): GoalData {
  const n = (id: string, status: string, substate: string) =>
    ({
      key: `w/${id}`,
      id,
      title: id,
      kind: "task",
      status,
      substate,
      owner: null,
      model: null,
      unblocksCount: 0,
      sessionBindings: [],
      branchCount: 0,
    }) as WorkNode;
  return {
    goalKey: "w/goal",
    workstream: "w",
    id: "goal",
    title: "goal",
    status: "OPEN",
    nodes: [n("goal", "OPEN", "ready"), n("merge_x", "CLOSED", "done")],
    edges: [{ from: "w/merge_x", to: "w/goal", kind: "blocks" }],
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
  } as unknown as GoalData;
}

// ---- server 4: exact wave identity over all of the named wave's calls; client 2.4a ----------

const SRC = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
const CHILD = "11a216a7-30ad-71c7-a551-ffc2af6e74de";
const C2 = "31a216a7-30ad-71c7-a551-ffc2af6e74de";
const tnode = (id: string): WorkNode =>
  ({
    key: `w/${id}`,
    id,
    title: `Task ${id}`,
    kind: "task",
    status: "IN_PROGRESS",
    substate: "",
    owner: null,
    model: null,
    unblocksCount: 0,
    sessionBindings: [],
    branchCount: 0,
  }) as WorkNode;
const goalGraph: WorkGraph = {
  workstream: "w",
  latestSeq: 1,
  nodes: [
    {
      ...tnode("root"),
      sessionBindings: [{ sessionKey: `pi:${SRC}`, harness: "pi", active: true }] as never,
    },
    tnode("a"),
    tnode("elsewhere"),
  ],
  edges: [{ from: "w/a", to: "w/root", kind: "blocks" }],
};
const call = (callId: string, wave: string, o: Record<string, unknown> = {}) => ({
  callId,
  task: `d-${callId}`,
  workstream: "scratch",
  caller: `pi:${SRC}`,
  state: "done",
  wave,
  record: { workstream: "w", task: "a", label: null },
  request: { label: callId },
  verdict: "CONFIRMED",
  ...o,
});
const waveLaunch = (slots: string[]) =>
  formatLaunch({
    set: "s1",
    kind: "wave",
    source: "task:w/root",
    checkout: { kind: "none" },
    slots,
  });
const forkLaunch = (slots: string[]) =>
  formatLaunch({
    set: "f1",
    kind: "fork",
    source: `thread:pi:${SRC}@e1`,
    checkout: { kind: "none" },
    slots,
  });
const fk = (child: string, parent: string, origin = "e1"): GoalFork => ({
  parentSessionKey: parent,
  childSessionKey: child,
  originEntryId: origin,
  receipt: { source: "pi-jsonl:fork", precision: "entry", durability: "durable" },
});
const goalOf = (o: {
  launch: string;
  delegates?: unknown[];
  forkOf?: (k: string) => GoalFork | undefined;
}) =>
  buildGoal({
    graph: goalGraph,
    id: "root",
    delegates: (o.delegates ?? []) as never,
    agents: [],
    linksOf: () => undefined,
    forkOf: o.forkOf ?? (() => undefined),
    hasEntry: () => true,
    notes: [{ seq: 1, kind: "note", author: "mural", text: o.launch }],
  });

describe("server 4: a wave: slot is the exact named wave, all of its calls", () => {
  it("labels `a|b` and `a/b` are distinct waves; the ref for a/b selects a/b", () => {
    const g = goalOf({
      launch: waveLaunch([`wave:pi:${SRC}/scratch/a/b`]),
      delegates: [call("c1", "a|b"), call("c2", "a/b", { state: "running", verdict: null })],
    });
    expect(g?.sets?.[0]?.slots[0]).toMatchObject({ observed: true, state: "running" });
    expect(g?.sets?.[0]?.slots[0]?.label).toBe("a/b · 1 calls");
  });

  it("a running call of the wave outside the Goal's cone still counts", () => {
    const outside = call("c2", "w1", {
      state: "running",
      verdict: null,
      record: { workstream: "w", task: "elsewhere", label: null },
    });
    const g = goalOf({
      launch: waveLaunch([`wave:pi:${SRC}/scratch/w1`]),
      delegates: [call("c1", "w1"), outside],
    });
    expect(g?.sets?.[0]?.slots[0]).toMatchObject({ observed: true, state: "running" });
    expect(g?.sets?.[0]?.slots[0]?.label).toBe("w1 · 2 calls");
    expect(g?.sets?.[0]?.slots[0]?.members?.map((m) => m.taskKey).sort()).toEqual([
      "scratch/d-c1",
      "scratch/d-c2",
    ]);
  });

  it("a ref two wave identities spell the same way is ambiguous: launch requested, unknown", () => {
    const g = goalOf({
      launch: waveLaunch(["wave:c/w/scratch/x"]),
      delegates: [
        call("c1", "scratch/x", { caller: "c", workstream: "w" }),
        call("c2", "x", { caller: "c/w", workstream: "scratch" }),
      ],
    });
    expect(g?.sets?.[0]?.slots[0]).toMatchObject({ ref: "wave:c/w/scratch/x", observed: false });
    expect(g?.sets?.[0]?.slots[0]?.unknown).toContain("2 waves match");
  });
});

describe("client 2.4a: a fork slot is observed only via lineage to the LAUNCH source", () => {
  it("a fork of another named arm is not lineage to the source", () => {
    const g = goalOf({
      launch: forkLaunch([`thread:pi:${CHILD}`, `thread:pi:${C2}`]),
      forkOf: (k) =>
        k === `pi:${C2}` ? fk(k, `pi:${CHILD}`, "x") : k === `pi:${CHILD}` ? undefined : undefined,
    });
    expect(g?.sets?.[0]?.slots.map((s) => s.observed)).toEqual([false, false]);
    expect(g?.forks.map((f) => f.childSessionKey)).not.toContain(`pi:${C2}`);
  });
});

// ---- server 3 + 6: JOIN checks every wave member; dedupe/decision re-read before the write ---

const WAVE_REF = `wave:pi:${SRC}/scratch/w1`;
const joinWave = (o: { supersedes?: number; verdict?: "keep" | "drop" } = {}) =>
  formatJoin({
    set: "s1",
    ...(o.supersedes !== undefined ? { supersedes: o.supersedes } : {}),
    entries: [{ verdict: o.verdict ?? "keep", ref: WAVE_REF, reason: "ok" }],
    evidence: [],
    rationale: "r",
  });
type Note = TaskDetail["notes"][number];
// The real adapter's shapes for a finished delegate: the call row names its agent; the agent
// (kept registered, e.g. its worktree is dirty) has no task, since finishDelegate closed it.
const judge: AgentSummary = {
  id: "mu:scratch/judge",
  name: "judge",
  source: "mu",
  harness: "pi",
  state: "idle",
  workstream: "scratch",
  updatedAt: "",
};

function joinStack(worktree: string | null) {
  const f = fakes({
    ov: muOverview({
      agents: [judge],
      delegates: [
        call("c1", "w1"),
        call("c2", "w1", {
          agent: "judge",
          record: { workstream: "w", task: "elsewhere", label: null },
        }),
      ] as never,
    }),
  });
  const notes: Note[] = [
    { seq: 1, kind: "note", author: "mural", at: "", text: waveLaunch([WAVE_REF]) },
  ];
  f.mu.readWorkstreamGraph = async (ws) => ({ health: OK, data: ws === "w" ? goalGraph : null });
  f.mu.readTaskDetail = async (ws, id) => ({
    health: OK,
    data:
      ws === "w" && id === "root"
        ? {
            key: "w/root",
            workstream: "w",
            id: "root",
            title: "Goal",
            status: "IN_PROGRESS",
            substate: "",
            owner: null,
            notes: [...notes],
            verdicts: [],
            delegates: [],
            hints: [],
          }
        : null,
  });
  const probes: string[] = [];
  f.mu.readWorktree = async (ws, agent) => {
    probes.push(`${ws}/${agent}`);
    return {
      health: OK,
      data:
        worktree && `${ws}/${agent}` === "scratch/judge"
          ? { path: worktree, root: worktree, base: "0".repeat(40) }
          : null,
    };
  };
  f.actions.taskNote = async (ws, id, text, opt) => {
    f.calls.push(`taskNote:${ws}/${id}`);
    notes.push({
      seq: notes.length + 1,
      kind: opt?.review ? "review" : "note",
      author: "mural",
      at: "",
      text,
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
  const post = async (body: unknown) =>
    (
      await app.request("/api/actions/join", {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).json() as Promise<{ ok: boolean; code: string; message?: string }>;
  const writes = () => f.calls.filter((c) => c.startsWith("taskNote"));
  return { f, projector, post, notes, probes, writes };
}

describe("server 3: JOIN for a wave: slot checks every member's worktree", () => {
  it("a dirty worktree of a wave member (outside the cone) refuses the JOIN", async () => {
    const dirty = realpathSync(mkTmp("mural-fix5-dirty-"));
    execFileSync("git", ["-C", dirty, "init", "-q"]);
    writeFileSync(join(dirty, "wip"), "x");
    const s = joinStack(dirty);
    const r = await s.post({ workstream: "w", task: "root", text: joinWave() });
    expect(s.probes).toContain("scratch/judge");
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${dirty}`);
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });
});

describe("server 6: the dedupe and current decision are re-read after the checkout probe", () => {
  it("an identical JOIN appended during the probe is not written again", async () => {
    const s = joinStack("/wt");
    const r = await s.projector.join("w", "root", joinWave(), async () => {
      s.notes.push({ seq: 2, kind: "review", author: "mural", at: "", text: joinWave() });
      return "clean";
    });
    expect(r).toMatchObject({ ok: true, message: "already recorded" });
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });

  it("a competing decision appended during the probe makes the JOIN refuse", async () => {
    const s = joinStack("/wt");
    const r = await s.projector.join("w", "root", joinWave(), async () => {
      s.notes.push({
        seq: 2,
        kind: "review",
        author: "mural",
        at: "",
        text: joinWave({ verdict: "drop" }),
      });
      return "clean";
    });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain("#2");
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });

  it("an unreadable re-read refuses", async () => {
    const s = joinStack("/wt");
    const read = s.f.mu.readTaskDetail;
    let fail = false;
    s.f.mu.readTaskDetail = async (ws, id) =>
      fail ? { health: { status: "io_error" }, data: null } : read(ws, id);
    const r = await s.projector.join("w", "root", joinWave(), async () => {
      fail = true;
      return "clean";
    });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });
});

// ==== fix6_server: round-4 repros (delegate_fsj1a-r4-server 1-3, delegate_fsj1a-r4-client 2.1).

describe("fix6 C: the claimant must hold the task until it closes", () => {
  it("a reaped claim (agent closed mid-task, task reopened) cannot back the operator's later close", async () => {
    const r = await closeRecordOf(async (db) => {
      insertAgent(db, { name: "worker", workstream: "w", paneId: "%1" });
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
      finish(db);
    });
    expect(r).toBeNull();
  });

  it("a reopen after the claimant's close ends its claim: a second completion has no record", async () => {
    const r = await closeRecordOf(async (db) => {
      insertAgent(db, { name: "worker", workstream: "w", paneId: "%1" });
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      finish(db);
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
      openTask(db, "merge_unit", { workstream: "w" });
      finish(db);
    });
    expect(r).toBeNull();
  });

  it("a release before the close ends the claim even when the close of the name lies inside it", async () => {
    const r = await closeRecordOf(async (db) => {
      insertAgent(db, { name: "worker", workstream: "w", paneId: "%1" });
      await claimTask(db, "merge_unit", { workstream: "w", agentName: "worker" });
      emitEvent(db, "w", "agent.close", closeJson("worker", HEAD), "system");
      releaseTask(db, "merge_unit", { workstream: "w" });
      deleteAgent(db, "worker", "w");
      finish(db);
    });
    expect(r).toBeNull();
  });
});

describe("fix6 A: C refuses while a LAUNCH wave:/delegate: slot is running or queued", () => {
  const guardOf = (launch: string, delegates: unknown[]) => {
    const g = goalOf({ launch, delegates }) as GoalData;
    return closeGuard(g);
  };
  it("a wave: slot running through a call outside the cone refuses C", () => {
    const outside = call("c2", "w1", {
      state: "running",
      verdict: null,
      record: { workstream: "w", task: "elsewhere", label: null },
    });
    const r = guardOf(waveLaunch([`wave:pi:${SRC}/scratch/w1`]), [call("c1", "w1"), outside]);
    expect(r.ok).toBe(false);
  });

  it("a wave: slot whose running call records nowhere refuses C", () => {
    const loose = call("c2", "w1", { state: "queued", verdict: null, record: null });
    const r = guardOf(waveLaunch([`wave:pi:${SRC}/scratch/w1`]), [call("c1", "w1"), loose]);
    expect(r.ok).toBe(false);
  });

  it("a delegate: slot resolves against every call: running outside the cone refuses C", () => {
    const loose = call("c9", "", { state: "running", verdict: null, record: null });
    const g = goalOf({ launch: waveLaunch(["delegate:c9"]), delegates: [loose] }) as GoalData;
    expect(g.sets?.[0]?.slots[0]).toMatchObject({
      observed: true,
      state: "running",
      taskKey: "scratch/d-c9",
    });
    expect(closeGuard(g).ok).toBe(false);
  });

  it("a settled delegate: slot outside the cone allows C", () => {
    const loose = call("c9", "", { record: null });
    expect(guardOf(waveLaunch(["delegate:c9"]), [loose]).ok).toBe(true);
  });

  it("an ambiguous wave: ref with a running candidate is unknown: C refuses", () => {
    const r = guardOf(waveLaunch(["wave:c/w/scratch/x"]), [
      call("c1", "scratch/x", { caller: "c", workstream: "w" }),
      call("c2", "x", {
        caller: "c/w",
        workstream: "scratch",
        state: "running",
        verdict: null,
        record: null,
      }),
    ]);
    expect(r.ok).toBe(false);
  });
});

describe("fix6 D: JOIN refuses when the wave membership could not be read", () => {
  it("a failed first overview read (members unknown) refuses with zero writes", async () => {
    const s = joinStack("/wt");
    await s.projector.tick(); // the poll's read; the Goal read is the next one
    const read = s.f.mu.readOverview;
    let n = 0;
    s.f.mu.readOverview = async () =>
      n++ === 0 ? { health: { status: "io_error" }, data: null } : read();
    const r = await s.projector.join("w", "root", joinWave(), async () => "clean");
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain("could not check");
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });

  it("a delegate: slot outside the cone has its agent's worktree checked", async () => {
    const dirty = realpathSync(mkTmp("mural-fix6-dirty-"));
    execFileSync("git", ["-C", dirty, "init", "-q"]);
    writeFileSync(join(dirty, "wip"), "x");
    const s = joinStack(dirty);
    s.notes[0] = {
      seq: 1,
      kind: "note",
      author: "mural",
      at: "",
      text: waveLaunch(["delegate:c2"]),
    };
    const text = formatJoin({
      set: "s1",
      entries: [{ verdict: "keep", ref: "delegate:c2", reason: "ok" }],
      evidence: [],
      rationale: "r",
    });
    const r = await s.post({ workstream: "w", task: "root", text });
    expect(s.probes).toContain("scratch/judge");
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(s.writes()).toEqual([]);
    s.projector.close();
  });
});
