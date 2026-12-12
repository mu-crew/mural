// S4e (sync v3 / slice 4 §5 "Explicit migration"): `mural migrate-receipts` over real disposable
// v15 mu DBs (the SDK at node_modules/@mu-crew/mu, the real mu CLI on PATH) and real Git
// repositories. JOIN [v1] chains import all or nothing per (goal, setId) through
// `mu decision record --import-legacy`; LANDED [v1] notes import per receipt through
// `mu landing record --legacy-note`. Default is a dry run. Also the S4b follow-up: an unpinned
// fork's Retry consults mu's action receipt journal (the mu adapter, through the projector).
import { execFileSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addNote,
  closeTask,
  listLogs,
  openTask,
  readDecisionSet,
  readLandingReceipts,
  readNoteOpRefs,
  recordDecisionSet,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { buildProgram, runMigrateReceipts } from "../src/cli.js";
import { type CliActions, createCliActions } from "../src/server/actions.js";
import { createProjector } from "../src/server/projector.js";
import {
  type MigrationOptions,
  type MigrationReport,
  migrateReceipts,
  type OriginViews,
  parseOriginViews,
} from "../src/server/receipt-migration.js";
import { formatJoin, formatLanded, formatLaunch } from "../src/shared/conventions.js";
import type { ForkResultData } from "../src/shared/fork.js";
import { fakes, OK } from "./fakes.js";
import { forkStack, SRC } from "./fork-stack.js";
import { muWorld } from "./real-mu.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const closers: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const c of closers.splice(0).reverse()) await c();
});
afterAll(cleanupTmp);

const A = "task:w/a";
const B = "task:w/b";
const ROSTER = [A, B] as `task:${string}`[];
type V = "keep" | "drop" | "defer";

/** A v15 world: Goal w/g blocked by a and b, LAUNCH sets (default s1) over both, mural's
 *  projector over the real SDK adapter and the real mu CLI. */
function world(o: { sets?: string[]; cliEnv?: Record<string, string> } = {}) {
  const m = muWorld(closers);
  m.blocker("a");
  m.blocker("b");
  for (const set of o.sets ?? ["s1"])
    addNote(
      m.db,
      "g",
      formatLaunch({
        set,
        kind: "subtasks",
        source: "task:w/g",
        checkout: { kind: "none" },
        slots: ROSTER,
      }),
      { workstream: "w", author: "mural" },
    );
  const f = fakes();
  const actions = createCliActions({ env: { ...m.env, ...o.cliEnv } });
  const projector = createProjector({
    mu: m.mu,
    murmur: f.murmur,
    session: f.session,
    actions,
    env: {},
    delegateSessionsDir: mkTmp("mural-s4e-ds-"),
  });
  closers.push(() => projector.close());
  const deps = { mu: m.mu, actions: actions as CliActions, projector };
  const run = (opts: Partial<MigrationOptions> = {}): Promise<MigrationReport> =>
    migrateReceipts(deps, { goal: "w/g", apply: false, ...opts });
  /** The Goal's note count (the next note's ordinal is this + 1). */
  let seq = (o.sets ?? ["s1"]).length;
  /** A JOIN [v1] review note as a legacy mural writer left it; returns its ordinal. */
  const join = (set: string, verdicts: [V, V], supersedes?: number, rationale = "legacy") => {
    addNote(
      m.db,
      "g",
      formatJoin({
        set,
        ...(supersedes !== undefined ? { supersedes } : {}),
        entries: [
          { verdict: verdicts[0], ref: A, reason: "" },
          { verdict: verdicts[1], ref: B, reason: "a reason" },
        ],
        evidence: [],
        rationale,
      }),
      { workstream: "w", author: "mural", kind: "review" },
    );
    return ++seq;
  };
  const note = (text: string, author = "mural", kind: "note" | "review" = "note") => {
    addNote(m.db, "g", text, { workstream: "w", author, kind });
    return ++seq;
  };
  const hlc = (n: number, task = "w/g") => {
    const r = readNoteOpRefs(m.db, task as `${string}/${string}`, n);
    expect(r).toHaveLength(1);
    return r[0] as string;
  };
  const typed = (set = "s1") => readDecisionSet(m.db, "w/g", set, { expectedCandidates: ROSTER });
  return { ...m, deps, actions, projector, run, join, note, hlc, typed };
}

const sets = (r: MigrationReport) => r.decisions.map((d) => ({ setId: d.setId, status: d.status }));

describe("JOIN [v1]: one strict root", () => {
  it("dry run plans and writes nothing; --apply imports it with its legacyNote; a rerun replays", async () => {
    const w = world();
    const n = w.join("s1", ["keep", "drop"]);
    const dry = await w.run();
    expect(dry.apply).toBe(false);
    expect(dry.decisions).toEqual([
      expect.objectContaining({ setId: "s1", status: "planned", notes: [n] }),
    ]);
    expect(w.typed().revisions).toHaveLength(0);

    const applied = await w.run({ apply: true });
    expect(sets(applied)).toEqual([{ setId: "s1", status: "imported" }]);
    const t = w.typed();
    expect(t.state).toBe("decided");
    expect(t.revisions).toHaveLength(1);
    expect(t.current).toMatchObject({
      author: "mural",
      legacyNote: w.hlc(n),
      parents: [],
      rationale: "legacy",
      dispositions: [
        { ref: A, verdict: "keep", reason: "no reason given" },
        { ref: B, verdict: "drop", reason: "a reason" },
      ],
    });
    expect(applied.decisions[0]?.ids).toEqual([t.current?.id]);

    // Idempotent: the exact chain again is mu's replay; the dry run sees it too.
    expect(sets(await w.run({ apply: true }))).toEqual([
      { setId: "s1", status: "already-imported" },
    ]);
    expect(sets(await w.run())).toEqual([{ setId: "s1", status: "already-imported" }]);
    expect(w.typed().revisions).toHaveLength(1);
    // Join/Next now read the typed decision (solid), not a late legacy note.
    const g = await w.projector.goal("w", "g");
    const s1 = g.ok ? g.data.sets?.find((s) => s.id === "s1") : undefined;
    expect(s1).toMatchObject({ decisionState: "decided", decision: { kind: "typed" } });
    expect(s1?.lateLegacy).toBeUndefined();
  });

  it("ACCEPT: prose is never imported and no action context is fabricated", async () => {
    const w = world();
    w.note(`ACCEPT: ${A} — ship it`);
    expect((await w.run({ apply: true })).decisions).toEqual([]);
    expect(w.typed().revisions).toHaveLength(0);
    w.join("s1", ["keep", "keep"]);
    expect(sets(await w.run({ apply: true }))).toEqual([{ setId: "s1", status: "imported" }]);
    const ops = listLogs(w.db, { workstream: "w", kind: "decision" });
    expect(ops).toHaveLength(1);
    expect(ops[0]?.actionContext).toBeNull();
  });

  it("a JOIN by someone else, or not review kind, is not mural's; a malformed mural one skips the whole set", async () => {
    const w = world();
    w.join("s1", ["keep", "drop"]);
    w.note("JOIN [v1] set=s1\nkeep task:w/a — x\nrationale: y", "lead", "review");
    w.note("JOIN [v1] set=s1\ngarbage", "mural", "review");
    const r = await w.run({ apply: true });
    expect(sets(r)).toEqual([{ setId: "s1", status: "skipped" }]);
    expect(r.decisions[0]?.reason).toMatch(/malformed|not a complete/i);
    expect(w.typed().revisions).toHaveLength(0);
  });

  it("two roots for one set: ambiguous, skipped whole", async () => {
    const w = world();
    w.join("s1", ["keep", "drop"]);
    w.join("s1", ["drop", "keep"]);
    const r = await w.run({ apply: true });
    expect(sets(r)).toEqual([{ setId: "s1", status: "skipped" }]);
    expect(r.decisions[0]?.reason).toMatch(/root/i);
    expect(w.typed().revisions).toHaveLength(0);
  });

  it("a JOIN for a set with no LAUNCH roster is skipped", async () => {
    const w = world();
    w.join("nolaunch", ["keep", "drop"]);
    const r = await w.run({ apply: true });
    expect(sets(r)).toEqual([{ setId: "nolaunch", status: "skipped" }]);
    expect(r.decisions[0]?.reason).toMatch(/LAUNCH/);
  });
});

describe("JOIN [v1]: numeric supersedes needs the origin view", () => {
  it("without proof the whole chain is skipped; with the child's origin view it imports oldest first", async () => {
    const w = world();
    const root = w.join("s1", ["keep", "drop"], undefined, "first");
    const child = w.join("s1", ["drop", "keep"], root, "second");
    const dry = await w.run();
    expect(sets(dry)).toEqual([{ setId: "s1", status: "skipped" }]);
    expect(dry.decisions[0]?.reason).toMatch(/origin view/);
    expect(sets(await w.run({ apply: true }))).toEqual([{ setId: "s1", status: "skipped" }]);
    expect(w.typed().revisions).toHaveLength(0);

    const views = { [w.hlc(child)]: { [String(root)]: w.hlc(root) } };
    const r = await w.run({ apply: true, originViews: views });
    expect(r.decisions[0]).toMatchObject({ setId: "s1", status: "imported", notes: [root, child] });
    const t = w.typed();
    expect(t.state).toBe("decided");
    expect(t.revisions).toHaveLength(2);
    const first = t.revisions.find((x) => x.legacyNote === w.hlc(root));
    expect(t.current).toMatchObject({
      legacyNote: w.hlc(child),
      rationale: "second",
      parents: [first?.id],
    });
    expect(sets(await w.run({ apply: true, originViews: views }))).toEqual([
      { setId: "s1", status: "already-imported" },
    ]);
  });

  it("a remapped historical ordinal resolves through the view, never the current ordinal", async () => {
    const w = world();
    const root = w.join("s1", ["keep", "drop"]);
    // The writer's own DB numbered the root 9 (a peer's notes interleaved differently).
    const child = w.join("s1", ["drop", "keep"], 9);
    const r = await w.run({
      apply: true,
      originViews: { [w.hlc(child)]: { "9": w.hlc(root) } },
    });
    expect(sets(r)).toEqual([{ setId: "s1", status: "imported" }]);
    expect(w.typed().revisions).toHaveLength(2);
  });

  it("inconsistent views (a predecessor that is no JOIN of the set, or a newer note) are refused", async () => {
    const w = world();
    const root = w.join("s1", ["keep", "drop"]);
    const child = w.join("s1", ["drop", "keep"], root);
    const launch = w.hlc(1);
    for (const views of [
      { [w.hlc(child)]: { [String(root)]: launch } },
      { [w.hlc(child)]: { [String(root)]: w.hlc(child) } },
      { [w.hlc(child)]: { [String(root)]: "001796002239036.000001.nope" } },
    ]) {
      const r = await w.run({ apply: true, originViews: views });
      expect(sets(r)).toEqual([{ setId: "s1", status: "skipped" }]);
      expect(r.decisions[0]?.reason).toMatch(/no surviving JOIN|not older/);
    }
    expect(w.typed().revisions).toHaveLength(0);
  });

  it("parseOriginViews accepts { <childHlc>: { <ordinal>: <noteHlc> } } and rejects anything else", () => {
    const h = "001796002239036.000001.8480a7c5-580d-420e-b16b-1bc1b5adc9a0";
    expect(parseOriginViews(JSON.stringify({ [h]: { "2": h } }))).toEqual({ [h]: { "2": h } });
    for (const bad of ["[]", "{", JSON.stringify({ [h]: { x: h } }), JSON.stringify({ x: {} })])
      expect(typeof parseOriginViews(bad)).toBe("string");
  });
});

describe("JOIN [v1]: atomic apply", () => {
  it("a note added mid-batch refuses that set with no typed prefix; the other set stands; a rerun finishes", async () => {
    const w = world({ sets: ["s1", "s2"] });
    w.join("s1", ["keep", "drop"]);
    const root = w.join("s2", ["keep", "drop"]);
    const child = w.join("s2", ["drop", "keep"], root);
    const views = { [w.hlc(child)]: { [String(root)]: w.hlc(root) } };
    const real = w.actions.importLegacyDecision;
    w.deps.actions = {
      ...w.actions,
      importLegacyDecision: async (ws, goal, plan, dbPath) => {
        if (plan.setId === "s2") addNote(w.db, "g", "chatter", { workstream: "w", author: "lead" });
        return real(ws, goal, plan, dbPath);
      },
    };
    const r = await w.run({ apply: true, originViews: views });
    expect(sets(r)).toEqual([
      { setId: "s1", status: "imported" },
      { setId: "s2", status: "failed" },
    ]);
    expect(r.decisions[1]?.reason).toMatch(/changed/);
    expect(w.typed("s1").revisions).toHaveLength(1);
    expect(w.typed("s2").revisions).toHaveLength(0);

    w.deps.actions = w.actions;
    const again = await w.run({ apply: true, originViews: views });
    expect(sets(again)).toEqual([
      { setId: "s1", status: "already-imported" },
      { setId: "s2", status: "imported" },
    ]);
    expect(w.typed("s2").revisions).toHaveLength(2);
  });

  it("existing native typed history is never filled around: the late JOIN is reported, not imported", async () => {
    const w = world();
    recordDecisionSet(w.db, {
      goal: "w/g",
      input: {
        setId: "s1",
        parents: [],
        candidates: ROSTER,
        dispositions: [
          { ref: A, verdict: "keep", reason: "" },
          { ref: B, verdict: "drop", reason: "" },
        ],
        evidence: [],
        rationale: "native",
        legacyNote: null,
      },
      author: "mural",
    });
    const late = w.join("s1", ["drop", "keep"]);
    const r = await w.run({ apply: true });
    expect(sets(r)).toEqual([{ setId: "s1", status: "skipped" }]);
    expect(r.decisions[0]?.reason).toMatch(/typed history/);
    expect(r.decisions[0]?.reason).toContain(`#${late}`);
    expect(w.typed().revisions).toHaveLength(1);
  });

  it("--apply refuses unless mu's CLI and SDK agree on typed records for the same DB", async () => {
    const other = muWorld(closers);
    const w = world({ cliEnv: { MU_DB_PATH: other.path, MU_STATE_DIR: other.dir } });
    w.join("s1", ["keep", "drop"]);
    const r = await w.run({ apply: true });
    expect(r.refused).toMatch(/writes .* but mural reads/);
    expect(sets(r)).toEqual([{ setId: "s1", status: "planned" }]);
    expect(w.typed().revisions).toHaveLength(0);
    expect(readDecisionSet(other.db, "w/g", "s1").revisions).toHaveLength(0);
  });
});

describe("mural migrate-receipts (the command)", () => {
  it("is a dry run by default; --apply --json imports; a bad --origin-views file is a usage error", async () => {
    expect(buildProgram().commands.map((c) => c.name())).toContain("migrate-receipts");
    const w = world();
    const root = w.join("s1", ["keep", "drop"]);
    const child = w.join("s1", ["drop", "keep"], root);
    const dir = mkTmp("mural-s4e-views-");
    const views = join(dir, "views.json");
    writeFileSync(views, JSON.stringify({ [w.hlc(child)]: { [String(root)]: w.hlc(root) } }));
    const lines: string[] = [];
    const io = { env: w.env, out: (s: string) => lines.push(s), err: (s: string) => lines.push(s) };

    expect(await runMigrateReceipts({ goal: "w/g", originViews: views }, io)).toBe(0);
    expect(lines.at(-1)).toMatch(/^dry run: w\/g\nJOIN set=s1 \(notes #2, #3\): planned$/);
    expect(w.typed().revisions).toHaveLength(0);

    const code = await runMigrateReceipts(
      { goal: "w/g", originViews: views, apply: true, json: true },
      io,
    );
    expect(code).toBe(0);
    const report = JSON.parse(lines.at(-1) as string) as MigrationReport;
    expect(sets(report)).toEqual([{ setId: "s1", status: "imported" }]);
    expect(w.typed().revisions).toHaveLength(2);

    const bad = join(dir, "bad.json");
    writeFileSync(bad, "[]");
    expect(await runMigrateReceipts({ goal: "w/g", originViews: bad, apply: true }, io)).toBe(2);
    expect(await runMigrateReceipts({ goal: "w/g", repo: "relative" }, io)).toBe(2);
    expect(await runMigrateReceipts({ goal: "nope" }, io)).toBe(2);
  });
});

// ---- LANDED [v1] ---------------------------------------------------------------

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
function commit(dir: string, file: string, text = file): string {
  writeFileSync(join(dir, file), text);
  g(dir, "add", file);
  g(dir, "commit", "-q", "-m", file);
  return g(dir, "rev-parse", "HEAD");
}
/** main = base -> landed; the unit's own `source` on a detached HEAD off base; `other` branch. */
function repo() {
  const r = realpathSync(mkTmp("mural-s4e-git-"));
  g(r, "init", "-q", "-b", "main");
  g(r, "config", "commit.gpgsign", "false");
  commit(r, "base");
  g(r, "checkout", "-q", "--detach");
  const source = commit(r, "feature", "unit work");
  g(r, "checkout", "-q", "main");
  const landed = commit(r, "feature", "unit work (squashed)");
  g(r, "checkout", "-q", "-b", "other");
  const other = commit(r, "other");
  g(r, "checkout", "-q", "main");
  return { r, source, landed, other };
}

/** A unit task `id` blocking w/g, closed done, and its LANDED [v1] note writer. */
function unit(w: ReturnType<typeof world>, id: string) {
  w.blocker(id);
  closeTask(w.db, id, { workstream: "w", evidence: "merged" });
  let n = 1; // the close evidence note
  const landed = (l: { source: string; landed: string; repo: string }, author = "mural") => {
    addNote(
      w.db,
      id,
      formatLanded({
        unit: `w/${id}`,
        sourceSha: l.source.slice(0, 10),
        repo: l.repo,
        ref: "main",
        landed: l.landed.slice(0, 10),
        verified: "attested",
      }),
      { workstream: "w", author },
    );
    return ++n;
  };
  return { key: `w/${id}`, landed };
}

const lands = (r: MigrationReport) =>
  r.landings.map((l) => ({ unit: l.unit, note: l.note, status: l.status }));
/** The retained origin view of LANDED note `n` on `unit`: the completion its writer saw (by
 *  default the unit's current one). */
const sawCompletion = async (
  w: ReturnType<typeof world>,
  unit: `${string}/${string}`,
  n: number,
  completion?: string,
): Promise<OriginViews> => ({
  [w.hlc(n, unit)]: {
    completion: completion ?? ((await w.mu.readLandingCompletion(unit)).data as string),
  },
});

describe("LANDED [v1]: per receipt", () => {
  it("dry run plans; --apply records an attested receipt with full SHAs and its legacyNote; a rerun replays", async () => {
    const w = world();
    const git = repo();
    const u = unit(w, "u");
    const n = u.landed({ source: git.source, landed: git.landed, repo: git.r });
    const originViews = await sawCompletion(w, "w/u", n);
    expect(lands(await w.run({ repo: git.r, originViews }))).toEqual([
      { unit: "w/u", note: n, status: "planned" },
    ]);
    expect(readLandingReceipts(w.db, "w/u")).toHaveLength(0);

    const r = await w.run({ apply: true, repo: git.r, originViews });
    expect(lands(r)).toEqual([{ unit: "w/u", note: n, status: "imported" }]);
    const rs = readLandingReceipts(w.db, "w/u");
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({
      mode: "attested",
      sourceSha: git.source,
      landedSha: git.landed,
      targetRef: "refs/heads/main",
      author: "mural",
      legacyNote: w.hlc(n, "w/u"),
    });
    expect(r.landings[0]?.receipt).toBe(rs[0]?.id);
    expect(lands(await w.run({ apply: true, repo: git.r, originViews }))).toEqual([
      { unit: "w/u", note: n, status: "already-imported" },
    ]);
    expect(readLandingReceipts(w.db, "w/u")).toHaveLength(1);
  });

  it("the note's own checkout path is only a candidate: without --repo it is tried and verified", async () => {
    const w = world();
    const git = repo();
    const u = unit(w, "u");
    const n = u.landed({ source: git.source, landed: git.landed, repo: git.r });
    const originViews = await sawCompletion(w, "w/u", n);
    expect(lands(await w.run({ apply: true, originViews }))).toEqual([
      { unit: "w/u", note: n, status: "imported" },
    ]);
  });

  it("stale, ambiguous, unverifiable and foreign LANDED notes are skipped with reasons", async () => {
    const w = world();
    const git = repo();
    const ok = { source: git.source, landed: git.landed, repo: git.r };
    // Stale: the unit was reopened and closed again after the note.
    const stale = unit(w, "stale");
    const ns = stale.landed(ok);
    openTask(w.db, "stale", { workstream: "w" });
    closeTask(w.db, "stale", { workstream: "w", evidence: "again" });
    // Ambiguous: two surviving puts of one note identity (same author, text and created_at).
    const amb = unit(w, "amb");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T00:00:00.000Z"));
    const na = amb.landed(ok);
    amb.landed(ok);
    vi.useRealTimers();
    // Unverifiable: the named landed commit is not on main.
    const off = unit(w, "off");
    const no = off.landed({ ...ok, landed: git.other });
    // Not mural's.
    const foreign = unit(w, "foreign");
    const nf = foreign.landed(ok, "lead");

    const originViews = {
      ...(await sawCompletion(w, "w/off", no)),
      ...(await sawCompletion(w, "w/foreign", nf)),
    };
    const r = await w.run({ apply: true, repo: git.r, originViews });
    const by = (u: string, n: number) => r.landings.find((l) => l.unit === u && l.note === n);
    expect(by("w/stale", ns)).toMatchObject({ status: "skipped" });
    expect(by("w/stale", ns)?.reason).toMatch(/completion/);
    expect(by("w/amb", na)).toMatchObject({ status: "skipped" });
    expect(by("w/amb", na)?.reason).toMatch(/puts/);
    expect(by("w/off", no)).toMatchObject({ status: "skipped" });
    expect(by("w/off", no)?.reason).toMatch(/not on refs\/heads\/main/);
    expect(by("w/foreign", nf)).toMatchObject({ status: "skipped" });
    expect(by("w/foreign", nf)?.reason).toMatch(/mural/);
    expect(r.landings.every((l) => l.status === "skipped")).toBe(true);
    for (const u of ["w/stale", "w/amb", "w/off", "w/foreign"] as const)
      expect(readLandingReceipts(w.db, u)).toHaveLength(0);
  });

  // s4mural_fix (server review #4): a later note HLC on the completion's machine is no proof the
  // legacy writer saw that completion (it resolved the source, then wrote the note, separately).
  it("without an origin view of the completion its writer saw, a LANDED note stays dashed", async () => {
    const w = world();
    const git = repo();
    const u = unit(w, "u");
    const before = (await w.mu.readLandingCompletion("w/u")).data as string;
    // The legacy race: the unit is reopened and closed again between the writer's source read
    // and its note; the note is newer than the new completion, on the same machine.
    openTask(w.db, "u", { workstream: "w" });
    closeTask(w.db, "u", { workstream: "w", evidence: "again" });
    u.landed({ source: git.source, landed: git.landed, repo: git.r });
    const n = 3; // after the two close evidence notes
    const r = await w.run({ apply: true, repo: git.r });
    expect(lands(r)).toEqual([{ unit: "w/u", note: n, status: "skipped" }]);
    expect(r.landings[0]?.reason).toMatch(/origin view/);
    expect(r.landings[0]?.reason).toMatch(/re-attest/);
    // A view naming the completion the writer actually saw (the earlier one): still skipped.
    const old = await w.run({
      apply: true,
      repo: git.r,
      originViews: await sawCompletion(w, "w/u", n, before),
    });
    expect(lands(old)).toEqual([{ unit: "w/u", note: n, status: "skipped" }]);
    expect(old.landings[0]?.reason).toMatch(/saw completion/);
    expect(readLandingReceipts(w.db, "w/u")).toHaveLength(0);
  });

  it("parseOriginViews accepts a LANDED note's { completion: <HLC> } view", () => {
    const h = "001796002239036.000001.8480a7c5-580d-420e-b16b-1bc1b5adc9a0";
    expect(parseOriginViews(JSON.stringify({ [h]: { completion: h } }))).toEqual({
      [h]: { completion: h },
    });
    expect(typeof parseOriginViews(JSON.stringify({ [h]: { completion: "x" } }))).toBe("string");
  });
});

// ---- S4b follow-up: unpinned fork Retry consults mu's action journal ----------------------

describe("unpinned fork Retry reads mu's action receipts (through the projector)", () => {
  it("the failed arm's own action id is looked up in mu's journal before re-spawning", async () => {
    const { s, spawned } = forkStack({ linked: false, failSpawn: (n) => n === 1 });
    const reads: string[] = [];
    s.f.mu.readActionReceipt = async (id) => {
      reads.push(id);
      return { health: OK, data: null };
    };
    const body = {
      sessionKey: `pi:${SRC}`,
      entryId: "e2",
      workstream: "w",
      arms: [{ prompt: "try A" }, { prompt: "try B" }],
      requestId: "unpinned-1",
    };
    const first = (await s.post("fork", body)) as { data?: ForkResultData };
    expect(first.data?.arms.map((a) => a.status)).toEqual(["spawned", "failed"]);
    expect(reads).toEqual([]);
    const again = (await s.post("fork", { ...body, retry: true })) as { ok: boolean };
    expect(again.ok).toBe(true);
    // The journal had no receipt: the arm re-spawns under the SAME id it was looked up by.
    expect(reads).toHaveLength(1);
    expect(spawned).toHaveLength(2);
    expect(spawned[1]?.action?.actionId).toBe(reads[0]);
  });
});
