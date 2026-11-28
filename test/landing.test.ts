import { execFileSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCliActions, type ExecOptions } from "../src/server/actions.js";
import {
  closeGuard,
  defaultGit,
  formatLanded,
  goalLanding,
  type Landed,
  ladder,
  parseLanded,
  resolveTip,
  verifyAttest,
} from "../src/server/landing.js";
import type { GoalData, WorkNode } from "../src/shared/types.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

let repo: string;
const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
const commit = (file: string, body: string, msg: string) => {
  writeFileSync(join(repo, file), body);
  sh("add", file);
  sh("commit", "-q", "-m", msg);
  return sh("rev-parse", "HEAD");
};

let ff: string; // merged by fast-forward: real ancestor
let sq: string; // work tip never on main, landed by a different commit
let sqLanded: string;
let picked: string; // tip whose patch was cherry-picked
let lone: string; // tip on no target
let base: string;

beforeAll(() => {
  repo = realpathSync(mkTmp("mural-landing-"));
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@t");
  sh("config", "user.name", "t");
  sh("config", "commit.gpgsign", "false");
  base = commit("base.txt", "base\n", "base");
  sh("checkout", "-q", "-b", "mu/w/worker-1-x");
  ff = commit("ff.txt", "ff\n", "ff");
  sh("branch", `mu/w/worker-1-${ff.slice(0, 12)}`, ff);
  sh("checkout", "-q", "main");
  sh("merge", "-q", "--ff-only", "mu/w/worker-1-x");
  sh("checkout", "-q", "-b", "sq", base);
  sq = commit("sq.txt", "sq\n", "sq work");
  sh("checkout", "-q", "main");
  sqLanded = commit("sq-squashed.txt", "different\n", "squash of sq");
  sh("checkout", "-q", "-b", "pk", base);
  picked = commit("pk.txt", "pk\n", "pk work");
  sh("checkout", "-q", "main");
  sh("cherry-pick", picked);
  sh("checkout", "-q", "-b", "lone", base);
  lone = commit("lone.txt", "lone\n", "lone");
  sh("checkout", "-q", "main");
});
afterAll(cleanupTmp);

const target = () => ({ repo, ref: "main" });

describe("landing ladder", () => {
  it("1: tip that is an ancestor of the target is landed (solid) only with a known base", async () => {
    const e = await ladder(defaultGit, {
      target: target(),
      tip: { sha: ff, source: "worktree", base },
    });
    expect(e).toMatchObject({ rung: "landed", solid: true, label: "landed (main)" });
    const noBase = await ladder(defaultGit, {
      target: target(),
      tip: { sha: ff, source: "close" },
    });
    expect(noBase).toMatchObject({ solid: false, label: "on target · base unknown" });
  });

  it("2: attested sha that verifies is landed (attested), solid", async () => {
    const att: Landed = {
      unit: "w/a",
      sourceSha: sq,
      repo,
      ref: "main",
      landed: sqLanded,
      verified: "attested",
    };
    const e = await ladder(defaultGit, {
      target: target(),
      tip: { sha: sq, source: "close" },
      attested: [att],
    });
    expect(e).toMatchObject({ rung: "attested", solid: true, landedSha: sqLanded });
  });

  it("2: attest of a sha that is NOT an ancestor is refused", async () => {
    const r = await verifyAttest(defaultGit, { repo, ref: "main", landed: lone });
    expect(r.ok).toBe(false);
    expect(await verifyAttest(defaultGit, { repo, ref: "main", landed: sqLanded })).toEqual({
      ok: true,
    });
    // and a stored claim that no longer verifies does not draw solid
    const e = await ladder(defaultGit, {
      target: target(),
      tip: { sha: lone, source: "close" },
      attested: [
        { unit: "w/a", sourceSha: lone, repo, ref: "main", landed: lone, verified: "attested" },
      ],
    });
    expect(e).toMatchObject({ rung: "unverified", solid: false });
  });

  it("3: cherry-only equivalence is patch-matched, dashed", async () => {
    const e = await ladder(defaultGit, { target: target(), tip: { sha: picked, source: "close" } });
    expect(e).toMatchObject({ rung: "patch-matched", solid: false });
  });

  it("4: nothing proves landing -> closed (mu) · landing unverified, dashed", async () => {
    const a = await ladder(defaultGit, { target: target(), tip: { sha: lone, source: "close" } });
    expect(a).toMatchObject({
      rung: "unverified",
      solid: false,
      label: "closed (mu) · landing unverified",
    });
    const b = await ladder(defaultGit, {});
    expect(b.rung).toBe("unverified");
  });
});

describe("tip resolution", () => {
  it("live worktree -> the head mu recorded at agent close -> none (never a guess)", async () => {
    const landing = { repoRoot: repo, targetRef: null, baseSha: base, headSha: lone };
    const close = { agent: "worker-1", landing: { ...landing, preservedRef: null } };
    const wt = await resolveTip(defaultGit, { worktree: { path: repo, root: repo, base }, close });
    expect(wt).toEqual({ sha: sh("rev-parse", "HEAD"), source: "worktree", base });
    expect(await resolveTip(defaultGit, { close })).toEqual({ sha: lone, source: "close", base });
    const noHead = { agent: "w", landing: { ...close.landing, headSha: null } };
    expect(await resolveTip(defaultGit, { close: noHead })).toBeNull();
    expect(await resolveTip(defaultGit, { close: { agent: "w", landing: null } })).toBeNull();
    expect(await resolveTip(defaultGit, {})).toBeNull();
  });
});

describe("LANDED [v1] note", () => {
  const fixture: Landed = {
    unit: "mural-x/fsj_landing",
    sourceSha: "0123456789abcdef0123456789abcdef01234567",
    repo: "/Users/me/repo",
    ref: "main",
    landed: "abcdef0123456789abcdef0123456789abcdef01",
    verified: "attested",
  };
  const text =
    "LANDED [v1] unit=mural-x/fsj_landing@0123456789abcdef0123456789abcdef01234567 target=/Users/me/repo:main landed=abcdef0123456789abcdef0123456789abcdef01 verified=attested";

  it("matches spec §4 byte-for-byte and round-trips", () => {
    expect(formatLanded(fixture)).toBe(text);
    expect(parseLanded({ author: "mural", text })).toEqual(fixture);
    expect(parseLanded({ author: "someone", text })).toBeNull();
  });

  it("is written via mu task note --author mural with the text on stdin", async () => {
    const calls: { args: string[]; input?: string | undefined }[] = [];
    const a = createCliActions({
      exec: async (_f, args, o: ExecOptions) => {
        calls.push({ args, input: o.input });
        return { code: 0, stdout: "{}", stderr: "" };
      },
    });
    await a.landed("mural-x", "fsj_landing", fixture);
    expect(calls[0]?.args).toEqual([
      "task",
      "note",
      "fsj_landing",
      "-w",
      "mural-x",
      "--author",
      "mural",
      "--json",
      "-",
    ]);
    expect(calls[0]?.input).toBe(text);
  });

  it("close is --if-ready with the evidence / reason on stdin (`-`), never argv", async () => {
    const calls: { args: string[]; input: string | undefined }[] = [];
    const a = createCliActions({
      exec: async (_f, args, o) => {
        calls.push({ args, input: o.input });
        return { code: 0, stdout: "{}", stderr: "" };
      },
    });
    await a.close({ workstream: "w", task: "g", evidence: "-x exit 0\nline 2" });
    await a.close({ workstream: "w", task: "g", as: "wontfix", why: "-nope" });
    expect((await a.close({ workstream: "w", task: "g" })).ok).toBe(false);
    expect(calls[0]).toEqual({
      args: ["task", "close", "g", "-w", "w", "--if-ready", "--evidence", "-", "--json"],
      input: "-x exit 0\nline 2",
    });
    expect(calls[1]).toEqual({
      args: [
        "task",
        "close",
        "g",
        "-w",
        "w",
        "--if-ready",
        "--as",
        "wontfix",
        "--why",
        "-",
        "--json",
      ],
      input: "-nope",
    });
    expect(calls).toHaveLength(2);
  });
});

// ---- close guard -----------------------------------------------------------

const node = (id: string, status: string, substate: string, owner: string | null = null) =>
  ({
    key: `w/${id}`,
    id,
    title: id,
    kind: "task",
    status,
    substate,
    owner,
    ownerWorkstream: owner ? "w" : null,
    model: null,
    unblocksCount: 0,
    sessionBindings: [],
    branchCount: 0,
  }) as WorkNode;

const goal = (nodes: WorkNode[], pending = 0): GoalData =>
  ({
    goalKey: "w/goal",
    workstream: "w",
    id: "goal",
    title: "goal",
    status: "OPEN",
    nodes: [node("goal", "OPEN", "ready"), ...nodes],
    edges: nodes.map((n) => ({ from: n.key, to: "w/goal", kind: "blocks" })),
    blocksDownstream: {},
    waves: pending
      ? [{ id: "x", workstream: "w", wave: "wave-1", calls: [], tally: { pending } }]
      : [],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
  }) as unknown as GoalData;

describe("close guard", () => {
  it("leaves a CLOSED/rejected required blocker (the crew-hill2 merger case) to mu --if-ready", () => {
    // mu 6 refuses it on close (upstream #10); see test/slice2-close.test.ts.
    const g = closeGuard(goal([node("merge-all", "CLOSED", "rejected")]));
    expect(g).toEqual({ ok: true });
  });
  it("refuses a running wave", () => {
    const g = closeGuard(goal([node("a", "CLOSED", "done")], 2));
    expect(g.ok).toBe(false);
    expect(g.ok === false && g.reasons[0]).toContain("wave-1 is still running");
  });
  it("allows a clean goal", () => {
    expect(closeGuard(goal([node("a", "CLOSED", "done")]))).toEqual({ ok: true });
  });

  it("refuses a closed merge task whose tip is not on the target; allows when it is", async () => {
    const mk = (agent: string | null) => goal([node("merge-all", "CLOSED", "done", agent)]);
    const deps = (headSha: string, baseSha: string | null = base) => ({
      task: async () => ({ ok: true as const, data: { notes: [] } }),
      agentWorktree: async () => null,
      closeRecord: async () => ({
        agent: "m",
        landing: { repoRoot: repo, targetRef: null, baseSha, headSha, preservedRef: null },
      }),
    });
    const off = await goalLanding(defaultGit, deps(lone), mk(null), { repo, target: "main" });
    expect(off.detached).toEqual(["w/merge-all"]);
    expect(off.guard.ok).toBe(false);
    // On target but base unknown (mu recorded no base): not landed, so still refused.
    const noBase = await goalLanding(defaultGit, deps(ff, null), mk(null), {
      repo,
      target: "main",
    });
    expect(noBase.detached).toEqual([]);
    expect(noBase.guard.ok).toBe(false);
    const wt = join(realpathSync(mkTmp("mural-landing-wt-")), "at-ff");
    sh("worktree", "add", "-q", "--detach", wt, ff);
    const on = await goalLanding(
      defaultGit,
      { ...deps(ff), agentWorktree: async () => ({ path: wt, root: repo, base }) },
      mk("m"),
      { repo, target: "main" },
    );
    expect(on.detached).toEqual([]);
    expect(on.guard).toEqual({ ok: true });
    expect(on.units[0]).toMatchObject({ rung: "landed" });
  });
});
