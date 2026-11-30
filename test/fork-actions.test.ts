// `f` whole-session fork, asserted at the argv boundary (fake exec): LAUNCH [v1] is written
// on the pinned Goal before any spawn, every session uuid is minted before the first CLI call,
// each arm spawns bare and gets its prompt with `mu agent navigate` (s3fix), a selected entry
// the source transcript lacks is refused, and worktrees are opt-in and capped.
// (Entry-level forks: test/s3-fork-entry.test.ts.)
import { describe, expect, it } from "vitest";
import { createCliActions, type Exec, type ExecOptions } from "../src/server/actions.js";
import {
  createForkNavigator,
  createForkSpawner,
  type ForkDeps,
  forkMux,
  forkSession,
} from "../src/server/fork.js";
import type { Git } from "../src/server/landing.js";
import { parseLaunch } from "../src/shared/conventions.js";
import type { ForkRequest, ForkResultData } from "../src/shared/fork.js";

const SRC = "11111111-2222-4333-8444-555555555555";
const U = ["aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002"];
const SHA = "0123456789abcdef0123456789abcdef01234567";
const NODES = {
  e1: { role: "user", parentId: null },
  e2: { role: "assistant", parentId: "e1" },
} as const;

interface Call {
  file: string;
  args: string[];
  input?: string;
}
function fakeExec(reply: (args: string[], n: number) => { code: number; stdout: string } = ok) {
  const calls: Call[] = [];
  const exec: Exec = async (file, args, opts: ExecOptions) => {
    calls.push({ file, args, ...(opts.input !== undefined ? { input: opts.input } : {}) });
    const r = reply(args, calls.length);
    return { ...r, stderr: "" };
  };
  return { exec, calls };
}
function ok(args: string[]) {
  if (args[1] === "spawn")
    return {
      code: 0,
      stdout: JSON.stringify({ ok: true, data: { agent: { name: "fork" }, ctl: "ok" } }),
    };
  if (args[1] === "navigate")
    return {
      code: 0,
      stdout: JSON.stringify({ ok: true, data: { entryId: "e2", state: "busy" } }),
    };
  return { code: 0, stdout: JSON.stringify({ ok: true, data: {} }) };
}
const git: Git = async (_repo, args) =>
  args.includes("--show-toplevel")
    ? { code: 0, stdout: "/repo\n" }
    : args.includes("HEAD")
      ? { code: 0, stdout: `${SHA}\n` }
      : { code: 1, stdout: "" };

/** Action ids the deps mint: the LAUNCH note's first, then one per arm (index + 2). */
const AID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actionFlags = (n: number, entry = "e2") => [
  "--action-id",
  AID(n),
  "--initiator",
  "mural:t",
  "--action-origin",
  `thread:pi:${SRC}@${entry}`,
];

function deps(exec: Exec, over: Partial<ForkDeps> = {}): ForkDeps & { minted: number[] } {
  const cli = createCliActions({ exec, env: {} });
  const minted: number[] = [];
  let i = 0;
  let a = 0;
  return {
    minted,
    source: async () => ({
      sessionKey: `pi:${SRC}`,
      uuid: SRC,
      file: `/s/2026_${SRC}.jsonl`,
      cwd: "/repo/sub",
      activeLeafId: "e2",
      nodes: NODES,
    }),
    goalKnows: async () => true,
    note: (ws, id, text, ctx) => cli.taskNote(ws, id, text, { actionContext: ctx }),
    spawn: createForkSpawner({ exec, env: {} }),
    navigate: createForkNavigator({ exec, env: {} }),
    initiator: "mural:t",
    actionId: () => AID(++a),
    git,
    uuid: () => U[i++] as string,
    setId: () => "fork-t1",
    mux: "tmux",
    ...over,
  };
}
const req = (o: Partial<ForkRequest> = {}): ForkRequest => ({
  sessionKey: `pi:${SRC}`,
  entryId: "e2",
  workstream: "w",
  arms: [{ prompt: "try A" }, { prompt: "try B" }],
  goal: { workstream: "w", id: "g" },
  ...o,
});
const spawnArgv = (uuid: string) => [
  "agent",
  "spawn",
  "fork",
  "-w",
  "w",
  "--next-free",
  "--cli",
  "pi",
  "--command",
  `pi --fork '/s/2026_${SRC}.jsonl' --session-id ${uuid}`,
  "--cwd",
  "/repo/sub",
  ...actionFlags(U.indexOf(uuid) + 2),
  "--json",
];
const navArgv = ["agent", "navigate", "fork", "-w", "w", "--entry", "e2", "--send", "-", "--json"];

describe("fork: LAUNCH then spawn", () => {
  it("writes LAUNCH [v1] on the pinned Goal before spawning one pane per arm", async () => {
    const x = fakeExec();
    const r = await forkSession(deps(x.exec), req());
    expect(r.ok).toBe(true);
    expect(x.calls.map((c) => c.args.slice(0, 2).join(" "))).toEqual([
      "task note",
      "agent spawn",
      "agent navigate",
      "agent spawn",
      "agent navigate",
    ]);
    const note = x.calls[0] as Call;
    expect(note.file).toBe("mu");
    expect(note.args).toEqual([
      "task",
      "note",
      "g",
      "-w",
      "w",
      "--author",
      "mural",
      "--json",
      ...actionFlags(1),
      "-",
    ]);
    expect(note.input).toBe(
      [
        "LAUNCH [v1] set=fork-t1 kind=fork",
        `source: thread:pi:${SRC}@e2`,
        "checkout: none",
        `slot 1: thread:pi:${U[0]}`,
        `slot 2: thread:pi:${U[1]}`,
      ].join("\n"),
    );
    // The note is the strict convention the Goal reads back.
    expect(parseLaunch({ author: "mural", text: note.input as string }, () => true)).not.toBeNull();
    expect(x.calls.slice(1)).toEqual([
      { file: "mu", args: spawnArgv(U[0] as string) },
      { file: "mu", args: navArgv, input: "try A" },
      { file: "mu", args: spawnArgv(U[1] as string) },
      { file: "mu", args: navArgv, input: "try B" },
    ]);
    const d = r.data as ForkResultData;
    expect(d.launch).toEqual({ workstream: "w", id: "g" });
    expect(d.mux).toBe("tmux");
    expect(d.arms.map((a) => [a.status, a.slot, a.agent, a.delivered])).toEqual([
      ["spawned", `thread:pi:${U[0]}`, "fork", true],
      ["spawned", `thread:pi:${U[1]}`, "fork", true],
    ]);
  });

  it("pre-mints every session uuid before the first CLI call", async () => {
    const x = fakeExec();
    const d = deps(x.exec);
    let i = 0;
    const seen: number[] = [];
    d.uuid = () => {
      seen.push(x.calls.length);
      return U[i++] as string;
    };
    await forkSession(d, req());
    expect(seen).toEqual([0, 0]);
    // The slot uuid is the child's --session-id.
    expect(x.calls[0]?.input).toContain(`slot 2: thread:pi:${U[1]}`);
    expect(x.calls[3]?.args).toContain(`pi --fork '/s/2026_${SRC}.jsonl' --session-id ${U[1]}`);
  });

  it("launches nothing when the LAUNCH note fails", async () => {
    const x = fakeExec((args) =>
      args[0] === "task"
        ? { code: 3, stdout: JSON.stringify({ ok: false, message: "no such task g" }) }
        : ok(args),
    );
    const r = await forkSession(deps(x.exec), req());
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/LAUNCH.*no such task g/);
    expect(x.calls).toHaveLength(1);
  });

  it("refuses a pinned fork whose source the Goal cannot resolve, before writing", async () => {
    const x = fakeExec();
    const r = await forkSession(
      deps(x.exec, { goalKnows: async () => "no recorded link to w/g" }),
      req(),
    );
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/no recorded link/);
    expect(x.calls).toHaveLength(0);
  });

  it("an unpinned fork writes nothing to mu and only spawns (and navigates) its arms", async () => {
    const x = fakeExec();
    const { goal: _g, ...rest } = req();
    const r = await forkSession(deps(x.exec), rest);
    expect(r.ok).toBe(true);
    expect(x.calls.map((c) => c.args[1])).toEqual(["spawn", "navigate", "spawn", "navigate"]);
    expect((r.data as ForkResultData).launch).toBeUndefined();
  });

  it("reports each arm: spawned, or failed with mu's message", async () => {
    const x = fakeExec((args, n) =>
      args[1] === "spawn" && n === 4
        ? { code: 4, stdout: JSON.stringify({ ok: false, message: "pane create failed: boom" }) }
        : ok(args),
    );
    const r = await forkSession(deps(x.exec), req());
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/1 of 2 arms failed/);
    const arms = (r.data as ForkResultData).arms;
    expect(arms[0]?.status).toBe("spawned");
    expect(arms[1]).toMatchObject({ status: "failed", message: "pane create failed: boom" });
  });

  it("an undelivered prompt is reported on a spawned arm", async () => {
    const x = fakeExec((args) =>
      args[1] === "spawn"
        ? { code: 0, stdout: JSON.stringify({ ok: true, data: { agent: { name: "fork-2" } } }) }
        : args[1] === "navigate"
          ? { code: 4, stdout: JSON.stringify({ ok: false, message: "agent fork-2 is busy" }) }
          : ok(args),
    );
    const { goal: _g, ...rest } = req({ arms: [{ prompt: "p" }] });
    const r = await forkSession(deps(x.exec), rest);
    const arm = (r.data as ForkResultData).arms[0];
    expect(arm).toMatchObject({ status: "spawned", agent: "fork-2", delivered: false });
    expect(arm?.message).toMatch(/busy.*prompt was not sent/);
  });

  it("quotes the source file for the pane shell", async () => {
    const x = fakeExec();
    const d = deps(x.exec, {
      source: async () => ({
        sessionKey: `pi:${SRC}`,
        uuid: SRC,
        file: `/s/it's_${SRC}.jsonl`,
        cwd: "/repo",
        activeLeafId: "e2",
        nodes: NODES,
      }),
    });
    const { goal: _g, ...rest } = req({ arms: [{ prompt: "p" }] });
    await forkSession(d, rest);
    expect(x.calls[0]?.args).toContain(`pi --fork '/s/it'\\''s_${SRC}.jsonl' --session-id ${U[0]}`);
  });
});

describe("fork: refusals", () => {
  it("refuses an entry the source transcript lacks", async () => {
    const x = fakeExec();
    const r = await forkSession(deps(x.exec), req({ entryId: "e9" }));
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/e9 is not in the source transcript/);
    expect(x.calls).toHaveLength(0);
  });

  it("refuses more than MAX_ARMS arms and empty prompts", async () => {
    const x = fakeExec();
    const five = Array.from({ length: 5 }, () => ({ prompt: "p" }));
    expect((await forkSession(deps(x.exec), req({ arms: five }))).code).toBe("usage");
    expect((await forkSession(deps(x.exec), req({ arms: [{ prompt: " " }] }))).code).toBe("usage");
    expect(x.calls).toHaveLength(0);
  });

  it("refuses a non-pi source", async () => {
    const x = fakeExec();
    const r = await forkSession(
      deps(x.exec, { source: async () => "claude sessions cannot be forked here" }),
      req(),
    );
    expect(r).toMatchObject({ ok: false, code: "unsupported" });
    expect(x.calls).toHaveLength(0);
  });
});

describe("fork: worktrees are opt-in and capped", () => {
  it("default: --cwd <repo>, no worktree", async () => {
    const x = fakeExec();
    await forkSession(deps(x.exec), req());
    for (const c of x.calls.slice(1)) expect(c.args).not.toContain("--worktree");
    expect(x.calls[1]?.args).toContain("--cwd");
  });

  it("opt-in: --worktree --root <repo> --from <HEAD sha> per arm (no --cwd), recorded on LAUNCH", async () => {
    const x = fakeExec();
    const r = await forkSession(deps(x.exec), req({ worktree: true }));
    expect(r.ok).toBe(true);
    expect(x.calls[0]?.input).toContain(`checkout: worktree root=/repo base=${SHA}`);
    const a = x.calls[1]?.args as string[];
    expect(a).not.toContain("--cwd");
    expect(a.slice(a.indexOf("--worktree"), a.indexOf("--worktree") + 5)).toEqual([
      "--worktree",
      "--root",
      "/repo",
      "--from",
      SHA,
    ]);
  });

  it(`refuses more worktree arms than the cap`, async () => {
    const x = fakeExec();
    const three = Array.from({ length: 3 }, () => ({ prompt: "p" }));
    const r = await forkSession(deps(x.exec), req({ worktree: true, arms: three }));
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/worktree/);
    expect(x.calls).toHaveLength(0);
  });

  it("refuses a worktree when the source cwd is not a git checkout", async () => {
    const x = fakeExec();
    const r = await forkSession(
      deps(x.exec, { git: async () => ({ code: 128, stdout: "" }) }),
      req({ worktree: true }),
    );
    expect(r.message).toMatch(/not a git checkout/);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(x.calls).toHaveLength(0);
  });
});

describe("forkMux", () => {
  it("names the mux mu picks from mural's env", () => {
    expect(forkMux({ MU_MUX: "rex", TMUX: "/t,1,0" })).toBe("rex (MU_MUX)");
    expect(forkMux({ TMUX: "/t,1,0" })).toBe("tmux");
    expect(forkMux({ REX_BLOCK: "b", TERM_PROGRAM: "rex" })).toBe("rex");
    expect(forkMux({})).toMatch(/tmux or Rex/);
  });
});
