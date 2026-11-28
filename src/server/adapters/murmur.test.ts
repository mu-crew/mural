import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as sdk from "@mu-crew/murmur";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupTmp, mkTmp } from "../../../test/tmp.js";
import { COLLECT_FLOOR_MS, createMurmurAdapter, readIdentity } from "./murmur.js";
import { stripAnsi } from "./session/glance.js";

afterAll(cleanupTmp);

class TooNew extends Error {}
const ident = { host_id: "h", display_name: "n" };
const pane = { host_id: "h", server: { kind: "default" }, pane: "%1", recorded: true } as never;
const id = (pane: string, host_id = "h", kind = "default") =>
  ({ host_id, server: { kind }, pane }) as never;
const mk = (o: Record<string, unknown> = {}) => {
  const store = { close: vi.fn() };
  let t = 1_000_000;
  const deps = {
    openStore: vi.fn(() => store),
    readIdentity: vi.fn(() => ident),
    readStatus: vi.fn(async () => ({ counts: {}, panes: [pane], peers: [] })),
    glance: vi.fn(() => "\u001b[1mhi\u001b[0m"),
    runCollect: vi.fn(async () => {}),
    StoreTooNewError: TooNew,
    now: () => t,
    ...o,
  };
  return { store, deps, tick: (ms: number) => (t += ms), a: createMurmurAdapter(deps as never) };
};

describe("murmur adapter", () => {
  it("reads status in process on the read-only store, opened once, with the identity and now", async () => {
    const { a, deps, store } = mk();
    expect((await a.readStatus()).health.status).toBe("ok");
    const r = await a.readStatus();
    expect(r.status?.panes).toHaveLength(1);
    expect(deps.openStore).toHaveBeenCalledTimes(1);
    expect(deps.readStatus).toHaveBeenLastCalledWith(store, ident, 1_000_000);
  });

  it("no identity -> not_initialized; the store is not opened and nothing collects", async () => {
    const { a, deps } = mk({ readIdentity: () => null });
    expect(await a.readStatus()).toMatchObject({
      health: { status: "not_initialized", message: expect.stringContaining("murmur init") },
      status: null,
    });
    expect(deps.openStore).not.toHaveBeenCalled();
    expect(await a.maybeCollect(true)).toBeNull();
    expect(deps.runCollect).not.toHaveBeenCalled();
  });

  it("identity but no store yet (fresh `murmur init`): not_initialized, and collect creates it", async () => {
    let missing = true;
    const store = { close: vi.fn() };
    const { a, deps } = mk({
      openStore: vi.fn(() => {
        if (missing) throw Object.assign(new Error("nope"), { code: "SQLITE_CANTOPEN" });
        return store;
      }),
    });
    expect(await a.readStatus()).toMatchObject({
      health: { status: "not_initialized", message: expect.stringContaining("murmur collect") },
      status: null,
    });
    expect(a.readGlance(id("%1"))).toBeNull();
    expect(await a.maybeCollect(true)).toBe(true);
    missing = false;
    expect((await a.readStatus()).health.status).toBe("ok");
    expect(deps.openStore).toHaveBeenCalledTimes(2);
  });

  it("StoreTooNewError -> version_mismatch, and collect is skipped", async () => {
    const { a, deps } = mk({
      openStore: () => {
        throw new TooNew("too new");
      },
    });
    expect((await a.readStatus()).health).toEqual({
      status: "version_mismatch",
      message: "too new",
    });
    expect(await a.maybeCollect(true)).toBeNull();
    expect(deps.runCollect).not.toHaveBeenCalled();
  });

  it("other errors -> io_error", async () => {
    const { a } = mk({
      readStatus: async () => {
        throw new Error("boom");
      },
    });
    expect((await a.readStatus()).health).toEqual({ status: "io_error", message: "boom" });
  });

  it("a status error drops the handle; the next read reopens and recovers", async () => {
    let fail = true;
    const { a, deps, store } = mk({
      readStatus: async () => {
        if (fail) throw new Error("boom");
        return { counts: {}, panes: [pane], peers: [] };
      },
    });
    expect((await a.readStatus()).health.status).toBe("io_error");
    expect(store.close).toHaveBeenCalled();
    fail = false;
    expect((await a.readStatus()).health.status).toBe("ok");
    expect(deps.openStore).toHaveBeenCalledTimes(2);
  });

  it("glance preserves SGR color codes and returns null for unknown pane", async () => {
    const { a } = mk();
    await a.readStatus();
    expect(a.readGlance(id("%1"))).toBe("\u001b[1mhi\u001b[0m");
    expect(a.readGlance(id("%9"))).toBeNull();
    expect(a.readGlance(id("%1", "other"))).toBeNull();
    expect(a.readGlance(id("%1", "h", "rex"))).toBeNull();
    expect(stripAnsi("\u001b[38;2;1;2;3mx\u001b[0m")).toBe("x");
  });

  it("collect is floored at 15s and only when active", async () => {
    const { a, deps, tick } = mk();
    await a.readStatus();
    expect(await a.maybeCollect(false)).toBeNull();
    expect(deps.runCollect).not.toHaveBeenCalled();
    await a.maybeCollect(true);
    tick(COLLECT_FLOOR_MS - 1);
    expect(await a.maybeCollect(true)).toBeNull();
    expect(deps.runCollect).toHaveBeenCalledTimes(1);
    tick(1);
    await a.maybeCollect(true);
    expect(deps.runCollect).toHaveBeenCalledTimes(2);
  });

  it("collect failure is reported in health and does not throw", async () => {
    const { a } = mk({
      runCollect: vi.fn(async () => {
        throw new Error("boom");
      }),
    });
    await a.readStatus();
    expect(await a.maybeCollect(true)).toBeNull();
    expect(a.health()).toMatchObject({ status: "io_error", message: "boom" });
  });

  it("close closes the store", async () => {
    const { a, store } = mk();
    await a.readStatus();
    a.close();
    expect(store.close).toHaveBeenCalled();
  });
});

// The real SDK and CLI over a disposable murmur state dir: identity and shape come from
// murmur itself, not hand-built fixtures.
describe("murmur adapter: real SDK over a disposable store", () => {
  const saved = { state: process.env.MURMUR_STATE_DIR, config: process.env.MURMUR_CONFIG_DIR };
  let state = "";
  const murmur = (...args: string[]) =>
    execFileSync("murmur", args, { env: process.env, encoding: "utf8" });

  beforeEach(() => {
    const root = mkTmp("mural-murmur-");
    state = join(root, "state");
    process.env.MURMUR_STATE_DIR = state;
    process.env.MURMUR_CONFIG_DIR = join(root, "config");
  });
  afterEach(() => {
    for (const [k, v] of [
      ["MURMUR_STATE_DIR", saved.state],
      ["MURMUR_CONFIG_DIR", saved.config],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const snapshot = () => {
    const db = join(state, "state.db");
    const wal = `${db}-wal`;
    return {
      db: readFileSync(db).toString("base64"),
      mtime: statSync(db).mtimeMs,
      wal: existsSync(wal) ? statSync(wal).size : 0,
      files: readdirSync(state)
        .filter((f) => !f.endsWith("-shm") && !f.endsWith("-wal"))
        .sort(),
    };
  };

  it("not initialised: no identity -> not_initialized, nothing created in the state dir", async () => {
    const a = createMurmurAdapter();
    expect((await a.readStatus()).health.status).toBe("not_initialized");
    expect(existsSync(state)).toBe(false);
    a.close();
  });

  it("init but no store yet -> not_initialized pointing at collect", async () => {
    murmur("init", "--name", "t");
    const a = createMurmurAdapter();
    expect((await a.readStatus()).health).toMatchObject({
      status: "not_initialized",
      message: expect.stringContaining("murmur collect"),
    });
    expect(existsSync(join(state, "state.db"))).toBe(false);
    a.close();
  });

  it("reads the same panes as `murmur status --json --cached` and never writes the store", async () => {
    murmur("init", "--name", "t");
    const cli = JSON.parse(murmur("status", "--json", "--cached")) as sdk.StatusJson;
    const before = snapshot();
    const a = createMurmurAdapter();
    const r1 = await a.readStatus();
    const r2 = await a.readStatus();
    a.close();
    expect(r1.health).toEqual({ status: "ok" });
    expect(r2.health).toEqual({ status: "ok" });
    const ids = (s: { panes: { host_id: string; pane: string }[] }) =>
      s.panes.map((p) => `${p.host_id}/${p.pane}`).sort();
    expect(r1.status && ids(r1.status)).toEqual(ids(cli));
    expect(r1.status?.panes.every((p) => typeof p.recorded === "boolean")).toBe(true);
    expect(r1.status?.counts).toBeDefined();
    expect(snapshot()).toEqual(before);
  });

  it("readIdentity reads identity.json and never runs the legacy migration", () => {
    expect(readIdentity()).toBeNull();
    expect(existsSync(state)).toBe(false);
    murmur("init", "--name", "t");
    expect(readIdentity()).toMatchObject({ display_name: "t", host_id: expect.any(String) });
  });
});

describe("murmur adapter: production collect runner (fake murmur on PATH)", () => {
  it("runs `murmur collect --quiet --floored`", async () => {
    const dir = mkTmp("mural-fakemurmur-");
    const log = join(dir, "argv");
    writeFileSync(join(dir, "murmur"), `#!/bin/sh\necho "$*" > "${log}"\n`);
    chmodSync(join(dir, "murmur"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${dir}:${path}`;
    try {
      const a = createMurmurAdapter({
        openStore: () => ({ close() {} }) as never,
        readIdentity: () => ident,
        readStatus: async () => ({ counts: {}, panes: [], peers: [] }) as never,
      });
      await a.readStatus();
      expect(await a.maybeCollect(true)).toBe(true);
      expect(readFileSync(log, "utf8").trim()).toBe("collect --quiet --floored");
    } finally {
      process.env.PATH = path;
    }
  });
});
