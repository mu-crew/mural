// S4d (sync v3 / slice 4 §5 Landing + R2-2): the landing ladder over typed LandingReceipts.
// Real disposable v15 mu DBs (node_modules/@mu-crew/mu), the real mu CLI on PATH and real Git
// repositories: the checkout that recorded the receipt, a second clone that never received the
// unpushed detached source commit, and an unrelated checkout. Spec:
// docs/design/sync-v3-slice4-spec.md §2 "Landing recording and verification", §5, R2-2.
import { execFileSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addBlockEdge,
  addNote,
  addTask,
  closeTask,
  type Db,
  ensureWorkstream,
  openDb,
  openTask,
  recordLandingReceipt,
} from "@mu-crew/mu";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createCliActions } from "../src/server/actions.js";
import { createMuAdapter, type SdkMuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import {
  type CloseRecord,
  defaultGit,
  goalLanding,
  type LandingDeps,
} from "../src/server/landing.js";
import { createProjector, type Projector } from "../src/server/projector.js";
import { formatLanded } from "../src/shared/conventions.js";
import type { GoalData, WorkNode } from "../src/shared/types.js";
import { fakes } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void)[] = [];
afterEach(() => {
  for (const c of closers.splice(0).reverse()) c();
});

const gitEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};
const g = (dir: string, ...a: string[]) =>
  execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", env: gitEnv }).trim();
const has = (dir: string, sha: string) => {
  try {
    g(dir, "cat-file", "-e", `${sha}^{commit}`);
    return true;
  } catch {
    return false;
  }
};
function init(prefix: string): string {
  const r = realpathSync(mkTmp(prefix));
  g(r, "init", "-q", "-b", "main");
  g(r, "config", "commit.gpgsign", "false");
  return r;
}
function commit(dir: string, file: string, text = file): string {
  writeFileSync(join(dir, file), text);
  g(dir, "add", file);
  g(dir, "commit", "-q", "-m", file);
  return g(dir, "rev-parse", "HEAD");
}

// A: main = base -> landed; the unit's own commit `source` sits on a detached HEAD off base
// (never pushed, reachable from no ref). B: a clone of A, so it has main but not `source`.
// C: an unrelated repository with its own main.
let A: string;
let B: string;
let C: string;
let base: string;
let source: string;
let landed: string;
let other: string;
beforeAll(() => {
  A = init("mural-s4d-a-");
  base = commit(A, "base");
  g(A, "checkout", "-q", "--detach");
  source = commit(A, "feature", "unit work");
  g(A, "checkout", "-q", "main");
  landed = commit(A, "feature", "unit work (squashed)");
  g(A, "checkout", "-q", "-b", "other");
  other = commit(A, "other");
  g(A, "checkout", "-q", "main");
  B = realpathSync(mkTmp("mural-s4d-b-"));
  execFileSync("git", ["clone", "-q", "--no-local", A, B], { env: gitEnv });
  C = init("mural-s4d-c-");
  commit(C, "unrelated");
});

/** A fresh v15 mu DB: goal w/g blocked by merge task w/merge_u (CLOSED/done). */
function fresh() {
  const dir = realpathSync(mkTmp("mural-s4d-mu-"));
  const path = join(dir, "mu.db");
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  addTask(db, { localId: "g", workstream: "w", title: "Goal" });
  addTask(db, { localId: "merge_u", workstream: "w", title: "merge" });
  addBlockEdge(db, "w", "g", "merge_u");
  closeTask(db, "merge_u", { workstream: "w", evidence: "merged" });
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
  return { db, path, env, mu };
}

const completionOf = async (mu: SdkMuAdapter) =>
  (await mu.readLandingCompletion("w/merge_u")).data as string;

/** A typed attested receipt recorded in checkout A (mu verifies it at write time). */
async function receipt(db: Db, mu: SdkMuAdapter, over: { baseSha?: string | null } = {}) {
  return recordLandingReceipt(db, {
    unit: "w/merge_u",
    repo: A,
    target: "main",
    targetSha: g(A, "rev-parse", "refs/heads/main"),
    completion: await completionOf(mu),
    sourceSha: source,
    landedSha: landed,
    baseSha: over.baseSha === undefined ? base : over.baseSha,
    mode: "attested",
    author: "mural",
  }).record;
}

const node = (id: string, status: string, substate: string): WorkNode =>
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
const goal = (): GoalData =>
  ({
    goalKey: "w/g",
    workstream: "w",
    id: "g",
    title: "Goal",
    status: "OPEN",
    nodes: [node("g", "OPEN", "ready"), node("merge_u", "CLOSED", "done")],
    edges: [{ from: "w/merge_u", to: "w/g", kind: "blocks" }],
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
  }) as unknown as GoalData;

/** mu's agent.close record for the unit: HEAD `head` (default the unpushed source). */
const closed = (head: string | null = source): CloseRecord => ({
  agent: "merger",
  landing: {
    repoRoot: A,
    targetRef: "refs/heads/main",
    baseSha: base,
    headSha: head,
    preservedRef: null,
  },
});

/** Landing deps over the real adapter (notes, capabilities, receipts, completion). */
function deps(mu: SdkMuAdapter, close: CloseRecord | null, over: Partial<LandingDeps> = {}) {
  const d: LandingDeps = {
    task: async (ws, id) => {
      const r = await mu.readTaskDetail(ws, id);
      return r.data ? { ok: true, data: { notes: r.data.notes } } : { ok: false };
    },
    agentWorktree: async () => null,
    closeRecord: async () => close,
    landingCapabilities: () => mu.readRecordCapabilities(),
    landingReceipts: (u) => mu.readLandingReceipts(u),
    landingCompletion: (u) => mu.readLandingCompletion(u),
    ...over,
  };
  return d;
}

const unitOf = async (d: LandingDeps, repo: string) => {
  const gl = await goalLanding(defaultGit, d, goal(), { repo, target: "main" });
  return { unit: gl.units.find((u) => u.key === "w/merge_u"), gl };
};

describe("S4d typed receipts on the selected checkout (R2-2)", () => {
  it("the recording checkout with the unit's tip resolved locally: solid, Close allowed", async () => {
    const s = fresh();
    const r = await receipt(s.db, s.mu);
    const { unit, gl } = await unitOf(deps(s.mu, closed()), A);
    expect(unit).toMatchObject({
      rung: "attested",
      solid: true,
      evidence: "receipt",
      receipt: { id: r.id, mode: "attested" },
      landedSha: landed,
      tip: source,
    });
    expect(gl.merges).toEqual([{ key: "w/merge_u", state: "landed" }]);
    expect(gl.guard).toEqual({ ok: true });
  });

  it("a second clone without the unpushed source commit: solid through landed/base checks", async () => {
    expect(has(B, source)).toBe(false);
    expect(has(B, landed)).toBe(true);
    const s = fresh();
    await receipt(s.db, s.mu);
    // mu's close record names the source; this clone cannot resolve it (tip not local).
    const { unit, gl } = await unitOf(deps(s.mu, closed()), B);
    expect(unit).toMatchObject({ solid: true, evidence: "receipt", landedSha: landed });
    expect(gl.guard).toEqual({ ok: true });
    // No close record at all (a peer machine): the receipt speaks for its own source OID.
    const peer = await unitOf(deps(s.mu, null), B);
    expect(peer.unit).toMatchObject({ solid: true, evidence: "receipt" });
    expect(peer.gl.guard).toEqual({ ok: true });
  });

  it("a receipt without a base still verifies in the second clone (source absent)", async () => {
    const s = fresh();
    await receipt(s.db, s.mu, { baseSha: null });
    const { unit } = await unitOf(deps(s.mu, null), B);
    expect(unit).toMatchObject({ solid: true, evidence: "receipt" });
  });

  it("a wrong checkout (landed commit absent) is never solid and Close refuses", async () => {
    const s = fresh();
    await receipt(s.db, s.mu);
    const { unit, gl } = await unitOf(deps(s.mu, closed()), C);
    expect(unit?.solid).toBe(false);
    expect(gl.merges[0]?.state).not.toBe("landed");
    expect(gl.guard.ok).toBe(false);
  });

  it("a receipt for another source than the unit's resolved tip does not count", async () => {
    const s = fresh();
    await receipt(s.db, s.mu);
    const { unit, gl } = await unitOf(deps(s.mu, closed(other)), A);
    expect(unit).toMatchObject({ solid: false, tip: other });
    expect(gl.guard.ok).toBe(false);
  });

  it("re-completion invalidates the receipt: Close refuses until a new one is recorded", async () => {
    const s = fresh();
    await receipt(s.db, s.mu);
    openTask(s.db, "merge_u", { workstream: "w" });
    closeTask(s.db, "merge_u", { workstream: "w", evidence: "merged again" });
    const { unit, gl } = await unitOf(deps(s.mu, closed()), A);
    expect(unit?.solid).toBe(false);
    expect(gl.guard.ok).toBe(false);
    await receipt(s.db, s.mu);
    expect((await unitOf(deps(s.mu, closed()), A)).unit).toMatchObject({ solid: true });
  });

  it("a stale receipt (completion moved under the read) is refused even if listed", async () => {
    const s = fresh();
    await receipt(s.db, s.mu);
    const d = deps(s.mu, closed(), {
      landingCompletion: async () => ({
        health: { status: "ok" },
        data: "999999999999999.000000.x",
      }),
    });
    const { unit, gl } = await unitOf(d, A);
    expect(unit?.solid).toBe(false);
    expect(gl.guard.ok).toBe(false);
  });

  it("a force-push that removed the landed commit invalidates the receipt", async () => {
    const repo = realpathSync(mkTmp("mural-s4d-fp-"));
    execFileSync("git", ["clone", "-q", "--no-local", A, repo], { env: gitEnv });
    const s = fresh();
    await receipt(s.db, s.mu);
    expect((await unitOf(deps(s.mu, null), repo)).unit?.solid).toBe(true);
    g(repo, "update-ref", "refs/heads/main", base);
    const { unit, gl } = await unitOf(deps(s.mu, null), repo);
    expect(unit?.solid).toBe(false);
    expect(gl.guard.ok).toBe(false);
  });

  // s4mural_fix (server review #5): a local refs/replace graft cannot make the force-pushed-away
  // landed commit look reachable again (mu's writer ignores replacements too).
  it("a force-push hidden behind a local replace graft is still not solid", async () => {
    const repo = realpathSync(mkTmp("mural-s4d-graft-"));
    execFileSync("git", ["clone", "-q", "--no-local", A, repo], { env: gitEnv });
    g(repo, "config", "commit.gpgsign", "false");
    const s = fresh();
    await receipt(s.db, s.mu);
    expect((await unitOf(deps(s.mu, null), repo)).unit?.solid).toBe(true);
    g(repo, "checkout", "-q", "--detach", base);
    const alt = commit(repo, "rewritten");
    g(repo, "update-ref", "refs/heads/main", alt);
    g(repo, "replace", "--graft", alt, landed);
    // Git itself (honoring replacements) now says landed is on main; without them it is not.
    expect(() => g(repo, "merge-base", "--is-ancestor", landed, "main")).not.toThrow();
    expect(() =>
      g(repo, "--no-replace-objects", "merge-base", "--is-ancestor", landed, "main"),
    ).toThrow();
    const { unit, gl } = await unitOf(deps(s.mu, null), repo);
    expect(unit?.solid).toBe(false);
    expect(gl.guard.ok).toBe(false);
  });

  it("unreadable receipts refuse Close (never a silent empty history)", async () => {
    const s = fresh();
    await receipt(s.db, s.mu);
    // A peer's unit (no local tip): only the receipt could speak for it.
    const d = deps(s.mu, null, {
      landingReceipts: async () => ({
        health: { status: "io_error", message: "boom" },
        data: null,
      }),
    });
    const { unit, gl } = await unitOf(d, A);
    expect(unit?.solid).toBe(false);
    expect(unit?.why).toContain("landing receipts unreadable");
    expect(gl.guard.ok).toBe(false);
    expect(gl.guard.ok ? [] : gl.guard.reasons.join(";")).toContain("unreadable");
  });

  it("independent live ancestry (Rung 1) is still solid in typed mode, without a receipt", async () => {
    const s = fresh();
    const { unit, gl } = await unitOf(deps(s.mu, closed(landed)), A);
    expect(unit).toMatchObject({ rung: "landed", solid: true, evidence: "live" });
    expect(gl.guard).toEqual({ ok: true });
  });
});

describe("S4d legacy LANDED [v1] precedence", () => {
  const legacy = () =>
    formatLanded({
      unit: "w/merge_u",
      sourceSha: source,
      repo: A,
      ref: "main",
      landed,
      verified: "attested",
    });

  it("typed mode: a legacy LANDED note is dashed evidence and never clears the Close guard", async () => {
    const s = fresh();
    addNote(s.db, "merge_u", legacy(), { workstream: "w", author: "mural" });
    const { unit, gl } = await unitOf(deps(s.mu, closed()), A);
    expect(unit).toMatchObject({ solid: false, evidence: "legacy-note" });
    expect(gl.guard.ok).toBe(false);
  });

  it("legacy mode (a v14 pair): the same note stays solid rung 2", async () => {
    const s = fresh();
    addNote(s.db, "merge_u", legacy(), { workstream: "w", author: "mural" });
    const d = deps(s.mu, closed(), {
      landingCapabilities: async () => ({
        health: { status: "ok" },
        data: { dbPath: s.path, schema: 14, capture: 9, typedRecords: false },
      }),
    });
    const { unit, gl } = await unitOf(d, A);
    expect(unit).toMatchObject({ rung: "attested", solid: true });
    expect(gl.guard).toEqual({ ok: true });
  });

  it("typed mode with a verified receipt beside a legacy note: the receipt is the solid one", async () => {
    const s = fresh();
    addNote(s.db, "merge_u", legacy(), { workstream: "w", author: "mural" });
    await receipt(s.db, s.mu);
    const { unit } = await unitOf(deps(s.mu, closed()), A);
    expect(unit).toMatchObject({ solid: true, evidence: "receipt" });
  });
});

describe("S4d L attest route by write mode", () => {
  /** A real projector over the real adapter and the real mu CLI (typed pair). */
  function realStack() {
    const s = fresh();
    const f = fakes();
    const projector = createProjector({
      mu: s.mu,
      murmur: f.murmur,
      session: f.session,
      actions: createCliActions({ env: s.env }),
      env: {},
      delegateSessionsDir: mkTmp("mural-s4d-ds-"),
    });
    closers.push(() => projector.close());
    return { ...s, projector, app: createApp({ projector }) };
  }
  const attest = (app: ReturnType<typeof createApp>, repo: string) =>
    app.request("/api/actions/attest-landed", {
      method: "POST",
      headers: { host: "127.0.0.1", "content-type": "application/json" },
      body: JSON.stringify({
        workstream: "w",
        task: "merge_u",
        repo,
        target: "main",
        landed_sha: landed.slice(0, 12),
        source_sha: source.slice(0, 12),
      }),
    });

  it("typed: records a LandingReceipt pinned to the target OID and folded completion", async () => {
    const s = realStack();
    expect(await s.projector.landingWriteMode()).toMatchObject({ mode: "typed" });
    const r = (await (await attest(s.app, A)).json()) as { ok: boolean };
    expect(r).toMatchObject({ ok: true });
    const receipts = (await s.mu.readLandingReceipts("w/merge_u")).data ?? [];
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      completion: await completionOf(s.mu),
      targetRef: "refs/heads/main",
      targetSha: g(A, "rev-parse", "refs/heads/main"),
      sourceSha: source,
      landedSha: landed,
      baseSha: null,
      mode: "attested",
      author: "mural",
    });
    // No LANDED [v1] note was written beside it.
    const notes = (await s.mu.readTaskDetail("w", "merge_u")).data?.notes ?? [];
    expect(notes.some((n) => n.text.startsWith("LANDED [v1]"))).toBe(false);
    // The landing read over the same real projector: solid from the receipt.
    const gl = (await (
      await s.app.request(`/api/goals/w/g/landing?repo=${encodeURIComponent(B)}&target=main`, {
        headers: { host: "127.0.0.1" },
      })
    ).json()) as { units: { key: string; solid: boolean; evidence?: string }[] };
    expect(gl.units.find((u) => u.key === "w/merge_u")).toMatchObject({
      solid: true,
      evidence: "receipt",
    });
  });

  function fakeProjector(mode: unknown, calls: string[]) {
    return {
      task: async () => ({ ok: true, data: { owner: null, status: "CLOSED", substate: "done" } }),
      agentWorktree: async () => null,
      closeRecord: async () => null,
      landingWriteMode: async () => mode,
      landingCompletion: async () => ({ health: { status: "ok" }, data: "1.0.x" }),
      landed: async () => {
        calls.push("landed");
        return { ok: true, code: "ok" };
      },
      recordLanding: async () => {
        calls.push("recordLanding");
        return { ok: true, code: "ok" };
      },
    } as unknown as Projector;
  }

  it("refused: a capability mismatch refuses cleanly and writes nothing", async () => {
    const calls: string[] = [];
    const app = createApp({
      projector: fakeProjector({ mode: "refused", reason: "CLI and SDK disagree" }, calls),
    });
    const r = (await (await attest(app, A)).json()) as { ok: boolean; message: string };
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain("CLI and SDK disagree");
    expect(calls).toEqual([]);
  });

  it("legacy: a v14 pair writes the LANDED [v1] note, never a typed receipt", async () => {
    const calls: string[] = [];
    const app = createApp({ projector: fakeProjector({ mode: "legacy", reason: "v14" }, calls) });
    expect(await (await attest(app, A)).json()).toMatchObject({ ok: true });
    expect(calls).toEqual(["landed"]);
  });

  // s4mural_fix (server review #1): the completion is pinned BEFORE the source is resolved, so a
  // reopen/reclose in between is refused by mu's completion CAS instead of binding old evidence
  // to the new completion.
  it("typed: the completion is read before the unit's source, and that HLC is the one written", async () => {
    const calls: string[] = [];
    const specs: unknown[] = [];
    const p = fakeProjector({ mode: "typed", dbPath: "/x" }, calls) as unknown as Record<
      string,
      unknown
    >;
    let completion = "001764000000000.000000.m";
    p.landingCompletion = async () => {
      calls.push("completion");
      return { health: { status: "ok" }, data: completion };
    };
    p.task = async () => {
      calls.push("task");
      // Another writer reopens and closes the unit again while the source is being resolved.
      completion = "001764000000099.000000.m";
      return { ok: true, data: { owner: null, status: "CLOSED", substate: "done" } };
    };
    p.recordLanding = async (spec: unknown) => {
      specs.push(spec);
      return { ok: true, code: "ok" };
    };
    const app = createApp({ projector: p as unknown as Projector });
    expect(await (await attest(app, A)).json()).toMatchObject({ ok: true });
    expect(calls.indexOf("completion")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("completion")).toBeLessThan(calls.indexOf("task"));
    expect(specs).toEqual([
      expect.objectContaining({ completion: "001764000000000.000000.m", dbPath: "/x" }),
    ]);
  });

  it("typed: a unit mu reports no current completion for is refused", async () => {
    const calls: string[] = [];
    const p = fakeProjector({ mode: "typed", dbPath: "/x" }, calls) as unknown as Record<
      string,
      unknown
    >;
    p.landingCompletion = async () => ({ health: { status: "ok" }, data: null });
    const app = createApp({ projector: p as unknown as Projector });
    expect(await (await attest(app, A)).json()).toMatchObject({ ok: false, code: "refused" });
    expect(calls).toEqual([]);
  });
});
