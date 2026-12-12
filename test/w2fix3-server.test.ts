// w2fix3, server side on a REAL disposable mu DB (mural's writes through the real `mu` CLI; what
// an agent, mu's spawn or pi does on its own through the real SDK), the real adapter, projector
// and Hono app; only the fork arm's pane and pi are faked at the exec boundary (test/real-mu.ts):
//   1  S6: a re-spawned namesake in the SAME workstream never backs the old claimant's close
//   2  fork Retry never duplicates an arm: mu's spawn evidence on a nonzero spawn is kept, and
//      an arm whose pre-minted uuid is in mu's agents or has a transcript is not spawned again
//   3  fork Retry re-reads the Goal (closed: nothing spawned) and shares the Close fence
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addTask,
  claimTask,
  closeTask,
  type Db,
  deleteAgent,
  emitEvent,
  getTask,
  insertAgent,
  listAgents,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { ExecOutcome } from "../src/server/actions.js";
import { createSessionAdapter } from "../src/server/adapters/session/index.js";
import { createForkNavigator, createForkSpawner } from "../src/server/fork.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import type { ForkResultData } from "../src/shared/fork.js";
import { landingRepo, stack } from "./fsj1a-stack.js";
import { forkPane, muWorld } from "./real-mu.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const c of closers.splice(0).reverse()) await c();
});

type Landing = {
  units: { key: string; rung: string; solid: boolean }[];
  guard: { ok: boolean; reasons?: string[] };
};
const get = async <T>(s: ReturnType<typeof stack>, url: string) =>
  (await (await s.app.request(url, { headers: { host: "127.0.0.1" } })).json()) as T;

// ---- 1: S6 --------------------------------------------------------------------------------

/** `mu agent spawn <name> -w <ws>`: the agent row, then mu's agent.spawn op (prose payload). */
const spawnAgent = (db: Db, ws: string, name: string, pane: string) => {
  insertAgent(db, { name, workstream: ws, paneId: pane });
  emitEvent(db, ws, "agent.spawn", `agent spawn ${name} (cli=pi, pane=${pane}, ctl=ok)`, "op");
};
/** `mu agent close <ws>/<name>`: the row goes (its tasks' owner is nulled), then the typed op. */
const agentClose = (db: Db, ws: string, name: string, landing: Record<string, unknown>) => {
  deleteAgent(db, name, ws);
  emitEvent(
    db,
    "w",
    "agent.close",
    JSON.stringify({ text: `agent close ${name}`, name, landing }),
    "system",
  );
};

describe("1 (S6): a re-spawned namesake in the same workstream is a different worker", () => {
  it("merge_x's ghost-reaped claimant, then a new merger_1 closes landed work: merge_x stays unverified and C refuses", async () => {
    const g = landingRepo();
    const m = muWorld(closers);
    m.blocker("merge_x", "merge");
    spawnAgent(m.db, "w", "merger_1", "%1");
    await claimTask(m.db, "merge_x", { workstream: "w", agentName: "merger_1" });
    closeTask(m.db, "merge_x", { workstream: "w", evidence: "merged" });
    deleteAgent(m.db, "merger_1", "w"); // ghost reap: the row goes, no agent.close op
    // The name is reused in w for unrelated work, which lands and is closed with a record.
    spawnAgent(m.db, "w", "merger_1", "%2");
    addTask(m.db, { localId: "other", workstream: "w", title: "other work" });
    await claimTask(m.db, "other", { workstream: "w", agentName: "merger_1" });
    closeTask(m.db, "other", { workstream: "w", evidence: "done" });
    agentClose(m.db, "w", "merger_1", {
      repo_root: g.repo,
      target_ref: "refs/heads/main",
      base_sha: g.base,
      head_sha: g.feat,
      preserved_ref: null,
    });
    const rec = await m.mu.readCloseRecord?.("w", "merge_x");
    expect(rec?.data).toBeNull();
    // The later worker's own record is still exact.
    expect((await m.mu.readCloseRecord?.("w", "other"))?.data).toMatchObject({
      agent: "merger_1",
      landing: { headSha: g.feat },
    });

    const s = stack({ tasks: [], mu: m.mu, muEnv: m.env });
    closers.push(() => s.projector.close());
    const q = new URLSearchParams({ repo: g.repo, target: "main" });
    const l = await get<Landing>(s, `/api/goals/w/g/landing?${q}`);
    const unit = l.units.find((u) => u.key === "w/merge_x");
    expect(unit).toMatchObject({ rung: "unverified", solid: false });
    expect(l.guard.ok).toBe(false);
    const closed = await s.post("close", { workstream: "w", task: "g", evidence: "x" });
    expect(closed).toMatchObject({ ok: false, code: "refused" });
    expect(getTask(m.db, "g", "w")?.status).not.toBe("CLOSED");
  });

  it("the claimant's own close before the name is re-spawned is still its record", async () => {
    const m = muWorld(closers);
    m.blocker("merge_x", "merge");
    spawnAgent(m.db, "w", "merger_1", "%1");
    await claimTask(m.db, "merge_x", { workstream: "w", agentName: "merger_1" });
    closeTask(m.db, "merge_x", { workstream: "w", evidence: "merged" });
    agentClose(m.db, "w", "merger_1", { head_sha: "a".repeat(40) });
    spawnAgent(m.db, "w", "merger_1", "%2"); // reused afterwards: does not end the past window
    expect((await m.mu.readCloseRecord?.("w", "merge_x"))?.data).toMatchObject({
      agent: "merger_1",
      landing: { headSha: "a".repeat(40) },
    });
  });
});

// ---- 2 + 3: fork Retry ----------------------------------------------------------------------

const SRC = "21111111-2222-4333-8444-555555555555";
const T = "2026-11-28T00:00:00Z";
const msg = (id: string, parentId: string | null, role: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role, content: [{ type: "text", text }] },
});
const body = {
  sessionKey: `pi:${SRC}`,
  entryId: "e2",
  workstream: "w",
  arms: [{ prompt: "try A" }, { prompt: "try B" }],
  goal: { workstream: "w", id: "g" },
  requestId: "req-1",
};
type Fork = { ok: boolean; code: string; message?: string; data?: ForkResultData };

function forkWorld(o: Parameters<typeof forkPane>[3] & { hold?: (n: number) => boolean } = {}) {
  const m = muWorld(closers);
  const files = new Map<string, string>();
  const src = join(m.dir, `2026-11-28T00-00-00-000Z_${SRC}.jsonl`);
  writeFileSync(
    src,
    [
      { type: "session", version: 3, id: SRC, timestamp: T, cwd: m.dir },
      msg("e1", null, "user", "plan it"),
      msg("e2", "e1", "assistant", "here is a plan"),
    ]
      .map((x) => `${JSON.stringify(x)}\n`)
      .join(""),
  );
  files.set(SRC, src);
  m.link(`pi:${SRC}`);
  const pane = forkPane(m.db, files, m.dir, o);
  const spawns: string[][] = [];
  let release: (() => void) | null = null;
  const held = { started: false };
  const exec = async (_f: string, a: string[], opts: { input?: string }): Promise<ExecOutcome> => {
    const n = spawns.length;
    spawns.push(a);
    if (o.hold?.(n)) {
      held.started = true;
      await new Promise<void>((r) => {
        release = r;
      });
    }
    return pane.spawn(a, opts.input);
  };
  let launcher = null as SplitLauncher | null;
  const s = stack({
    tasks: [],
    mu: m.mu,
    muEnv: m.env,
    session: createSessionAdapter(),
    resolveSessionFile: (id) => files.get(id),
    split: (mu) => {
      launcher = createSplitLauncher({ mu, caller: "mural:w2fix3", env: m.env, pollMs: 0 });
      return launcher;
    },
    app: {
      fork: {
        env: { MU_MUX: "rex" },
        initiator: "mural:test",
        spawn: createForkSpawner({ exec, env: {} }),
        navigate: createForkNavigator({
          exec: (_f, a, opts) => pane.navigate(a, opts.input),
          env: {},
        }),
      },
    },
  });
  closers.push(async () => {
    await launcher?.stop();
    s.projector.close();
  });
  const uuidOf = (a: string[]) =>
    /--session-id (\S+)/.exec(a[a.indexOf("--command") + 1] ?? "")?.[1];
  /** mu's agent rows running pi session `uuid` (their recorded --command). */
  const agentsOf = (uuid: string) =>
    listAgents(m.db).filter((x) => x.command?.includes(`--session-id ${uuid}`));
  return { m, s, spawns, uuidOf, agentsOf, held, release: () => release?.() };
}

describe("2a: a nonzero spawn whose envelope carries the spawned agent is a spawned arm", () => {
  it("mu's exit-1 AgentCtlUnreachableError: arm 2 is spawned, prompt not delivered; Retry spawns nothing", async () => {
    const w = forkWorld({ after: (n) => (n === 1 ? "ctl" : undefined) });
    const first = (await w.s.post("fork", body)) as Fork;
    const arm2 = first.data?.arms[1];
    expect(arm2).toMatchObject({ status: "spawned", delivered: false, agent: "fork-2" });
    expect(arm2?.message).toMatch(/control socket is missing/);
    expect(first.data?.arms.map((a) => a.status)).toEqual(["spawned", "spawned"]);
    // Nothing to retry; a re-sent request (double submit) spawns nothing either.
    const again = (await w.s.post("fork", body)) as Fork;
    expect(again.data?.arms.map((a) => a.status)).toEqual(["spawned", "spawned"]);
    expect(w.spawns).toHaveLength(2);
    expect(w.agentsOf(arm2?.uuid as string)).toHaveLength(1);
  });
});

describe("2b: Retry checks the arm's pre-minted uuid in mu's agents and its transcript first", () => {
  it("a timed-out spawn whose pane is registered: Retry reports the agent, spawns nothing", async () => {
    const w = forkWorld({ after: (n) => (n === 1 ? "timeout" : undefined) });
    const first = (await w.s.post("fork", body)) as Fork;
    expect(first.data?.arms.map((a) => a.status)).toEqual(["spawned", "failed"]);
    const uuid = first.data?.arms[1]?.uuid as string;
    expect(w.agentsOf(uuid)).toHaveLength(1);
    const retry = (await w.s.post("fork", body)) as Fork;
    expect(retry.ok).toBe(true);
    expect(retry.data?.arms[1]).toMatchObject({ uuid, status: "spawned", agent: "fork-2" });
    expect(retry.data?.arms[1]?.message).toMatch(/already in mu/);
    expect(w.spawns).toHaveLength(2);
    expect(w.agentsOf(uuid)).toHaveLength(1);
  });

  it("the timed-out arm's agent is gone but its transcript exists: Retry spawns nothing", async () => {
    const w = forkWorld({ after: (n) => (n === 1 ? "timeout" : undefined) });
    const first = (await w.s.post("fork", body)) as Fork;
    const uuid = first.data?.arms[1]?.uuid as string;
    for (const a of w.agentsOf(uuid)) deleteAgent(w.m.db, a.name, "w"); // ghost reaped
    const retry = (await w.s.post("fork", body)) as Fork;
    expect(retry.data?.arms[1]).toMatchObject({ uuid, status: "spawned" });
    expect(retry.data?.arms[1]?.message).toMatch(/transcript/);
    expect(w.spawns).toHaveLength(2);
  });

  it("a genuine no-pane failure still retries, once, under the same uuid", async () => {
    const w = forkWorld({ fail: (n) => n === 1 });
    const first = (await w.s.post("fork", body)) as Fork;
    expect(first.data?.arms.map((a) => a.status)).toEqual(["spawned", "failed"]);
    const uuid = first.data?.arms[1]?.uuid as string;
    const retry = (await w.s.post("fork", body)) as Fork;
    expect(retry).toMatchObject({ ok: true });
    expect(w.spawns).toHaveLength(3);
    expect(w.uuidOf(w.spawns[2] as string[])).toBe(uuid);
    expect(w.agentsOf(uuid)).toHaveLength(1);
  });
});

describe("3: fork Retry re-reads the Goal and shares the Close fence", () => {
  it("the Goal was closed after the failure: Retry refuses, nothing spawned", async () => {
    const w = forkWorld({ fail: (n) => n === 1 });
    await w.s.post("fork", body);
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + 11 * 60_000); // the launch window is over: C is free
    const closed = await w.s.post("close", { workstream: "w", task: "g", evidence: "done" });
    expect(closed).toMatchObject({ ok: true });
    expect(getTask(w.m.db, "g", "w")?.status).toBe("CLOSED");
    const retry = (await w.s.post("fork", body)) as Fork;
    expect(retry).toMatchObject({ ok: false, code: "refused" });
    expect(retry.message).toMatch(/closed/);
    expect(w.spawns).toHaveLength(2);
  });

  it("Close while a retry is spawning is refused by the fence; the arm lands", async () => {
    const w = forkWorld({ fail: (n) => n === 1, hold: (n) => n === 2 });
    await w.s.post("fork", body);
    // Past the launch window: only the in-flight retry can hold C now.
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect((await get<Landing>(w.s, "/api/goals/w/g/landing")).guard).toEqual({ ok: true });
    const retry = w.s.post("fork", body) as Promise<Fork>;
    await vi.waitFor(() => expect(w.held.started).toBe(true));
    const l = await get<Landing>(w.s, "/api/goals/w/g/landing");
    expect(l.guard.reasons?.join("; ")).toMatch(/still launching/);
    const closed = await w.s.post("close", { workstream: "w", task: "g", evidence: "done" });
    expect(closed).toMatchObject({ ok: false, code: "refused" });
    expect(closed.message).toMatch(/still launching/);
    w.release();
    expect((await retry).ok).toBe(true);
    expect(getTask(w.m.db, "g", "w")?.status).not.toBe("CLOSED");
  });

  it("a retry while a Close is running is refused, nothing spawned", async () => {
    const w = forkWorld({ fail: (n) => n === 1 });
    await w.s.post("fork", body);
    let go: (() => void) | null = null;
    const real = w.s.f.actions.close;
    w.s.f.actions.close = async (p) => {
      await new Promise<void>((r) => {
        go = r;
      });
      return real(p);
    };
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + 11 * 60_000);
    const closing = w.s.post("close", { workstream: "w", task: "g", evidence: "done" });
    await vi.waitFor(() => expect(go).not.toBeNull());
    const retry = (await w.s.post("fork", body)) as Fork;
    expect(retry).toMatchObject({ ok: false, code: "refused" });
    expect(retry.message).toMatch(/being closed/);
    (go as unknown as () => void)();
    expect(await closing).toMatchObject({ ok: true });
    expect(w.spawns).toHaveLength(2);
  });
});
