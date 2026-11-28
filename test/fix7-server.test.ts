// fix7: round-5 repros (delegate_fsj1a-r5-server 1-3, delegate_fsj1a-r5-client 2.1-2.2), each
// over a real, disposable mu DB read through the real createMuAdapter. Each case failed first.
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
  ensureWorkstream,
  finishDelegate,
  insertAgent,
  markDelegate,
  openDb,
  registerDelegateCall,
  registerWorktree,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createMuAdapter, type MuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import { closeGuard, defaultGit, goalLanding } from "../src/server/landing.js";
import { createProjector } from "../src/server/projector.js";
import { formatJoin, formatLaunch, isRef, parseLaunch } from "../src/shared/conventions.js";
import { fakes } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const CALLER = "pi:01a216a7-30ad-71c7-a551-ffc2af6e74de";
const WAVE_REF = `wave:${CALLER}/scratch/w1`;
const closers: (() => void)[] = [];
afterEach(() => {
  for (const c of closers.splice(0).reverse()) c();
});
afterAll(cleanupTmp);

const git = (dir: string, ...a: string[]) =>
  execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
function repoAt(): string {
  const r = realpathSync(mkTmp("mural-fix7-repo-"));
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
/** A linked worktree of `repo` at `sha` (detached). */
function worktree(repo: string, sha: string): string {
  const p = realpathSync(mkTmp("mural-fix7-wt-"));
  rmSync(p, { recursive: true, force: true });
  git(repo, "worktree", "add", "-q", "--detach", p, sha);
  return p;
}

/** A real mu DB (w: root <- a; scratch), the real adapter, and a projector over it. */
function stack(wrap: (mu: MuAdapter) => MuAdapter = (m) => m) {
  const path = `${mkTmp("mural-fix7-mu-")}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  ensureWorkstream(db, "x");
  ensureWorkstream(db, "scratch");
  addTask(db, { localId: "root", workstream: "w", title: "Goal" });
  addTask(db, { localId: "a", workstream: "w", title: "a" });
  addBlockEdge(db, "w", "root", "a");
  const mu = wrap(createMuAdapter({ dbPath: path }));
  const f = fakes();
  const projector = createProjector({
    mu,
    murmur: f.murmur,
    session: f.session,
    actions: f.actions,
    env: {},
    delegateSessionsDir: mkTmp("mural-fix7-ds-"),
  });
  closers.push(() => {
    projector.close();
    db.close();
  });
  const launch = (slots: string[]) =>
    addNote(
      db,
      "root",
      formatLaunch({
        set: "s1",
        kind: "wave",
        source: "task:w/root",
        checkout: { kind: "none" },
        slots,
      }),
      { workstream: "w", author: "mural" },
    );
  const join_ = (refs: string[]) =>
    formatJoin({
      set: "s1",
      entries: refs.map((ref) => ({ verdict: "keep" as const, ref, reason: "ok" })),
      evidence: [],
      rationale: "r",
    });
  /** JOIN through the projector with a real `git status` probe that records every path. */
  const joinNow = async (refs: string[]) => {
    const probed: string[] = [];
    const r = await projector.join("w", "root", join_(refs), async (p) => {
      probed.push(p);
      const out = git(p, "status", "--porcelain");
      return out === "" ? "clean" : "dirty";
    });
    const writes = f.calls.filter((c) => c.startsWith("taskNote"));
    return { r, probed, writes };
  };
  return { db, mu, projector, f, launch, joinNow };
}

/** A workspace delegate of wave w1 that ran and finished, leaving a registered checkout. */
function finishedWorkspaceDelegate(
  db: Db,
  callId: string,
  o: { dirty: boolean; pane: boolean },
): string {
  const { call } = registerDelegateCall(db, {
    callId,
    caller: CALLER,
    workstream: "scratch",
    wave: "w1",
    request: { text: "edit", label: callId, workspace: true } as never,
    state: "starting",
  });
  const repo = repoAt();
  const sha = commit(repo, "base");
  const wt = worktree(repo, sha);
  if (o.dirty) writeFileSync(join(wt, "dirty.txt"), "wip");
  const agent = o.pane ? `delegate-${callId}` : call.task;
  // A pane delegate's checkout is its agent's; a mux-free one's is keyed by its task.
  if (o.pane) insertAgent(db, { name: agent, workstream: "scratch", paneId: "%99", cwd: wt });
  registerWorktree(db, {
    path: wt,
    agent,
    workstream: "scratch",
    root: repo,
    base: sha,
    createdAt: new Date().toISOString(),
  });
  markDelegate(db, callId, "running", o.pane ? { agent } : {});
  finishDelegate(db, callId, { outcome: "done", text: "done. CONFIRMED", author: agent });
  return wt;
}

describe("fix7 1: JOIN checks every finished delegate's registered checkout, by exact identity", () => {
  it("a delegate: slot whose finished pane delegate left a dirty worktree refuses JOIN", async () => {
    const s = stack();
    const wt = finishedWorkspaceDelegate(s.db, "c2", { dirty: true, pane: true });
    s.launch(["delegate:c2"]);
    const { r, probed, writes } = await s.joinNow(["delegate:c2"]);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${wt}`);
    expect(probed).toEqual([wt]);
    expect(writes).toEqual([]);
  });

  it("a wave: slot whose member's dirty worktree is keyed by its task (mux-free) refuses JOIN", async () => {
    const s = stack();
    const wt = finishedWorkspaceDelegate(s.db, "c2", { dirty: true, pane: false });
    s.launch([WAVE_REF]);
    const { r, probed, writes } = await s.joinNow([WAVE_REF]);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain(`dirty worktree: ${wt}`);
    expect(probed).toEqual([wt]);
    expect(writes).toEqual([]);
  });

  it("one checkout named by several slots is probed exactly once; clean JOIN writes", async () => {
    const s = stack();
    const wt = finishedWorkspaceDelegate(s.db, "c2", { dirty: false, pane: true });
    s.launch(["delegate:c2", WAVE_REF]);
    const { r, probed, writes } = await s.joinNow(["delegate:c2", WAVE_REF]);
    expect(r).toMatchObject({ ok: true, code: "ok" });
    expect(probed).toEqual([wt]);
    expect(writes).toHaveLength(1);
  });
});

describe("fix7 2: a live owner is its exact incarnation, never a namesake in the Goal's workstream", () => {
  it("x/merger owns w/merge_unit: w/merger's on-target tip is not the unit's", async () => {
    const repo = repoAt();
    const base = commit(repo, "base");
    const onMain = commit(repo, "on-main");
    git(repo, "checkout", "-q", "-b", "side", base);
    const off = commit(repo, "off");
    git(repo, "checkout", "-q", "main");
    const s = stack();
    addTask(s.db, { localId: "merge_unit", workstream: "w", title: "merge" });
    addBlockEdge(s.db, "w", "root", "merge_unit");
    for (const [ws, sha] of [
      ["x", off],
      ["w", onMain],
    ] as const) {
      // `mu agent spawn --worktree`: the agent row's cwd and base name its checkout.
      const wt = worktree(repo, sha);
      insertAgent(s.db, { name: "merger", workstream: ws, paneId: `%${ws}`, cwd: wt, base });
      registerWorktree(s.db, {
        path: wt,
        agent: "merger",
        workstream: ws,
        root: repo,
        base,
        createdAt: new Date().toISOString(),
      });
    }
    await claimTask(s.db, "merge_unit", {
      workstream: "w",
      agentName: "merger",
      agentWorkstream: "x",
    });
    closeTask(s.db, "merge_unit", { workstream: "w", evidence: "merged" });
    const g = await s.projector.goal("w", "root");
    if (!g.ok) throw new Error(g.message);
    const gl = await goalLanding(defaultGit, s.projector, g.data, { repo, target: "main" });
    expect(gl.units.find((u) => u.key === "w/merge_unit")).toMatchObject({
      solid: false,
      tip: off,
    });
    expect(gl.guard.ok).toBe(false);

    // The attest door resolves the same owner: the namesake's tip is not this unit's.
    const app = createApp({ projector: s.projector });
    const r = (await (
      await app.request("/api/actions/attest-landed", {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify({
          workstream: "w",
          task: "merge_unit",
          repo,
          target: "main",
          source_sha: onMain,
          landed_sha: onMain,
        }),
      })
    ).json()) as { ok: boolean; code: string };
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(s.f.calls.filter((c) => c.startsWith("landed:"))).toEqual([]);
  });
});

describe("fix7 3: an unreadable Goal note list leaves its sets unknown", () => {
  it("a running LAUNCH wave with the Goal's task-detail read failing: C and JOIN refuse", async () => {
    let failNotes = false;
    const s = stack((mu) => ({
      ...mu,
      readTaskDetail: (ws, id) =>
        failNotes && ws === "w" && id === "root"
          ? Promise.resolve({ health: { status: "io_error", message: "boom" }, data: null })
          : mu.readTaskDetail(ws, id),
    }));
    registerDelegateCall(s.db, {
      callId: "c1",
      caller: CALLER,
      workstream: "scratch",
      wave: "w1",
      request: { text: "judge", label: "c1" },
      state: "starting",
    });
    markDelegate(s.db, "c1", "running");
    s.launch([WAVE_REF]);
    const healthy = await s.projector.goal("w", "root");
    if (!healthy.ok) throw new Error(healthy.message);
    expect(closeGuard(healthy.data).ok).toBe(false);

    failNotes = true;
    const g = await s.projector.goal("w", "root");
    if (!g.ok) throw new Error(g.message);
    const guard = closeGuard(g.data);
    expect(guard.ok).toBe(false);
    expect(JSON.stringify(guard)).toContain("notes");
    const { r, writes } = await s.joinNow([WAVE_REF]);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain("notes");
    expect(writes).toEqual([]);
  });
});

describe("fix7 4: ref schemes are lowercase only", () => {
  it("TASK:/DELEGATE:/WAVE:/THREAD: are not refs; uuid hex may be either case", () => {
    for (const r of ["TASK:w/a", "DELEGATE:c1", "WAVE:x", "Task:w/a", `THREAD:pi:${"a".repeat(8)}`])
      expect(isRef(r)).toBe(false);
    expect(isRef("thread:pi:01A216A7-30AD-71C7-A551-FFC2AF6E74DE")).toBe(true);
    expect(isRef("THREAD:PI:01a216a7-30ad-71c7-a551-ffc2af6e74de")).toBe(false);
    expect(isRef("task:W/a")).toBe(false);
  });

  it("a LAUNCH naming an uppercase scheme slot is prose, not a set", () => {
    const text = [
      "LAUNCH [v1] set=s1 kind=wave",
      "source: task:w/root",
      "checkout: none",
      "slot 1: TASK:foreign/not_in_cone",
    ].join("\n");
    expect(parseLaunch({ author: "mural", text }, (r) => r === "task:w/root")).toBeNull();
    const d = text.replace("TASK:foreign/not_in_cone", "DELEGATE:c1");
    expect(parseLaunch({ author: "mural", text: d }, () => true)).toBeNull();
  });
});
