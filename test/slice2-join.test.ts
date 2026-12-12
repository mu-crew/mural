// Slice 2 (2), known issue 2.2 (round-6 client review): JOIN finds a candidate's dirty checkout
// by path even when mu no longer has its agent row (ghost-reap) or the task lost its owner
// (`mu task release`). Fork arm: the session's cwd -> mu's worktree registry (getWorktreeAt).
// Subtask: the agents that claimed the task (task.claim ops). Real disposable mu DB, real adapter.
import { execFileSync } from "node:child_process";
import { realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addBlockEdge,
  addNote,
  addTask,
  claimTask,
  type Db,
  deleteAgent,
  ensureWorkstream,
  insertAgent,
  openDb,
  registerWorktree,
  releaseTask,
  withOpContext,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import type { SessionTreeReader } from "../src/server/adapters/session/index.js";
import { createApp } from "../src/server/http.js";
import { createProjector } from "../src/server/projector.js";
import { formatJoin, formatLaunch } from "../src/shared/conventions.js";
import { fakes } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const SRC = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
const ARM = "11a216a7-30ad-71c7-a551-ffc2af6e74de";
const closers: (() => void)[] = [];
afterEach(() => {
  for (const c of closers.splice(0).reverse()) c();
});
afterAll(cleanupTmp);

const git = (dir: string, ...a: string[]) =>
  execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
function repoWithWorktree(): { repo: string; wt: string; base: string } {
  const repo = realpathSync(mkTmp("mural-s2j-repo-"));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@t");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "commit.gpgsign", "false");
  writeFileSync(join(repo, "base"), "base");
  git(repo, "add", "base");
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  const wt = realpathSync(mkTmp("mural-s2j-wt-"));
  rmSync(wt, { recursive: true, force: true });
  git(repo, "worktree", "add", "-q", "--detach", wt, base);
  return { repo, wt, base };
}

/** `mu agent spawn <name> -w w --worktree`: the agent row and its registry row. */
function spawn(
  db: Db,
  name: string,
  at: { repo: string; wt: string; base: string },
  registeredAs = at.wt,
) {
  insertAgent(db, { name, workstream: "w", paneId: `%${name}`, cwd: registeredAs, base: at.base });
  registerWorktree(db, {
    path: registeredAs,
    agent: name,
    workstream: "w",
    root: at.repo,
    base: at.base,
    createdAt: new Date().toISOString(),
  });
}

function stack() {
  const path = `${mkTmp("mural-s2j-mu-")}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  addTask(db, { localId: "root", workstream: "w", title: "Goal" });
  addTask(db, { localId: "sub1", workstream: "w", title: "subtask" });
  addBlockEdge(db, "w", "root", "sub1");
  const mu = createMuAdapter({ dbPath: path });
  const f = fakes();
  const armFile = join(mkTmp("mural-s2j-sess-"), `x_${ARM}.jsonl`);
  writeFileSync(armFile, "{}\n");
  const cwds = new Map<string, string>();
  const session: SessionTreeReader = {
    readSession: (src) => ({
      ...f.session.readSession(src),
      ...(cwds.has(src.sessionKey) ? { cwd: cwds.get(src.sessionKey) } : {}),
    }),
  };
  const projector = createProjector({
    mu,
    murmur: f.murmur,
    session,
    actions: f.actions,
    env: {},
    delegateSessionsDir: mkTmp("mural-s2j-ds-"),
    resolveSessionFile: (id) => (id === ARM ? armFile : undefined),
  });
  closers.push(() => {
    projector.close();
    db.close();
  });
  const app = createApp({ projector });
  const join_ = async (ref: string) => {
    const text = formatJoin({
      set: "s1",
      entries: [{ verdict: "drop", ref, reason: "not needed" }],
      evidence: [],
      rationale: "r",
    });
    return (await (
      await app.request("/api/actions/join", {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify({ workstream: "w", task: "root", text }),
      })
    ).json()) as { ok: boolean; code: string; message?: string };
  };
  const launch = (kind: "fork" | "subtasks", source: string, slot: string) =>
    addNote(
      db,
      "root",
      formatLaunch({ set: "s1", kind, source, checkout: { kind: "none" }, slots: [slot] }),
      { workstream: "w", author: "mural" },
    );
  /** The Goal knows a session through mu's provenance: an op it made on the Goal's tasks. */
  const actedAs = (sessionKey: string) =>
    withOpContext(db, { actorSession: sessionKey }, () =>
      addNote(db, "sub1", "progress", { workstream: "w" }),
    );
  const taskNotes = () => f.calls.filter((c) => c.startsWith("taskNote"));
  return { db, cwds, join: join_, launch, actedAs, taskNotes };
}

describe("slice2 2: a subtask worker's dirty checkout, found through the task's claim", () => {
  const setup = () => {
    const s = stack();
    const at = repoWithWorktree();
    spawn(s.db, "worker-1", at);
    s.launch("subtasks", "task:w/root", "task:w/sub1");
    return { s, at };
  };

  it("control: the live owner's clean worktree passes and JOIN is written", async () => {
    const { s } = setup();
    await claimTask(s.db, "sub1", { workstream: "w", agentName: "worker-1" });
    expect(await s.join("task:w/sub1")).toMatchObject({ ok: true });
    expect(s.taskNotes()).toHaveLength(1);
  });

  it("mu task release while the worker is live: the dirty worktree refuses JOIN", async () => {
    const { s, at } = setup();
    await claimTask(s.db, "sub1", { workstream: "w", agentName: "worker-1" });
    writeFileSync(join(at.wt, "wip.txt"), "wip");
    releaseTask(s.db, "sub1", { workstream: "w" });
    const r = await s.join("task:w/sub1");
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${at.wt}`);
    expect(s.taskNotes()).toEqual([]);
  });

  it("the worker's pane died and mu ghost-reaped it: the orphan dirty worktree refuses JOIN", async () => {
    const { s, at } = setup();
    await claimTask(s.db, "sub1", { workstream: "w", agentName: "worker-1" });
    writeFileSync(join(at.wt, "wip.txt"), "wip");
    deleteAgent(s.db, "worker-1", "w"); // reconcile: row gone, worktree row kept
    const r = await s.join("task:w/sub1");
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${at.wt}`);
    expect(s.taskNotes()).toEqual([]);
  });
});

describe("slice2 2: claimants are exact enough", () => {
  it("a namesake spawned after the claimant was reaped is not the claimant", async () => {
    const s = stack();
    const mine = repoWithWorktree();
    spawn(s.db, "worker-1", mine);
    s.launch("subtasks", "task:w/root", "task:w/sub1");
    await claimTask(s.db, "sub1", { workstream: "w", agentName: "worker-1" });
    deleteAgent(s.db, "worker-1", "w");
    await new Promise((r) => setTimeout(r, 5));
    const later = repoWithWorktree();
    spawn(s.db, "worker-1", later); // reused name, another task's checkout
    writeFileSync(join(later.wt, "theirs.txt"), "wip");
    expect(await s.join("task:w/sub1")).toMatchObject({ ok: true });
  });
});

describe("slice2 2: a fork arm's dirty checkout, found by its session's cwd", () => {
  it("the arm exited and mu ghost-reaped it: the dirty worktree at its cwd refuses JOIN", async () => {
    const s = stack();
    const at = repoWithWorktree();
    spawn(s.db, "arm-1", at);
    deleteAgent(s.db, "arm-1", "w");
    writeFileSync(join(at.wt, "wip.txt"), "wip");
    s.cwds.set(`pi:${ARM}`, at.wt);
    s.actedAs(`pi:${SRC}`);
    s.actedAs(`pi:${ARM}`);
    s.launch("fork", `thread:pi:${SRC}`, `thread:pi:${ARM}`);
    const r = await s.join(`thread:pi:${ARM}`);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${at.wt}`);
    expect(s.taskNotes()).toEqual([]);
  });

  it("control: a clean worktree at its cwd passes", async () => {
    const s = stack();
    const at = repoWithWorktree();
    spawn(s.db, "arm-1", at);
    deleteAgent(s.db, "arm-1", "w");
    s.cwds.set(`pi:${ARM}`, at.wt);
    s.actedAs(`pi:${SRC}`);
    s.actedAs(`pi:${ARM}`);
    s.launch("fork", `thread:pi:${SRC}`, `thread:pi:${ARM}`);
    expect(await s.join(`thread:pi:${ARM}`)).toMatchObject({ ok: true });
  });

  // S5: mu registers the path through a symlinked MU_STATE_DIR while pi records the physical
  // cwd (or the other way round): the lookup compares realpaths on both sides.
  for (const side of ["registry", "transcript"] as const)
    it(`the ${side} names the checkout through a symlink: the dirty worktree still refuses JOIN`, async () => {
      const s = stack();
      const at = repoWithWorktree();
      const alias = join(realpathSync(mkTmp("mural-s2j-alias-")), "wt");
      symlinkSync(at.wt, alias);
      spawn(s.db, "arm-1", at, side === "registry" ? alias : at.wt);
      deleteAgent(s.db, "arm-1", "w");
      writeFileSync(join(at.wt, "wip.txt"), "wip");
      s.cwds.set(`pi:${ARM}`, side === "registry" ? at.wt : alias);
      s.actedAs(`pi:${SRC}`);
      s.actedAs(`pi:${ARM}`);
      s.launch("fork", `thread:pi:${SRC}`, `thread:pi:${ARM}`);
      const r = await s.join(`thread:pi:${ARM}`);
      expect(r).toMatchObject({ ok: false, code: "refused" });
      expect(r.message).toContain("dirty worktree:");
      expect(s.taskNotes()).toEqual([]);
    });
});
