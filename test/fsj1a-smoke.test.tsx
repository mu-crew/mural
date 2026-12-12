// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// smoke_fsj1a: one integrated walk over the Slice 1a seams where round-2 fixes broke their
// neighbours. Seam 1 is client-only (fixture fetch, as in ui-join-fix2): its peek needs a pi
// session file the projector resolves from a pane, which the stack has none of (the stacked
// Esc / v cases are in ui-fix5-client). Seams 2-5 run the real projector + Hono app over
// in-memory mu fakes, a real git repo and (seam 3) a real mu DB; mu moving is `s.tick()` on
// the mounted <App/> (the projector's real snapshot frame: every workstream's latestSeq, moved
// by `s.bump(ws)` or a real mu DB write), never a remount. Seam 6 moves mu outside w only.

import {
  addBlockEdge,
  addTask,
  claimTask,
  closeTask,
  deleteAgent,
  emitEvent,
  ensureWorkstream,
  finishDelegate,
  insertAgent,
  markDelegate,
  openDb,
  registerDelegateCall,
} from "@mu-crew/mu";
import { act } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import type { MuResult } from "../src/server/adapters/mu.js";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import type { CloseRecord } from "../src/server/landing.js";
import { formatJoin, formatLaunch } from "../src/shared/conventions.js";
import type { ConversationTree, GoalData, GoalSet, TurnNode } from "../src/shared/types";
import { OK } from "./fakes.js";
import {
  click,
  key,
  keys,
  landingRepo,
  mount,
  q,
  settle,
  stack,
  stubEventSource,
  type,
  unmount,
  until,
} from "./fsj1a-stack.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  stubEventSource();
  window.location.hash = "#/goal/w/g";
});
afterEach(async () => {
  await unmount();
  for (const c of closers.splice(0)) c();
  vi.unstubAllGlobals();
});

const tally = (set: string) => q(`[data-set="${set}"] [data-set-tally]`)?.textContent ?? "";
const progress = () => q("[data-join-progress]")?.textContent ?? "";
const unitEl = (k: string) => q(`[data-landing-unit="${k}"]`);
const closeDialog = () => q("[data-write-modal=close]");
const brush = (k: string) => click(`[data-outline-row="${k}"]`);
const launch = (set: string, slots: string[]) =>
  formatLaunch({ set, kind: "subtasks", source: "task:w/g", checkout: { kind: "none" }, slots });
const mural = (seq: number, text: string, kind = "note") => ({
  seq,
  kind,
  author: "mural",
  at: "",
  text,
});
async function attest(unit: string, landed: string, source: string) {
  await brush(unit);
  await key("L");
  expect(q("[data-write-modal=attest]")).not.toBeNull();
  await type("Landed sha", landed);
  await type("Source sha", source);
  await click("[data-write-modal=attest] [data-submit]");
  await until(
    () => !!q("[data-write-modal=attest] [role=status], [data-write-modal=attest] [role=alert]"),
  );
  expect(q("[data-write-modal=attest] [role=status]")?.textContent).toBeTruthy();
  const before = q(`[data-landing-unit="${unit}"]`)?.getAttribute("data-rung");
  await key("Escape");
  await until(() => q(`[data-landing-unit="${unit}"]`)?.getAttribute("data-rung") !== before);
}
async function setTarget(repo: string, ref: string) {
  await type("Landing repo", repo);
  await type("Landing target ref", ref);
  await until(() => q("[data-landing-target]")?.textContent?.includes(`${repo}:${ref}`) === true);
}

// ---- seam 1 fixtures (client-only; same shapes as ui-join-fix2) -------------------------

const FORK = (i: number) => `pi:0000000${i}-0000-0000-0000-000000000000`;
const SRC = FORK(9);
const forkSet = (): GoalSet => ({
  id: "forks",
  kind: "fork",
  source: `thread:${SRC}@e1`,
  noteSeq: 2,
  receipt: "mural-convention:launch-note",
  slots: Array.from({ length: 3 }, (_, i) => ({
    ref: `thread:${FORK(i)}`,
    observed: true,
    via: "parentSession" as const,
    state: "forked",
    sessionKey: FORK(i),
  })),
});
const forkGoal = (): GoalData =>
  ({
    goalKey: "w/g",
    workstream: "w",
    id: "g",
    title: "G",
    status: "OPEN",
    nodes: [
      {
        key: "w/g",
        id: "g",
        title: "G",
        kind: "task",
        status: "OPEN",
        substate: "",
        owner: null,
        model: null,
        unblocksCount: 0,
        sessionBindings: [{ sessionKey: SRC, harness: "pi", active: true }],
        branchCount: 0,
      },
    ],
    edges: [],
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
    sets: [forkSet()],
  }) as unknown as GoalData;
const turn = (id: string, parentId: string | null, o: Partial<TurnNode> = {}): TurnNode => ({
  id,
  parentId,
  role: "assistant",
  text: `text ${id}`,
  headings: [],
  toolCalls: [],
  timestamp: "2026-11-26T08:00:00Z",
  ...o,
});
const tree = (sessionKey: string): ConversationTree => ({
  sessionKey,
  harness: "pi",
  capability: "tree",
  resolution: "ctl",
  rootIds: ["u1"],
  activeLeafId: "a2",
  nodes: {
    u1: turn("u1", null, { role: "user", text: "q" }),
    a1: turn("a1", "u1", { text: "first answer" }),
    u2: turn("u2", "a1", { role: "user", text: "more" }),
    a2: turn("a2", "u2", { text: "later answer" }),
  },
  branchPoints: [],
});
function stubClientFetch() {
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.startsWith("/api/sessions/"))
      return json(tree(decodeURIComponent(url.slice("/api/sessions/".length).split("/")[0] ?? "")));
    if (url === "/api/goals" || url.startsWith("/api/goals?")) return json([]);
    if (url.includes("/landing")) return json({ detached: [], units: [], guard: { ok: true } });
    if (url === "/api/goals/w/g") return json(forkGoal());
    return json({}, 404);
  });
}

describe("seam 1: keyboard layers over an open Join Review (<App/>)", () => {
  it("g-chords / u stand down; a peek owns j/y and closes first; help closes before the review", async () => {
    stubClientFetch();
    await mount(<App />);
    expect(q("[data-goal-view]")).not.toBeNull();
    await key("v");
    expect(q('[data-join-review="forks"]')).not.toBeNull();
    await key("y");
    expect(progress()).toContain("1/3 decided");
    for (const chord of [["g", "n"], ["g", "g"], ["g", "a"], ["g", "o"], ["u"]]) {
      await keys(...chord);
      await settle();
      expect(window.location.hash).toMatch(/^#\/goal\/w\/g/);
      expect(q("[data-join-review]")).not.toBeNull();
    }
    expect(progress()).toContain("1/3 decided");

    // A thread peek opened over the review (double-click the Goal's row: it has a live session).
    const cursor = () => q('[data-join-row][aria-current="true"]')?.getAttribute("data-join-row");
    const before = cursor();
    await act(() =>
      q('[data-outline-row="w/g"]')?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })),
    );
    await settle();
    expect(q("[data-peek]")).not.toBeNull();
    await key("j");
    expect(q('[data-peek] [data-active="true"]')).not.toBeNull();
    expect(cursor()).toBe(before);
    await key("y");
    expect(progress()).toContain("1/3 decided");
    await key("Escape"); // ThreadView: clears its active item
    await key("Escape");
    expect(q("[data-peek]")).toBeNull();
    expect(q("[data-join-review]")).not.toBeNull();
    expect(progress()).toContain("1/3 decided");

    // Help over the review: Esc closes help first, the review stays (with its decision).
    await key("?");
    expect(q('[role=dialog][aria-label="Keyboard shortcuts"]')).not.toBeNull();
    await key("Escape");
    expect(q('[role=dialog][aria-label="Keyboard shortcuts"]')).toBeNull();
    expect(q("[data-join-review]")).not.toBeNull();
    expect(progress()).toContain("1/3 decided");
    await key("Escape");
    expect(q("[data-join-review]")).toBeNull();
  });
});

describe("seam 2: one landing read feeds the Landing panel and the set-row tally", () => {
  it("typing a target and recording L update both (real app, real git)", async () => {
    const g = landingRepo();
    const s = stack({
      tasks: [{ id: "a", status: "CLOSED", substate: "done" }],
      goalNotes: [mural(1, launch("s1", ["task:w/a"]))],
    });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    expect(q('[data-landing-target="unknown"]')).not.toBeNull();
    expect(tally("s1")).toContain("landed unknown");

    await setTarget(g.repo, "main");
    expect(q("[data-landing-target]")?.textContent).toContain(`${g.repo}:main`);
    expect(unitEl("w/a")?.getAttribute("data-rung")).toBe("unverified");
    expect(tally("s1")).toContain("0 landed");

    await attest("w/a", g.merged, g.feat);
    expect(s.f.calls).toContain("landed:w/a");
    expect(unitEl("w/a")?.getAttribute("data-rung")).toBe("attested");
    expect(tally("s1")).toContain("1 landed");
  });
});

type CloseReader = (ws: string, id: string) => Promise<MuResult<CloseRecord | null>>;

/** A mu DB where merger_1 claimed merge_x and closed: with mu 6's landing payload, or in prose. */
function muCloseDb(o: { landing: Record<string, unknown> | null }) {
  const path = `${mkTmp("mural-smoke-mu-")}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  addTask(db, { localId: "merge_x", workstream: "w", title: "merge" });
  insertAgent(db, { name: "merger_1", workstream: "w", paneId: "%1" });
  emitEvent(db, "w", "agent.spawn", "agent spawn merger_1 (cli=pi, pane=%1)", "op"); // mu agent spawn's op
  return {
    async close() {
      await claimTask(db, "merge_x", { workstream: "w", agentName: "merger_1" });
      closeTask(db, "merge_x", { workstream: "w", evidence: "merged" });
      deleteAgent(db, "merger_1", "w");
      emitEvent(
        db,
        "w",
        "agent.close",
        o.landing
          ? JSON.stringify({ text: "x", name: "merger_1", landing: o.landing })
          : "agent close merger_1 (pane=%1)",
        "system",
      );
      db.close();
      const a = createMuAdapter({ dbPath: path });
      closers.push(() => a.close());
      return a;
    },
  };
}

describe("seam 3: merge_* landing across `mu agent close`", () => {
  it("live worktree: solid landed; after a mu 6 close: still solid and C allowed", async () => {
    const g = landingRepo();
    let closeRecord: CloseReader = async () => ({ health: OK, data: null });
    const s = stack({
      tasks: [{ id: "merge_x", status: "CLOSED", substate: "done", owner: "merger_1" }],
      worktrees: { merger_1: { path: g.worktree, root: g.repo, base: g.base } },
      closeRecord: (ws, id) => closeRecord(ws, id),
    });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    await s.tick(); // the SSE stream's first frame, as on connect
    await setTarget(g.repo, "main");
    expect(unitEl("w/merge_x")?.getAttribute("data-rung")).toBe("landed");
    expect(unitEl("w/merge_x")?.className).not.toContain("border-dashed");
    expect(unitEl("w/merge_x")?.getAttribute("title")).toContain("(worktree)");
    expect(q("[data-close-refused]")).toBeNull();

    // `mu agent close merger_1` (mu 6): the owner is gone, mu recorded the landing.
    const mu = await muCloseDb({
      landing: {
        repo_root: g.repo,
        target_ref: "refs/heads/main",
        base_sha: g.base,
        head_sha: g.feat,
        preserved_ref: null,
      },
    }).close();
    closeRecord = async (ws: string, id: string) =>
      (await mu.readCloseRecord?.(ws, id)) ?? { health: OK, data: null };
    const t = s.tasks.get("merge_x");
    if (t) t.owner = null;
    // mu moved in w: the mounted App's refresh advances (no remount); the landing read follows.
    s.bump("w");
    await s.tick();
    await until(() => unitEl("w/merge_x")?.getAttribute("title")?.includes("(close)") === true);
    expect(unitEl("w/merge_x")?.getAttribute("data-rung")).toBe("landed");
    expect(unitEl("w/merge_x")?.className).not.toContain("border-dashed");

    await key("C");
    expect(closeDialog()).not.toBeNull();
    expect(q("[data-close-refused]")).toBeNull();
    await type("Evidence", "smoke");
    await click("[data-write-modal=close] [data-submit]");
    await until(() => !!closeDialog()?.querySelector("[role=status], [role=alert]"));
    expect(closeDialog()?.querySelector("[role=status]")).not.toBeNull();
    expect(s.f.calls.filter((c) => c.startsWith("close:"))).toHaveLength(1);
  });

  it("pre-mu-6 close (no landing record): dashed, C refused; L attest, then C allowed", async () => {
    const g = landingRepo();
    const mu = await muCloseDb({ landing: null }).close();
    const s = stack({
      tasks: [{ id: "merge_x", status: "CLOSED", substate: "done", owner: null }],
      closeRecord: async (ws, id) =>
        (await mu.readCloseRecord?.(ws, id)) ?? { health: OK, data: null },
    });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    await setTarget(g.repo, "main");
    const u = unitEl("w/merge_x");
    expect(u?.getAttribute("data-rung")).toBe("unverified");
    expect(u?.className).toContain("border-dashed");
    expect(u?.textContent).toContain("closed before mu recorded landing");

    await key("C");
    expect(closeDialog()?.querySelector("[data-close-refused]")).not.toBeNull();
    expect(closeDialog()?.querySelector("[data-submit]")).toBeNull();
    // and the server refuses the same close
    expect(
      await s.post("close", {
        workstream: "w",
        task: "g",
        evidence: "x",
        repo: g.repo,
        target: "main",
      }),
    ).toMatchObject({ ok: false, code: "refused" });
    await key("Escape");
    await settle();
    expect(closeDialog()).toBeNull();

    await attest("w/merge_x", g.merged, g.feat);
    expect(unitEl("w/merge_x")?.getAttribute("data-rung")).toBe("attested");
    expect(q("[data-close-refused]")).toBeNull();
    await key("C");
    expect(closeDialog()?.querySelector("[data-close-refused]")).toBeNull();
    await type("Evidence", "smoke");
    await click("[data-write-modal=close] [data-submit]");
    await until(() => !!closeDialog()?.querySelector("[role=status], [role=alert]"));
    expect(closeDialog()?.querySelector("[role=status]")).not.toBeNull();
    expect(s.f.calls.filter((c) => c.startsWith("close:"))).toHaveLength(1);
  });
});

describe("seam 3b: a wave finishes on the mounted App, then C", () => {
  it("C is refused while the wave runs, and allowed once the refresh shows it done", async () => {
    const call = {
      callId: "c1",
      task: "d-c1",
      workstream: "scratch",
      caller: "pi:00000000-0000-0000-0000-00000000000a",
      state: "running",
      wave: "w1",
      record: { workstream: "w", task: "a", label: null },
      request: { label: "judge" },
      verdict: null as string | null,
    };
    const s = stack({
      tasks: [{ id: "a", status: "CLOSED", substate: "done" }],
      delegates: [call],
    });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    await s.tick(); // the SSE stream's first frame, as on connect
    await until(() => !!q("[data-close-refused]"));
    expect(q("[data-close-refused]")?.textContent).toContain("wave w1 is still running");

    call.state = "done";
    call.verdict = "CONFIRMED";
    s.bump("scratch"); // the call lives in scratch: only scratch's latestSeq moves
    await s.tick();
    await until(() => !q("[data-close-refused]"));
    await key("C");
    expect(closeDialog()?.querySelector("[data-close-refused]")).toBeNull();
    await type("Evidence", "wave done");
    await click("[data-write-modal=close] [data-submit]");
    await until(() => !!closeDialog()?.querySelector("[role=status], [role=alert]"));
    expect(closeDialog()?.querySelector("[role=status]")).not.toBeNull();
    expect(s.f.calls.filter((c) => c.startsWith("close:"))).toHaveLength(1);
  });
});

/** A live (open) mu DB with workstreams w and scratch, and a read-only adapter over it. */
function muLive() {
  const dir = mkTmp("mural-smoke-mu-");
  const path = `${dir}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  ensureWorkstream(db, "scratch");
  addTask(db, { localId: "g", workstream: "w", title: "g" });
  const mu = createMuAdapter({ dbPath: path });
  closers.push(() => {
    mu.close();
    db.close();
  });
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    MU_DB_PATH: path,
    MU_STATE_DIR: dir,
  };
  /** Task `id` blocks the Goal w/g. */
  const blocker = (id: string, title = id) => {
    addTask(db, { localId: id, workstream: "w", title });
    addBlockEdge(db, "w", "g", id);
  };
  return { db, mu, env, blocker };
}
const seqOf = async (mu: ReturnType<typeof createMuAdapter>, ws: string) =>
  (await mu.readOverview()).data?.workstreams.find((w) => w.name === ws)?.latestSeq;

describe("seam 6: mu moves outside the Goal's workstream (real mu DB, mounted <App/>)", () => {
  it("a scratch-only delegate refuse, then finish (--no-record), moves the C guard", async () => {
    const { db, mu, env, blocker } = muLive();
    blocker("a");
    closeTask(db, "a", { workstream: "w", evidence: "done" });
    const caller = "pi:00000000-0000-0000-0000-00000000000a";
    const call = (callId: string, wave: string) =>
      registerDelegateCall(db, {
        callId,
        caller,
        workstream: "scratch",
        wave,
        request: { text: "judge", label: callId },
        record: { workstream: "w", task: "a" },
        state: "starting",
      });
    call("c1", "w1");
    markDelegate(db, "c1", "running");
    call("c2", "w2");
    const s = stack({ tasks: [], mu, muEnv: env });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    await s.tick();
    await until(() => q("[data-close-refused]")?.textContent?.includes("wave w2") === true);
    expect(q("[data-close-refused]")?.textContent).toContain("wave w1 is still running");
    const w0 = await seqOf(mu, "w");

    // The starting call is refused (it parks its task): a settled state, written in scratch only.
    // (queued -> refused parks nothing, so mu's latestSeq does not move at all: no key can see
    // it; the client keeps refusing C until the next move, the safe direction.)
    markDelegate(db, "c2", "refused");
    await s.tick();
    await until(() => !q("[data-close-refused]")?.textContent?.includes("wave w2"));
    expect(q("[data-close-refused]")?.textContent).toContain("wave w1 is still running");

    // `mu delegates finish --no-record`: the judged task is untouched; only scratch moves.
    finishDelegate(db, "c1", { outcome: "done", text: "fine", author: "d1", record: false });
    expect(await seqOf(mu, "w")).toBe(w0);
    await s.tick();
    await until(() => !q("[data-close-refused]"));
    await key("C");
    expect(closeDialog()).not.toBeNull();
    expect(closeDialog()?.querySelector("[data-close-refused]")).toBeNull();
    expect(closeDialog()?.querySelector("[data-submit]")).not.toBeNull();
  });

  it("a namesake `agent close` in another workstream turns a solid landed merge_x dashed", async () => {
    const g = landingRepo();
    const { db, mu, env, blocker } = muLive();
    blocker("merge_x", "merge");
    insertAgent(db, { name: "merger_1", workstream: "w", paneId: "%1" });
    emitEvent(db, "w", "agent.spawn", "agent spawn merger_1 (cli=pi, pane=%1)", "op"); // mu agent spawn's op
    await claimTask(db, "merge_x", { workstream: "w", agentName: "merger_1" });
    closeTask(db, "merge_x", { workstream: "w", evidence: "merged" });
    deleteAgent(db, "merger_1", "w");
    const landing = {
      repo_root: g.repo,
      target_ref: "refs/heads/main",
      base_sha: g.base,
      head_sha: g.feat,
      preserved_ref: null,
    };
    emitEvent(
      db,
      "w",
      "agent.close",
      JSON.stringify({ text: "x", name: "merger_1", landing }),
      "system",
    );
    const s = stack({ tasks: [], mu, muEnv: env });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    await s.tick();
    await setTarget(g.repo, "main");
    await until(() => unitEl("w/merge_x")?.getAttribute("title")?.includes("(close)") === true);
    expect(unitEl("w/merge_x")?.getAttribute("data-rung")).toBe("landed");
    expect(unitEl("w/merge_x")?.className).not.toContain("border-dashed");
    expect(q("[data-close-refused]")).toBeNull();
    const w0 = await seqOf(mu, "w");

    // Another workstream's merger_1 closes: the close op names no workstream (mu #17), so the
    // record for w/merge_x is ambiguous and the server stops proving it. Only x moves.
    ensureWorkstream(db, "x");
    insertAgent(db, { name: "merger_1", workstream: "x", paneId: "%2" });
    emitEvent(db, "x", "agent.spawn", "agent spawn merger_1 (cli=pi, pane=%2)", "op"); // mu agent spawn's op
    deleteAgent(db, "merger_1", "x");
    emitEvent(db, "x", "agent.close", JSON.stringify({ text: "y", name: "merger_1" }), "system");
    expect(await seqOf(mu, "w")).toBe(w0);
    await s.tick();
    await until(() => unitEl("w/merge_x")?.getAttribute("data-rung") !== "landed");
    expect(unitEl("w/merge_x")?.className).toContain("border-dashed");
    expect(q("[data-close-refused]")).not.toBeNull();
  });
});

const join1 = (verdicts: ("keep" | "drop")[], supersedes?: number) =>
  formatJoin({
    set: "s1",
    ...(supersedes !== undefined ? { supersedes } : {}),
    entries: ["task:w/a", "task:w/b"].map((ref, i) => ({
      verdict: verdicts[i] ?? "keep",
      ref,
      reason: "",
    })),
    evidence: [],
    rationale: "none given",
  });

describe("seam 4: a non-code Goal closes without a landing target", () => {
  it("done docs blocker + decided JOIN, no merge task, no target: C opens with Close enabled", async () => {
    const s = stack({
      tasks: [{ id: "docs", status: "CLOSED", substate: "done" }],
      goalNotes: [
        mural(1, launch("s1", ["task:w/docs"])),
        mural(
          2,
          formatJoin({
            set: "s1",
            entries: [{ verdict: "keep", ref: "task:w/docs", reason: "" }],
            evidence: [],
            rationale: "docs only",
          }),
          "review",
        ),
      ],
    });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    expect(q('[data-landing-target="unknown"]')).not.toBeNull();
    expect(q('[data-set="s1"] [data-set-decision]')).not.toBeNull();
    expect(q("[data-close-refused]")).toBeNull();
    await key("C");
    expect(closeDialog()).not.toBeNull();
    expect(closeDialog()?.querySelector("[data-close-refused]")).toBeNull();
    await type("Evidence", "docs reviewed");
    const submit = closeDialog()?.querySelector("[data-submit]") as HTMLButtonElement | null;
    expect(submit?.disabled).toBe(false);
    await click("[data-write-modal=close] [data-submit]");
    await settle();
    expect(s.f.calls.filter((c) => c.startsWith("close:"))).toHaveLength(1);
  });
});

describe("seam 5: JOIN round trip", () => {
  it("record s1, the Goal refreshes, v reaches s2, re-recording s1 supersedes; sentinel notes refused", async () => {
    const s = stack({
      tasks: ["a", "b", "c", "d"].map((id) => ({ id, status: "CLOSED", substate: "done" })),
      goalNotes: [
        mural(1, launch("s1", ["task:w/a", "task:w/b"])),
        mural(2, launch("s2", ["task:w/c", "task:w/d"])),
      ],
    });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    const joins = () => s.f.calls.filter((c) => c.startsWith("taskNote:w/g:review:"));

    await key("v");
    expect(q('[data-join-review="s1"]')).not.toBeNull();
    // A decision needs a rationale (slice 4).
    await type("Rationale", "none given");
    await keys("y", "j", "y", "a");
    await settle();
    expect(joins()).toEqual([`taskNote:w/g:review:${join1(["keep", "keep"])}`]);
    expect(q('[data-set="s1"] [data-set-decision]')).not.toBeNull();
    expect(tally("s1")).toContain("2 decided");

    await key("v");
    expect(q('[data-join-review="s2"]')).not.toBeNull();
    await key("Escape");
    expect(q("[data-join-review]")).toBeNull();

    await click('[data-open-review="s1"]');
    expect(q('[data-join-review="s1"] [data-join-prior]')).not.toBeNull();
    await type("Rationale", "none given");
    await keys("y", "j", "n", "a");
    await settle();
    expect(joins()).toHaveLength(2);
    expect(joins()[1]).toBe(`taskNote:w/g:review:${join1(["keep", "drop"], 3)}`);
    expect(s.tasks.get("g")?.notes.at(-1)?.text).toMatch(/^JOIN \[v1\] set=s1 supersedes=3\n/);

    // A generic task note whose first line is a JOIN sentinel is refused, nothing written.
    const before = s.f.calls.length;
    for (const review of [false, true])
      expect(
        await s.post("task-note", { workstream: "w", task: "g", text: join1(["drop"]), review }),
      ).toMatchObject({ ok: false, code: "refused" });
    expect(s.f.calls.length).toBe(before);
  });
});
