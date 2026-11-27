import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createCliActions, type Exec } from "../src/server/actions.js";
import { installationIdPath, muralCaller } from "../src/server/identity.js";

const BORROWED = {
  PI_SESSION_ID: "s",
  PI_SESSION_FILE: "/f",
  PI_SESSION_X: "1",
  MU_ACTOR_SESSION: "a",
  MU_ACTOR_ANCHOR: "b",
  MU_ACTOR_FUTURE: "c",
};

describe("mural acts as itself", () => {
  it("note, send and spawn never carry a borrowed session env", async () => {
    const exec = vi.fn<Exec>(async () => ({ code: 0, stdout: "{}", stderr: "" }));
    const a = createCliActions({ exec, env: { PATH: "/bin", ...BORROWED } });
    await a.taskNote("ws", "t", "x");
    await a.send({ kind: "mu", workstream: "ws", agent: "w", harness: "pi" }, "hi");
    await a.promote({
      workstream: "ws",
      goal: "g",
      id: "n",
      title: "T",
      spawn: { agent: "w", placement: { kind: "local" } },
    });
    expect(exec.mock.calls.length).toBeGreaterThanOrEqual(4);
    for (const [, , opts] of exec.mock.calls) {
      for (const k of Object.keys(BORROWED)) expect(opts.env).not.toHaveProperty(k);
      expect(opts.env.PATH).toBe("/bin");
    }
  });

  it("task notes carry --author mural", async () => {
    const exec = vi.fn<Exec>(async () => ({ code: 0, stdout: "{}", stderr: "" }));
    await createCliActions({ exec, env: {} }).taskNote("ws", "t", "x");
    const args = exec.mock.calls[0]?.[1] ?? [];
    expect(args[args.indexOf("--author") + 1]).toBe("mural");
  });

  it("promote and split initial notes carry --note-author mural", async () => {
    const exec = vi.fn<Exec>(async () => ({ code: 0, stdout: "{}", stderr: "" }));
    const a = createCliActions({ exec, env: {} });
    await a.promote({ workstream: "ws", goal: "g", id: "n", title: "T", note: "brief" });
    await a.split({
      workstream: "ws",
      parent: "p",
      tasks: [
        { id: "a", title: "A" },
        { id: "b", title: "B" },
      ],
      note: "shared",
    });
    expect(exec).toHaveBeenCalledTimes(2);
    for (const [, args] of exec.mock.calls)
      expect(args[args.indexOf("--note-author") + 1]).toBe("mural");
  });

  it("muralCaller is stable and persisted 0600", () => {
    const home = mkdtempSync(join(tmpdir(), "mural-id-"));
    const env = { HOME: home };
    const c = muralCaller(env);
    expect(c).toMatch(/^mural:[0-9a-f-]{36}$/);
    expect(muralCaller(env)).toBe(c);
    expect(statSync(installationIdPath(env)).mode & 0o777).toBe(0o600);
  });
});
