import { describe, expect, it, vi } from "vitest";
import { COLLECT_FLOOR_MS, createMurmurAdapter } from "./murmur.js";
import { stripAnsi } from "./session/glance.js";

class TooNew extends Error {}
const identity = { host_id: "h" } as never;
const pane = { host_id: "h", server: { kind: "default" }, pane: "%1" } as never;
const id = (pane: string, host_id = "h", kind = "default") =>
  ({ host_id, server: { kind }, pane }) as never;
const mk = (o: Record<string, unknown> = {}) => {
  const store = { close: vi.fn() };
  let t = 1_000_000;
  const deps = {
    openStore: vi.fn(() => store),
    loadIdentity: vi.fn(() => identity),
    localStatus: vi.fn(async () => ({ counts: {}, panes: [pane], peers: [] })),
    glance: vi.fn(() => "\u001b[1mhi\u001b[0m"),
    runCollect: vi.fn(async () => {}),
    StoreTooNewError: TooNew,
    now: () => t,
    ...o,
  };
  return { store, deps, tick: (ms: number) => (t += ms), a: createMurmurAdapter(deps as never) };
};

describe("murmur adapter", () => {
  it("reads status read-only and opens the store once", async () => {
    const { a, deps } = mk();
    expect((await a.readStatus()).health.status).toBe("ok");
    const r = await a.readStatus();
    expect(r.status?.panes).toHaveLength(1);
    expect(deps.openStore).toHaveBeenCalledTimes(1);
    expect(deps.openStore).toHaveBeenCalledWith({ readonly: true });
  });

  it("null identity -> not_initialized", async () => {
    const { a } = mk({ loadIdentity: () => null });
    expect(await a.readStatus()).toMatchObject({
      health: { status: "not_initialized" },
      status: null,
    });
  });

  it("missing store -> not_initialized", async () => {
    const { a } = mk({
      openStore: () => {
        throw Object.assign(new Error("nope"), { code: "ENOENT" });
      },
    });
    expect((await a.readStatus()).health.status).toBe("not_initialized");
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
      localStatus: async () => {
        throw new Error("boom");
      },
    });
    expect((await a.readStatus()).health).toEqual({ status: "io_error", message: "boom" });
  });

  it("a status error drops the store so the next read reopens", async () => {
    let fail = true;
    const { a, deps, store } = mk({
      localStatus: async () => {
        if (fail) throw new Error("boom");
        return { counts: {}, panes: [pane], peers: [] };
      },
    });
    expect((await a.readStatus()).health.status).toBe("io_error");
    expect(store.close).toHaveBeenCalledTimes(1);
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
