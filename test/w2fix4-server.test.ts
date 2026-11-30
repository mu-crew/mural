// w2fix4, server side on a REAL disposable mu DB (real `mu` CLI writes, real adapter, projector,
// split launcher and Hono app); only the fork arm's pane and pi are faked at the exec boundary:
//   1  shutdown during a pinned fork Retry: no further arm spawns (the fence's signal reaches the
//      spawn loop and the spawn's exec)
//   2  mu's `delivery: "unknown"` on the arm's navigate --send is reported as unconfirmed, not
//      "not delivered", and the arm is never re-spawned
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { defaultExec, type ExecOptions, type ExecOutcome } from "../src/server/actions.js";
import { createSessionAdapter } from "../src/server/adapters/session/index.js";
import { createForkNavigator, createForkSpawner } from "../src/server/fork.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import type { ForkResultData } from "../src/shared/fork.js";
import { stack } from "./fsj1a-stack.js";
import { forkPane, muWorld } from "./real-mu.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const SRC = "41111111-2222-4333-8444-555555555555";
const T = "2026-11-29T00:00:00Z";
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
  requestId: "req-4",
};
type Fork = { ok: boolean; code: string; message?: string; data?: ForkResultData };

function forkWorld(o: Parameters<typeof forkPane>[3] & { hold?: (n: number) => boolean } = {}) {
  const m = muWorld(closers);
  const files = new Map<string, string>();
  const src = join(m.dir, `2026-11-29T00-00-00-000Z_${SRC}.jsonl`);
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
  const held = { started: false, release: () => {} };
  // Like execFile with `signal`: an aborted call ends with ABORT_ERR and never reaches mu.
  const exec = async (_f: string, a: string[], opts: ExecOptions): Promise<ExecOutcome> => {
    const n = spawns.length;
    spawns.push(a);
    if (o.hold?.(n)) {
      held.started = true;
      await new Promise<void>((r) => {
        held.release = r;
        opts.signal?.addEventListener("abort", () => r());
      });
      if (opts.signal?.aborted)
        return { code: null, stdout: "", stderr: "", errorCode: "ABORT_ERR" };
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
      launcher = createSplitLauncher({ mu, caller: "mural:w2fix4", env: m.env, pollMs: 0 });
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
    held.release();
    await launcher?.stop();
    s.projector.close();
  });
  return { s, spawns, held, stop: () => (launcher as SplitLauncher).stop() };
}

describe("1: shutdown during a pinned fork Retry spawns no further arm", () => {
  it("stop() while the Retry's first arm is spawning: arm 2 never spawns", async () => {
    const w = forkWorld({ fail: (n) => n < 2, hold: (n) => n === 2 });
    const first = (await w.s.post("fork", body)) as Fork;
    expect(first.data?.arms.map((a) => a.status)).toEqual(["failed", "failed"]);
    const retry = w.s.post("fork", body) as Promise<Fork>;
    await vi.waitFor(() => expect(w.held.started).toBe(true));
    const stopping = w.stop();
    w.held.release(); // the in-flight call answers after shutdown began
    const r = await retry;
    await stopping;
    expect(w.spawns).toHaveLength(3);
    expect(r.ok).toBe(false);
    expect(r.data?.arms[1]).toMatchObject({ status: "failed" });
    expect(r.data?.arms[1]?.message).toMatch(/shutting down/);
  });
});

describe("2: mu's delivery: unknown is unconfirmed, not undelivered", () => {
  it("arm 2's navigate --send is indeterminate: reported unconfirmed, Retry spawns nothing", async () => {
    const w = forkWorld({ after: (n) => (n === 1 ? "unknown" : undefined) });
    const first = (await w.s.post("fork", body)) as Fork;
    const arm2 = first.data?.arms[1];
    expect(arm2).toMatchObject({ status: "spawned", delivered: "unknown", agent: "fork-2" });
    expect(arm2?.message).toMatch(/delivery unconfirmed — check the pane before re-sending/);
    expect(arm2?.message).not.toMatch(/not delivered|not sent|not moved/);
    const again = (await w.s.post("fork", body)) as Fork;
    expect(again.data?.arms.map((a) => a.status)).toEqual(["spawned", "spawned"]);
    expect(w.spawns).toHaveLength(2);
  });
});

describe("3: defaultExec waits for an aborted child to exit before resolving (stop() fence)", () => {
  it("stop() does not resolve while an aborted child is still running and finishing work", async () => {
    const m = muWorld(closers);
    const ready = join(m.dir, "ready");
    const done = join(m.dir, "done");
    const ctl = new AbortController();
    // Child traps SIGINT, delays 150ms (simulating an in-flight ctl socket send), then writes `done`.
    const script = `
      const fs = require("node:fs");
      process.on("SIGINT", () => {
        setTimeout(() => { fs.writeFileSync(${JSON.stringify(done)}, "sent"); process.exit(0); }, 150);
      });
      fs.writeFileSync(${JSON.stringify(ready)}, "ok");
      setInterval(() => {}, 1000);
    `;
    const p = defaultExec(process.execPath, ["-e", script], {
      timeout: 5_000,
      maxBuffer: 1024 * 1024,
      env: process.env,
      signal: ctl.signal,
      killSignal: "SIGINT",
    });
    await vi.waitFor(() => expect(existsSync(ready)).toBe(true));
    ctl.abort();
    const res = await p;
    expect(res.errorCode).toBe("ABORT_ERR");
    // Must not resolve before the child has actually exited (done written).
    expect(existsSync(done)).toBe(true);
  });
});
