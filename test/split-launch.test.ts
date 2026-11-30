// s1b_split: the `s` gesture's server side at the argv boundary (fake exec over an in-memory mu
// world the fake CLI mutates as mu would). Split -> wave and Split -> subtasks: LAUNCH [v1]
// before register/add, caller mural:<id>, the bounded runners' cap, and a restart that resumes
// from mu state alone.
import { afterEach, describe, expect, it } from "vitest";
import type { Exec, ExecOptions, ExecOutcome } from "../src/server/actions.js";
import type { MuAdapter } from "../src/server/adapters/mu.js";
import type { Git } from "../src/server/landing.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import { parseLaunch } from "../src/shared/conventions.js";
import type { TaskDetail, WorkEdge, WorkNode } from "../src/shared/types.js";
import { OK } from "./fakes.js";

const CALLER = "mural:inst-1";
const REPO = "/repo";
const SHA = "a".repeat(40);
const ok = (data: unknown = {}): ExecOutcome => ({
  code: 0,
  stdout: JSON.stringify({ ok: true, data }),
  stderr: "",
});

interface Row {
  callId: string;
  task: string;
  workstream: string;
  caller: string;
  state: string;
  wave: string | null;
  record: { workstream: string; task: string; label: null } | null;
  request: { text: string; label?: string; cwd?: string };
  agent: null;
  agentPane: null;
  agentIncarnation: null;
  verdict: null;
  error: null;
  updatedAt: string;
}
interface Task {
  id: string;
  status: string;
  owner: string | null;
  notes: TaskDetail["notes"];
}
interface Run {
  callId: string;
  opts: ExecOptions;
  finish: (o?: ExecOutcome) => void;
}

/** An in-memory mu: reads through a MuAdapter, writes through the fake `mu` CLI. */
function world() {
  const rows: Row[] = [];
  const tasks = new Map<string, Task>([["g", { id: "g", status: "OPEN", owner: null, notes: [] }]]);
  const edges: WorkEdge[] = [];
  const log: string[] = [];
  const argv: string[][] = [];
  const runs: Run[] = [];
  const node = (t: Task): WorkNode => ({
    key: `w/${t.id}`,
    id: t.id,
    title: t.id,
    kind: "task",
    status: t.status,
    // mu's shape: a new task is OPEN/todo.
    substate: t.status === "OPEN" ? "todo" : t.status === "CLOSED" ? "done" : "active",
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
    readWorkstreamGraph: async (ws) => ({
      health: OK,
      data:
        ws === "w"
          ? { workstream: "w", latestSeq: 1, nodes: [...tasks.values()].map(node), edges }
          : null,
    }),
    readTaskDetail: async (ws, id) => {
      const t = ws === "w" ? tasks.get(id) : undefined;
      return {
        health: OK,
        data: t
          ? ({
              key: `w/${id}`,
              workstream: "w",
              id,
              title: id,
              status: t.status,
              substate: node(t).substate,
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
    close: () => {},
  };
  const flag = (a: string[], f: string) => {
    const i = a.indexOf(f);
    return i >= 0 ? a[i + 1] : undefined;
  };
  const exec: Exec = async (file, a, opts) => {
    expect(file).toBe("mu");
    argv.push(a);
    const [v1, v2] = a;
    if (v1 === "task" && v2 === "note") {
      const t = tasks.get(a[2] as string);
      t?.notes.push({
        seq: (t?.notes.length ?? 0) + 1,
        kind: "note",
        author: flag(a, "--author") ?? "",
        at: "",
        text: (opts.input ?? "").replace(/\n+$/, ""),
      });
      log.push(`note:${(opts.input ?? "").split("\n")[0]}`);
      return ok();
    }
    if (v1 === "delegates" && v2 === "register") {
      const callId = a[2] as string;
      log.push(`register:${callId}`);
      rows.push({
        callId,
        task: `d-${callId}`,
        workstream: flag(a, "-w") as string,
        caller: flag(a, "--caller") as string,
        state: "queued",
        wave: flag(a, "--wave") ?? null,
        record: { workstream: "w", task: "g", label: null },
        request: { text: opts.input ?? "", label: flag(a, "--label"), cwd: flag(a, "--cwd") },
        agent: null,
        agentPane: null,
        agentIncarnation: null,
        verdict: null,
        error: null,
        updatedAt: "",
      });
      return ok({ created: true });
    }
    if (v1 === "delegates" && v2 === "run") {
      const callId = a[2] as string;
      const row = rows.find((r) => r.callId === callId);
      if (row) row.state = "running";
      log.push(`run:${callId}`);
      return new Promise<ExecOutcome>((resolve) => {
        const finish = (o: ExecOutcome = ok({ outcome: "done" })) => {
          if (row) row.state = o.code === 0 ? "done" : o.errorCode ? "cancelled" : "failed";
          resolve(o);
        };
        opts.signal?.addEventListener("abort", () =>
          finish({ code: null, stdout: "", stderr: "", errorCode: "ABORT_ERR" }),
        );
        runs.push({ callId, opts, finish });
      });
    }
    if (v1 === "task" && v2 === "add") {
      const id = a[2] as string;
      log.push(`add:${id}`);
      tasks.set(id, { id, status: "OPEN", owner: null, notes: [] });
      edges.push({ from: `w/${id}`, to: `w/${flag(a, "--blocks")}`, kind: "blocks" });
      for (const b of (flag(a, "--blocked-by") ?? "").split(",").filter(Boolean))
        edges.push({ from: `w/${b}`, to: `w/${id}`, kind: "blocks" });
      return ok();
    }
    if (v1 === "agent" && v2 === "spawn") {
      const id = flag(a, "--task") as string;
      log.push(`spawn:${id}`);
      const t = tasks.get(id);
      if (t) {
        t.status = "IN_PROGRESS";
        t.owner = a[2] as string;
      }
      return ok({ agent: { name: a[2] } });
    }
    throw new Error(`unexpected argv ${a.join(" ")}`);
  };
  const git: Git = async (_repo, args) =>
    args[0] === "rev-parse" && args[1] === "--show-toplevel"
      ? { code: 0, stdout: `${REPO}\n` }
      : args.includes("HEAD^{commit}")
        ? { code: 0, stdout: `${SHA}\n` }
        : { code: 1, stdout: "" };
  return { rows, tasks, edges, log, argv, runs, mu, exec, git };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
const launchers: SplitLauncher[] = [];
/** Action ids a launcher mints, in order (the LAUNCH note's first). */
const AID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** mu's action flags of mural's n-th tagged write on Goal w/g. */
const tagged = (n: number) => [
  "--action-id",
  AID(n),
  "--initiator",
  CALLER,
  "--action-origin",
  "task:w/g",
];
function launcher(w: ReturnType<typeof world>, o: { cap?: number; env?: NodeJS.ProcessEnv } = {}) {
  let n = 0;
  const l = createSplitLauncher({
    actionId: () => AID(++n),
    mu: w.mu,
    exec: w.exec,
    git: w.git,
    caller: CALLER,
    env: o.env ?? { PATH: "/bin", PI_SESSION_ID: "borrowed", MU_ACTOR_SESSION: "x" },
    ...(o.cap !== undefined ? { cap: o.cap } : {}),
    pollMs: 0,
  });
  launchers.push(l);
  return l;
}
afterEach(async () => {
  for (const l of launchers.splice(0)) await l.stop();
});

const wave = (parts: string[], extra: Record<string, unknown> = {}) => ({
  mode: "wave",
  workstream: "w",
  goal: "g",
  label: "w1",
  repo: REPO,
  brief: "Refute the claim.",
  parts: parts.map((id) => ({ id, text: `angle ${id}` })),
  ...extra,
});

describe("split -> wave", () => {
  it("writes LAUNCH kind=wave with one delegate: slot per minted call id BEFORE registering, then one register per part as mural:<id>", async () => {
    const w = world();
    const l = launcher(w, { cap: 0 });
    const r = await l.launch(wave(["a", "b"]));
    expect(r).toMatchObject({ ok: true, code: "ok" });
    expect(w.log).toEqual([
      "note:LAUNCH [v1] set=w1 kind=wave",
      "register:w-w1-a",
      "register:w-w1-b",
    ]);
    const note = w.tasks.get("g")?.notes[0];
    expect(note?.author).toBe("mural");
    expect(parseLaunch(note as never, () => true)).toEqual({
      set: "w1",
      kind: "wave",
      source: "task:w/g",
      checkout: { kind: "none" },
      slots: ["delegate:w-w1-a", "delegate:w-w1-b"],
    });
    expect(w.argv[1]).toEqual([
      "delegates",
      "register",
      "w-w1-a",
      "-w",
      "w",
      "--caller",
      CALLER,
      "--wave",
      "w1",
      "--record",
      "w/g",
      "--cwd",
      REPO,
      "--label",
      "a",
      "--text",
      "-",
      ...tagged(2),
      "--json",
    ]);
    expect(w.rows[0]?.request.text).toBe("Refute the claim.\n\nangle a");
  });

  it("refuses before writing anything: a relative repo, a set id already on the Goal, a wave identity in use", async () => {
    const w = world();
    const l = launcher(w, { cap: 0 });
    expect(await l.launch(wave(["a", "b"], { repo: "rel" }))).toMatchObject({ ok: false });
    expect(w.argv).toEqual([]);
    expect((await l.launch(wave(["a", "b"]))).ok).toBe(true);
    const n = w.argv.length;
    expect(await l.launch(wave(["c", "d"]))).toMatchObject({ ok: false, code: "conflict" });
    expect(w.argv).toHaveLength(n);
  });

  it("runs at most K `mu delegates run` at a time; the rest stay queued mu rows and start as slots free", async () => {
    const w = world();
    const l = launcher(w, { cap: 2 });
    await l.launch(wave(["a", "b", "c", "d"]));
    await flush();
    expect(w.runs.map((r) => r.callId)).toEqual(["w-w1-a", "w-w1-b"]);
    expect(w.argv.filter((a) => a[1] === "run")[0]).toEqual([
      "delegates",
      "run",
      "w-w1-a",
      "--json",
    ]);
    expect(w.rows.filter((r) => r.state === "queued").map((r) => r.callId)).toEqual([
      "w-w1-c",
      "w-w1-d",
    ]);
    // The runner acts as mural: no borrowed session identity reaches the child.
    expect(w.runs[0]?.opts.env).toEqual({ PATH: "/bin", NO_COLOR: "1" });
    w.runs[0]?.finish();
    await flush();
    expect(w.runs.map((r) => r.callId)).toEqual(["w-w1-a", "w-w1-b", "w-w1-c"]);
    expect(l.status().waves.running).toEqual(["w-w1-b", "w-w1-c"]);
  });

  it("after a restart the queue resumes from mu rows alone; calls running elsewhere hold their slots", async () => {
    const w = world();
    const first = launcher(w, { cap: 0 });
    await first.launch(wave(["a", "b", "c"]));
    await first.stop();
    // A call another process is still running counts against the cap.
    (w.rows[0] as Row).state = "running";
    w.rows.unshift({ ...(w.rows[2] as Row), callId: "foreign", caller: "pi:other" });
    const second = launcher(w, { cap: 2 });
    await second.start();
    await flush();
    expect(w.runs.map((r) => r.callId)).toEqual(["w-w1-b"]);
    // Another caller's queued row is not ours to drain.
    expect(w.argv.some((a) => a[1] === "run" && a[2] === "foreign")).toBe(false);
  });

  it("stops cleanly: SIGINT to every running child, nothing new starts", async () => {
    const w = world();
    const l = launcher(w, { cap: 1 });
    await l.launch(wave(["a", "b"]));
    await flush();
    expect(w.runs).toHaveLength(1);
    expect(w.runs[0]?.opts.killSignal).toBe("SIGINT");
    await l.stop();
    expect(w.runs[0]?.opts.signal?.aborted).toBe(true);
    await flush();
    expect(w.runs).toHaveLength(1);
    expect(l.status().waves.running).toEqual([]);
  });

  it("surfaces the nested-sandbox failure of `delegates run` clearly and does not retry it", async () => {
    const w = world();
    const l = launcher(w, { cap: 1 });
    await l.launch(wave(["a", "b"]));
    await flush();
    w.runs[0]?.finish({
      code: 71,
      stdout: "",
      stderr: "sandbox-exec: sandbox_apply: Operation not permitted",
    });
    await flush();
    const err = l.status().waves.errors["w-w1-a"];
    expect(err).toMatch(/sandbox/);
    expect(err).toMatch(/normal terminal/);
    expect(w.runs.map((r) => r.callId)).toEqual(["w-w1-a", "w-w1-b"]);
    await l.pump();
    expect(w.runs.filter((r) => r.callId === "w-w1-a")).toHaveLength(1);
  });
});

const subtasks = (
  parts: { id: string; after?: string[] }[],
  extra: Record<string, unknown> = {},
) => ({
  mode: "subtasks",
  workstream: "w",
  goal: "g",
  label: "s1",
  repo: REPO,
  brief: "Shared brief.",
  parts: parts.map((p) => ({
    id: p.id,
    text: `do ${p.id}`,
    ...(p.after ? { after: p.after } : {}),
  })),
  ...extra,
});

describe("split -> subtasks", () => {
  it("LAUNCH kind=subtasks (task slots, worktree checkout) before any add; adds in dependency order with the diamond wired", async () => {
    const w = world();
    const l = launcher(w, { cap: 0 });
    const r = await l.launch(
      subtasks([
        { id: "d", after: ["b", "c"] },
        { id: "b", after: ["a"] },
        { id: "c", after: ["a"] },
        { id: "a" },
      ]),
    );
    expect(r).toMatchObject({ ok: true });
    expect(w.log[0]).toBe("note:LAUNCH [v1] set=s1 kind=subtasks");
    expect(w.log.slice(1)).toEqual(["add:a", "add:b", "add:c", "add:d"]);
    expect(parseLaunch(w.tasks.get("g")?.notes[0] as never, () => true)).toEqual({
      set: "s1",
      kind: "subtasks",
      source: "task:w/g",
      checkout: { kind: "worktree", root: REPO, base: SHA },
      slots: ["task:w/d", "task:w/b", "task:w/c", "task:w/a"],
    });
    expect(w.argv[1]).toEqual([
      "task",
      "add",
      "a",
      "--title=do a",
      "-w",
      "w",
      "--blocks",
      "g",
      "--note",
      "-",
      "--note-author",
      "mural",
      "--json",
    ]);
    expect(w.argv[4]).toEqual([
      "task",
      "add",
      "d",
      "--title=do d",
      "-w",
      "w",
      "--blocks",
      "g",
      "--blocked-by",
      "b,c",
      "--note",
      "-",
      "--note-author",
      "mural",
      "--json",
    ]);
  });

  it("refuses a dependency cycle or an unknown dependency before writing", async () => {
    const w = world();
    const l = launcher(w, { cap: 0 });
    expect(
      await l.launch(
        subtasks([
          { id: "a", after: ["b"] },
          { id: "b", after: ["a"] },
        ]),
      ),
    ).toMatchObject({ ok: false, code: "usage" });
    expect(await l.launch(subtasks([{ id: "a", after: ["zz"] }, { id: "b" }]))).toMatchObject({
      ok: false,
    });
    expect(w.argv).toEqual([]);
  });

  it("spawns workers for ready parts only, at most K at a time, from the LAUNCH note's root and base", async () => {
    const w = world();
    const l = launcher(w, { cap: 2 });
    await l.launch(subtasks([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d", after: ["a"] }]));
    await flush();
    const spawns = () => w.argv.filter((a) => a[0] === "agent");
    expect(spawns()).toEqual([
      [
        "agent",
        "spawn",
        "a",
        "-w",
        "w",
        "--next-free",
        "--task",
        "a",
        "--worktree",
        "--root",
        REPO,
        "--from",
        SHA,
        ...tagged(2),
        "--json",
      ],
      [
        "agent",
        "spawn",
        "b",
        "-w",
        "w",
        "--next-free",
        "--task",
        "b",
        "--worktree",
        "--root",
        REPO,
        "--from",
        SHA,
        ...tagged(3),
        "--json",
      ],
    ]);
    // a closes: a slot frees; c is next (d was waiting on a, and comes after c in LAUNCH order).
    (w.tasks.get("a") as Task).status = "CLOSED";
    await l.pump();
    await flush();
    expect(spawns().map((a) => a[7])).toEqual(["a", "b", "c"]);
    (w.tasks.get("b") as Task).status = "CLOSED";
    await l.pump();
    await flush();
    expect(spawns().map((a) => a[7])).toEqual(["a", "b", "c", "d"]);
  });

  // Slice 4 §5 "No mural restart replay promise": the subtask watch and its attempts are this
  // process's memory. A restarted server does not re-drive an earlier process's LAUNCH sets.
  it("after a restart an earlier process's subtask set is not re-driven (no attempt state)", async () => {
    const w = world();
    const first = launcher(w, { cap: 0 });
    await first.launch(subtasks([{ id: "a" }, { id: "b" }, { id: "c" }]));
    await first.stop();
    expect(w.argv.some((a) => a[0] === "agent")).toBe(false);
    const second = launcher(w, { cap: 2 });
    await second.start();
    await second.pump();
    await flush();
    expect(w.argv.filter((a) => a[0] === "agent")).toEqual([]);
    expect(second.status().subtasks.watched).toEqual([]);
  });
});
