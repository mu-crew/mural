// fix3_landing: post-close landing from mu's agent.close record (mu 6, U2) instead of
// guessing from past owners' branches or note shas; attest-landed refusals.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addTask,
  claimTask,
  closeTask,
  deleteAgent,
  emitEvent,
  ensureWorkstream,
  insertAgent,
  openDb,
} from "@mu-crew/mu";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import { type CloseRecord, defaultGit, goalLanding } from "../src/server/landing.js";
import type { Projector } from "../src/server/projector.js";
import { formatLanded } from "../src/shared/conventions.js";
import type { GoalData, WorkNode } from "../src/shared/types.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

let repo: string;
let base: string; // main's root commit
let ff: string; // the unit's commit, on main past base
let off: string; // a side commit, never on main
const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
const commit = (file: string) => {
  writeFileSync(join(repo, file), file);
  sh("add", file);
  sh("commit", "-q", "-m", file);
  return sh("rev-parse", "HEAD");
};

beforeAll(() => {
  repo = realpathSync(mkTmp("mural-lfix3-"));
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@t");
  sh("config", "user.name", "t");
  sh("config", "commit.gpgsign", "false");
  base = commit("base");
  sh("checkout", "-q", "-b", "side");
  off = commit("off");
  sh("checkout", "-q", "main");
  ff = commit("ff");
});
afterAll(cleanupTmp);

const node = (id: string, status: string, substate: string, owner: string | null = null) =>
  ({
    key: `w/${id}`,
    id,
    title: id,
    kind: "task",
    status,
    substate,
    owner,
    model: null,
    unblocksCount: 0,
    sessionBindings: [],
    branchCount: 0,
  }) as WorkNode;

const goal = (nodes: WorkNode[]): GoalData =>
  ({
    goalKey: "w/goal",
    workstream: "w",
    id: "goal",
    title: "goal",
    status: "OPEN",
    nodes: [node("goal", "OPEN", "ready"), ...nodes],
    edges: nodes.map((n) => ({ from: n.key, to: "w/goal", kind: "blocks" })),
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
  }) as unknown as GoalData;

type Note = { author: string; kind: string; text: string };
const landing = (o: Partial<NonNullable<CloseRecord["landing"]>> = {}) => ({
  repoRoot: repo,
  targetRef: "refs/heads/main",
  baseSha: base,
  headSha: ff,
  preservedRef: null,
  ...o,
});
const deps = (notes: Note[], close: CloseRecord | null) => ({
  task: async () => ({
    ok: true as const,
    data: { notes: notes.map((n, i) => ({ seq: i + 1, current: true, ...n })) },
  }),
  agentWorktree: async () => null,
  closeRecord: async () => close,
});
const T = () => ({ repo, target: "main" });
const merge = () => goal([node("merge_x", "CLOSED", "done", null)]);

describe("post-close landing from mu's agent.close record", () => {
  it("a merge_* closed by mu 6 (agent.close with landing) is solid landed after close", async () => {
    const gl = await goalLanding(
      defaultGit,
      deps([], { agent: "merger_1", landing: landing() }),
      merge(),
      T(),
    );
    expect(gl.units[0]).toMatchObject({ rung: "landed", solid: true, tip: ff, tipSource: "close" });
    expect(gl.merges).toEqual([{ key: "w/merge_x", state: "landed" }]);
    expect(gl.guard).toEqual({ ok: true });
  });

  it("a recorded head that is not on the target is detached; head = base is no code", async () => {
    const det = await goalLanding(
      defaultGit,
      deps([], { agent: "m", landing: landing({ headSha: off }) }),
      merge(),
      T(),
    );
    expect(det.detached).toEqual(["w/merge_x"]);
    const empty = await goalLanding(
      defaultGit,
      deps([], { agent: "m", landing: landing({ headSha: base }) }),
      merge(),
      T(),
    );
    expect(empty.units[0]?.label).toContain("no code");
    expect(empty.guard.ok).toBe(false);
  });

  it("a close made before mu recorded landing is dashed 'closed before …' and needs L", async () => {
    // Old prose close + a preserved branch + a marked close note: none of it is guessed from.
    sh("branch", `mu/w/merger_1-${ff.slice(0, 12)}`, ff);
    const notes = [{ author: "merger_1", kind: "close", text: `CLOSE: ${ff} tip: ${ff}` }];
    const gl = await goalLanding(defaultGit, deps(notes, null), merge(), T());
    expect(gl.units[0]).toMatchObject({ rung: "unverified", solid: false });
    expect(gl.units[0]?.label).toBe("landing unverified (closed before mu recorded landing)");
    expect(gl.units[0]?.tip).toBeUndefined();
    expect(gl.guard.ok).toBe(false);
    const attested = formatLanded({
      unit: "w/merge_x",
      sourceSha: off,
      repo,
      ref: "main",
      landed: ff,
      verified: "attested",
    });
    const withL = await goalLanding(
      defaultGit,
      deps([...notes, { author: "mural", kind: "note", text: attested }], null),
      merge(),
      T(),
    );
    expect(withL.units[0]).toMatchObject({ rung: "attested", solid: true });
    expect(withL.units[0]?.label).toContain("attested");
    expect(withL.guard).toEqual({ ok: true });
  });
});

describe("attest-landed refusals", () => {
  function app(task: { status: string; substate: string }, close: CloseRecord | null) {
    const calls: string[] = [];
    const projector = {
      task: async () => ({ ok: true, data: { owner: null, ...task, notes: [] } }),
      agentWorktree: async () => null,
      closeRecord: async () => close,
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
          body: JSON.stringify({ workstream: "w", task: "merge_x", ...T(), ...b }),
        })
      ).json()) as { ok: boolean; code: string; message?: string };
    return { calls, post };
  }
  const done = { status: "CLOSED", substate: "done" };

  it("refuses a task that is not CLOSED/done", async () => {
    for (const t of [
      { status: "IN_PROGRESS", substate: "active" },
      { status: "CLOSED", substate: "rejected" },
    ]) {
      const { calls, post } = app(t, null);
      const r = await post({ source_sha: off, landed_sha: ff });
      expect(r.code).toBe("refused");
      expect(r.message).toContain("not closed done");
      expect(calls).toEqual([]);
    }
  });

  it("with no resolved tip, refuses source_sha == landed_sha", async () => {
    const { calls, post } = app(done, null);
    const r = await post({ source_sha: ff.slice(0, 9), landed_sha: ff });
    expect(r.code).toBe("refused");
    expect(calls).toEqual([]);
    expect(await post({ source_sha: off, landed_sha: ff })).toMatchObject({ ok: true });
    expect(calls[0]).toContain(off);
  });

  it("refuses a source_sha that is the base or an ancestor of it when the base is known", async () => {
    // mu recorded the base but no head (the tree was already gone at close).
    const { calls, post } = app(done, { agent: "m", landing: landing({ headSha: null }) });
    const r = await post({ source_sha: base, landed_sha: ff });
    expect(r.code).toBe("refused");
    expect(r.message).toContain("base");
    expect(calls).toEqual([]);
    expect(await post({ source_sha: off, landed_sha: ff })).toMatchObject({ ok: true });
  });
});

describe("mu adapter: readCloseRecord", () => {
  it("finds the agent.close of the task's last owner after its claim; prose closes are no record", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mural-mu-close-"));
    const path = join(dir, "mu.db");
    const db = openDb({ path });
    try {
      ensureWorkstream(db, "w");
      addTask(db, { localId: "merge_x", workstream: "w", title: "merge" });
      addTask(db, { localId: "old_x", workstream: "w", title: "old" });
      insertAgent(db, { name: "merger_1", workstream: "w", paneId: "%1" });
      emitEvent(db, "w", "agent.spawn", "agent spawn merger_1 (cli=pi, pane=%1)", "op"); // mu agent spawn's op
      insertAgent(db, { name: "old_1", workstream: "w", paneId: "%2" });
      emitEvent(db, "w", "agent.spawn", "agent spawn old_1 (cli=pi, pane=%2)", "op"); // mu agent spawn's op
      await claimTask(db, "merge_x", { workstream: "w", agentName: "merger_1" });
      await claimTask(db, "old_x", { workstream: "w", agentName: "old_1" });
      for (const t of ["merge_x", "old_x"]) closeTask(db, t, { workstream: "w", evidence: "e" });
      deleteAgent(db, "merger_1", "w");
      deleteAgent(db, "old_1", "w");
      const payload = (name: string, l: unknown) => JSON.stringify({ text: "x", name, landing: l });
      // Another agent's close, and a prose (pre-mu-6) close, are never this task's record.
      emitEvent(db, "w", "agent.close", payload("someone", { head_sha: off }), "system");
      emitEvent(db, "w", "agent.close", "agent close old_1 (pane=%2)", "system");
      emitEvent(
        db,
        "w",
        "agent.close",
        payload("merger_1", {
          repo_root: repo,
          target_ref: "refs/heads/main",
          base_sha: base,
          head_sha: ff,
          preserved_ref: null,
        }),
        "system",
      );
      const a = createMuAdapter({ dbPath: path });
      const r = await a.readCloseRecord?.("w", "merge_x");
      const old = await a.readCloseRecord?.("w", "old_x");
      a.close();
      expect(r?.data).toEqual({
        agent: "merger_1",
        landing: {
          repoRoot: repo,
          targetRef: "refs/heads/main",
          baseSha: base,
          headSha: ff,
          preservedRef: null,
        },
      });
      expect(old?.data).toBeNull();
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
