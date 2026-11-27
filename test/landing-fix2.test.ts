// Second fix round for the fsj1a landing review: server #2 (raw sha as target), server #4
// (tip with unknown base drawn solid), the "Close requires Git" regression, and client 2.1
// (merge_* deadlock after `mu agent close`).
import { execFileSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/http.js";
import { defaultGit, goalLanding, resolveTip } from "../src/server/landing.js";
import type { Projector } from "../src/server/projector.js";
import { formatLanded } from "../src/shared/conventions.js";
import type { GoalData, WorkNode } from "../src/shared/types.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

let repo: string;
let base: string; // main's root commit
let ff: string; // on main past base
let off: string; // side branch only, never on main
const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
const commit = (file: string) => {
  writeFileSync(join(repo, file), file);
  sh("add", file);
  sh("commit", "-q", "-m", file);
  return sh("rev-parse", "HEAD");
};

beforeAll(() => {
  repo = realpathSync(mkTmp("mural-lfix2-"));
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@t");
  sh("config", "user.name", "t");
  sh("config", "commit.gpgsign", "false");
  base = commit("base");
  sh("checkout", "-q", "-b", "side");
  off = commit("off");
  sh("checkout", "-q", "main");
  ff = commit("ff");
  sh("tag", "v1", ff);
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
const deps = (notes: Note[]) => ({
  task: async () => ({
    ok: true as const,
    data: { notes: notes.map((n, i) => ({ seq: i + 1, ...n })) },
  }),
  agentWorktree: async () => null,
});

/** A projector double for the http routes; records every write. */
function app(g: GoalData, notes: Note[], owner: string | null) {
  const calls: string[] = [];
  const projector = {
    goal: async () => ({ ok: true, data: g }),
    task: async () => ({
      ok: true,
      data: { owner, notes: notes.map((n, i) => ({ seq: i + 1, at: "", ...n })) },
    }),
    agentWorktree: async () => null,
    landed: async (...a: unknown[]) => {
      calls.push(`landed:${JSON.stringify(a)}`);
      return { ok: true, code: "ok" };
    },
    closeTask: async () => {
      calls.push("close");
      return { ok: true, code: "ok" };
    },
  } as unknown as Projector;
  const a = createApp({ projector });
  const post = async (path: string, body: unknown) =>
    (await (
      await a.request(path, {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).json()) as { ok: boolean; code: string; message?: string };
  return { calls, post };
}

describe("server #2: the target must be a named branch, never a raw commit", () => {
  it("a detached commit's raw sha as target is landing unknown and refuses C", async () => {
    const g = goal([node("merge_x", "CLOSED", "done")]);
    const notes = [{ author: "m", kind: "close", text: `CLOSE: tip: ${off}` }];
    for (const target of [off, off.slice(0, 9), "v1", `${ff}`]) {
      const gl = await goalLanding(defaultGit, deps(notes), g, { repo, target });
      expect(gl.target).toBeNull();
      expect(gl.guard.ok).toBe(false);
    }
    const named = await goalLanding(defaultGit, deps(notes), g, {
      repo,
      target: "refs/heads/main",
    });
    expect(named.target?.ref).toBe("refs/heads/main");
  });

  it("the close route refuses target=<detached sha> and never reaches mu", async () => {
    const { calls, post } = app(
      goal([node("merge_x", "CLOSED", "done")]),
      [{ author: "m", kind: "close", text: `CLOSE: tip: ${off}` }],
      null,
    );
    const r = await post("/api/actions/close", {
      workstream: "w",
      task: "goal",
      evidence: "x",
      repo,
      target: off,
    });
    expect(r.code).toBe("refused");
    expect(calls).toEqual([]);
  });

  it("the attest route refuses a raw sha as target", async () => {
    const { calls, post } = app(
      goal([]),
      [{ author: "m", kind: "close", text: `CLOSE: tip: ${off}` }],
      null,
    );
    const r = await post("/api/actions/attest-landed", {
      workstream: "w",
      task: "merge_x",
      repo,
      target: off,
      landed_sha: off,
      source_sha: off,
    });
    expect(r.code).toBe("refused");
    expect(calls).toEqual([]);
  });
});

describe("server #4: a tip on target with an unknown base is never solid", () => {
  it("CLOSE: tip: <base> alone is 'on target · base unknown' (dashed) and refuses C", async () => {
    for (const sha of [base, ff]) {
      const gl = await goalLanding(
        defaultGit,
        deps([{ author: "m", kind: "close", text: `CLOSE: tip: ${sha.slice(0, 7)}` }]),
        goal([node("merge_x", "CLOSED", "done")]),
        { repo, target: "main" },
      );
      expect(gl.units[0]).toMatchObject({ solid: false, onTarget: true });
      expect(gl.units[0]?.label).toContain("on target · base unknown");
      expect(gl.merges[0]?.state).toBe("unknown");
      expect(gl.guard.ok).toBe(false);
    }
  });

  it("the merge guard accepts it only via a verified attestation", async () => {
    const landed = formatLanded({
      unit: "w/merge_x",
      sourceSha: ff,
      repo,
      ref: "main",
      landed: ff,
      verified: "attested",
    });
    const gl = await goalLanding(
      defaultGit,
      deps([
        { author: "m", kind: "close", text: `CLOSE: tip: ${ff}` },
        { author: "mural", kind: "note", text: landed },
      ]),
      goal([node("merge_x", "CLOSED", "done")]),
      { repo, target: "main" },
    );
    expect(gl.units[0]).toMatchObject({ rung: "attested", solid: true });
    expect(gl.guard).toEqual({ ok: true });
  });
});

describe("regression: Close does not require Git for ordinary goals", () => {
  it("a goal with a done docs blocker and no merge closes with guard.ok, no target", async () => {
    const g = goal([node("docs", "CLOSED", "done")]);
    const gl = await goalLanding(defaultGit, deps([]), g);
    expect(gl.target).toBeNull();
    expect(gl.guard).toEqual({ ok: true });
    const empty = await goalLanding(defaultGit, deps([]), goal([]));
    expect(empty.guard).toEqual({ ok: true });
    const { calls, post } = app(g, [], null);
    const r = await post("/api/actions/close", { workstream: "w", task: "goal", evidence: "x" });
    expect(r.ok).toBe(true);
    expect(calls).toEqual(["close"]);
  });

  it("a merge task still demands a target", async () => {
    const gl = await goalLanding(
      defaultGit,
      deps([{ author: "m", kind: "close", text: `CLOSE: tip: ${ff}` }]),
      goal([node("docs", "CLOSED", "done"), node("merge_x", "CLOSED", "done")]),
    );
    expect(gl.guard.ok).toBe(false);
  });
});

describe("client 2.1: merge_feat before / after `mu agent close`", () => {
  const target = () => ({ repo, target: "main" });
  const attest = () =>
    formatLanded({
      unit: "w/merge_feat",
      sourceSha: off,
      repo,
      ref: "main",
      landed: ff,
      verified: "attested",
    });

  it("resolves the tip from mu's standard `CLOSE: <sha> …` note form", async () => {
    const notes = [{ kind: "close", text: `CLOSE: ${off.slice(0, 7)} — gate passed` }];
    expect(await resolveTip(defaultGit, { repo, workstream: "w", notes })).toEqual({
      sha: off,
      source: "note",
    });
    const prose = [{ kind: "close", text: `CLOSE: built on ${ff}` }];
    expect(await resolveTip(defaultGit, { repo, workstream: "w", notes: prose })).toBeNull();
  });

  it("finds the preserved branch of the task's past owner (note author)", async () => {
    sh("branch", `mu/w/merger_9-${off.slice(0, 12)}`, off);
    const notes = [{ author: "merger_9", kind: "close", text: "CLOSE: gate passed" }];
    const tip = await resolveTip(defaultGit, {
      repo,
      workstream: "w",
      agent: null,
      pastAgents: ["merger_9"],
      notes,
    });
    expect(tip).toEqual({ sha: off, source: "branch" });
    const gl = await goalLanding(
      defaultGit,
      deps(notes),
      goal([node("merge_feat", "CLOSED", "done", null)]),
      target(),
    );
    expect(gl.units[0]?.tip).toBe(off);
  });

  it("the exact sequence: attested before close stays attested after close", async () => {
    sh("branch", `mu/w/merger_1-${off.slice(0, 12)}`, off);
    const notes = [
      { author: "merger_1", kind: "close", text: `CLOSE: ${off} — gate passed` },
      { author: "mural", kind: "note", text: attest() },
    ];
    for (const owner of ["merger_1", null]) {
      const gl = await goalLanding(
        defaultGit,
        deps(notes),
        goal([node("merge_feat", "CLOSED", "done", owner)]),
        target(),
      );
      expect(gl.units[0]).toMatchObject({ rung: "attested", solid: true });
      expect(gl.guard).toEqual({ ok: true });
    }
    const { calls, post } = app(goal([]), notes, null);
    const r = await post("/api/actions/attest-landed", {
      workstream: "w",
      task: "merge_feat",
      ...target(),
      source_sha: off,
      landed_sha: ff,
    });
    expect(r).toMatchObject({ ok: true });
    expect(calls[0]).toContain(off);
  });

  it("an attestation bound to its own recorded source_sha counts when no tip resolves", async () => {
    const notes = [
      { author: "mtrojer", kind: "close", text: "CLOSE: done" },
      { author: "mural", kind: "note", text: attest() },
    ];
    const gl = await goalLanding(
      defaultGit,
      deps(notes),
      goal([node("merge_feat", "CLOSED", "done", null)]),
      target(),
    );
    expect(gl.units[0]).toMatchObject({ rung: "attested", solid: true });
    expect(gl.guard).toEqual({ ok: true });
    // …but not one whose source_sha is not a commit in the repo, or that is not on target.
    const bogus = formatLanded({
      unit: "w/merge_feat",
      sourceSha: "deadbeefdeadbeef",
      repo,
      ref: "main",
      landed: ff,
      verified: "attested",
    });
    const bad = await goalLanding(
      defaultGit,
      deps([notes[0] as Note, { author: "mural", kind: "note", text: bogus }]),
      goal([node("merge_feat", "CLOSED", "done", null)]),
      target(),
    );
    expect(bad.units[0]?.solid).toBe(false);
    expect(bad.guard.ok).toBe(false);
  });

  it("the attest route accepts a user-named source commit when no tip resolves", async () => {
    const notes = [{ author: "mtrojer", kind: "close", text: "CLOSE: done" }];
    const { calls, post } = app(goal([]), notes, null);
    const b = { workstream: "w", task: "merge_feat", ...target(), landed_sha: ff };
    expect(await post("/api/actions/attest-landed", { ...b, source_sha: "deadbee" })).toMatchObject(
      { code: "refused" },
    );
    expect(calls).toEqual([]);
    const r = await post("/api/actions/attest-landed", { ...b, source_sha: off.slice(0, 9) });
    expect(r).toMatchObject({ ok: true });
    expect(calls[0]).toContain(off); // recorded as the full commit the user named
  });
});

describe("attestation refs compare by the branch they name, not the typed spelling", () => {
  const notes = (ref: string) => [
    { author: "merger_1", kind: "close", text: `CLOSE: ${off} — gate passed` },
    {
      author: "mural",
      kind: "note",
      text: formatLanded({
        unit: "w/merge_feat",
        sourceSha: off,
        repo,
        ref,
        landed: ff,
        verified: "attested",
      }),
    },
  ];
  const land = (n: Note[], target: string) =>
    goalLanding(defaultGit, deps(n), goal([node("merge_feat", "CLOSED", "done", null)]), {
      repo,
      target,
    });

  it("ref=main counts on target refs/heads/main, and the reverse", async () => {
    const pairs: [string, string][] = [
      ["main", "refs/heads/main"],
      ["refs/heads/main", "main"],
    ];
    for (const [ref, target] of pairs) {
      const gl = await land(notes(ref), target);
      expect(gl.units[0]).toMatchObject({ rung: "attested", solid: true });
      expect(gl.guard).toEqual({ ok: true });
    }
  });

  it("an attestation for another branch still never counts", async () => {
    const gl = await land(notes("side"), "main");
    expect(gl.units[0]).toMatchObject({ solid: false });
    expect(gl.guard.ok).toBe(false);
  });
});
