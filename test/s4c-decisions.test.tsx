// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// S4c (sync v3 / slice 4 §5, R2-1, R2-4): typed decisions in Goal, Join and Next. Server half over
// real disposable v15 mu DBs (the SDK at node_modules/@mu-crew/mu, the real mu CLI on PATH) and,
// when the released mu at ../mu still predates `decision`, a real v14 legacy pair. Client half:
// JoinReview, SetCardRow and ProvenanceBands rendered in happy-dom.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import {
  addNote,
  addTask,
  applyIncomingOp,
  type Db,
  ensureWorkstream,
  listLogs,
  listNotes,
  openDb,
  readDecisionSet,
  recordDecisionSet,
} from "@mu-crew/mu";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { JoinReview } from "../src/client/components/JoinReview";
import { ProvenanceBands } from "../src/client/components/ProvenanceBands";
import { SetCardRow } from "../src/client/components/SetCardRow";
import { buildBands } from "../src/client/lib/provenance";
import { setCards } from "../src/client/lib/set-cards";
import { createCliActions } from "../src/server/actions.js";
import { createMuAdapter, type MuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import { createProjector } from "../src/server/projector.js";
import { formatJoin, formatLaunch } from "../src/shared/conventions.js";
import type {
  ActionResult,
  GoalData,
  GoalDecision,
  GoalSet,
  Provenance,
} from "../src/shared/types.js";
import { fakes } from "./fakes.js";
import { muWorld } from "./real-mu.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const closers: (() => void | Promise<void>)[] = [];
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(async () => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.unstubAllGlobals();
  for (const c of closers.splice(0).reverse()) await c();
});
afterAll(cleanupTmp);

const A = "task:w/a";
const B = "task:w/b";
const ROSTER = [A, B];

type Body = Record<string, unknown>;

/** POST a JSON body to the app. happy-dom's Request drops the forbidden `host` header; the
 *  loopback guard needs one. */
async function postTo(app: ReturnType<typeof createApp>, path: string, body: Body) {
  const req = new Request(`http://127.0.0.1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const headers = new Headers(req.headers);
  headers.set("host", "127.0.0.1");
  Object.defineProperty(req, "headers", { value: headers });
  return (await (await app.fetch(req)).json()) as ActionResult;
}

/** A v15 world: Goal w/g blocked by a and b, a LAUNCH s1 over both, mural's projector with the
 *  real SDK adapter (`mu`, overridable) and the real mu CLI. `cliEnv` points the CLI elsewhere. */
function world(o: { mu?: (m: MuAdapter) => MuAdapter; cliEnv?: Record<string, string> } = {}) {
  const m = muWorld(closers);
  m.blocker("a");
  m.blocker("b");
  addNote(
    m.db,
    "g",
    formatLaunch({
      set: "s1",
      kind: "subtasks",
      source: "task:w/g",
      checkout: { kind: "none" },
      slots: ROSTER,
    }),
    { workstream: "w", author: "mural" },
  );
  const f = fakes();
  const projector = createProjector({
    mu: o.mu ? o.mu(m.mu) : m.mu,
    murmur: f.murmur,
    session: f.session,
    actions: createCliActions({ env: { ...m.env, ...o.cliEnv } }),
    env: {},
    delegateSessionsDir: mkTmp("mural-s4c-ds-"),
  });
  closers.push(() => projector.close());
  const app = createApp({ projector });
  const post = async (body: Body) =>
    postTo(app, "/api/actions/join", { workstream: "w", task: "g", ...body });
  const set = async (id = "s1"): Promise<GoalSet> => {
    const g = await projector.goal("w", "g");
    if (!g.ok) throw new Error(g.message);
    const s = g.data.sets?.find((x) => x.id === id);
    if (!s) throw new Error(`no set ${id}`);
    return s;
  };
  /** A JOIN [v1] review note as a legacy mural writer leaves it. */
  const legacyJoin = (verdicts: [string, string], supersedes?: number) =>
    addNote(
      m.db,
      "g",
      formatJoin({
        set: "s1",
        ...(supersedes !== undefined ? { supersedes } : {}),
        entries: [
          { verdict: verdicts[0] as "keep", ref: A, reason: "" },
          { verdict: verdicts[1] as "keep", ref: B, reason: "" },
        ],
        evidence: [],
        rationale: "legacy says so",
      }),
      { workstream: "w", author: "mural", kind: "review" },
    );
  const typed = () =>
    readDecisionSet(m.db, "w/g", "s1", { expectedCandidates: ROSTER as `task:${string}`[] });
  const joinNotes = () =>
    listNotes(m.db, "g", "w").filter((n) => n.content.startsWith("JOIN [v1]"));
  return { ...m, projector, post, set, legacyJoin, typed, joinNotes };
}

const decision = (over: Body = {}): Body => ({
  setId: "s1",
  parents: [],
  dispositions: [
    { ref: A, verdict: "keep", reason: "" },
    { ref: B, verdict: "drop", reason: "" },
  ],
  evidence: [],
  rationale: "a is better",
  ...over,
});

/** A revision recorded on a separate peer DB, delivered to `db` the way sync ingest does. */
function fromPeer(db: Db, rationale: string, parents: string[] = []): string {
  const dir = mkTmp("mural-s4c-peer-");
  const peer = openDb({ path: join(dir, "mu.db") });
  try {
    ensureWorkstream(peer, "w");
    addTask(peer, { localId: "g", workstream: "w", title: "Goal g" });
    const { record } = recordDecisionSet(peer, {
      goal: "w/g",
      input: {
        setId: "s1",
        parents,
        candidates: ROSTER,
        dispositions: [
          { ref: A, verdict: "drop", reason: "" },
          { ref: B, verdict: "keep", reason: "" },
        ],
        evidence: [],
        rationale,
        legacyNote: null,
      },
      author: "peer",
    });
    const [op] = listLogs(peer, { intent: "decision.record" });
    if (!op) throw new Error("no decision op on the peer");
    applyIncomingOp(db, {
      hlc: op.hlc,
      machineId: op.machineId,
      groupId: op.group,
      actor: op.source,
      intent: op.intent,
      entity: op.kind,
      key: op.key,
      op: op.op as "put",
      payload: op.payload,
      actionContext: JSON.stringify(op.actionContext),
    });
    return record.id;
  } finally {
    peer.close();
  }
}

describe("S4c server: typed decisions take precedence (v15 pair)", () => {
  it("a structured Join records a solid typed decision, read back by its content id", async () => {
    const w = world();
    expect(await w.set()).toMatchObject({
      decisionState: "undecided",
      decisionSource: "typed",
      decisionHeads: [],
    });
    const r = await w.post(decision());
    expect(r).toMatchObject({ ok: true });
    const s = await w.set();
    const head = w.typed().heads[0] as string;
    expect(head).toMatch(/^[0-9a-f]{64}$/);
    expect(s).toMatchObject({ decisionState: "decided", decisionHeads: [head] });
    expect(s.decision).toMatchObject({
      id: head,
      kind: "typed",
      receipt: "mu:decision_sets",
      author: "mural",
      rationale: "a is better",
      entries: [
        { verdict: "keep", ref: A, reason: "" },
        { verdict: "drop", ref: B, reason: "" },
      ],
    });
    expect(s.decision?.seq).toBeUndefined();
    // Typed mode never writes a JOIN note beside it (no dual write).
    expect(w.joinNotes()).toEqual([]);
    // An identical retry is mu's replay, not a second revision.
    expect(await w.post(decision())).toMatchObject({ ok: true, message: "already recorded" });
    expect(w.typed().revisions).toHaveLength(1);
    // JOIN text is refused where mu records typed decisions.
    const text = formatJoin({
      set: "s1",
      entries: [
        { verdict: "keep", ref: A, reason: "" },
        { verdict: "drop", ref: B, reason: "" },
      ],
      evidence: [],
      rationale: "prose",
    });
    expect(await w.post({ text })).toMatchObject({ ok: false, code: "refused" });
    expect(w.joinNotes()).toEqual([]);
  }, 60_000);

  it("blank rationale and an incomplete partition are refused; nothing is recorded", async () => {
    const w = world();
    const blank = await w.post(decision({ rationale: "   " }));
    expect(blank).toMatchObject({ ok: false, code: "refused" });
    expect(blank.message).toMatch(/rationale/);
    const partial = await w.post(
      decision({ dispositions: [{ ref: A, verdict: "keep", reason: "" }] }),
    );
    expect(partial).toMatchObject({ ok: false, code: "refused" });
    expect(partial.message).toMatch(/undecided/);
    const stranger = await w.post(
      decision({
        dispositions: [
          { ref: A, verdict: "keep", reason: "" },
          { ref: "task:w/zzz", verdict: "drop", reason: "" },
        ],
      }),
    );
    expect(stranger).toMatchObject({ ok: false, code: "refused" });
    expect(w.typed()).toMatchObject({ state: "none", revisions: [] });
    // Empty per-candidate reasons are fine.
    expect(await w.post(decision())).toMatchObject({ ok: true });
  }, 60_000);

  it("conflict: competing heads are surfaced; only a reconciliation over all heads decides", async () => {
    const w = world();
    const x = fromPeer(w.db, "peer x");
    const y = fromPeer(w.db, "peer y");
    const heads = [x, y].sort();
    const s = await w.set();
    expect(s).toMatchObject({ decisionState: "conflict", decisionHeads: heads });
    expect(s.decision).toBeUndefined();
    expect(s.decisionConflict?.map((d) => [d.id, d.kind, d.rationale]).sort()).toEqual(
      [
        [x, "typed", "peer x"],
        [y, "typed", "peer y"],
      ].sort(),
    );
    // Naming one head is stale: mu's CAS refuses, nothing is recorded.
    const half = await w.post(decision({ parents: [x], rationale: "half" }));
    expect(half).toMatchObject({ ok: false, code: "conflict" });
    expect(w.typed().revisions).toHaveLength(2);
    // Every displayed head, in any order: a reconciliation that decides.
    expect(await w.post(decision({ parents: [y, x], rationale: "merged" }))).toMatchObject({
      ok: true,
    });
    const after = await w.set();
    expect(after).toMatchObject({ decisionState: "decided" });
    expect(after.decision).toMatchObject({ kind: "typed", rationale: "merged" });
    expect(w.typed().current?.parents).toEqual(heads);
  }, 60_000);

  it("foreign roster: neither replaces nor blocks the LAUNCH decision, and legacy history still shows (dashed)", async () => {
    const w = world();
    w.legacyJoin(["keep", "drop"]);
    recordDecisionSet(w.db, {
      goal: "w/g",
      input: {
        setId: "s1",
        parents: [],
        candidates: [A],
        dispositions: [{ ref: A, verdict: "keep", reason: "" }],
        evidence: [],
        rationale: "another roster",
        legacyNote: null,
      },
      author: "elsewhere",
    });
    const s = await w.set();
    expect(s).toMatchObject({
      decisionState: "decided",
      decisionSource: "typed",
      decisionHeads: [],
      foreignRevisions: 1,
    });
    expect(s.decision).toMatchObject({ kind: "legacy", receipt: "mural-convention:review-note" });
    expect(s.decision?.id).toBe(`note:${s.decision?.seq}`);
    // A fresh typed root for the LAUNCH roster is accepted; it then wins over the legacy note.
    expect(await w.post(decision({ rationale: "typed now" }))).toMatchObject({ ok: true });
    const after = await w.set();
    expect(after.decision).toMatchObject({ kind: "typed", rationale: "typed now" });
    expect(after.lateLegacy).toBeUndefined();
  }, 60_000);

  it("a late, never-imported JOIN note newer than the typed head is divergence: withheld, listed dashed, settled by a fresh decision", async () => {
    const w = world();
    expect(await w.post(decision())).toMatchObject({ ok: true });
    const head = w.typed().heads[0] as string;
    w.legacyJoin(["drop", "keep"]);
    const s = await w.set();
    const late = w.joinNotes()[0];
    expect(s).toMatchObject({ decisionState: "conflict", decisionHeads: [head] });
    expect(s.decision).toBeUndefined();
    expect(s.lateLegacy?.map((l) => l.seq)).toEqual([late?.n]);
    expect(s.decisionProblem).toMatch(/newer than its typed decision/);
    expect(await w.post(decision({ parents: [head], rationale: "re-decided" }))).toMatchObject({
      ok: true,
    });
    const after = await w.set();
    expect(after).toMatchObject({ decisionState: "decided" });
    expect(after.decision).toMatchObject({ kind: "typed", rationale: "re-decided" });
    expect(after.lateLegacy).toBeUndefined();
  }, 60_000);

  it("an unreadable typed history is unavailable: a legacy note never stands in, and Join refuses", async () => {
    const w = world({
      mu: (m) => ({
        ...m,
        readDecisionSet: async () => ({
          health: { status: "io_error", message: "disk on fire" },
          data: null,
        }),
      }),
    });
    w.legacyJoin(["keep", "drop"]);
    const s = await w.set();
    expect(s).toMatchObject({ decisionState: "unavailable", decisionHeads: [] });
    expect(s.decision).toBeUndefined();
    expect(s.decisionProblem).toMatch(/disk on fire/);
    const r = await w.post(decision());
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(w.typed().revisions).toEqual([]);
    expect(w.joinNotes()).toHaveLength(1);
  }, 60_000);

  it("capability mismatch: the CLI writes another DB, so Join refuses (no downgrade, no dual write)", async () => {
    const other = join(realpathSync(mkTmp("mural-s4c-other-")), "mu.db");
    openDb({ path: other }).close();
    const w = world({ cliEnv: { MU_DB_PATH: other } });
    const r = await w.post(decision());
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/writes .* but mural reads/);
    expect(w.typed().revisions).toEqual([]);
    expect(w.joinNotes()).toEqual([]);
  }, 60_000);
});

const LEGACY_MU = "/Users/mtrojer/hacking/crew/mu/dist/cli.js";
const legacyMu = (() => {
  if (!existsSync(LEGACY_MU)) return null;
  try {
    execFileSync(LEGACY_MU, ["decision", "capabilities", "--json"], { stdio: "pipe" });
    return null; // knows the verb: not a legacy binary
  } catch (err) {
    return /unknown command 'decision'/.test(String((err as { stdout?: string }).stdout))
      ? LEGACY_MU
      : null;
  }
})();

describe("S4c server: a v14 legacy pair keeps JOIN [v1] notes (dashed)", () => {
  it.skipIf(legacyMu === null)(
    "a structured Join is written as a JOIN note; its parent note:<seq> becomes supersedes",
    async () => {
      const dir = realpathSync(mkTmp("mural-s4c-v14-"));
      const env = {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        MU_DB_PATH: join(dir, "mu.db"),
        MU_STATE_DIR: dir,
        MU_SYNC_DIR: join(dir, "sync"),
      };
      const old = (...a: string[]) =>
        execFileSync(legacyMu as string, a, { env, stdio: "pipe", encoding: "utf8" });
      old("workstream", "init", "w", "--json");
      old("task", "add", "g", "-w", "w", "--title", "Goal", "--json");
      const D1 = "delegate:c1";
      const D2 = "delegate:c2";
      const launch = formatLaunch({
        set: "s1",
        kind: "wave",
        source: "task:w/g",
        checkout: { kind: "none" },
        slots: [D1, D2],
      });
      old("task", "note", "g", "-w", "w", "--author", "mural", launch);
      const mu = createMuAdapter({ dbPath: env.MU_DB_PATH });
      const f = fakes();
      const projector = createProjector({
        mu,
        murmur: f.murmur,
        session: f.session,
        actions: createCliActions({ env, muBin: legacyMu as string }),
        env: {},
        delegateSessionsDir: mkTmp("mural-s4c-ds-"),
      });
      closers.push(() => projector.close());
      const app = createApp({ projector });
      const post = async (body: Body) =>
        postTo(app, "/api/actions/join", { workstream: "w", task: "g", ...body });
      const set = async () => {
        const g = await projector.goal("w", "g");
        return (g.ok ? g.data.sets?.[0] : undefined) as GoalSet;
      };
      expect(await set()).toMatchObject({
        decisionState: "undecided",
        decisionSource: "legacy",
        decisionHeads: [],
      });
      const disp = (v1: string, v2: string) => [
        { ref: D1, verdict: v1, reason: "" },
        { ref: D2, verdict: v2, reason: "" },
      ];
      const first = { setId: "s1", parents: [], evidence: [], rationale: "first" };
      expect(await post({ ...first, dispositions: disp("keep", "drop") })).toMatchObject({
        ok: true,
      });
      const s = await set();
      expect(s.decision).toMatchObject({ kind: "legacy", receipt: "mural-convention:review-note" });
      expect(s.decisionHeads).toEqual([s.decision?.id]);
      expect(s.decision?.id).toBe(`note:${s.decision?.seq}`);
      // The next decision names it: written as `supersedes=<seq>`.
      expect(
        await post({
          ...first,
          parents: s.decisionHeads,
          rationale: "second",
          dispositions: disp("drop", "keep"),
        }),
      ).toMatchObject({ ok: true });
      const s2 = await set();
      expect(s2.decision).toMatchObject({ kind: "legacy", rationale: "second" });
      const notes = JSON.parse(old("task", "notes", "g", "-w", "w", "--json")) as {
        data: { notes?: { content: string }[] } | { content: string }[];
      };
      const all = JSON.stringify(notes);
      expect(all).toContain(`JOIN [v1] set=s1 supersedes=${s.decision?.seq}`);
      // A stale parent is refused.
      expect(
        await post({ ...first, parents: ["note:999"], dispositions: disp("keep", "keep") }),
      ).toMatchObject({ ok: false, code: "refused" });
    },
    60_000,
  );
});

// ---- client ---------------------------------------------------------------------------------

class MemStorage {
  #m = new Map<string, string>();
  getItem(k: string) {
    return this.#m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.#m.set(k, String(v));
  }
}
Object.defineProperty(globalThis, "localStorage", { value: new MemStorage(), configurable: true });

const H1 = "1".repeat(64);
const H2 = "2".repeat(64);
const typedDecision = (id: string, rationale: string): GoalDecision => ({
  id,
  kind: "typed",
  hlc: "001764000000000.000000.m",
  author: "mural",
  entries: [
    { verdict: "keep", ref: A, reason: "" },
    { verdict: "drop", ref: B, reason: "" },
  ],
  rationale,
  receipt: "mu:decision_sets",
});
const baseSet = (over: Partial<GoalSet> = {}): GoalSet => ({
  id: "s1",
  kind: "subtasks",
  source: "task:w/g",
  noteSeq: 1,
  receipt: "mural-convention:launch-note",
  slots: [
    { ref: A, observed: true, via: "task", taskKey: "w/a", state: "closed" },
    { ref: B, observed: true, via: "task", taskKey: "w/b", state: "closed" },
  ],
  decisionState: "undecided",
  decisionHeads: [],
  decisionSource: "typed",
  ...over,
});

async function render(node: React.ReactNode) {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
}
const q = (s: string) => document.querySelector(s) as HTMLElement | null;
const key = (k: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
const typeIn = (label: string, value: string) =>
  act(async () => {
    const el = document.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("S4c JoinReview: structured, reconciling, refusing blank rationale", () => {
  const mountReview = async (set: GoalSet) => {
    const posts: { path: string; body: Body }[] = [];
    const post = async (path: string, body: unknown): Promise<ActionResult> => {
      posts.push({ path, body: body as Body });
      return { ok: true, code: "ok" };
    };
    await render(<JoinReview workstream="w" goal="g" set={set} onClose={() => {}} post={post} />);
    return posts;
  };
  const recordBtn = () => q("[data-join-record]") as HTMLButtonElement;

  it("conflict: a clear reconcile banner; `a` and the button wait for a full partition and a rationale; parents are every head", async () => {
    const posts = await mountReview(
      baseSet({
        decisionState: "conflict",
        decisionHeads: [H1, H2],
        decisionConflict: [typedDecision(H1, "x"), typedDecision(H2, "y")],
      }),
    );
    expect(q("[data-join-conflict]")?.textContent).toMatch(/2 head/);
    expect(document.querySelectorAll("[data-join-conflict-head]")).toHaveLength(2);
    await key("y");
    await key("j");
    await key("n");
    // Complete, but no rationale: disabled, and `a` posts nothing.
    expect(recordBtn().disabled).toBe(true);
    expect(recordBtn().title).toMatch(/rationale/);
    await key("a");
    expect(posts).toHaveLength(0);
    await typeIn("Rationale", "   ");
    expect(recordBtn().disabled).toBe(true);
    await typeIn("Rationale", "reconciled");
    expect(recordBtn().disabled).toBe(false);
    await key("a");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]?.path).toBe("join");
    expect(posts[0]?.body).toEqual({
      workstream: "w",
      task: "g",
      setId: "s1",
      parents: [H1, H2],
      dispositions: [
        { verdict: "keep", ref: A, reason: "" },
        { verdict: "drop", ref: B, reason: "" },
      ],
      evidence: [],
      rationale: "reconciled",
    });
    expect(posts[0]?.body.text).toBeUndefined();
    expect(q("[data-join-result]")?.textContent).toContain("recorded in mu (typed decision)");
    // s4mural_fix (client review #4): a typed record is a solid mu record, not a dashed note.
    expect(q("[data-join-result]")?.className).toContain("border-solid");
    expect(q("[data-join-result]")?.className).not.toContain("border-dashed");
  });

  it("unavailable: nothing records, whatever is decided", async () => {
    const posts = await mountReview(
      baseSet({ decisionState: "unavailable", decisionProblem: "disk on fire" }),
    );
    expect(q("[data-join-unavailable]")?.textContent).toContain("disk on fire");
    await key("y");
    await key("j");
    await key("y");
    await typeIn("Rationale", "r");
    expect(recordBtn().disabled).toBe(true);
    await key("a");
    expect(posts).toHaveLength(0);
  });

  it("a typed prior decision is solid and named by id; a legacy one dashed", async () => {
    await mountReview(
      baseSet({ decisionState: "decided", decisionHeads: [H1], decision: typedDecision(H1, "x") }),
    );
    const typed = q("[data-join-prior]");
    expect(typed?.getAttribute("data-join-prior")).toBe("typed");
    expect(typed?.className).toContain("border-solid");
    expect(typed?.className).not.toContain("border-dashed");
    expect(typed?.textContent).toContain(H1.slice(0, 12));
    act(() => root?.unmount());
    root = null;
    await mountReview(
      baseSet({
        decisionSource: "legacy",
        decisionState: "decided",
        decisionHeads: ["note:4"],
        decision: {
          id: "note:4",
          kind: "legacy",
          seq: 4,
          entries: [],
          rationale: "",
          receipt: "mural-convention:review-note",
        },
      }),
    );
    const legacy = q("[data-join-prior]");
    expect(legacy?.getAttribute("data-join-prior")).toBe("legacy");
    expect(legacy?.className).toContain("border-dashed");
  });
});

describe("S4c SetCardRow: typed decision ids, solid typed / dashed legacy", () => {
  const goal = (set: GoalSet): GoalData => ({
    goalKey: "w/g",
    workstream: "w",
    id: "g",
    title: "Goal",
    status: "OPEN",
    nodes: [],
    edges: [],
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [],
    sets: [set],
    provenance: [],
    liveOwners: {},
  });

  it("new evidence on a typed decision names its content id, never #undefined", async () => {
    const decided = baseSet({
      decisionState: "decided",
      decisionHeads: [H1],
      decision: typedDecision(H1, "x"),
    });
    const moved = {
      ...decided,
      slots: decided.slots.map((s) => ({ ...s, state: "open" })),
    };
    const seen = { "w/g/s1": { id: H1, evidence: "stale" } };
    const [card] = setCards(goal(moved), seen);
    expect(card?.reason).toBe("new_evidence");
    await render(<SetCardRow card={card as never} current={false} onJoin={() => {}} />);
    const li = q("[data-set-card]");
    expect(li?.getAttribute("data-decision-id")).toBe(H1);
    expect(li?.getAttribute("data-decision-kind")).toBe("typed");
    expect(li?.className).toContain("border-solid");
    expect(li?.textContent).toContain(H1.slice(0, 12));
    expect(li?.textContent).not.toContain("undefined");
  });

  it("a legacy decision card is dashed; a conflict set gets a reconcile card", async () => {
    const legacy = baseSet({
      decisionSource: "legacy",
      decisionState: "decided",
      decisionHeads: ["note:7"],
      decision: {
        id: "note:7",
        kind: "legacy",
        seq: 7,
        entries: [],
        rationale: "",
        receipt: "mural-convention:review-note",
      },
    });
    const [card] = setCards(goal(legacy), { "w/g/s1": { id: "note:7", evidence: "stale" } });
    await render(<SetCardRow card={card as never} current={false} onJoin={() => {}} />);
    expect(q("[data-set-card]")?.className).toContain("border-dashed");
    expect(q("[data-set-card]")?.textContent).toContain("note #7");
    const conflict = baseSet({
      decisionState: "conflict",
      decisionHeads: [H1, H2],
      decisionConflict: [typedDecision(H1, "x"), typedDecision(H2, "y")],
    });
    expect(setCards(goal(conflict), {}).map((c) => c.reason)).toEqual(["conflict"]);
    expect(setCards(goal(baseSet({ decisionState: "unavailable" })), {})[0]?.reason).toBe(
      "unavailable",
    );
  });
});

describe("S4c ProvenanceBands: declared action context apart from the session and its role", () => {
  // s4mural_fix (client review #2): one `mu task close` is two ops (update + close note) with the
  // same intent, task, millisecond and turn; their HLCs tell them apart.
  it("two ops of one multi-op verb: one chip each, unique keys (by HLC and machine)", async () => {
    const op = (hlc: string): Provenance => ({
      sessionKey: "pi:01a216a7-30ad-71c7-a551-ffc2af6e74de",
      turnId: "e1",
      taskKey: "w/a",
      verb: "task.close",
      at: "2026-11-30T00:00:00Z",
      receipt: { source: "mu:ops", precision: "tool_call", durability: "durable" },
      hlc,
      machineId: "m1",
    });
    const prov = [op("001764000000000.000000.m1"), op("001764000000000.000001.m1")];
    const bands = buildBands(prov);
    expect(bands[0]?.verbs.map((v) => [v.hlc, v.machineId])).toEqual([
      ["001764000000000.000000.m1", "m1"],
      ["001764000000000.000001.m1", "m1"],
    ]);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await render(<ProvenanceBands bands={bands} />);
    const dupes = errors.mock.calls.filter((c) => String(c[0]).includes("same key"));
    errors.mockRestore();
    expect(dupes).toEqual([]);
    expect(document.querySelectorAll('[data-band-verb="task.close"]')).toHaveLength(2);
  });

  it("initiator / on behalf of / origin render as a declared, dashed chip beside the verb", async () => {
    const prov: Provenance[] = [
      {
        sessionKey: "pi:01a216a7-30ad-71c7-a551-ffc2af6e74de",
        turnId: "e1",
        taskKey: "w/a",
        verb: "task.note",
        at: "2026-11-30T00:00:00Z",
        role: "orchestrator",
        receipt: { source: "mu:ops", precision: "tool_call", durability: "durable" },
        actionContext: {
          actionId: "0f8e3b9a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
          initiator: "mural:inst-1",
          onBehalfOf: "user:alice",
          origin: { kind: "task", task: "w/g" },
        },
      },
      {
        sessionKey: "pi:01a216a7-30ad-71c7-a551-ffc2af6e74de",
        taskKey: "w/b",
        verb: "task.claim",
        at: "2026-11-30T00:00:01Z",
        receipt: { source: "mu:ops", precision: "entity", durability: "durable" },
      },
    ];
    await render(<ProvenanceBands bands={buildBands(prov)} />);
    const chips = document.querySelectorAll("[data-band-action]");
    expect(chips).toHaveLength(1);
    const chip = chips[0] as HTMLElement;
    expect(chip.getAttribute("data-band-action")).toBe("0f8e3b9a-1c2d-4e5f-8a9b-0c1d2e3f4a5b");
    expect(chip.querySelector("[data-action-initiator]")?.textContent).toBe("mural:inst-1");
    expect(chip.querySelector("[data-action-on-behalf-of]")?.textContent).toBe("user:alice");
    expect(chip.querySelector("[data-action-origin]")?.textContent).toBe("task:w/g");
    expect(chip.className).toContain("border-dashed");
    // The session chip and the role are mu's provenance, not merged into the declared action.
    expect(q("[data-band-session]")?.textContent).toBe("pi:01a216a7-30ad-71c7-a551-ffc2af6e74de");
    expect(chip.textContent).not.toContain("pi:01a216a7");
    expect(q("[data-band-role]")?.textContent).toBe("as orchestrator");
    expect(chip.textContent).not.toContain("orchestrator");
  });
});
