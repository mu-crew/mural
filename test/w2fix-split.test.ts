// w2fix_split: wave-2 review repros (S1, S2, S3, S7, S8, C8 server half) on the real SDK over a
// disposable mu DB. Writes go through the real `mu` CLI on that DB (task note / task add /
// delegates register / task close); only the verbs that would start agents (`agent spawn`,
// `delegates run`) are captured at the argv boundary.
import {
  addTask,
  closeTask,
  deleteAgent,
  ensureWorkstream,
  getTask,
  listTasks,
  openDb,
  releaseTask,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  createCliActions,
  defaultExec,
  type Exec,
  type ExecOptions,
  type ExecOutcome,
} from "../src/server/actions.js";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import { closeGuard, type Git } from "../src/server/landing.js";
import { createProjector } from "../src/server/projector.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import { fakes } from "./fakes.js";
import { taskSpawnPane } from "./mu-pane.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const CALLER = "mural:w2fix";
const SHA = "b".repeat(40);
const closers: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});
afterAll(cleanupTmp);

const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Gate {
  /** Resolves when the gated call reaches exec. */
  reached: Promise<ExecOptions>;
  release: () => void;
}

function world(o: { repo?: string; cap?: number } = {}) {
  const dir = mkTmp("mural-w2fix-");
  const path = `${dir}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  addTask(db, { localId: "g", workstream: "w", title: "Goal g" });
  addTask(db, { localId: "h", workstream: "w", title: "Goal h" });
  const mu = createMuAdapter({ dbPath: path });
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    MU_DB_PATH: path,
    MU_STATE_DIR: dir,
  };
  const repo = o.repo ?? "/tmp/w2fix-repo";
  const git: Git = async (_r, args) =>
    args[1] === "--show-toplevel"
      ? { code: 0, stdout: `${repo}\n` }
      : args.some((a) => a.endsWith("^{commit}"))
        ? { code: 0, stdout: `${SHA}\n` }
        : { code: 1, stdout: "" };
  const argv: string[][] = [];
  const gates = new Map<
    string,
    { resolve: (x: ExecOptions) => void; open: Promise<void>; release: () => void }
  >();
  /** Hold the next call whose argv starts with `verb` (e.g. "delegates register w-r-a"). */
  const gate = (verb: string): Gate => {
    let resolve: (x: ExecOptions) => void = () => {};
    const reached = new Promise<ExecOptions>((r) => {
      resolve = r;
    });
    let release = () => {};
    const open = new Promise<void>((r) => {
      release = r;
    });
    gates.set(verb, { resolve, open, release });
    return { reached, release };
  };
  const paneSpawn = taskSpawnPane(db);
  const exec: Exec = async (file, a, opts) => {
    expect(file).toBe("mu");
    argv.push(a);
    const g = [...gates.entries()].find(([v]) => a.join(" ").startsWith(v));
    if (g) {
      gates.delete(g[0]);
      g[1].resolve(opts);
      const aborted = new Promise<"abort">((r) =>
        opts.signal?.addEventListener("abort", () => r("abort")),
      );
      if ((await Promise.race([g[1].open, aborted])) === "abort")
        return { code: null, stdout: "", stderr: "", errorCode: "ABORT_ERR" };
    }
    if (a[0] === "agent" && a[1] === "spawn") return paneSpawn(a);
    if (a[0] === "delegates" && a[1] === "run")
      return new Promise<ExecOutcome>((r) =>
        opts.signal?.addEventListener("abort", () =>
          r({ code: null, stdout: "", stderr: "", errorCode: "ABORT_ERR" }),
        ),
      );
    return defaultExec(file, a, opts);
  };
  const launchers: SplitLauncher[] = [];
  const launcher = (cap = o.cap ?? 2) => {
    const l = createSplitLauncher({ mu, exec, git, caller: CALLER, env, cap, pollMs: 0 });
    launchers.push(l);
    return l;
  };
  closers.push(async () => {
    for (const l of launchers) await l.stop();
    mu.close();
    db.close();
  });
  const writes = () => argv.filter((a) => !(a[0] === "agent" || a[1] === "run"));
  const spawnArgv = () => argv.filter((a) => a[0] === "agent" && a[1] === "spawn");
  const spawns = () => spawnArgv().map((a) => a[7]);
  return {
    db,
    path,
    dir,
    mu,
    env,
    git,
    exec,
    argv,
    gate,
    launcher,
    writes,
    spawns,
    spawnArgv,
    repo,
  };
}

const subtasks = (
  goal: string,
  label: string,
  ids: string[],
  extra: Record<string, unknown> = {},
) => ({
  mode: "subtasks",
  workstream: "w",
  goal,
  label,
  repo: "/tmp/w2fix-repo",
  parts: ids.map((id) => ({ id, text: `do ${id}` })),
  ...extra,
});
const wave = (goal: string, label: string, ids: string[], extra: Record<string, unknown> = {}) => ({
  mode: "wave",
  workstream: "w",
  goal,
  label,
  repo: "/tmp/w2fix-repo",
  parts: ids.map((id) => ({ id, text: `angle ${id}` })),
  ...extra,
});

describe("S1: the subtask runner dispatches mu's ready (OPEN/todo) tasks", () => {
  it("spawns both independent parts; a restart does not re-drive them (slice 4 §5)", async () => {
    const w = world();
    const first = w.launcher(0);
    expect(await first.launch(subtasks("g", "s1", ["a", "b"]))).toMatchObject({ ok: true });
    // mu creates the parts as OPEN/todo.
    expect(getTask(w.db, "a", "w")).toMatchObject({ status: "OPEN", substate: "todo" });
    await first.stop();
    const l = w.launcher(2);
    await l.start();
    await flush();
    expect(w.spawns()).toEqual([]);
    // Launched in this process: both dispatched.
    expect(await l.launch(subtasks("h", "s2", ["c", "d"]))).toMatchObject({ ok: true });
    await flush();
    expect(w.spawns()).toEqual(["c", "d"]);
  });

  it("never dispatches a parked or triage part (not in mu's ready view)", async () => {
    const w = world();
    const l = w.launcher(2);
    // Park a while the launch is still adding b: the runner first looks once it settles.
    const held = w.gate("task add b");
    const launched = l.launch(subtasks("g", "s1", ["a", "b"]));
    await held.reached;
    const park = await defaultExec(
      "mu",
      ["task", "park", "a", "-w", "w", "--why", "later", "--json"],
      {
        timeout: 30_000,
        maxBuffer: 1 << 20,
        env: w.env,
      },
    );
    expect(park.code).toBe(0);
    held.release();
    expect(await launched).toMatchObject({ ok: true });
    await flush();
    expect(w.spawns()).toEqual(["b"]);
  });
});

describe("H1 #1: a spawn mu replays without a claim is not re-pumped", () => {
  it("a live worker releases its task: one replayed spawn, a per-Goal error, no loop; a mu change re-arms it", async () => {
    const w = world();
    const l = w.launcher(2);
    expect(await l.launch(subtasks("g", "s1", ["a", "b"]))).toMatchObject({ ok: true });
    await flush();
    expect(w.spawns()).toEqual(["a", "b"]);
    expect(getTask(w.db, "a", "w")).toMatchObject({ status: "IN_PROGRESS", ownerName: "a" });
    const aid = (n: number) => {
      const a = w.spawnArgv()[n] ?? [];
      return a[a.indexOf("--action-id") + 1];
    };

    // The worker (its pane still live) hands the task back: mu makes it OPEN/todo, unowned.
    releaseTask(w.db, "a", { workstream: "w" });
    expect(getTask(w.db, "a", "w")).toMatchObject({ status: "OPEN", substate: "todo" });
    await l.pump();
    await flush();
    // The task's action id is kept (slice 4): mu replays its done receipt and claims nothing;
    // mural records that it already ran instead of spinning, and never mints a second worker.
    expect(w.spawns()).toEqual(["a", "b", "a"]);
    expect(aid(2)).toBe(aid(0));
    expect(getTask(w.db, "a", "w")?.ownerName ?? null).toBeNull();
    const err = l.status("w/g").subtasks.errors["w/a"];
    expect(err).toMatch(/already ran/);
    expect(err).toMatch(/replayed action/);
    for (let i = 0; i < 3; i++) await l.pump();
    await flush();
    expect(w.spawns()).toEqual(["a", "b", "a"]);

    // mu state changes (the worker's agent is gone, someone parks then unparks the task):
    // the error is re-armed once, and mu's journal answers the same id again (a replay).
    deleteAgent(w.db, "a", "w");
    const park = (verb: string, extra: string[] = []) =>
      defaultExec("mu", ["task", verb, "a", "-w", "w", ...extra, "--json"], {
        timeout: 30_000,
        maxBuffer: 1 << 20,
        env: w.env,
      });
    expect((await park("park", ["--why", "later"])).code).toBe(0);
    await l.pump();
    await flush();
    expect(w.spawns()).toEqual(["a", "b", "a"]);
    expect((await park("unpark")).code).toBe(0);
    await l.pump();
    await flush();
    expect(w.spawns()).toEqual(["a", "b", "a", "a"]);
    expect(aid(3)).toBe(aid(0));
    expect(l.status("w/g").subtasks.errors["w/a"]).toMatch(/replayed action/);
    await l.pump();
    await flush();
    expect(w.spawns()).toEqual(["a", "b", "a", "a"]);
  });
});

describe("S2: launches serialise by wave identity; a label in use in the workstream refuses", () => {
  it("two Goals launching wave `review` at once: one wins, the other writes nothing", async () => {
    const w = world();
    const l = w.launcher(0);
    const g1 = w.gate("delegates register w-review-a");
    const p1 = l.launch(wave("g", "review", ["a", "b"]));
    await g1.reached;
    const p2 = l.launch(wave("h", "review", ["c", "d"]));
    await flush();
    g1.release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toMatchObject({ ok: true });
    expect(r2).toMatchObject({ ok: false, code: "conflict" });
    // Nothing durable for h: no LAUNCH, no calls.
    expect(w.writes().filter((a) => a.includes("h") || a.includes("w-review-c"))).toEqual([]);
  });

  it("a label whose earlier launch wrote LAUNCH but registered nothing still refuses", async () => {
    const w = world();
    // A launch whose first register failed: its LAUNCH note stays on g, no call in mu.
    const launch = [
      "LAUNCH [v1] set=review kind=wave",
      "source: task:w/g",
      "checkout: none",
      `slot 1: wave:${CALLER}/w/review`,
    ].join("\n");
    const noted = await defaultExec(
      "mu",
      ["task", "note", "g", "-w", "w", "--author", "mural", "-"],
      {
        timeout: 30_000,
        maxBuffer: 1 << 20,
        env: w.env,
        input: launch,
      },
    );
    expect(noted.code).toBe(0);
    const l = w.launcher(0);
    const n = w.writes().length;
    expect(await l.launch(wave("h", "review", ["c", "d"]))).toMatchObject({
      ok: false,
      code: "conflict",
    });
    expect(await l.launch(subtasks("h", "review", ["c", "d"]))).toMatchObject({
      ok: false,
      code: "conflict",
    });
    expect(w.writes()).toHaveLength(n);
  });
});

function app(w: ReturnType<typeof world>, split: SplitLauncher) {
  const f = fakes();
  const projector = createProjector({
    mu: w.mu,
    murmur: f.murmur,
    session: f.session,
    actions: createCliActions({ env: w.env }),
    env: w.env,
    delegateSessionsDir: mkTmp("mural-w2fix-ds-"),
  });
  closers.push(() => projector.close());
  return createApp({ projector, split, git: w.git });
}
const post = async (a: ReturnType<typeof createApp>, url: string, body: unknown) =>
  (await (
    await a.request(url, {
      method: "POST",
      headers: { host: "127.0.0.1", "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  ).json()) as { ok: boolean; code: string; message?: string };

describe("S3: Close vs an in-flight split launch", () => {
  it("Close refuses while this server is launching a split on the Goal", async () => {
    const w = world();
    const l = w.launcher(0);
    const a = app(w, l);
    const g1 = w.gate("delegates register w-r1-a");
    const p = l.launch(wave("g", "r1", ["a", "b"]));
    await g1.reached;
    const r = await post(a, "/api/actions/close", { workstream: "w", task: "g", evidence: "x" });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/launch/);
    expect(getTask(w.db, "g", "w")?.status).toBe("OPEN");
    g1.release();
    expect(await p).toMatchObject({ ok: true });
  });

  it("the launcher re-checks the Goal before every register / add: a Goal closed elsewhere stops it", async () => {
    const w = world();
    const l = w.launcher(0);
    const g1 = w.gate("delegates register w-r1-a");
    const p = l.launch(wave("g", "r1", ["a", "b"]));
    await g1.reached;
    closeTask(w.db, "g", { workstream: "w", evidence: "closed in another tab" });
    g1.release();
    expect(await p).toMatchObject({ ok: false });
    expect(w.argv.some((a) => a[2] === "w-r1-b")).toBe(false);

    const g2 = w.gate("task add a");
    const q = l.launch(subtasks("h", "s1", ["a", "b"]));
    await g2.reached;
    closeTask(w.db, "h", { workstream: "w", evidence: "closed" });
    g2.release();
    expect(await q).toMatchObject({ ok: false });
    expect(w.argv.some((a) => a[1] === "add" && a[2] === "b")).toBe(false);
  });

  it("a Goal closed while its split runs gets no more workers", async () => {
    const w = world();
    const l = w.launcher(1);
    expect(await l.launch(subtasks("g", "s1", ["a", "b"]))).toMatchObject({ ok: true });
    await flush();
    expect(w.spawns()).toEqual(["a"]);
    closeTask(w.db, "a", { workstream: "w", evidence: "done" });
    closeTask(w.db, "g", { workstream: "w", as: "superseded", why: "dropped" });
    await l.pump();
    await flush();
    expect(w.spawns()).toEqual(["a"]);
    expect(l.status().subtasks.watched).toEqual([]);
  });
});

describe("S7: preflight refuses before anything durable", () => {
  it("a repo path the LAUNCH grammar cannot carry refuses with no write", async () => {
    const w = world({ repo: "/tmp/My Project" });
    const l = w.launcher(0);
    const r = await l.launch(subtasks("g", "s1", ["a", "b"], { repo: "/tmp/My Project" }));
    expect(r).toMatchObject({ ok: false, code: "usage" });
    expect(w.argv).toEqual([]);
  });

  it("a part id taken by a closed (hidden) task refuses with no write; a corrected retry under the same label works", async () => {
    const w = world();
    addTask(w.db, { localId: "old", workstream: "w", title: "unrelated" });
    closeTask(w.db, "old", { workstream: "w", evidence: "done long ago" });
    const l = w.launcher(0);
    expect(await l.launch(subtasks("g", "s1", ["a", "old"]))).toMatchObject({
      ok: false,
      code: "conflict",
    });
    expect(w.argv).toEqual([]);
    expect(await l.launch(subtasks("g", "s1", ["a", "b"]))).toMatchObject({ ok: true });
  });

  it("a wave call id already in mu refuses with no write", async () => {
    const w = world();
    const reg = await defaultExec(
      "mu",
      ["delegates", "register", "w-r9-a", "-w", "w", "--caller", "pi:x", "--text", "-", "--json"],
      { timeout: 30_000, maxBuffer: 1 << 20, env: w.env, input: "hi" },
    );
    expect(reg.code).toBe(0);
    const l = w.launcher(0);
    expect(await l.launch(wave("g", "r9", ["a", "b"]))).toMatchObject({
      ok: false,
      code: "conflict",
    });
    expect(w.argv).toEqual([]);
  });

  it("a closed Goal refuses with no write", async () => {
    const w = world();
    closeTask(w.db, "g", { workstream: "w", evidence: "done" });
    const l = w.launcher(0);
    expect(await l.launch(wave("g", "r1", ["a", "b"]))).toMatchObject({ ok: false });
    expect(w.argv).toEqual([]);
  });
});

describe("S8: stop() fences writes, aborts pending CLI calls, awaits launches", () => {
  it("stop during a pending register: the call is aborted, no later write reaches exec", async () => {
    const w = world();
    const l = w.launcher(0);
    const g1 = w.gate("delegates register w-r1-a");
    const p = l.launch(wave("g", "r1", ["a", "b"]));
    const opts = await g1.reached;
    let launchDone = false;
    void p.then(() => {
      launchDone = true;
    });
    await l.stop();
    expect(opts.signal?.aborted).toBe(true);
    expect(launchDone).toBe(true);
    const n = w.argv.length;
    g1.release();
    await flush();
    expect(w.argv).toHaveLength(n);
    expect(w.argv.some((a) => a[2] === "w-r1-b")).toBe(false);
    expect(await p).toMatchObject({ ok: false });
  });
});

describe("C8 server half: runner errors per Goal on /api/split/status?goal=", () => {
  it("a spawn failure on g shows under goal=w/g only, in the existing shape", async () => {
    const w = world();
    const failing: Exec = async (file, a, opts) =>
      a[0] === "agent" && a[1] === "spawn"
        ? {
            code: 1,
            stdout: JSON.stringify({ ok: false, error: { message: "no worktree" } }),
            stderr: "",
          }
        : w.exec(file, a, opts);
    const l = createSplitLauncher({
      mu: w.mu,
      exec: failing,
      git: w.git,
      caller: CALLER,
      env: w.env,
      cap: 2,
      pollMs: 0,
    });
    closers.push(() => l.stop());
    const a = app(w, l);
    expect(await l.launch(subtasks("g", "s1", ["a", "b"]))).toMatchObject({ ok: true });
    expect(await l.launch(subtasks("h", "s2", ["c", "d"]))).toMatchObject({ ok: true });
    await flush();
    const get = async (q: string) =>
      (await (
        await a.request(`/api/split/status${q}`, { headers: { host: "127.0.0.1" } })
      ).json()) as {
        cap: number;
        subtasks: { errors: Record<string, string>; watched: string[]; spawning: string[] };
        waves: { errors: Record<string, string>; running: string[] };
      };
    const all = await get("");
    expect(Object.keys(all.subtasks.errors).sort()).toEqual(["w/a", "w/b", "w/c", "w/d"]);
    const g = await get(`?goal=${encodeURIComponent("w/g")}`);
    expect(g.cap).toBe(2);
    expect(Object.keys(g.subtasks.errors).sort()).toEqual(["w/a", "w/b"]);
    expect(g.subtasks.watched).toEqual(["w/g"]);
    expect(g.waves).toEqual({ running: [], errors: {} });
    expect(listTasks(w.db, "w").length).toBeGreaterThan(0);
  });
});

describe("S3: the Close guard's launching input", () => {
  it("a split in flight on the Goal is a guard reason", () => {
    const goal = { goalKey: "w/g", nodes: [], edges: [], waves: [], sets: [] } as never;
    expect(closeGuard(goal)).toEqual({ ok: true });
    expect(closeGuard(goal, [], [], ["r1"])).toEqual({
      ok: false,
      reasons: ["split r1 is still launching"],
    });
  });
});
