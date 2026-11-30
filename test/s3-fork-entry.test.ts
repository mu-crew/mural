// Slice 3 entry-level fork at the argv boundary (fake exec): every fork (the active leaf too,
// s3fix) spawns without --send and then moves the arm with
// `mu agent navigate <arm> -w <ws> --entry <id> --send -`
// (pi /tree semantics: a user entry lands before that prompt). Shutdown between the two steps
// sends nothing, and a navigate that fails after the spawn is a spawned arm: Retry never
// spawns a second pane for it.
import { describe, expect, it } from "vitest";
import { createCliActions, type Exec, type ExecOptions } from "../src/server/actions.js";
import {
  createForkNavigator,
  createForkSpawner,
  type ForkDeps,
  type ForkProgress,
  type ForkSource,
  forkSession,
} from "../src/server/fork.js";
import { type ForkRequest, type ForkResultData, forkPosition } from "../src/shared/fork.js";
import type { TurnNode } from "../src/shared/types.js";

const SRC = "11111111-2222-4333-8444-555555555555";
const U = ["aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002"];
const FILE = `/s/2026_${SRC}.jsonl`;

interface Call {
  file: string;
  args: string[];
  input?: string;
  signal?: AbortSignal;
}
type Reply = (args: string[], n: number) => { code: number; stdout: string };
const spawned = (name = "fork") => ({
  code: 0,
  stdout: JSON.stringify({ ok: true, data: { agent: { name }, ctl: "ok" } }),
});
const navigated = {
  code: 0,
  stdout: JSON.stringify({ ok: true, data: { entryId: "x", state: "busy", runs: 1 } }),
};
const okReply: Reply = (args) =>
  args[1] === "navigate"
    ? navigated
    : args[1] === "spawn"
      ? spawned()
      : { code: 0, stdout: JSON.stringify({ ok: true, data: {} }) };
function fakeExec(reply: Reply = okReply, onCall?: (c: Call) => void) {
  const calls: Call[] = [];
  const exec: Exec = async (file, args, opts: ExecOptions) => {
    const c: Call = {
      file,
      args,
      ...(opts.input !== undefined && opts.input !== "" ? { input: opts.input } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    };
    calls.push(c);
    onCall?.(c);
    return { ...reply(args, calls.length), stderr: "" };
  };
  return { exec, calls };
}

// u1 (prompt 1) -> a1 (assistant with a tool call; its result t1 folds into it) -> u2 -> a2 (leaf)
const node = (role: TurnNode["role"], parentId: string | null, lastEntryId?: string) => ({
  role,
  parentId,
  ...(lastEntryId ? { lastEntryId } : {}),
});
const source = (): ForkSource => ({
  sessionKey: `pi:${SRC}`,
  uuid: SRC,
  file: FILE,
  cwd: "/repo",
  activeLeafId: "a2",
  nodes: {
    u1: node("user", null),
    a1: node("assistant", "u1", "t1"),
    u2: node("user", "a1"),
    a2: node("assistant", "u2"),
  },
});

function deps(exec: Exec, over: Partial<ForkDeps> = {}): ForkDeps {
  const cli = createCliActions({ exec, env: {} });
  let i = 0;
  let a = 0;
  return {
    source: async () => source(),
    goalKnows: async () => true,
    note: (ws, id, text, ctx) => cli.taskNote(ws, id, text, { actionContext: ctx }),
    initiator: "mural:t",
    actionId: () => `00000000-0000-4000-8000-${String(++a).padStart(12, "0")}`,
    spawn: createForkSpawner({ exec, env: {} }),
    navigate: createForkNavigator({ exec, env: {} }),
    armExists: async () => ({ kind: "none" }),
    git: async () => ({ code: 1, stdout: "" }),
    uuid: () => U[i++] as string,
    setId: () => "fork-s3",
    mux: "tmux",
    ...over,
  };
}
const req = (o: Partial<ForkRequest> = {}): ForkRequest => ({
  sessionKey: `pi:${SRC}`,
  entryId: "a1",
  workstream: "w",
  arms: [{ prompt: "try A" }],
  ...o,
});
/** The arm's spawn, tagged: its action id (the deps mint the note's first, then the arm's,
 *  index + 2) and the selected turn as its origin. */
const bareSpawn = (uuid: string, entry = "a1") => [
  "agent",
  "spawn",
  "fork",
  "-w",
  "w",
  "--next-free",
  "--cli",
  "pi",
  "--command",
  `pi --fork '${FILE}' --session-id ${uuid}`,
  "--cwd",
  "/repo",
  "--action-id",
  `00000000-0000-4000-8000-${String(U.indexOf(uuid) + 2).padStart(12, "0")}`,
  "--initiator",
  "mural:t",
  "--action-origin",
  `thread:pi:${SRC}@${entry}`,
  "--json",
];
const navArgv = (entry: string, agent = "fork") => [
  "agent",
  "navigate",
  agent,
  "-w",
  "w",
  "--entry",
  entry,
  "--send",
  "-",
  "--json",
];

describe("forkPosition (pi navigateTree semantics)", () => {
  const s = source();
  it("leaf / at / before / unknown", () => {
    expect(forkPosition(s.nodes, s.activeLeafId, "a2")).toBe("leaf");
    expect(forkPosition(s.nodes, s.activeLeafId, "a1")).toBe("at");
    expect(forkPosition(s.nodes, s.activeLeafId, "u2")).toBe("before");
    expect(forkPosition(s.nodes, s.activeLeafId, "u1")).toBe("before");
    expect(forkPosition(s.nodes, s.activeLeafId, "zz")).toBeNull();
    // A user entry is "before" even when it is the active leaf (an unanswered prompt).
    expect(forkPosition(s.nodes, "u2", "u2")).toBe("before");
  });
});

describe("entry-level fork: spawn without --send, then mu agent navigate", () => {
  it("at the active leaf: bare spawn, then navigate to the leaf (s3fix: never spawn --send)", async () => {
    const x = fakeExec();
    const r = await forkSession(deps(x.exec), req({ entryId: "a2" }));
    expect(r.ok).toBe(true);
    expect(x.calls.map((c) => [c.args, c.input])).toEqual([
      [bareSpawn(U[0] as string, "a2"), undefined],
      [navArgv("a2"), "try A"],
    ]);
  });

  it("at a non-leaf assistant entry: navigates to its last folded entry (after its tool result)", async () => {
    const x = fakeExec();
    const r = await forkSession(deps(x.exec), req({ entryId: "a1" }));
    expect(r.ok).toBe(true);
    expect(x.calls.map((c) => [c.file, c.args, c.input])).toEqual([
      ["mu", bareSpawn(U[0] as string), undefined],
      ["mu", navArgv("t1"), "try A"],
    ]);
    expect((r.data as ForkResultData).arms[0]).toMatchObject({
      status: "spawned",
      agent: "fork",
      delivered: true,
    });
  });

  it("before a user prompt (also prompt 1): navigates to that user entry", async () => {
    for (const entry of ["u2", "u1"]) {
      const x = fakeExec();
      const r = await forkSession(deps(x.exec), req({ entryId: entry }));
      expect(r.ok).toBe(true);
      expect(x.calls[1]?.args).toEqual(navArgv(entry));
    }
  });

  it("navigates the agent mu actually spawned (--next-free may pick another name)", async () => {
    const x = fakeExec((args, n) => (n === 1 ? spawned("fork-3") : okReply(args, n)));
    await forkSession(deps(x.exec), req());
    expect(x.calls[1]?.args).toEqual(navArgv("t1", "fork-3"));
  });

  it("a pinned entry-level fork's LAUNCH names the selected entry", async () => {
    const x = fakeExec();
    const r = await forkSession(
      deps(x.exec),
      req({ entryId: "u2", goal: { workstream: "w", id: "g" } }),
    );
    expect(r.ok).toBe(true);
    expect(x.calls.map((c) => c.args[1])).toEqual(["note", "spawn", "navigate"]);
    expect(x.calls[0]?.input).toContain(`source: thread:pi:${SRC}@u2`);
  });

  it("refuses an entry the source transcript lacks, launching nothing", async () => {
    const x = fakeExec();
    const r = await forkSession(deps(x.exec), req({ entryId: "zz" }));
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/zz.*not in/);
    expect(x.calls).toHaveLength(0);
  });

  it("refuses an entry-level fork without a navigator, launching nothing", async () => {
    const x = fakeExec();
    const { navigate: _n, ...d } = deps(x.exec);
    const r = await forkSession(d, req());
    expect(r).toMatchObject({ ok: false, code: "unsupported" });
    expect(x.calls).toHaveLength(0);
  });
});

describe("entry-level fork: shutdown and failure between spawn and navigate", () => {
  it("shutdown during the spawn: the arm is spawned, never navigated or prompted", async () => {
    const ac = new AbortController();
    const x = fakeExec(okReply, (c) => {
      if (c.args[1] === "spawn") ac.abort();
    });
    const fence: ForkDeps["fence"] = (_g, _l, fn) => fn(ac.signal);
    const r = await forkSession(
      deps(x.exec, { fence }),
      req({ goal: { workstream: "w", id: "g" } }),
    );
    expect(x.calls.map((c) => c.args[1])).toEqual(["note", "spawn"]);
    const arm = (r.data as ForkResultData).arms[0];
    expect(arm).toMatchObject({ status: "spawned", agent: "fork", delivered: false });
    expect(arm?.message).toMatch(/shutting down/);
  });

  it("the navigate exec gets mural's shutdown signal (SIGINTed on abort)", async () => {
    const ac = new AbortController();
    const x = fakeExec();
    const fence: ForkDeps["fence"] = (_g, _l, fn) => fn(ac.signal);
    await forkSession(deps(x.exec, { fence }), req({ goal: { workstream: "w", id: "g" } }));
    expect(x.calls[2]?.args[1]).toBe("navigate");
    expect(x.calls[2]?.signal).toBe(ac.signal);
  });

  it("navigate fails: a spawned arm with a clear message; Retry spawns no second pane", async () => {
    const x = fakeExec((args, n) =>
      args[1] === "navigate"
        ? { code: 4, stdout: JSON.stringify({ ok: false, message: "agent fork is busy" }) }
        : okReply(args, n),
    );
    const requests = new Map<string, ForkProgress>();
    const d = deps(x.exec, { requests });
    const first = await forkSession(d, { ...req(), requestId: "r1" });
    const arm = (first.data as ForkResultData).arms[0];
    expect(arm).toMatchObject({ status: "spawned", agent: "fork", delivered: false });
    expect(arm?.message).toMatch(/not moved to entry a1.*agent fork is busy/);
    expect(arm?.message).toMatch(/prompt was not sent/);
    const before = x.calls.length;
    const again = await forkSession(d, { ...req(), requestId: "r1" });
    expect(x.calls.length).toBe(before);
    expect((again.data as ForkResultData).arms[0]?.status).toBe("spawned");
  });

  it("a spawn whose JSON names no agent cannot be navigated: spawned, prompt not sent", async () => {
    const x = fakeExec((args, n) =>
      args[1] === "spawn"
        ? { code: 0, stdout: JSON.stringify({ ok: true, data: {} }) }
        : okReply(args, n),
    );
    const r = await forkSession(deps(x.exec), req());
    expect(x.calls.map((c) => c.args[1])).toEqual(["spawn"]);
    const arm = (r.data as ForkResultData).arms[0];
    expect(arm).toMatchObject({ status: "spawned", delivered: false });
    expect(arm?.message).toMatch(/no agent name/);
  });
});

describe("CliActions.navigate", () => {
  const t = { kind: "mu" as const, workstream: "w", agent: "a1", harness: "pi" };
  it("argv: --entry, prompt on stdin with --send -, scrubbed env", async () => {
    let env: NodeJS.ProcessEnv = {};
    const calls: Call[] = [];
    const exec: Exec = async (file, args, o) => {
      calls.push({ file, args, ...(o.input ? { input: o.input } : {}) });
      env = o.env;
      return { ...navigated, stderr: "" };
    };
    const cli = createCliActions({ exec, env: { MU_AGENT_NAME: "x", PATH: "/bin" } });
    expect((await cli.navigate(t, "e7", "go on")).ok).toBe(true);
    expect(await cli.navigate(t, "e7")).toMatchObject({ ok: true });
    expect(calls).toEqual([
      {
        file: "mu",
        args: ["agent", "navigate", "a1", "-w", "w", "--entry", "e7", "--send", "-", "--json"],
        input: "go on",
      },
      { file: "mu", args: ["agent", "navigate", "a1", "-w", "w", "--entry", "e7", "--json"] },
    ]);
    expect(env.MU_AGENT_NAME).toBeUndefined();
    expect(env.PATH).toBe("/bin");
  });

  it("refuses bad entries, murmur targets and non-pi agents before any call", async () => {
    const calls: string[][] = [];
    const exec: Exec = async (_f, args) => {
      calls.push(args);
      return { ...navigated, stderr: "" };
    };
    const cli = createCliActions({ exec, env: {} });
    expect((await cli.navigate(t, "-rf")).code).toBe("usage");
    expect((await cli.navigate({ kind: "murmur", jumpTarget: "j1:x" }, "e7")).code).toBe(
      "unsupported",
    );
    expect((await cli.navigate({ ...t, harness: "claude" }, "e7")).code).toBe("unsupported");
    expect(calls).toEqual([]);
  });

  it("maps mu's busy refusal (exit 4) to conflict", async () => {
    const exec: Exec = async () => ({
      code: 4,
      stdout: JSON.stringify({ ok: false, message: "agent a1 is busy" }),
      stderr: "",
    });
    const r = await createCliActions({ exec, env: {} }).navigate(t, "e7", "x");
    expect(r).toMatchObject({ ok: false, code: "conflict", message: "agent a1 is busy" });
  });
});
