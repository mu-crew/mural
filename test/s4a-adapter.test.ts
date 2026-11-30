// S4a (sync v3 / slice 4): the SDK/CLI adapter layer the later units build on. Real disposable
// v15 mu DBs (the SDK at node_modules/@mu-crew/mu) and the real mu CLI on PATH, plus a fake exec
// for argv and exit-code mapping. Spec: docs/design/sync-v3-slice4-spec.md §1, §2, §3, §5 (S4a).
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ActionContext,
  addNote,
  addTask,
  applyIncomingOp,
  claimTask,
  closeTask,
  type Db,
  deleteAgent,
  ensureWorkstream,
  insertAgent,
  listLogs,
  localMachineId,
  markDelegate,
  openDb,
  recordDecisionSet,
  recordLandingReceipt,
  registerDelegateCall,
  registerWorktree,
  withOpContext,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  createCliActions,
  type Exec,
  type ExecOutcome,
  formatActionFlags,
} from "../src/server/actions.js";
import { createMuAdapter, type RecordCapabilityReport } from "../src/server/adapters/mu.js";
import { muralActionContext } from "../src/server/identity.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void)[] = [];
afterEach(() => {
  for (const c of closers.splice(0).reverse()) c();
});

const ACTION = "0f8e3b9a-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CTX: ActionContext = {
  actionId: ACTION,
  initiator: "mural:inst-1",
  onBehalfOf: null,
  origin: { kind: "task", task: "w/g" },
};

/** A fresh v15 mu DB with workstream w and goal g; its env for the real CLI. */
function fresh() {
  const dir = realpathSync(mkTmp("mural-s4a-"));
  const path = join(dir, "mu.db");
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  addTask(db, { localId: "g", workstream: "w", title: "Goal" });
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    MU_DB_PATH: path,
    MU_STATE_DIR: dir,
    MU_SYNC_DIR: join(dir, "sync"),
  };
  const mu = createMuAdapter({ dbPath: path });
  closers.push(() => {
    mu.close();
    db.close();
  });
  return { dir, path, db, env, mu, actions: createCliActions({ env }) };
}

const decisionInput = (over: Record<string, unknown> = {}) => ({
  setId: "s1",
  parents: [],
  candidates: ["task:w/a", "task:w/b"],
  dispositions: [
    { ref: "task:w/a", verdict: "keep", reason: "" },
    { ref: "task:w/b", verdict: "drop", reason: "worse" },
  ],
  evidence: [],
  rationale: "a is better",
  legacyNote: null,
  ...over,
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  }).trim();

describe("S4a SDK reads: capabilities, decisions, landings, note refs, action receipts", () => {
  it("readRecordCapabilities on a v15 DB: typed, with the canonical DB path", async () => {
    const s = fresh();
    const r = await s.mu.readRecordCapabilities();
    expect(r.health.status).toBe("ok");
    expect(r.data).toEqual({ dbPath: s.path, schema: 15, capture: 10, typedRecords: true });
  });

  it("readDecisionSet / listDecisionSets fold mu's typed decisions; a missing goal is null", async () => {
    const s = fresh();
    const { record } = recordDecisionSet(s.db, {
      goal: "w/g",
      input: decisionInput(),
      author: "mural",
    });
    const read = await s.mu.readDecisionSet("w/g", "s1", {
      expectedCandidates: ["task:w/b", "task:w/a"],
    });
    expect(read.health.status).toBe("ok");
    expect(read.data).toMatchObject({ state: "decided", heads: [record.id] });
    expect(read.data?.current?.rationale).toBe("a is better");
    expect(read.data?.hlcById[record.id]).toMatch(/^\d{15}\.\d{6}\./);
    // Another roster selects another lane: none, never this decision.
    const other = await s.mu.readDecisionSet("w/g", "s1", { expectedCandidates: ["task:w/a"] });
    expect(other.data).toMatchObject({ state: "none", current: null });
    expect((await s.mu.listDecisionSets("w/g")).data).toEqual([
      { setId: "s1", state: "decided", heads: [record.id], revisions: 1 },
    ]);
    const missing = await s.mu.readDecisionSet("w/nope", "s1");
    expect(missing).toEqual({ health: { status: "ok" }, data: null });
  });

  it("readLandingCompletion / readLandingReceipts: the current completion and its receipts", async () => {
    const s = fresh();
    addTask(s.db, { localId: "u", workstream: "w", title: "unit" });
    expect((await s.mu.readLandingCompletion("w/u")).data).toBeNull();
    closeTask(s.db, "u", { workstream: "w", evidence: "done" });
    const completion = (await s.mu.readLandingCompletion("w/u")).data;
    expect(completion).toMatch(/^\d{15}\.\d{6}\./);
    expect((await s.mu.readLandingReceipts("w/u")).data).toEqual([]);

    const repo = mkTmp("mural-s4a-repo-");
    git(repo, "init", "-q", "-b", "main");
    git(repo, "commit", "-q", "--allow-empty", "-m", "base");
    const base = git(repo, "rev-parse", "HEAD");
    git(repo, "commit", "-q", "--allow-empty", "-m", "unit");
    const tip = git(repo, "rev-parse", "HEAD");
    recordLandingReceipt(s.db, {
      unit: "w/u",
      repo,
      target: "main",
      targetSha: tip,
      completion: completion as string,
      sourceSha: tip,
      landedSha: tip,
      baseSha: base,
      mode: "ancestor",
      author: "mural",
    });
    const receipts = (await s.mu.readLandingReceipts("w/u")).data;
    expect(receipts).toHaveLength(1);
    expect(receipts?.[0]).toMatchObject({
      unit: "w/u",
      completion,
      targetRef: "refs/heads/main",
      sourceSha: tip,
      mode: "ancestor",
    });
  });

  it("readGoalNoteSnapshot moves with the goal's notes; readNoteOpRefs names the note's put", async () => {
    const s = fresh();
    const before = (await s.mu.readGoalNoteSnapshot("w/g")).data;
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    addNote(s.db, "g", "JOIN [v1] ...", { workstream: "w", author: "mural" });
    const after = (await s.mu.readGoalNoteSnapshot("w/g")).data;
    expect(after).toMatch(/^[0-9a-f]{64}$/);
    expect(after).not.toBe(before);
    const put = listLogs(s.db, { workstream: "w" }).find((r) => r.intent === "task.note");
    expect((await s.mu.readNoteOpRefs("w/g", 1)).data).toEqual([put?.hlc]);
    // No such note or task: null, not an error.
    expect((await s.mu.readNoteOpRefs("w/g", 9)).data).toBeNull();
    expect((await s.mu.readGoalNoteSnapshot("w/nope")).data).toBeNull();
  });

  it("readActionReceipt: mu's journal by action id (canonical case); unknown is null", async () => {
    const s = fresh();
    addNote(s.db, "g", "tagged", { workstream: "w", author: "mural", actionContext: CTX });
    const r = await s.mu.readActionReceipt(ACTION.toUpperCase());
    expect(r.health.status).toBe("ok");
    expect(r.data).toMatchObject({
      verb: "task.note",
      state: "done",
      context: CTX,
      result: { kind: "note", task: "w/g" },
    });
    expect((await s.mu.readActionReceipt("00000000-0000-4000-8000-000000000000")).data).toBeNull();
  });

  it("Provenance carries the op's declared action context, HLC and machine, beside its session", async () => {
    const s = fresh();
    withOpContext(
      s.db,
      { actorSession: "pi:sess-1", actorAnchor: "e1", actionContext: CTX, workstream: "w" },
      () => addNote(s.db, "g", "hi", { workstream: "w", author: "mural" }),
    );
    addNote(s.db, "g", "plain", { workstream: "w", author: "mural" });
    withOpContext(s.db, { actorSession: "pi:sess-2", workstream: "w" }, () =>
      addNote(s.db, "g", "no context", { workstream: "w", author: "mural" }),
    );
    const prov = (await s.mu.readProvenance("w")).data ?? [];
    const me = localMachineId(s.db);
    const tagged = prov.find((p) => p.sessionKey === "pi:sess-1");
    expect(tagged).toMatchObject({ actionContext: CTX, machineId: me, turnId: "e1" });
    expect(tagged?.hlc).toMatch(/^\d{15}\.\d{6}\./);
    const untagged = prov.find((p) => p.sessionKey === "pi:sess-2");
    expect(untagged?.machineId).toBe(me);
    expect(untagged && "actionContext" in untagged).toBe(false);
  });

  it("cross-workstream refresh: a scratch delegate going running moves scratch's latestSeq", async () => {
    const s = fresh();
    addTask(s.db, { localId: "b", workstream: "w", title: "b" });
    registerDelegateCall(s.db, {
      callId: "c1",
      caller: "me",
      workstream: "scratch",
      request: { text: "refute b", label: "refute-b" },
      record: { workstream: "w", task: "b" },
    });
    const seq = async () =>
      (await s.mu.readOverview()).data?.workstreams.find((w) => w.name === "scratch")?.latestSeq;
    markDelegate(s.db, "c1", "starting");
    const before = await seq();
    markDelegate(s.db, "c1", "running");
    expect((await seq()) ?? 0).toBeGreaterThan(before ?? 0);
    const foreign = (await s.mu.readWorkstreamGraph("w")).data?.nodes.find((n) =>
      n.key.startsWith("scratch/"),
    );
    expect(foreign).toMatchObject({ status: "IN_PROGRESS", substate: "running" });
  });
});

describe("S4a #20: claimant worktrees are local and scoped to the claimant's workstream", () => {
  /** A registered worktree row (no checkout needed: the adapter reads mu's registry). */
  const reg = (db: Db, path: string, agent: string, workstream: string, base = "b".repeat(40)) =>
    registerWorktree(db, {
      path,
      agent,
      workstream,
      root: "/repo",
      base,
      createdAt: new Date().toISOString(),
    });
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it("a live claimant: only its own incarnation's checkout (cwd + base), not a namesake's", async () => {
    const s = fresh();
    addTask(s.db, { localId: "t", workstream: "w", title: "t" });
    reg(s.db, "/wt/y-worker", "worker", "y");
    const base = "c".repeat(40);
    insertAgent(s.db, { name: "worker", workstream: "x", paneId: "%1", cwd: "/wt/x", base });
    reg(s.db, "/wt/x", "worker", "x", base);
    reg(s.db, "/wt/x-old", "worker", "x");
    await tick();
    await claimTask(s.db, "t", { workstream: "w", agentName: "worker", agentWorkstream: "x" });
    const r = await s.mu.readClaimWorktrees?.("w", "t");
    expect(r?.data?.map((w) => w.path)).toEqual(["/wt/x"]);
  });

  it("a reaped claimant with agent_workstream: only that workstream's rows of its name", async () => {
    const s = fresh();
    addTask(s.db, { localId: "t", workstream: "w", title: "t" });
    insertAgent(s.db, { name: "worker", workstream: "x", paneId: "%1", cwd: "/wt/x" });
    reg(s.db, "/wt/x", "worker", "x");
    reg(s.db, "/wt/y", "worker", "y"); // a namesake in another workstream
    await tick();
    await claimTask(s.db, "t", { workstream: "w", agentName: "worker", agentWorkstream: "x" });
    const claim = listLogs(s.db, { workstream: "w" }).find((r) => r.intent === "task.claim");
    expect(JSON.parse(claim?.payload ?? "{}")).toMatchObject({ agent_workstream: "x" });
    deleteAgent(s.db, "worker", "x");
    await tick();
    reg(s.db, "/wt/x-later", "worker", "x"); // made after the claim: not the claimant's
    const r = await s.mu.readClaimWorktrees?.("w", "t");
    expect(r?.data?.map((w) => w.path)).toEqual(["/wt/x"]);
  });

  // s4mural_fix (server review #6): mu's registry has no incarnation field, so the newest row
  // is no proof it was the claimant's checkout: every qualifying row is probed.
  it("a reaped claimant with two pre-claim rows in its workstream: both are probed", async () => {
    const s = fresh();
    addTask(s.db, { localId: "t", workstream: "w", title: "t" });
    insertAgent(s.db, { name: "worker", workstream: "x", paneId: "%1", cwd: "/wt/x-1" });
    reg(s.db, "/wt/x-1", "worker", "x");
    await tick();
    reg(s.db, "/wt/x-2", "worker", "x");
    await tick();
    await claimTask(s.db, "t", { workstream: "w", agentName: "worker", agentWorkstream: "x" });
    deleteAgent(s.db, "worker", "x");
    const r = await s.mu.readClaimWorktrees?.("w", "t");
    expect(r?.data?.map((w) => w.path).sort()).toEqual(["/wt/x-1", "/wt/x-2"]);
  });

  /** A task.claim op as a pre-rev-10 or peer writer would have left it. */
  const claimOp = (db: Db, machineId: string, payload: Record<string, unknown>) => {
    const wall = String(Date.now() + 1000).padStart(15, "0");
    applyIncomingOp(db, {
      hlc: `${wall}.000000.${machineId}`,
      machineId,
      groupId: `g-${machineId}`,
      actor: "worker",
      intent: "task.claim",
      entity: "task",
      key: "w/t",
      op: "put",
      payload: JSON.stringify(payload),
    });
  };

  it("a local claim without agent_workstream (pre-rev-10): the conservative namesake probe", async () => {
    const s = fresh();
    addTask(s.db, { localId: "t", workstream: "w", title: "t" });
    reg(s.db, "/wt/x", "worker", "x");
    reg(s.db, "/wt/y", "worker", "y");
    await tick();
    claimOp(s.db, localMachineId(s.db), { owner_id: 4242, status: "IN_PROGRESS" });
    const r = await s.mu.readClaimWorktrees?.("w", "t");
    expect(r?.data?.map((w) => w.path).sort()).toEqual(["/wt/x", "/wt/y"]);
  });

  it("a peer's claim is ignored: it cannot stand in for (or add to) local checkout evidence", async () => {
    const s = fresh();
    addTask(s.db, { localId: "t", workstream: "w", title: "t" });
    reg(s.db, "/wt/x", "worker", "x");
    await tick();
    claimOp(s.db, "peer-machine", {
      owner_id: 4242,
      status: "IN_PROGRESS",
      agent_workstream: "x",
    });
    const r = await s.mu.readClaimWorktrees?.("w", "t");
    expect(r).toEqual({ health: { status: "ok" }, data: [] });
  });
});

describe("S4a typed-write capability: the CLI and the SDK must agree", () => {
  const sdkOf = (s: ReturnType<typeof fresh>) => s.mu.readRecordCapabilities();

  it("v15 pair on the same DB: typed", async () => {
    const s = fresh();
    const m = await s.actions.decisionCapabilities(await sdkOf(s));
    expect(m).toEqual({ mode: "typed", dbPath: s.path });
  });

  it("the CLI names the same DB through a symlink: still typed (canonical paths)", async () => {
    const s = fresh();
    const alias = join(realpathSync(mkTmp("mural-s4a-alias-")), "mu.db");
    symlinkSync(s.path, alias);
    const actions = createCliActions({ env: { ...s.env, MU_DB_PATH: alias } });
    expect(await actions.decisionCapabilities(await sdkOf(s))).toEqual({
      mode: "typed",
      dbPath: s.path,
    });
  });

  it("the CLI resolves another DB: refused, never typed or legacy", async () => {
    const s = fresh();
    const other = fresh();
    const actions = createCliActions({ env: other.env });
    const m = await actions.decisionCapabilities(await sdkOf(s));
    expect(m.mode).toBe("refused");
    expect(m.mode === "refused" && m.reason).toContain(other.path);
  });

  it("mu missing, an unreadable SDK, or CLI output that is not mu's: refused", async () => {
    const s = fresh();
    const missing = createCliActions({ env: s.env, muBin: join(s.dir, "no-such-mu") });
    expect((await missing.decisionCapabilities(await sdkOf(s))).mode).toBe("refused");
    expect(
      (
        await s.actions.decisionCapabilities({
          health: { status: "io_error", message: "boom" },
          data: null,
        })
      ).mode,
    ).toBe("refused");
    const exec = vi.fn<Exec>(async () => ({ code: 1, stdout: "garbage", stderr: "" }));
    const odd = createCliActions({ exec, env: s.env });
    expect((await odd.decisionCapabilities(await sdkOf(s))).mode).toBe("refused");
    expect(exec.mock.calls[0]?.[1]).toEqual(["decision", "capabilities", "--json"]);
  });

  const OLD_CLI = out({
    code: 2,
    stdout: JSON.stringify({
      ok: false,
      error: "CommanderError",
      message: "unknown command 'decision'; see mu --help",
      next: null,
      exit: 2,
      usage: ["mu [options] [command]", "commands: workstream, agent, task, log, sync"],
    }),
  });
  const v14: RecordCapabilityReport = {
    dbPath: "/db/mu.db",
    schema: 14,
    capture: 9,
    typedRecords: false,
  };

  it("an old CLI (no `decision` verb) over a v14 DB: the positively identified legacy pair", async () => {
    const exec = vi.fn<Exec>(async () => OLD_CLI);
    const a = createCliActions({ exec, env: {} });
    expect(await a.decisionCapabilities({ health: { status: "ok" }, data: v14 })).toMatchObject({
      mode: "legacy",
    });
    // The same CLI beside a typed DB: a mismatch, not a downgrade.
    const v15 = { ...v14, schema: 15, capture: 10, typedRecords: true };
    expect((await a.decisionCapabilities({ health: { status: "ok" }, data: v15 })).mode).toBe(
      "refused",
    );
  });

  it("a typed-capable CLI over a DB still at v14: refused (upgrade first), not legacy", async () => {
    const exec = vi.fn<Exec>(async () =>
      out({
        stdout: JSON.stringify({
          ok: true,
          data: { ...v14, segmentRead: [2, 3], segmentWrite: 3 },
        }),
      }),
    );
    const a = createCliActions({ exec, env: {} });
    const m = await a.decisionCapabilities({ health: { status: "ok" }, data: v14 });
    expect(m.mode).toBe("refused");
    expect(m.mode === "refused" && m.reason).toMatch(/upgrade/i);
  });

  const LEGACY_MU = "/Users/mtrojer/hacking/crew/mu/dist/cli.js";
  const legacyMu = (() => {
    if (!existsSync(LEGACY_MU)) return null;
    try {
      execFileSync(LEGACY_MU, ["decision", "capabilities", "--json"], {
        encoding: "utf8",
        stdio: "pipe",
      });
      return null; // it knows the verb: not a legacy binary
    } catch (err) {
      return /unknown command 'decision'/.test(String((err as { stdout?: string }).stdout))
        ? LEGACY_MU
        : null;
    }
  })();
  it.skipIf(legacyMu === null)(
    "real legacy pair: a v14 DB written by the released mu, probed by both CLIs",
    async () => {
      const dir = realpathSync(mkTmp("mural-s4a-v14-"));
      const path = join(dir, "mu.db");
      const env = { PATH: process.env.PATH, HOME: process.env.HOME, MU_DB_PATH: path };
      const envAll = { ...env, MU_STATE_DIR: dir, MU_SYNC_DIR: join(dir, "sync") };
      try {
        execFileSync(legacyMu as string, ["workstream", "init", "w", "--json"], {
          env: envAll,
          stdio: "pipe",
        });
      } catch {}
      const mu = createMuAdapter({ dbPath: path });
      closers.push(() => mu.close());
      const sdk = await mu.readRecordCapabilities();
      expect(sdk.data).toMatchObject({ schema: 14, typedRecords: false });
      const old = createCliActions({ env: envAll, muBin: legacyMu as string });
      expect((await old.decisionCapabilities(sdk)).mode).toBe("legacy");
      const now = createCliActions({ env: envAll });
      expect((await now.decisionCapabilities(sdk)).mode).toBe("refused");
      // A typed reader refuses a v14 DB rather than answering "no history".
      expect((await mu.readDecisionSet("w/g", "s1")).health.status).toBe("version_mismatch");
      expect((await mu.readActionReceipt(ACTION)).health.status).toBe("version_mismatch");
    },
  );
});

// s4mural_fix (server review #3): the capability report names the DB the open SDK handle reads
// (fixed when it was opened), and every typed write runs against that verified path.
describe("S4a typed writes are pinned to the verified DB", () => {
  it("a retargeted MU_DB_PATH symlink: the SDK reports the DB it opened, the probe refuses", async () => {
    const a = fresh();
    const b = fresh();
    const link = join(realpathSync(mkTmp("mural-s4a-link-")), "mu.db");
    symlinkSync(a.path, link);
    const mu = createMuAdapter({ dbPath: link });
    closers.push(() => mu.close());
    const actions = createCliActions({ env: { ...a.env, MU_DB_PATH: link } });
    expect((await mu.readRecordCapabilities()).data?.dbPath).toBe(a.path);
    expect(await actions.decisionCapabilities(await mu.readRecordCapabilities())).toEqual({
      mode: "typed",
      dbPath: a.path,
    });
    // Retarget the symlink: the open handle still reads A; the CLI would now write B.
    rmSync(link);
    symlinkSync(b.path, link);
    expect((await mu.readRecordCapabilities()).data?.dbPath).toBe(a.path);
    const m = await actions.decisionCapabilities(await mu.readRecordCapabilities());
    expect(m.mode).toBe("refused");
  });

  it("a typed write runs with MU_DB_PATH set to the verified path, whatever the env says", async () => {
    const a = fresh();
    const b = fresh();
    // mural's env names B; the verified typed mode named A.
    const actions = createCliActions({ env: b.env });
    const r = await actions.recordDecision("w", "g", decisionInput() as never, a.path);
    expect(r).toMatchObject({ ok: true, data: { replayed: false } });
    expect((await a.mu.readDecisionSet("w/g", "s1")).data?.revisions).toHaveLength(1);
    expect((await b.mu.readDecisionSet("w/g", "s1")).data?.revisions).toHaveLength(0);
  });

  it("every typed write verb passes the verified path to the child as MU_DB_PATH", async () => {
    const exec = vi.fn<Exec>(async () => out({ stdout: JSON.stringify({ ok: true, data: {} }) }));
    const a = createCliActions({ exec, env: { PATH: "/bin", MU_DB_PATH: "/elsewhere/mu.db" } });
    await a.recordDecision("w", "g", decisionInput() as never, "/db/mu.db");
    await a.importLegacyDecision("w", "g", { setId: "s1" } as never, "/db/mu.db");
    await a.recordLanding({
      workstream: "w",
      unit: "u",
      repo: "/repo",
      target: "main",
      targetSha: "a".repeat(40),
      completion: "001795999446338.000000.m1",
      sourceSha: "b".repeat(40),
      landedSha: "a".repeat(40),
      mode: "attested",
      dbPath: "/db/mu.db",
    });
    expect(exec.mock.calls.map((c) => c[2].env?.MU_DB_PATH)).toEqual([
      "/db/mu.db",
      "/db/mu.db",
      "/db/mu.db",
    ]);
    // A relative or missing path is refused before mu runs.
    expect((await a.recordDecision("w", "g", decisionInput() as never, "rel/mu.db")).code).toBe(
      "usage",
    );
    expect(exec).toHaveBeenCalledTimes(3);
  });
});

function out(o: Partial<ExecOutcome> = {}): ExecOutcome {
  return { code: 0, stdout: "", stderr: "", ...o };
}

describe("S4a CLI writes: argv and exit-code mapping", () => {
  const fake = (result: ExecOutcome) => {
    const exec = vi.fn<Exec>(async () => result);
    return { exec, a: createCliActions({ exec, env: { PATH: "/bin" } }) };
  };
  const failure = (exit: number, error: string, extra: Record<string, unknown> = {}) =>
    out({
      code: exit,
      stdout: JSON.stringify({ ok: false, error, message: `${error}!`, exit, ...extra }),
    });

  it("formatActionFlags: id, initiator, and the optional on-behalf-of / origin", () => {
    expect(formatActionFlags(CTX)).toEqual([
      "--action-id",
      ACTION,
      "--initiator",
      "mural:inst-1",
      "--action-origin",
      "task:w/g",
    ]);
    expect(
      formatActionFlags({
        ...CTX,
        onBehalfOf: "user:op",
        origin: { kind: "thread", sessionKey: "pi:abc", entryId: "E1x" },
      }),
    ).toEqual([
      "--action-id",
      ACTION,
      "--initiator",
      "mural:inst-1",
      "--on-behalf-of",
      "user:op",
      "--action-origin",
      "thread:pi:abc@E1x",
    ]);
  });

  it("taskNote and promote's spawn carry the action flags; untagged argv is unchanged", async () => {
    const { exec, a } = fake(out({ stdout: JSON.stringify({ ok: true, data: {} }) }));
    await a.taskNote("w", "g", "x", { actionContext: CTX });
    expect(exec.mock.calls[0]?.[1]).toEqual([
      "task",
      "note",
      "g",
      "-w",
      "w",
      "--author",
      "mural",
      "--json",
      ...formatActionFlags(CTX),
      "-",
    ]);
    await a.taskNote("w", "g", "x");
    expect(exec.mock.calls[1]?.[1]).toEqual([
      "task",
      "note",
      "g",
      "-w",
      "w",
      "--author",
      "mural",
      "--json",
      "-",
    ]);
    await a.promote({
      workstream: "w",
      goal: "g",
      id: "n",
      title: "T",
      spawn: { agent: "wk", placement: { kind: "local" }, actionContext: CTX },
    });
    expect(exec.mock.calls[3]?.[1]).toEqual([
      "agent",
      "spawn",
      "wk",
      "-w",
      "w",
      "--task",
      "n",
      "--json",
      ...formatActionFlags(CTX),
    ]);
  });

  it("a bad action context is refused before mu runs", async () => {
    const { exec, a } = fake(out());
    const r = await a.taskNote("w", "g", "x", { actionContext: { ...CTX, actionId: "--json" } });
    expect(r).toMatchObject({ ok: false, code: "usage" });
    expect(exec).not.toHaveBeenCalled();
  });

  it("recordDecision: stdin JSON, author mural; exits 2/3/4/5 map to usage/not_found/conflict/substrate", async () => {
    const { exec, a } = fake(
      out({ stdout: JSON.stringify({ ok: true, data: { record: { id: "x" }, replayed: false } }) }),
    );
    const input = decisionInput();
    const r = await a.recordDecision("w", "g", input as never, "/db/mu.db");
    expect(r).toMatchObject({
      ok: true,
      code: "ok",
      data: { record: { id: "x" }, replayed: false },
    });
    expect(exec.mock.calls[0]?.[1]).toEqual([
      "decision",
      "record",
      "g",
      "-w",
      "w",
      "--input",
      "-",
      "--author",
      "mural",
      "--json",
    ]);
    expect(JSON.parse(exec.mock.calls[0]?.[2].input ?? "")).toEqual(input);
    for (const [exit, error, code] of [
      [2, "TypedRecordInputError", "usage"],
      [3, "TaskNotFoundError", "not_found"],
      [4, "DecisionHeadsConflictError", "conflict"],
      [5, "TypedRecordsUnavailableError", "substrate"],
    ] as const) {
      const f = fake(failure(exit, error));
      expect(await f.a.recordDecision("w", "g", input as never, "/db/mu.db")).toMatchObject({
        ok: false,
        code,
        message: `${error}!`,
        data: { error },
      });
    }
  });

  it("importLegacyDecision: --import-legacy with the planner's snapshot token on stdin", async () => {
    const { exec, a } = fake(out({ stdout: JSON.stringify({ ok: true, data: { records: [] } }) }));
    const plan = {
      setId: "s1",
      revisions: [decisionInput()],
      expectedNoteSnapshot: "a".repeat(64),
    };
    expect((await a.importLegacyDecision("w", "g", plan as never, "/db/mu.db")).ok).toBe(true);
    expect(exec.mock.calls[0]?.[1]).toEqual([
      "decision",
      "record",
      "g",
      "-w",
      "w",
      "--import-legacy",
      "--input",
      "-",
      "--author",
      "mural",
      "--json",
    ]);
    expect(JSON.parse(exec.mock.calls[0]?.[2].input ?? "")).toEqual(plan);
    const f = fake(failure(4, "DecisionImportConflictError"));
    expect(await f.a.importLegacyDecision("w", "g", plan as never, "/db/mu.db")).toMatchObject({
      ok: false,
      code: "conflict",
    });
  });

  const SHA = "a".repeat(40);
  const landing = {
    workstream: "w",
    unit: "u",
    repo: "/repo",
    target: "main",
    targetSha: SHA,
    completion: "001795999446338.000000.m1",
    sourceSha: "b".repeat(40),
    landedSha: SHA,
    mode: "attested" as const,
    dbPath: "/db/mu.db",
  };

  it("recordLanding: argv with the pinned target OID and completion; exits map cleanly", async () => {
    const { exec, a } = fake(out({ stdout: JSON.stringify({ ok: true, data: { record: {} } }) }));
    expect((await a.recordLanding({ ...landing, baseSha: "c".repeat(40) })).ok).toBe(true);
    expect(exec.mock.calls[0]?.[1]).toEqual([
      "landing",
      "record",
      "u",
      "-w",
      "w",
      "--repo",
      "/repo",
      "--target",
      "main",
      "--target-sha",
      SHA,
      "--completion",
      landing.completion,
      "--source-sha",
      "b".repeat(40),
      "--landed-sha",
      SHA,
      "--mode",
      "attested",
      "--base-sha",
      "c".repeat(40),
      "--author",
      "mural",
      "--json",
    ]);
    for (const [exit, error, code] of [
      [2, "TypedRecordInputError", "usage"],
      [3, "TaskNotFoundError", "not_found"],
      [4, "LandingCompletionStaleError", "conflict"],
      [4, "LandingVerificationError", "conflict"],
      [5, "LandingGitError", "substrate"],
    ] as const) {
      const f = fake(failure(exit, error));
      expect(await f.a.recordLanding(landing)).toMatchObject({ ok: false, code, data: { error } });
    }
  });

  it("recordLanding refuses flag-like or malformed values before mu runs", async () => {
    const { exec, a } = fake(out());
    for (const bad of [
      { repo: "relative/repo" },
      { target: "-x" },
      { targetSha: "--json" },
      { completion: "-1" },
      { mode: "merged" },
      { sourceSha: "zz" },
    ])
      expect((await a.recordLanding({ ...landing, ...bad } as never)).code).toBe("usage");
    expect(exec).not.toHaveBeenCalled();
  });
});

describe("S4a real CLI: tagged writes keep mural's author and the declared context apart", () => {
  it("a tagged note: done receipt, exact replay, conflict on another request under the id", async () => {
    const s = fresh();
    const r = await s.actions.taskNote("w", "g", "LAUNCH [v1] ...", { actionContext: CTX });
    expect(r).toMatchObject({ ok: true, data: { replayed: false } });
    const receipt = (r.data as { actionReceipt: { result: { noteOp: string } } }).actionReceipt;
    expect(receipt).toMatchObject({ state: "done", context: CTX });
    const again = await s.actions.taskNote("w", "g", "LAUNCH [v1] ...", { actionContext: CTX });
    expect(again).toMatchObject({ ok: true, data: { replayed: true, actionReceipt: receipt } });
    const other = await s.actions.taskNote("w", "g", "something else", { actionContext: CTX });
    expect(other).toMatchObject({
      ok: false,
      code: "conflict",
      data: { error: "ActionConflictError", actionReceipt: receipt, replayed: false },
    });
    // The note is mural's (author/actor); the action context is separate, declared attribution.
    const op = listLogs(s.db, { workstream: "w" }).find((x) => x.intent === "task.note");
    expect(op).toMatchObject({ hlc: receipt.result.noteOp, actionContext: CTX });
    expect((await s.mu.readActionReceipt(ACTION)).data).toEqual(receipt);
  });

  it("recordDecision through the real CLI: recorded, replayed, then a stale CAS is a conflict", async () => {
    const s = fresh();
    const input = decisionInput();
    const r = await s.actions.recordDecision("w", "g", input as never, s.path);
    expect(r).toMatchObject({ ok: true, data: { replayed: false, record: { author: "mural" } } });
    expect((await s.actions.recordDecision("w", "g", input as never, s.path)).data).toMatchObject({
      replayed: true,
    });
    const stale = await s.actions.recordDecision(
      "w",
      "g",
      {
        ...input,
        rationale: "changed my mind",
      } as never,
      s.path,
    );
    expect(stale).toMatchObject({
      ok: false,
      code: "conflict",
      data: { error: "DecisionHeadsConflictError" },
    });
    expect(await s.actions.recordDecision("w", "nope", input as never, s.path)).toMatchObject({
      ok: false,
      code: "not_found",
    });
  });

  it("recordLanding through the real CLI: a stale completion is a conflict", async () => {
    const s = fresh();
    addTask(s.db, { localId: "u", workstream: "w", title: "unit" });
    closeTask(s.db, "u", { workstream: "w", evidence: "done" });
    const repo = mkTmp("mural-s4a-repo-");
    git(repo, "init", "-q", "-b", "main");
    writeFileSync(join(repo, "f"), "x");
    git(repo, "add", "f");
    git(repo, "commit", "-q", "-m", "base");
    const tip = git(repo, "rev-parse", "HEAD");
    const r = await s.actions.recordLanding({
      workstream: "w",
      unit: "u",
      repo,
      target: "main",
      targetSha: tip,
      completion: `${"0".repeat(15)}.000000.${localMachineId(s.db)}`,
      sourceSha: tip,
      landedSha: tip,
      mode: "attested",
      dbPath: s.path,
    });
    expect(r).toMatchObject({
      ok: false,
      code: "conflict",
      data: { error: "LandingCompletionStaleError" },
    });
  });
});

describe("S4a identity: mural's declared action context", () => {
  const env = { HOME: "/nonexistent", XDG_STATE_HOME: "" } as NodeJS.ProcessEnv;
  it("initiator is mural:<installation id>; an operator alias is user:<alias>; origin is exact", () => {
    const dir = mkTmp("mural-s4a-id-");
    const e = { ...env, XDG_STATE_HOME: dir };
    const ctx = muralActionContext({
      env: e,
      actionId: ACTION.toUpperCase(),
      operator: "marcus",
      origin: {
        kind: "thread",
        sessionKey: "pi:0F8E3B9A-1C2D-4E5F-8A9B-0C1D2E3F4A5B",
        entryId: "AbC",
      },
    });
    expect(ctx.initiator).toMatch(/^mural:[0-9a-f-]{36}$/);
    expect(ctx).toMatchObject({
      actionId: ACTION,
      onBehalfOf: "user:marcus",
      origin: { kind: "thread", sessionKey: `pi:${ACTION}`, entryId: "AbC" },
    });
    // Same installation: same initiator; a fresh action id each call.
    const again = muralActionContext({ env: e });
    expect(again.initiator).toBe(ctx.initiator);
    expect(again.actionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(again.actionId).not.toBe(ACTION);
    expect(again).toMatchObject({ onBehalfOf: null, origin: null });
    expect(muralActionContext({ env: e, origin: { kind: "task", task: "w/g" } }).origin).toEqual({
      kind: "task",
      task: "w/g",
    });
  });

  it("a bare session is not a turn (null origin); paths, emails and junk are refused", () => {
    const e = { ...env, XDG_STATE_HOME: mkTmp("mural-s4a-id-") };
    expect(
      muralActionContext({
        env: e,
        origin: { kind: "thread", sessionKey: `pi:${ACTION}`, entryId: null },
      }).origin,
    ).toBeNull();
    for (const operator of ["a@b.com", "/home/me", "x\ny", ""])
      expect(() => muralActionContext({ env: e, operator })).toThrow();
    expect(() => muralActionContext({ env: e, actionId: "not-a-uuid" })).toThrow();
    expect(() =>
      muralActionContext({ env: e, origin: { kind: "task", task: "bad key" } }),
    ).toThrow();
    expect(() =>
      muralActionContext({
        env: e,
        origin: { kind: "thread", sessionKey: "claude:x", entryId: "e" },
      }),
    ).toThrow();
  });
});
