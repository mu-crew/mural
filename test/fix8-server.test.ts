// fix8: round-6 repros (delegate_fsj1a-r6-server 1-3), each over a real, disposable mu DB read
// through the real createMuAdapter and driven through the HTTP doors. Each case failed first.
import { execFileSync } from "node:child_process";
import { realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addBlockEdge,
  addNote,
  addTask,
  claimTask,
  closeTask,
  type Db,
  deleteAgent,
  ensureWorkstream,
  finishDelegate,
  insertAgent,
  markDelegate,
  openDb,
  registerDelegateCall,
  registerWorktree,
  releaseTask,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createMuAdapter, type MuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import { defaultGit, goalLanding } from "../src/server/landing.js";
import { createProjector } from "../src/server/projector.js";
import { formatJoin, formatLanded, formatLaunch } from "../src/shared/conventions.js";
import { fakes } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const CALLER = "pi:01a216a7-30ad-71c7-a551-ffc2af6e74de";
const closers: (() => void)[] = [];
afterEach(() => {
  for (const c of closers.splice(0).reverse()) c();
});
afterAll(cleanupTmp);

const git = (dir: string, ...a: string[]) =>
  execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
function repoAt(): string {
  const r = realpathSync(mkTmp("mural-fix8-repo-"));
  git(r, "init", "-q", "-b", "main");
  git(r, "config", "user.email", "t@t");
  git(r, "config", "user.name", "t");
  git(r, "config", "commit.gpgsign", "false");
  return r;
}
function commit(dir: string, file: string): string {
  writeFileSync(join(dir, file), file);
  git(dir, "add", file);
  git(dir, "commit", "-q", "-m", file);
  return git(dir, "rev-parse", "HEAD");
}
function worktree(repo: string, sha: string): string {
  const p = realpathSync(mkTmp("mural-fix8-wt-"));
  rmSync(p, { recursive: true, force: true });
  git(repo, "worktree", "add", "-q", "--detach", p, sha);
  return p;
}

/** A real mu DB (w: root <- merge_unit; x; scratch), the real adapter, a projector, the app. */
function stack() {
  const path = `${mkTmp("mural-fix8-mu-")}/mu.db`;
  const db = openDb({ path });
  for (const ws of ["w", "x", "scratch"]) ensureWorkstream(db, ws);
  addTask(db, { localId: "root", workstream: "w", title: "Goal" });
  addTask(db, { localId: "merge_unit", workstream: "w", title: "merge" });
  addBlockEdge(db, "w", "root", "merge_unit");
  // The fake CLI is a legacy (v14) pair: read the DB as one too, so these cases keep testing
  // the LANDED [v1] rung (typed receipts: test/s4d-landing.test.ts).
  const real = createMuAdapter({ dbPath: path });
  const mu: MuAdapter = {
    ...real,
    readRecordCapabilities: async () => ({
      health: { status: "ok" },
      data: { dbPath: path, schema: 14, capture: 9, typedRecords: false },
    }),
  };
  const f = fakes();
  const projector = createProjector({
    mu,
    murmur: f.murmur,
    session: f.session,
    actions: f.actions,
    env: {},
    delegateSessionsDir: mkTmp("mural-fix8-ds-"),
  });
  closers.push(() => {
    projector.close();
    db.close();
  });
  const app = createApp({ projector });
  const post = async (url: string, body: unknown) =>
    (await (
      await app.request(url, {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).json()) as { ok: boolean; code: string; message?: string };
  const unit = async (repo: string) => {
    const g = await projector.goal("w", "root");
    if (!g.ok) throw new Error(g.message);
    const gl = await goalLanding(defaultGit, projector, g.data, { repo, target: "main" });
    return { unit: gl.units.find((u) => u.key === "w/merge_unit"), guard: gl.guard };
  };
  const closeGoal = (repo: string) =>
    post("/api/actions/close", { workstream: "w", task: "root", repo, target: "main" });
  return { db, f, projector, post, unit, closeGoal };
}

/** `mu agent spawn x/<name> --worktree`: the agent row's cwd and base name its checkout. */
function spawnWithWorktree(db: Db, name: string, repo: string, base: string): string {
  const wt = worktree(repo, base);
  insertAgent(db, { name, workstream: "x", paneId: `%${name}`, cwd: wt, base });
  registerWorktree(db, {
    path: wt,
    agent: name,
    workstream: "x",
    root: repo,
    base,
    createdAt: new Date().toISOString(),
  });
  return wt;
}

const writes = (calls: string[]) =>
  calls.filter(
    (c) => c.startsWith("close:") || c.startsWith("landed:") || c.startsWith("taskNote"),
  );

describe("fix8 1: a live owner's checkout is its own incarnation's, never a reaped namesake's", () => {
  it("control: the live owner's own worktree, landed on main, is solid", async () => {
    const s = stack();
    const repo = repoAt();
    const base = commit(repo, "base");
    const wt = spawnWithWorktree(s.db, "merger", repo, base);
    const tip = commit(wt, "unit");
    git(repo, "merge", "-q", "--ff-only", tip);
    await claimTask(s.db, "merge_unit", {
      workstream: "w",
      agentName: "merger",
      agentWorkstream: "x",
    });
    closeTask(s.db, "merge_unit", { workstream: "w", evidence: "merged" });
    const { unit, guard } = await s.unit(repo);
    expect(unit).toMatchObject({ rung: "landed", solid: true, tip });
    expect(guard.ok).toBe(true);
  });

  it("x/merger reaped and respawned without --worktree: the orphan's landed tip is not its", async () => {
    const s = stack();
    const repo = repoAt();
    const base = commit(repo, "base");
    const wt = spawnWithWorktree(s.db, "merger", repo, base);
    const tip = commit(wt, "unit");
    git(repo, "merge", "-q", "--ff-only", tip);
    // The pane dies; `mu agent list` reaps the row; the registry row is left as an orphan.
    deleteAgent(s.db, "merger", "x");
    insertAgent(s.db, { name: "merger", workstream: "x", paneId: "%respawn" });
    await claimTask(s.db, "merge_unit", {
      workstream: "w",
      agentName: "merger",
      agentWorkstream: "x",
    });
    closeTask(s.db, "merge_unit", { workstream: "w", evidence: "merged" });
    const { unit, guard } = await s.unit(repo);
    expect(unit?.solid).toBe(false);
    expect(unit?.tip).toBeUndefined();
    expect(guard.ok).toBe(false);
    const r = await s.closeGoal(repo);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(writes(s.f.calls)).toEqual([]);
  });
});

describe("fix8 2: the JOIN dirty probe does not depend on the repo's git config", () => {
  it("a new untracked file refuses JOIN even with status.showUntrackedFiles=no", async () => {
    const s = stack();
    const { call } = registerDelegateCall(s.db, {
      callId: "c2",
      caller: CALLER,
      workstream: "scratch",
      wave: "w1",
      request: { text: "edit", label: "c2", workspace: true } as never,
      state: "starting",
    });
    const repo = repoAt();
    const sha = commit(repo, "base");
    git(repo, "config", "status.showUntrackedFiles", "no");
    const wt = worktree(repo, sha);
    writeFileSync(join(wt, "new.txt"), "wip");
    expect(git(wt, "status", "--porcelain")).toBe(""); // git's default view hides it
    registerWorktree(s.db, {
      path: wt,
      agent: call.task,
      workstream: "scratch",
      root: repo,
      base: sha,
      createdAt: new Date().toISOString(),
    });
    markDelegate(s.db, "c2", "running");
    finishDelegate(s.db, "c2", { outcome: "done", text: "done. CONFIRMED", author: call.task });
    addNote(
      s.db,
      "root",
      formatLaunch({
        set: "s1",
        kind: "wave",
        source: "task:w/root",
        checkout: { kind: "none" },
        slots: ["delegate:c2"],
      }),
      { workstream: "w", author: "mural" },
    );
    const text = formatJoin({
      set: "s1",
      entries: [{ verdict: "keep", ref: "delegate:c2", reason: "ok" }],
      evidence: [],
      rationale: "r",
    });
    const r = await s.post("/api/actions/join", { workstream: "w", task: "root", text });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${wt}`);
    expect(writes(s.f.calls)).toEqual([]);
  });
});

describe("fix8 3: a LANDED receipt counts only for the merge task's current completion", () => {
  it("attest, reopen, reclaim by an agent without a worktree, close: the old receipt is stale", async () => {
    const s = stack();
    const repo = repoAt();
    const base = commit(repo, "base");
    const wt = spawnWithWorktree(s.db, "m1", repo, base);
    const tip = commit(wt, "unit");
    // Squash-merge onto main: the tip itself is not on main, so landing needs `L`.
    git(repo, "merge", "-q", "--squash", tip);
    git(repo, "commit", "-q", "-m", "squash");
    const squash = git(repo, "rev-parse", "HEAD");
    await claimTask(s.db, "merge_unit", { workstream: "w", agentName: "m1", agentWorkstream: "x" });
    closeTask(s.db, "merge_unit", { workstream: "w", evidence: "merged" });
    const attest = await s.post("/api/actions/attest-landed", {
      workstream: "w",
      task: "merge_unit",
      repo,
      target: "main",
      source_sha: tip,
      landed_sha: squash,
    });
    expect(attest).toMatchObject({ ok: true });
    const receipt = s.f.calls.find((c) => c.startsWith("landed:"));
    expect(receipt).toBeDefined();
    // The fake writer recorded it; land it in mu as the CLI would.
    const landed = formatLanded({
      unit: "w/merge_unit",
      sourceSha: tip,
      repo,
      ref: "main",
      landed: squash,
      verified: "attested",
    });
    addNote(s.db, "merge_unit", landed, { workstream: "w", author: "mural" });
    expect((await s.unit(repo)).unit).toMatchObject({ rung: "attested", solid: true });

    releaseTask(s.db, "merge_unit", { workstream: "w", reopen: true } as never);
    insertAgent(s.db, { name: "m2", workstream: "x", paneId: "%m2" });
    await claimTask(s.db, "merge_unit", { workstream: "w", agentName: "m2", agentWorkstream: "x" });
    closeTask(s.db, "merge_unit", { workstream: "w", evidence: "merged again" });
    s.f.calls.length = 0;
    const { unit, guard } = await s.unit(repo);
    expect(unit?.solid).toBe(false);
    expect(guard.ok).toBe(false);
    const r = await s.closeGoal(repo);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(writes(s.f.calls)).toEqual([]);

    // A receipt for the current completion counts again.
    addNote(s.db, "merge_unit", landed, { workstream: "w", author: "mural" });
    expect((await s.unit(repo)).unit).toMatchObject({ rung: "attested", solid: true });
  });

  /** Attest a squash-merged merge_unit claimed by m1 (worktree) and closed; returns repo + note. */
  async function attested(s: ReturnType<typeof stack>) {
    const repo = repoAt();
    const base = commit(repo, "base");
    const wt = spawnWithWorktree(s.db, "m1", repo, base);
    const tip = commit(wt, "unit");
    git(repo, "merge", "-q", "--squash", tip);
    git(repo, "commit", "-q", "-m", "squash");
    const squash = git(repo, "rev-parse", "HEAD");
    await claimTask(s.db, "merge_unit", { workstream: "w", agentName: "m1", agentWorkstream: "x" });
    closeTask(s.db, "merge_unit", { workstream: "w", evidence: "merged" });
    const landed = formatLanded({
      unit: "w/merge_unit",
      sourceSha: tip,
      repo,
      ref: "main",
      landed: squash,
      verified: "attested",
    });
    addNote(s.db, "merge_unit", landed, { workstream: "w", author: "mural" });
    return repo;
  }

  it("r6-client 2.1 A: counts in a DB where other tasks have notes (note key uses the global note id)", async () => {
    const s = stack();
    addNote(s.db, "root", "BRIEF: the goal", { workstream: "w", author: "mtrojer" });
    addNote(s.db, "root", "another note", { workstream: "w", author: "mtrojer" });
    const repo = await attested(s);
    const { unit, guard } = await s.unit(repo);
    expect(unit).toMatchObject({ rung: "attested", solid: true });
    expect(guard).toEqual({ ok: true });
  });

  it("r6-client 2.1 B: cleaning up the merger after L (owner_id cleared, task stays CLOSED) keeps the receipt", async () => {
    const s = stack();
    const repo = await attested(s);
    deleteAgent(s.db, "m1", "x");
    const { unit, guard } = await s.unit(repo);
    expect(unit).toMatchObject({ rung: "attested", solid: true });
    expect(guard).toEqual({ ok: true });
  });
});
