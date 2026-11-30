// s4b: launch actions and retry (docs/design/sync-v3-slice4-spec.md §5 "Launch retry" and "No
// mural restart replay promise"), at the argv boundary (fake exec) with mu's action journal
// faked at the SDK seam (readActionReceipt).
//   - every LAUNCH note, registration and spawn carries exact `--action-id` / `--initiator` /
//     `--action-origin` flags, one distinct id each;
//   - a retry re-runs a proved failure (`failed`) under the SAME id; a busy / pending / timed out
//     call consults mu's receipt first; a frozen `unknown` is never re-run; no fresh id ever
//     stands in for an uncertain one;
//   - an explicit Fork Retry of a request id this server does not know (restart) refuses;
//   - the subtask runner reconciles its pending action although its own provisional claim made
//     the task ineligible for fresh dispatch, at most once per hold.
import type { TaggedActionReceipt } from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createCliActions, type Exec, type ExecOutcome } from "../src/server/actions.js";
import type { MuAdapter } from "../src/server/adapters/mu.js";
import {
  type ArmCheck,
  createForkNavigator,
  createForkNoter,
  createForkSpawner,
  type ForkDeps,
  type ForkProgress,
  forkSession,
} from "../src/server/fork.js";
import type { Git } from "../src/server/landing.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import type { ForkRequest, ForkResultData } from "../src/shared/fork.js";
import type { ActionResult, TaskDetail, WorkEdge, WorkNode } from "../src/shared/types.js";
import { OK } from "./fakes.js";
import { forkStack, SRC } from "./fork-stack.js";
import { muWorld } from "./real-mu.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);

const INIT = "mural:inst-1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const U = ["aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002"];
const ORIGIN = `thread:pi:${SRC}@e2`;
const flags = (n: number, origin = ORIGIN) => [
  "--action-id",
  id(n),
  "--initiator",
  INIT,
  "--action-origin",
  origin,
];
const flag = (a: string[], f: string) => {
  const i = a.indexOf(f);
  return i >= 0 ? a[i + 1] : undefined;
};

function receipt(
  n: number,
  state: TaggedActionReceipt["state"],
  result: TaggedActionReceipt["result"] = null,
): TaggedActionReceipt {
  return {
    context: { actionId: id(n), initiator: INIT, onBehalfOf: null, origin: null },
    verb: "agent.spawn",
    target: "w/fork",
    state,
    phase: null,
    result,
    errorCode: null,
    createdAt: "",
    updatedAt: "",
  };
}
const out = (code: number | null, body: unknown, errorCode?: string): ExecOutcome => ({
  code,
  stdout: body === undefined ? "" : JSON.stringify(body),
  stderr: "",
  ...(errorCode ? { errorCode } : {}),
});
const okOut = (data: unknown = {}) => out(0, { ok: true, data });
/** mu's tagged failure document: the error class, and the receipt it saved. */
const failOut = (code: number, error: string, r?: TaggedActionReceipt) =>
  out(code, {
    ok: false,
    error,
    message: `${error} happened`,
    ...(r ? { actionReceipt: r, replayed: false } : {}),
  });

// ---- fork --------------------------------------------------------------------

type Reply = (args: string[], n: number) => ExecOutcome | undefined;
function forkWorld(reply: Reply = () => undefined) {
  const calls: { args: string[]; input?: string }[] = [];
  const exec: Exec = async (_file, args, opts) => {
    calls.push({ args, ...(opts.input !== undefined ? { input: opts.input } : {}) });
    const r = reply(args, calls.length - 1);
    if (r) return r;
    if (args[1] === "spawn")
      return okOut({
        actionReceipt: receipt(Number(flag(args, "--action-id")?.slice(-12)), "done"),
        replayed: false,
        agent: { name: "fork" },
        delivery: "not-requested",
      });
    return okOut({});
  };
  const journal = new Map<string, TaggedActionReceipt>();
  const reads: string[] = [];
  const checks: string[] = [];
  let armCheck: (uuid: string) => ArmCheck = () => ({ kind: "none" });
  const requests = new Map<string, ForkProgress>();
  const cli = createCliActions({ exec, env: {} });
  let u = 0;
  let a = 0;
  const deps: ForkDeps = {
    source: async () => ({
      sessionKey: `pi:${SRC}`,
      uuid: SRC,
      file: `/s/2026_${SRC}.jsonl`,
      cwd: "/repo",
      activeLeafId: "e2",
      nodes: { e1: { role: "user", parentId: null }, e2: { role: "assistant", parentId: "e1" } },
    }),
    goalKnows: async () => true,
    note: (ws, gid, text, ctx) => cli.taskNote(ws, gid, text, { actionContext: ctx }),
    spawn: createForkSpawner({ exec, env: {} }),
    navigate: createForkNavigator({ exec, env: {} }),
    readActionReceipt: async (actionId) => {
      reads.push(actionId);
      return { health: OK, data: journal.get(actionId) ?? null };
    },
    armExists: async (uuid) => {
      checks.push(uuid);
      return armCheck(uuid);
    },
    initiator: INIT,
    git: (async () => ({ code: 1, stdout: "" })) as Git,
    uuid: () => U[u++] as string,
    actionId: () => id(++a),
    setId: () => "fork-t1",
    mux: "tmux",
    requests,
  };
  const spawns = () => calls.filter((c) => c.args[1] === "spawn").map((c) => c.args);
  const notes = () => calls.filter((c) => c.args[1] === "note").map((c) => c.args);
  return {
    calls,
    deps,
    journal,
    reads,
    checks,
    requests,
    spawns,
    notes,
    setArmCheck: (f: (uuid: string) => ArmCheck) => {
      armCheck = f;
    },
  };
}
const req = (o: Partial<ForkRequest> & { requestId?: string } = {}) => ({
  sessionKey: `pi:${SRC}`,
  entryId: "e2",
  workstream: "w",
  arms: [{ prompt: "try A" }, { prompt: "try B" }],
  goal: { workstream: "w", id: "g" },
  requestId: "req-1",
  ...o,
});
const arms = (r: ActionResult) => (r.data as ForkResultData).arms;

describe("fork: tagged LAUNCH note and arm spawns", () => {
  it("the note and each arm carry their own action id, mural's initiator and the selected turn", async () => {
    const w = forkWorld();
    const r = await forkSession(w.deps, req());
    expect(r.ok).toBe(true);
    expect(w.notes()).toEqual([
      ["task", "note", "g", "-w", "w", "--author", "mural", "--json", ...flags(1), "-"],
    ]);
    expect(w.spawns()).toEqual(
      [2, 3].map((n, i) => [
        "agent",
        "spawn",
        "fork",
        "-w",
        "w",
        "--next-free",
        "--cli",
        "pi",
        "--command",
        `pi --fork '/s/2026_${SRC}.jsonl' --session-id ${U[i]}`,
        "--cwd",
        "/repo",
        ...flags(n),
        "--json",
      ]),
    );
  });
});

describe("fork Retry: same action id after a proved failure, never past an uncertain one", () => {
  it("a definite failure (receipt `failed`) re-runs the arm under the SAME id", async () => {
    const w = forkWorld((a) =>
      a[1] === "spawn" && flag(a, "--action-id") === id(3) && w.spawns().length === 2
        ? failOut(1, "PaneError", receipt(3, "failed"))
        : undefined,
    );
    const first = await forkSession(w.deps, req());
    expect(arms(first).map((x) => x.status)).toEqual(["spawned", "failed"]);
    w.journal.set(id(3), receipt(3, "failed"));
    const again = await forkSession(w.deps, req({ retry: true }));
    expect(again.ok).toBe(true);
    expect(w.spawns().map((a) => flag(a, "--action-id"))).toEqual([id(2), id(3), id(3)]);
    // A proved rollback needs no pane/transcript evidence; the LAUNCH is not written again.
    expect(w.checks).toEqual([]);
    expect(w.notes()).toHaveLength(1);
  });

  it("a frozen `unknown` is never re-run (with or without the journal), and no fresh id appears", async () => {
    const w = forkWorld((a) =>
      a[1] === "spawn" && flag(a, "--action-id") === id(3)
        ? failOut(1, "AgentSendIndeterminateError", receipt(3, "unknown"))
        : undefined,
    );
    await forkSession(w.deps, req());
    w.journal.set(id(3), receipt(3, "unknown"));
    const again = await forkSession(w.deps, req({ retry: true }));
    expect(arms(again)[1]).toMatchObject({ status: "failed" });
    expect(arms(again)[1]?.message).toMatch(/unknown/);
    expect(arms(again)[1]?.message).toContain(id(3));
    // Without a readable journal, mu's own last answer (unknown) still freezes it.
    const { readActionReceipt: _drop, ...blind } = w.deps;
    await forkSession(blind, req({ retry: true }));
    expect(w.spawns().map((a) => flag(a, "--action-id"))).toEqual([id(2), id(3)]);
    expect(w.reads.every((r) => r === id(3))).toBe(true);
  });

  it("busy: the receipt mu settled meanwhile answers (done -> navigate the exact arm, no spawn)", async () => {
    const w = forkWorld((a) =>
      a[1] === "spawn" && flag(a, "--action-id") === id(3)
        ? failOut(4, "ActionBusyError", receipt(3, "pending"))
        : undefined,
    );
    const first = await forkSession(w.deps, req());
    expect(arms(first)[1]?.message).toMatch(/same id/);
    w.journal.set(
      id(3),
      receipt(3, "done", {
        kind: "spawn",
        agent: "w/fork-2",
        agentId: 7,
        delivery: "not-requested",
      }),
    );
    w.setArmCheck((uuid) =>
      uuid === U[1] ? { kind: "found", agent: "fork-2", what: "in mu" } : { kind: "none" },
    );
    const again = await forkSession(w.deps, req({ retry: true }));
    expect(again.ok).toBe(true);
    expect(arms(again)[1]).toMatchObject({ status: "spawned", agent: "fork-2", delivered: true });
    expect(w.spawns()).toHaveLength(2);
    const nav = w.calls.filter((c) => c.args[1] === "navigate").at(-1);
    expect(nav).toMatchObject({ args: expect.arrayContaining(["fork-2"]), input: "try B" });
  });

  it("busy, still pending: re-asked under the same id (mu's lock and journal decide)", async () => {
    const w = forkWorld((a) =>
      a[1] === "spawn" && flag(a, "--action-id") === id(3)
        ? failOut(4, "ActionBusyError", receipt(3, "pending"))
        : undefined,
    );
    await forkSession(w.deps, req());
    w.journal.set(id(3), receipt(3, "pending"));
    await forkSession(w.deps, req({ retry: true }));
    expect(w.spawns().map((a) => flag(a, "--action-id"))).toEqual([id(2), id(3), id(3)]);
  });

  it("a LAUNCH note whose answer was lost: mu's receipt (done) settles it, no second note", async () => {
    let n = 0;
    const w = forkWorld((a) =>
      a[1] === "note" && n++ === 0 ? out(null, undefined, "ETIMEDOUT") : undefined,
    );
    const first = await forkSession(w.deps, req());
    expect(first).toMatchObject({ ok: false });
    expect(w.spawns()).toEqual([]);
    w.journal.set(id(1), { ...receipt(1, "done"), verb: "task.note" });
    const again = await forkSession(w.deps, req({ retry: true }));
    expect(again.ok).toBe(true);
    expect(w.notes()).toHaveLength(1);
    expect(w.spawns()).toHaveLength(2);
  });

  // s4mural_fix (client review #1): a LAUNCH write failure is a well-formed fork result, so the
  // dialog can render it and offer the same-request Retry (p.noteTried -> mu's journal).
  for (const [what, reply] of [
    ["mu's typed error document (busy)", failOut(4, "ActionBusyError")],
    ["no answer (timeout)", out(null, undefined, "ETIMEDOUT")],
  ] as const)
    it(`a LAUNCH note that fails with ${what}: a failed result naming the request, no arms`, async () => {
      let n = 0;
      const w = forkWorld((a) => (a[1] === "note" && n++ === 0 ? reply : undefined));
      const first = await forkSession(w.deps, req());
      expect(first).toMatchObject({
        ok: false,
        data: { requestId: "req-1", set: "fork-t1", launch: false, arms: [], mux: "tmux" },
      });
      expect(first.message).toMatch(/LAUNCH \[v1\] not written/);
      expect(w.spawns()).toEqual([]);
      // The dialog's Retry re-asks the note under the SAME id, then launches.
      const again = await forkSession(w.deps, req({ retry: true }));
      expect(again.ok).toBe(true);
      expect(w.notes().map((a) => flag(a, "--action-id"))).toEqual([id(1), id(1)]);
      expect(w.spawns()).toHaveLength(2);
    });

  it("a LAUNCH note mu has no receipt for is written again under the SAME id", async () => {
    let n = 0;
    const w = forkWorld((a) =>
      a[1] === "note" && n++ === 0 ? out(null, undefined, "ETIMEDOUT") : undefined,
    );
    await forkSession(w.deps, req());
    await forkSession(w.deps, req({ retry: true }));
    expect(w.notes().map((a) => flag(a, "--action-id"))).toEqual([id(1), id(1)]);
  });
});

describe("no mural restart replay promise", () => {
  it("an explicit Retry with a request id this server does not hold refuses; nothing is written", async () => {
    const w = forkWorld();
    const r = await forkSession(w.deps, req({ requestId: "lost-1", retry: true }));
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/not known to this server/);
    expect(w.calls).toEqual([]);
    expect(w.requests.size).toBe(0);
  });

  it("over the route: a restarted server refuses the dialog's Retry (no LAUNCH, no spawn)", async () => {
    const { s, spawned } = forkStack({ linked: true });
    const r = await s.post("fork", { ...req({ requestId: "lost-2" }), retry: true });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(spawned).toEqual([]);
    expect(s.f.calls.filter((c) => c.startsWith("taskNote"))).toEqual([]);
  });
});

// ---- split ---------------------------------------------------------------------

interface Task {
  id: string;
  status: string;
  substate: string;
  owner: string | null;
  notes: TaskDetail["notes"];
}
function splitWorld() {
  const tasks = new Map<string, Task>([
    ["g", { id: "g", status: "OPEN", substate: "todo", owner: null, notes: [] }],
  ]);
  const edges: WorkEdge[] = [];
  const argv: string[][] = [];
  const journal = new Map<string, TaggedActionReceipt>();
  const reads: string[] = [];
  const rows: { callId: string; workstream: string; caller: string; state: string }[] = [];
  let onSpawn: (a: string[], t: Task) => ExecOutcome | undefined = () => undefined;
  let onWrite: (a: string[]) => ExecOutcome | undefined = () => undefined;
  const node = (t: Task): WorkNode => ({
    key: `w/${t.id}`,
    id: t.id,
    title: t.id,
    kind: "task",
    status: t.status,
    substate: t.substate,
    owner: t.owner,
    model: null,
    unblocksCount: 0,
    sessionBindings: [],
    branchCount: 0,
  });
  const mu: MuAdapter = {
    readOverview: async () => ({
      health: OK,
      data: {
        workstreams: [{ name: "w", latestSeq: 1, openTasks: 0, closedTasks: 0 }],
        agents: [],
        attention: [],
        humanNeeds: [],
        delegates: rows as never,
        panes: {},
      },
    }),
    readWorkstreamGraph: async () => ({
      health: OK,
      data: { workstream: "w", latestSeq: 1, nodes: [...tasks.values()].map(node), edges },
    }),
    readTaskDetail: async (_ws, tid) => {
      const t = tasks.get(tid);
      return {
        health: OK,
        data: t
          ? ({
              key: `w/${tid}`,
              workstream: "w",
              id: tid,
              title: tid,
              status: t.status,
              substate: t.substate,
              owner: t.owner,
              notes: t.notes,
              verdicts: [],
              delegates: [],
              hints: [],
            } as TaskDetail)
          : null,
      };
    },
    readProvenance: async () => ({ health: OK, data: [] }),
    readActionReceipt: async (actionId) => {
      reads.push(actionId);
      return { health: OK, data: journal.get(actionId) ?? null };
    },
    close: () => {},
  };
  const exec: Exec = async (_file, a, opts) => {
    argv.push(a);
    const [v1, v2] = a;
    if (v1 === "agent" && v2 === "spawn") {
      const t = tasks.get(flag(a, "--task") as string) as Task;
      const r = onSpawn(a, t);
      if (r) return r;
      t.status = "IN_PROGRESS";
      t.owner = a[2] as string;
      return okOut({ agent: { name: a[2] } });
    }
    const w = onWrite(a);
    if (w) return w;
    if (v1 === "task" && v2 === "note") {
      const t = tasks.get(a[2] as string);
      t?.notes.push({
        seq: (t?.notes.length ?? 0) + 1,
        kind: "note",
        author: "mural",
        at: "",
        text: (opts.input ?? "").replace(/\n+$/, ""),
      });
      return okOut();
    }
    if (v1 === "delegates" && v2 === "register") {
      rows.push({ callId: a[2] as string, workstream: "w", caller: INIT, state: "queued" });
      return okOut({ created: true });
    }
    if (v1 === "delegates" && v2 === "run") return new Promise<ExecOutcome>(() => {});
    if (v1 === "task" && v2 === "add") {
      const tid = a[2] as string;
      tasks.set(tid, { id: tid, status: "OPEN", substate: "todo", owner: null, notes: [] });
      edges.push({ from: `w/${tid}`, to: `w/${flag(a, "--blocks")}`, kind: "blocks" });
      return okOut();
    }
    throw new Error(`unexpected argv ${a.join(" ")}`);
  };
  const git: Git = async (_repo, args) =>
    args[1] === "--show-toplevel"
      ? { code: 0, stdout: "/repo\n" }
      : args.includes("HEAD^{commit}")
        ? { code: 0, stdout: `${"a".repeat(40)}\n` }
        : { code: 1, stdout: "" };
  const clock = { t: 1_000 };
  let a = 100;
  const launcher = (cap = 2): SplitLauncher => {
    const l = createSplitLauncher({
      mu,
      exec,
      git,
      caller: INIT,
      env: {},
      cap,
      pollMs: 0,
      actionId: () => id(++a),
      holdMs: 10_000,
      now: () => clock.t,
    });
    launchers.push(l);
    return l;
  };
  return {
    tasks,
    argv,
    journal,
    reads,
    clock,
    launcher,
    spawns: () => argv.filter((x) => x[0] === "agent" && x[1] === "spawn"),
    setSpawn: (f: typeof onSpawn) => {
      onSpawn = f;
    },
    setWrite: (f: typeof onWrite) => {
      onWrite = f;
    },
  };
}
const launchers: SplitLauncher[] = [];
afterEach(async () => {
  for (const l of launchers.splice(0)) await l.stop();
});
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
const TASK = "task:w/g";
const waveBody = (parts: string[]) => ({
  mode: "wave",
  workstream: "w",
  goal: "g",
  label: "w1",
  repo: "/repo",
  parts: parts.map((p) => ({ id: p, text: `angle ${p}` })),
});
const subBody = (parts: string[]) => ({ ...waveBody(parts), mode: "subtasks", label: "s1" });

describe("split: tagged LAUNCH, registrations and subtask spawns", () => {
  it("wave: the LAUNCH and every registration carry their own id, the caller, the Goal origin", async () => {
    const w = splitWorld();
    const r = await w.launcher(0).launch(waveBody(["a", "b"]));
    expect(r.ok).toBe(true);
    const writes = w.argv.filter((a) => a[1] === "note" || a[1] === "register");
    expect(writes[0]).toEqual([
      "task",
      "note",
      "g",
      "-w",
      "w",
      "--author",
      "mural",
      "--json",
      ...flags(101, TASK),
      "-",
    ]);
    expect(writes.slice(1).map((a) => [a[2], a.slice(-9)])).toEqual([
      ["w-w1-a", ["--text", "-", ...flags(102, TASK), "--json"]],
      ["w-w1-b", ["--text", "-", ...flags(103, TASK), "--json"]],
    ]);
  });

  it("a registration whose answer was lost: mu's receipt (done) counts it, nothing re-run", async () => {
    const w = splitWorld();
    w.setWrite((a) =>
      a[1] === "register" && a[2] === "w-w1-b" ? out(null, undefined, "ETIMEDOUT") : undefined,
    );
    w.journal.set(id(103), { ...receipt(103, "done"), verb: "delegate.register" });
    const r = await w.launcher(0).launch(waveBody(["a", "b"]));
    expect(r).toMatchObject({ ok: true, data: { registered: ["w-w1-a", "w-w1-b"] } });
    expect(w.reads).toEqual([id(103)]);
    expect(w.argv.filter((a) => a[2] === "w-w1-b")).toHaveLength(1);
  });

  it("a registration mu holds no receipt for is re-run once under the SAME id", async () => {
    const w = splitWorld();
    let n = 0;
    w.setWrite((a) =>
      a[1] === "register" && a[2] === "w-w1-b" && n++ === 0
        ? out(null, undefined, "ETIMEDOUT")
        : undefined,
    );
    const r = await w.launcher(0).launch(waveBody(["a", "b"]));
    expect(r.ok).toBe(true);
    expect(w.argv.filter((a) => a[2] === "w-w1-b").map((a) => flag(a, "--action-id"))).toEqual([
      id(103),
      id(103),
    ]);
  });

  it("subtask spawns carry their own id and the Goal origin", async () => {
    const w = splitWorld();
    const l = w.launcher(2);
    expect((await l.launch(subBody(["a", "b"]))).ok).toBe(true);
    await flush();
    const sp = w.spawns();
    expect(sp.map((a) => [flag(a, "--task"), a.slice(-7)])).toEqual([
      ["a", [...flags(102, TASK), "--json"]],
      ["b", [...flags(103, TASK), "--json"]],
    ]);
  });
});

describe("subtask runner: pending actions reconciled, never replaced", () => {
  const setup = async () => {
    const w = splitWorld();
    const l = w.launcher(1);
    return { w, l };
  };

  it("a pending spawn whose provisional claim owns the task is re-asked under the same id, once per hold", async () => {
    const { w, l } = await setup();
    let n = 0;
    w.setSpawn((a, t) => {
      if (n++ > 0) return undefined; // the re-ask: mu finishes the attempt
      // mu's provisional claim: the task is owned, so it is no longer ready for fresh dispatch.
      t.status = "IN_PROGRESS";
      t.owner = a[2] as string;
      return failOut(4, "ActionPendingError", receipt(102, "pending"));
    });
    expect((await l.launch(subBody(["a", "b"]))).ok).toBe(true);
    await flush();
    expect(w.spawns().map((a) => flag(a, "--action-id"))).toEqual([id(102)]);
    expect(l.status().subtasks.errors["w/a"]).toMatch(/same id/);
    // Inside the hold: no re-ask, no spin, and b waits for a's slot.
    await l.pump();
    await flush();
    expect(w.spawns()).toHaveLength(1);
    // The hold passes: mu's journal still says pending -> the same id again.
    w.journal.set(id(102), receipt(102, "pending"));
    w.clock.t += 10_000;
    await l.pump();
    await flush();
    expect(w.spawns().map((a) => [flag(a, "--task"), flag(a, "--action-id")])).toEqual([
      ["a", id(102)],
      ["a", id(102)],
    ]);
    // Settled (done): retired; later passes start nothing new for a.
    w.journal.set(id(102), receipt(102, "done"));
    w.clock.t += 10_000;
    await l.pump();
    await flush();
    expect(w.spawns().filter((a) => flag(a, "--task") === "a")).toHaveLength(2);
    expect(l.status().subtasks.errors["w/a"]).toBeUndefined();
  });

  it("a pending spawn mu settled meanwhile (done) is retired without re-running", async () => {
    const { w, l } = await setup();
    w.setSpawn((a, t) => {
      t.status = "IN_PROGRESS";
      t.owner = a[2] as string;
      return out(null, undefined, "ETIMEDOUT");
    });
    await l.launch(subBody(["a", "b"]));
    await flush();
    w.journal.set(id(102), receipt(102, "done"));
    w.clock.t += 10_000;
    await l.pump();
    await flush();
    expect(w.spawns().filter((a) => flag(a, "--task") === "a")).toHaveLength(1);
    expect(w.reads).toContain(id(102));
  });

  it("a frozen `unknown` spawn is never re-run, nor replaced by a fresh dispatch", async () => {
    const { w, l } = await setup();
    w.setSpawn((a) =>
      flag(a, "--task") === "a"
        ? failOut(1, "AgentSendIndeterminateError", receipt(102, "unknown"))
        : undefined,
    );
    await l.launch(subBody(["a", "b"]));
    await flush();
    // The task looks ready again (OPEN/todo, unowned): still nothing for a.
    for (let i = 0; i < 3; i++) {
      w.clock.t += 60_000;
      await l.pump();
      await flush();
    }
    expect(w.spawns().filter((a) => flag(a, "--task") === "a")).toHaveLength(1);
    expect(l.status().subtasks.errors["w/a"]).toMatch(/unknown/);
  });

  // s4mural_fix (server review #2): a task closing (or reopening) is no proof the send failed.
  for (const state of ["unknown", "pending"] as const)
    it(`a held \`${state}\` spawn survives its task closing and reopening: no fresh id, no re-dispatch`, async () => {
      const w = splitWorld();
      const l = w.launcher(2); // room for a fresh dispatch of a, were one (wrongly) minted
      w.setSpawn((a) =>
        flag(a, "--task") === "a"
          ? state === "unknown"
            ? failOut(1, "AgentSendIndeterminateError", receipt(102, "unknown"))
            : out(null, undefined, "ETIMEDOUT")
          : undefined,
      );
      w.journal.set(id(102), receipt(102, state));
      await l.launch(subBody(["a", "b"]));
      await flush();
      const t = w.tasks.get("a") as Task;
      t.status = "CLOSED";
      t.substate = "done";
      await l.pump();
      await flush();
      t.status = "OPEN";
      t.substate = "todo";
      for (let i = 0; i < 3; i++) {
        w.clock.t += 60_000;
        await l.pump();
        await flush();
      }
      const ids = w
        .spawns()
        .filter((a) => flag(a, "--task") === "a")
        .map((a) => flag(a, "--action-id"));
      // Only ever the original id: unknown is never re-run, pending is re-asked under it.
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids)).toEqual(new Set([id(102)]));
      if (state === "unknown") expect(ids).toHaveLength(1);
    });

  it("a new split on the same Goal after restart never redispatches a pre-restart set's tasks", async () => {
    const w = splitWorld();
    const l1 = w.launcher(2);
    w.setSpawn((a) =>
      flag(a, "--task") === "a"
        ? failOut(1, "AgentSendIndeterminateError", receipt(102, "unknown"))
        : undefined,
    );
    w.journal.set(id(102), receipt(102, "unknown"));
    expect((await l1.launch(subBody(["a", "b"]))).ok).toBe(true);
    await flush();
    await l1.stop();
    expect(w.spawns().filter((a) => flag(a, "--task") === "a")).toHaveLength(1);
    const l2 = w.launcher(2);
    w.setSpawn(() => undefined);
    expect((await l2.launch({ ...subBody(["c", "d"]), label: "s2" })).ok).toBe(true);
    await flush();
    expect(w.spawns().filter((a) => flag(a, "--task") === "a")).toHaveLength(1);
    expect(w.spawns().filter((a) => flag(a, "--task") === "c")).toHaveLength(1);
    await l2.stop();
  });

  it("closing ALL subtasks while a pending action remains keeps the Goal watched for reconciliation on reopen", async () => {
    const w = splitWorld();
    const l = w.launcher(2);
    w.setSpawn((a) => (flag(a, "--task") === "a" ? out(null, undefined, "ETIMEDOUT") : undefined));
    w.journal.set(id(102), receipt(102, "pending"));
    expect((await l.launch(subBody(["a", "b"]))).ok).toBe(true);
    await flush();
    for (const k of ["a", "b"]) {
      const t = w.tasks.get(k) as Task;
      t.status = "CLOSED";
      t.substate = "done";
    }
    await l.pump();
    await flush();
    expect(l.status().subtasks.watched).toContain("w/g");
    const ta = w.tasks.get("a") as Task;
    ta.status = "OPEN";
    ta.substate = "todo";
    w.journal.set(id(102), receipt(102, "done"));
    w.clock.t += 60_000;
    await l.pump();
    await flush();
    expect(w.spawns().filter((a) => flag(a, "--task") === "a")).toHaveLength(1);
    await l.stop();
  });

  it("a proved failure is held until the task moves, then re-run under the SAME id", async () => {
    const { w, l } = await setup();
    let n = 0;
    w.setSpawn((a) =>
      flag(a, "--task") === "a" && n++ === 0
        ? failOut(1, "PaneError", receipt(102, "failed"))
        : undefined,
    );
    await l.launch(subBody(["a", "b"]));
    await flush();
    // Held (bounded): b takes the slot, a is not re-spawned while its state is unchanged.
    expect(w.spawns().map((a) => flag(a, "--task"))).toEqual(["a", "b"]);
    (w.tasks.get("b") as Task).status = "CLOSED";
    await l.pump();
    await flush();
    expect(w.spawns().filter((a) => flag(a, "--task") === "a")).toHaveLength(1);
    // The task moves in mu (a substate edit): re-armed, same action id.
    (w.tasks.get("a") as Task).substate = "parked";
    await l.pump();
    (w.tasks.get("a") as Task).substate = "todo";
    await l.pump();
    await flush();
    expect(
      w
        .spawns()
        .filter((a) => flag(a, "--task") === "a")
        .map((a) => flag(a, "--action-id")),
    ).toEqual([id(102), id(102)]);
  });
});

describe("real mu (v3 CLI on a disposable DB): the tagged LAUNCH writer", () => {
  const closers: (() => void | Promise<void>)[] = [];
  afterEach(async () => {
    for (const c of closers.splice(0)) await c();
  });

  it("the same action id twice is one LAUNCH note: mu replays its receipt", async () => {
    const m = muWorld(closers);
    const note = createForkNoter({ env: m.env });
    const ctx = {
      actionId: id(1),
      initiator: INIT,
      onBehalfOf: null,
      origin: { kind: "thread", sessionKey: `pi:${SRC}`, entryId: "e2" },
    } as const;
    const text = `LAUNCH [v1] set=fork-r kind=fork\nsource: ${ORIGIN}\ncheckout: none\nslot 1: thread:pi:${U[0]}`;
    const first = await note("w", "g", text, ctx);
    expect(first).toMatchObject({ ok: true, data: { replayed: false } });
    const again = await note("w", "g", text, ctx);
    expect(again).toMatchObject({ ok: true, data: { replayed: true } });
    const notes = (await m.mu.readTaskDetail("w", "g")).data?.notes ?? [];
    expect(notes.filter((n) => n.text.startsWith("LAUNCH [v1]"))).toHaveLength(1);
    const r = (await m.mu.readActionReceipt(id(1))).data;
    expect(r).toMatchObject({ state: "done", verb: "task.note", context: ctx });
  });
});
