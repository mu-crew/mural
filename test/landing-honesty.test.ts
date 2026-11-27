// Regression tests for the fsj1a landing review (server findings 2, 3, 4, 7; client finding 1):
// nothing is drawn solid "landed" or lets C through unless it is a verified git fact for the
// current source tip on the selected target.
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/http.js";
import {
  checkoutRoot,
  closeGuard,
  defaultGit,
  goalLanding,
  type Landed,
  ladder,
  resolveTip,
  type WorktreeFact,
} from "../src/server/landing.js";
import { createProjector, type Projector } from "../src/server/projector.js";
import type { GoalData, WorkNode } from "../src/shared/types.js";
import { fakes } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

let repo: string;
let base: string; // main's root commit
let ff: string; // a real commit on main past base
let off: string; // a commit on a side branch, never on main
let wtBase: string; // worktree checked out exactly at base (no commits of its own)
let wtOff: string; // worktree at `off`, created from base
const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
const commit = (file: string) => {
  writeFileSync(join(repo, file), file);
  sh("add", file);
  sh("commit", "-q", "-m", file);
  return sh("rev-parse", "HEAD");
};

beforeAll(() => {
  repo = realpathSync(mkTmp("mural-lhonest-"));
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@t");
  sh("config", "user.name", "t");
  sh("config", "commit.gpgsign", "false");
  base = commit("base");
  sh("checkout", "-q", "-b", "side");
  off = commit("off");
  sh("checkout", "-q", "main");
  ff = commit("ff");
  const wts = realpathSync(mkTmp("mural-lhonest-wt-"));
  wtBase = join(wts, "at-base");
  wtOff = join(wts, "at-off");
  sh("worktree", "add", "-q", "--detach", wtBase, base);
  sh("worktree", "add", "-q", "--detach", wtOff, off);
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

const goal = (nodes: WorkNode[], extra: Partial<GoalData> = {}): GoalData =>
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
    ...extra,
  }) as unknown as GoalData;

/** Deps that also satisfy the pre-fix shape (agentCwd), so the old code runs and fails. */
const deps = (notes: string[] = [], wt: WorktreeFact | null = null) => ({
  goal: async () => ({ ok: false as const }),
  task: async () => ({
    ok: true as const,
    data: { notes: notes.map((text, i) => ({ seq: i + 1, author: "x", kind: "close", text })) },
  }),
  agentCwd: async () => wt?.path ?? null,
  agentWorktree: async () => wt,
});
const T = () => ({ repo, target: "main" });

describe("finding 2: merge verification is landed | detached | unknown; C blocks the latter two", () => {
  it("a detached CLOSED/done merge with no repo/target selected is refused (landing unknown)", async () => {
    const g = await goalLanding(
      defaultGit,
      deps([`CLOSE: tip: ${off}`]),
      goal([node("merge_x", "CLOSED", "done")]),
    );
    expect(g.guard.ok).toBe(false);
  });

  it("an IN_PROGRESS merge whose report names an on-target tip is refused", async () => {
    const g = await goalLanding(
      defaultGit,
      deps([`tip: ${ff}`]),
      goal([node("merge_x", "IN_PROGRESS", "")]),
      T(),
    );
    expect(g.guard.ok).toBe(false);
  });

  it("an unreadable merge tip is refused; a git error (missing repo) is refused", async () => {
    const unread = await goalLanding(
      defaultGit,
      deps(["CLOSE: tip: deadbeefdeadbeef"]),
      goal([node("merge_x", "CLOSED", "done")]),
      T(),
    );
    expect(unread.guard.ok).toBe(false);
    const gone = await goalLanding(
      defaultGit,
      deps([`CLOSE: tip: ${ff}`]),
      goal([node("merge_x", "CLOSED", "done")]),
      { repo: join(repo, "nope"), target: "main" },
    );
    expect(gone.guard.ok).toBe(false);
  });

  it("a verified landed merge lets C through", async () => {
    const wtFf = join(realpathSync(mkTmp("mural-lhonest-ff-")), "at-ff");
    sh("worktree", "add", "-q", "--detach", wtFf, ff);
    const g = await goalLanding(
      defaultGit,
      deps([], { path: wtFf, root: repo, base }),
      goal([node("merge_x", "CLOSED", "done", "merger-1")]),
      T(),
    );
    expect(g.merges).toEqual([{ key: "w/merge_x", state: "landed" }]);
    expect(g.guard).toEqual({ ok: true });
  });

  it("an unreadable overview (waves unknown) refuses Close", async () => {
    expect(closeGuard(goal([], { wavesUnreadable: true })).ok).toBe(false);
    const f = fakes({ ov: null });
    const p = createProjector({
      mu: f.mu,
      murmur: f.murmur,
      session: f.session,
      actions: f.actions,
      env: {},
      resolveSessionFile: () => undefined,
    });
    const r = await p.goal("w", "a");
    expect(r.ok && r.data.wavesUnreadable).toBe(true);
  });

  it("the close route refuses when the goal cannot be read", async () => {
    const calls: string[] = [];
    const projector = {
      goal: async () => ({ ok: false, status: 503, message: "mu unavailable" }),
      closeTask: async () => {
        calls.push("close");
        return { ok: true, code: "ok" };
      },
    } as unknown as Projector;
    const app = createApp({ projector });
    const r = await app.request("/api/actions/close", {
      method: "POST",
      headers: { host: "127.0.0.1", "content-type": "application/json" },
      body: JSON.stringify({ workstream: "w", task: "g", evidence: "x" }),
    });
    expect(((await r.json()) as { code: string }).code).toBe("refused");
    expect(calls).toEqual([]);
  });
});

describe("finding 4 / client 1.2: tip resolution and closed-done-only claims", () => {
  it("uses the explicitly marked tip, never the last hex token", async () => {
    const notes = [{ kind: "close", text: `CLOSE: tip: ${off}; compared against baseline ${ff}` }];
    const tip = await resolveTip(defaultGit, { repo, workstream: "w", agent: "nobody", notes });
    expect(tip?.sha).toBe(off);
    const unmarked = [{ kind: "close", text: `CLOSE: built on ${ff}` }];
    expect(
      await resolveTip(defaultGit, { repo, workstream: "w", agent: "nobody", notes: unmarked }),
    ).toBeNull();
    const g = await goalLanding(
      defaultGit,
      deps([notes[0]?.text as string]),
      goal([node("merge_x", "CLOSED", "done")]),
      T(),
    );
    expect(g.units[0]).toMatchObject({ solid: false });
    expect(g.detached).toEqual(["w/merge_x"]);
    expect(g.guard.ok).toBe(false);
  });

  it("matches only the exact preserved branch mu/<ws>/<agent>-<sha12>, not a longer agent name", async () => {
    sh("branch", `mu/w/worker-mural-rex-${ff.slice(0, 12)}`, ff);
    expect(
      await resolveTip(defaultGit, { repo, workstream: "w", agent: "worker-mural", notes: [] }),
    ).toBeNull();
    sh("branch", `mu/w/worker-mural-${off.slice(0, 12)}`, off);
    expect(
      await resolveTip(defaultGit, { repo, workstream: "w", agent: "worker-mural", notes: [] }),
    ).toEqual({ sha: off, source: "branch" });
  });

  it("a CLOSED/rejected (or superseded) unit makes no landing claim", async () => {
    for (const sub of ["rejected", "superseded", "wontfix"]) {
      const g = await goalLanding(
        defaultGit,
        deps([`REJECTED: tip: ${ff}`]),
        goal([node("work", "CLOSED", sub)]),
        T(),
      );
      expect(g.units.filter((u) => u.solid)).toEqual([]);
    }
  });

  it("tip == base is not landed ('no code'); a worktree with commits is not 'no code'", async () => {
    const atBase = await goalLanding(
      defaultGit,
      deps([], { path: wtBase, root: repo, base }),
      goal([node("merge_x", "CLOSED", "done", "worker-9")]),
      T(),
    );
    expect(atBase.units[0]).toMatchObject({ solid: false, tipSource: "worktree" });
    expect(atBase.units[0]?.label).toContain("no code");
    expect(atBase.guard.ok).toBe(false);
    const withCommits = await goalLanding(
      defaultGit,
      deps([], { path: wtOff, root: repo, base }),
      goal([node("work", "CLOSED", "done", "worker-9")]),
      T(),
    );
    expect(withCommits.units[0]).toMatchObject({ solid: false, tip: off });
    expect(withCommits.units[0]?.label).not.toContain("no code");
  });

  it("a worktree HEAD without mu's recorded base is never solid", async () => {
    const e = await ladder(defaultGit, {
      target: { repo, ref: "main" },
      tip: { sha: base, source: "worktree" },
    });
    expect(e).toMatchObject({ rung: "unverified", solid: false });
  });
});

describe("finding 3 / client 1.3: an attestation counts only for this tip on this target", () => {
  const att = (o: Partial<Landed>): Landed => ({
    unit: "w/merge_x",
    sourceSha: off,
    repo,
    ref: "main",
    landed: ff,
    verified: "attested",
    ...o,
  });
  it("is ignored for another source tip or another target ref", async () => {
    const tip = { sha: off, source: "note" as const };
    const target = { repo, ref: "main" };
    expect((await ladder(defaultGit, { target, tip, attested: [att({})] })).rung).toBe("attested");
    expect(
      (await ladder(defaultGit, { target, tip, attested: [att({ sourceSha: "deadbee" })] })).rung,
    ).not.toBe("attested");
    expect(
      (await ladder(defaultGit, { target, tip, attested: [att({ ref: "side", landed: off })] }))
        .rung,
    ).not.toBe("attested");
  });

  it("the attest route refuses a source_sha that is not the unit's current tip", async () => {
    const calls: string[] = [];
    const projector = {
      task: async () => ({
        ok: true,
        data: { owner: null, notes: [{ seq: 1, author: "x", kind: "close", text: `tip: ${off}` }] },
      }),
      agentCwd: async () => null,
      agentWorktree: async () => null,
      landed: async (...a: unknown[]) => {
        calls.push(JSON.stringify(a));
        return { ok: true, code: "ok" };
      },
    } as unknown as Projector;
    const app = createApp({ projector });
    const post = async (b: unknown) =>
      (await (
        await app.request("/api/actions/attest-landed", {
          method: "POST",
          headers: { host: "127.0.0.1", "content-type": "application/json" },
          body: JSON.stringify(b),
        })
      ).json()) as { ok: boolean; code: string };
    const b = { workstream: "w", task: "merge_x", repo, target: "main", landed_sha: ff };
    expect(await post({ ...b, source_sha: "deadbee" })).toMatchObject({ code: "refused" });
    expect(calls).toEqual([]);
    expect(await post({ ...b, source_sha: off.slice(0, 9) })).toMatchObject({ ok: true });
    expect(calls[0]).toContain(off); // bound to the full resolved tip
  });
});

describe("finding 7: inherited git env never selects the repository", () => {
  it("GIT_DIR / GIT_WORK_TREE are stripped; the checkout is resolved first", async () => {
    const saved = { dir: process.env.GIT_DIR, wt: process.env.GIT_WORK_TREE };
    const empty = realpathSync(mkTmp("mural-lhonest-empty-"));
    mkdirSync(join(empty, "sub"));
    process.env.GIT_DIR = join(repo, ".git");
    process.env.GIT_WORK_TREE = repo;
    try {
      const r = await defaultGit(empty, ["merge-base", "--is-ancestor", base, "main"]);
      expect(r.code).not.toBe(0);
      expect(await checkoutRoot(defaultGit, empty)).toBeNull();
      const g = await goalLanding(
        defaultGit,
        deps([`CLOSE: tip: ${ff}`]),
        goal([node("merge_x", "CLOSED", "done")]),
        { repo: empty, target: "main" },
      );
      expect(g.units.filter((u) => u.solid)).toEqual([]);
      expect(g.guard.ok).toBe(false);
    } finally {
      if (saved.dir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = saved.dir;
      if (saved.wt === undefined) delete process.env.GIT_WORK_TREE;
      else process.env.GIT_WORK_TREE = saved.wt;
    }
  });
});
