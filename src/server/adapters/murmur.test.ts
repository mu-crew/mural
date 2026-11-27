import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { COLLECT_FLOOR_MS, createMurmurAdapter } from "./murmur.js";
import { stripAnsi } from "./session/glance.js";

class TooNew extends Error {}
const pane = { host_id: "h", server: { kind: "default" }, pane: "%1" } as never;
const id = (pane: string, host_id = "h", kind = "default") =>
  ({ host_id, server: { kind }, pane }) as never;
const mk = (o: Record<string, unknown> = {}) => {
  const store = { close: vi.fn() };
  let t = 1_000_000;
  const deps = {
    openStore: vi.fn(() => store),
    runStatus: vi.fn(async () => ({ counts: {}, panes: [pane], peers: [] })),
    glance: vi.fn(() => "\u001b[1mhi\u001b[0m"),
    runCollect: vi.fn(async () => {}),
    StoreTooNewError: TooNew,
    now: () => t,
    ...o,
  };
  return { store, deps, tick: (ms: number) => (t += ms), a: createMurmurAdapter(deps as never) };
};

describe("murmur adapter", () => {
  it("reads status via the CLI runner and opens the read-only store once", async () => {
    const { a, deps } = mk();
    expect((await a.readStatus()).health.status).toBe("ok");
    const r = await a.readStatus();
    expect(r.status?.panes).toHaveLength(1);
    expect(deps.openStore).toHaveBeenCalledTimes(1);
  });

  it("CLI says not initialised -> not_initialized (no in-process identity read)", async () => {
    const { a } = mk({
      runStatus: async () => {
        throw Object.assign(new Error("murmur is not initialised"), {
          code: "MURMUR_NOT_INITIALIZED",
        });
      },
    });
    expect(await a.readStatus()).toMatchObject({
      health: { status: "not_initialized" },
      status: null,
    });
  });

  it("no store yet but the CLI read works (fresh init): status ok, glance unavailable", async () => {
    const { a } = mk({
      openStore: () => {
        throw Object.assign(new Error("nope"), { code: "ENOENT" });
      },
    });
    const r = await a.readStatus();
    expect(r.health.status).toBe("ok");
    expect(r.status?.panes).toHaveLength(1);
    expect(a.readGlance(id("%1"))).toBeNull();
  });

  it("StoreTooNewError -> version_mismatch", async () => {
    const { a } = mk({
      openStore: () => {
        throw new TooNew("too new");
      },
    });
    expect((await a.readStatus()).health).toEqual({
      status: "version_mismatch",
      message: "too new",
    });
  });

  it("other errors -> io_error", async () => {
    const { a } = mk({
      runStatus: async () => {
        throw new Error("boom");
      },
    });
    expect((await a.readStatus()).health).toEqual({ status: "io_error", message: "boom" });
  });

  it("a status error is reported and the next read recovers", async () => {
    let fail = true;
    const { a } = mk({
      runStatus: async () => {
        if (fail) throw new Error("boom");
        return { counts: {}, panes: [pane], peers: [] };
      },
    });
    expect((await a.readStatus()).health.status).toBe("io_error");
    fail = false;
    expect((await a.readStatus()).health.status).toBe("ok");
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

describe("murmur adapter: production status runner (fake murmur on PATH)", () => {
  const withFakeMurmur = async (script: string, fn: () => Promise<void>) => {
    const dir = mkdtempSync(join(tmpdir(), "mural-fakemurmur-"));
    writeFileSync(join(dir, "murmur"), `#!/bin/sh\n${script}\n`);
    chmodSync(join(dir, "murmur"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${dir}:${path}`;
    try {
      await fn();
    } finally {
      process.env.PATH = path;
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("polls `murmur status --json --cached` (never reaches peers) and parses it", async () => {
    await withFakeMurmur(
      `[ "$*" = "status --json --cached" ] || { echo "bad args: $*" >&2; exit 2; }\necho '{"counts":{},"panes":[{"pane":"%1"}],"peers":[]}'`,
      async () => {
        const a = createMurmurAdapter({ openStore: () => ({ close() {} }) as never });
        const r = await a.readStatus();
        expect(r.health.status).toBe("ok");
        expect(r.status?.panes).toHaveLength(1);
      },
    );
  });

  it("maps the CLI's exit 4 (store from a newer murmur) to version_mismatch", async () => {
    await withFakeMurmur(
      `echo "murmur: store schema 9 is newer than this murmur (7)" >&2\nexit 4`,
      async () => {
        const a = createMurmurAdapter({ openStore: () => ({ close() {} }) as never });
        expect((await a.readStatus()).health).toMatchObject({
          status: "version_mismatch",
          message: expect.stringContaining("newer"),
        });
      },
    );
  });

  it("maps the CLI's 'not initialised' to not_initialized", async () => {
    await withFakeMurmur(
      `echo "murmur is not initialised on this node; run: murmur init" >&2\nexit 1`,
      async () => {
        const a = createMurmurAdapter({ openStore: () => ({ close() {} }) as never });
        expect((await a.readStatus()).health.status).toBe("not_initialized");
      },
    );
  });
});
