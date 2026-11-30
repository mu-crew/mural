// s3fix (reviews delegate_s3-review-server / delegate_s3-review-client, scratch): server side.
//   1  real pi transcripts start with model_change / thinking_level_change / system entries: a
//      child forked before prompt 1 (pi lands on that preamble) is `atRoot`, never origin-less
//   2  every fork arm spawns bare, then `mu agent navigate`s to the selected entry: a live source
//      appending between arms never moves where an arm's prompt lands
//   3  an unpinned fork gets mural's shutdown signal too
//   4  a navigate that moved but did not send, or whose outcome mu cannot know, says so
//   5  "Continue here" always sends: pi writes nothing for a bare /tree move
//   6  latestAnswerNode never returns a copied parent entry (siblings, prompt-1 forks), and a
//      fork whose fork point is unknown has no answer
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createCliActions, type Exec, type ExecOptions } from "../src/server/actions.js";
import { PiJsonlReader } from "../src/server/adapters/session/pi-jsonl.js";
import {
  createForkNavigator,
  createForkSpawner,
  type ForkDeps,
  type ForkSource,
  forkSession,
} from "../src/server/fork.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import type { ForkRequest, ForkResultData } from "../src/shared/fork.js";
import { latestAnswerNode } from "../src/shared/relay.js";
import type { ConversationTree, TurnNode } from "../src/shared/types.js";
import { forkStack, SRC as STACK_SRC } from "./fork-stack.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

// ---- 1 + 6: the reader and the relay cutoff on real-format transcripts ----------------------

const P = "11111111-0000-4000-8000-00000000000a";
const C = "22222222-0000-4000-8000-00000000000b";
const T = "2026-11-29T00:00:00Z";
const jl = (xs: unknown[]) => `${xs.map((x) => JSON.stringify(x)).join("\n")}\n`;
const msg = (id: string, parentId: string | null, role: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role, content: [{ type: "text", text }] },
});
// pi 1.6.1 writes this preamble before prompt 1 in every session.
const preamble = [
  { type: "model_change", id: "m0", parentId: null, timestamp: T, provider: "x", modelId: "y" },
  { type: "thinking_level_change", id: "k0", parentId: "m0", timestamp: T, thinkingLevel: "high" },
  msg("s0", "k0", "system", "system prompt"),
];
const parent = [
  ...preamble,
  msg("u1", "s0", "user", "q1"),
  msg("a1", "u1", "assistant", "parent answer 1"),
  msg("u2", "a1", "user", "q2"),
  msg("a2", "u2", "assistant", "parent answer 2"),
];
function child(extra: unknown[], parentEntries: unknown[] = parent) {
  const dir = mkTmp("mural-s3fix-");
  const pf = join(dir, `2026-11-29T00-00-00-000Z_${P}.jsonl`);
  const cf = join(dir, `2026-11-29T00-01-00-000Z_${C}.jsonl`);
  writeFileSync(pf, jl([{ type: "session", id: P, cwd: dir }, ...parentEntries]));
  writeFileSync(
    cf,
    jl([{ type: "session", id: C, cwd: dir, parentSession: pf }, ...parentEntries, ...extra]),
  );
  const t = new PiJsonlReader().read(
    { sessionKey: `pi:${C}`, harness: "pi", host: "local", resolution: "ctl" } as never,
    cf,
  );
  return { t, pf };
}

describe("1: a prompt-1 fork of a real pi transcript (preamble before prompt 1)", () => {
  it("navigate lands on the preamble (s0): the child forked at the root", () => {
    const { t, pf } = child([
      msg("c1", "s0", "user", "arm prompt"),
      msg("c2", "c1", "assistant", "arm answer"),
    ]);
    expect(t.forkedFrom).toEqual({ sessionRef: pf, sessionKey: `pi:${P}`, atRoot: true });
    expect(latestAnswerNode(t)).toEqual({ id: "c2", text: "arm answer" });
  });

  it("a fork at a non-root entry still names it", () => {
    const { t } = child([msg("c1", "a1", "user", "arm prompt")]);
    expect(t.forkedFrom?.nodeId).toBe("a1");
  });
});

describe("6: latestAnswerNode never returns an inherited entry", () => {
  it("prompt-1 fork: an entry-qualified lookup on a copied entry has no answer", () => {
    const { t } = child([
      msg("c1", "s0", "user", "arm prompt"),
      msg("c2", "c1", "assistant", "arm answer"),
    ]);
    expect(latestAnswerNode(t, "a2")).toBeNull();
    expect(latestAnswerNode(t, "a1")).toBeNull();
    expect(latestAnswerNode(t, "c2")?.id).toBe("c2");
  });

  it("mid-tree fork: a copied sibling (a2 under the fork point a1) has no answer", () => {
    const { t } = child([
      msg("c1", "a1", "user", "arm prompt"),
      msg("c2", "c1", "assistant", "arm answer"),
    ]);
    expect(t.forkedFrom?.nodeId).toBe("a1");
    expect(latestAnswerNode(t, "a2")).toBeNull();
    expect(latestAnswerNode(t, "u2")).toBeNull();
    expect(latestAnswerNode(t, "c1")).toBeNull();
    expect(latestAnswerNode(t, "c2")?.id).toBe("c2");
    expect(latestAnswerNode(t)?.id).toBe("c2");
  });

  it("a fork whose fork point is unknown (parent unreadable) has no answer at all", () => {
    const t: Pick<ConversationTree, "activeLeafId" | "nodes" | "forkedFrom"> = {
      activeLeafId: "c2",
      forkedFrom: { sessionRef: "/gone.jsonl" },
      nodes: {
        a1: { id: "a1", role: "assistant", parentId: null, text: "parent" } as TurnNode,
        c2: { id: "c2", role: "assistant", parentId: "a1", text: "own?" } as TurnNode,
      },
    };
    expect(latestAnswerNode(t)).toBeNull();
    expect(latestAnswerNode(t, "c2")).toBeNull();
  });

  it("a non-fork tree is unchanged", () => {
    const t: Pick<ConversationTree, "activeLeafId" | "nodes"> = {
      activeLeafId: "u2",
      nodes: {
        a1: { id: "a1", role: "assistant", parentId: null, text: "answer" } as TurnNode,
        u2: { id: "u2", role: "user", parentId: "a1", text: "q" } as TurnNode,
      },
    };
    expect(latestAnswerNode(t)?.id).toBe("a1");
  });
});

// ---- 2, 3, 4: fork launch at the argv boundary ---------------------------------------------

const SRC = "11111111-2222-4333-8444-555555555555";
const U = ["aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002"];
const FILE = `/s/2026_${SRC}.jsonl`;
type Out = { code: number; stdout: string; errorCode?: string };
type Reply = (args: string[], n: number) => Out;
interface Call {
  args: string[];
  input?: string;
  signal?: AbortSignal;
}
const okReply: Reply = (args) =>
  args[1] === "spawn"
    ? { code: 0, stdout: JSON.stringify({ ok: true, data: { agent: { name: "fork" } } }) }
    : { code: 0, stdout: JSON.stringify({ ok: true, data: { entryId: "x", state: "busy" } }) };
function fakeExec(reply: Reply = okReply, onCall?: (c: Call) => void) {
  const calls: Call[] = [];
  const exec: Exec = async (_file, args, opts: ExecOptions) => {
    const c: Call = {
      args,
      ...(opts.input ? { input: opts.input } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    };
    calls.push(c);
    onCall?.(c);
    const r = reply(args, calls.length);
    return { stderr: "", ...r } as Awaited<ReturnType<Exec>>;
  };
  return { exec, calls };
}
const node = (role: TurnNode["role"], parentId: string | null) => ({ role, parentId });
const source = (leaf = "a2"): ForkSource => ({
  sessionKey: `pi:${SRC}`,
  uuid: SRC,
  file: FILE,
  cwd: "/repo",
  activeLeafId: leaf,
  nodes: {
    u1: node("user", null),
    a1: node("assistant", "u1"),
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
    uuid: () => U[i++ % 2] as string,
    setId: () => "fork-s3fix",
    mux: "tmux",
    ...over,
  };
}
const req = (o: Partial<ForkRequest> = {}): ForkRequest => ({
  sessionKey: `pi:${SRC}`,
  entryId: "a2",
  workstream: "w",
  arms: [{ prompt: "try A" }, { prompt: "try B" }],
  ...o,
});
const arms = (r: { data?: unknown }) => (r.data as ForkResultData).arms;

describe("2: every arm spawns bare, then navigates to the selected entry", () => {
  it("a fork at the active leaf: bare spawn + navigate --entry <leaf> --send -, per arm", async () => {
    const x = fakeExec();
    const r = await forkSession(deps(x.exec), req());
    expect(r.ok).toBe(true);
    expect(x.calls.map((c) => [c.args[1], c.input])).toEqual([
      ["spawn", undefined],
      ["navigate", "try A"],
      ["spawn", undefined],
      ["navigate", "try B"],
    ]);
    for (const c of x.calls.filter((c) => c.args[1] === "spawn"))
      expect(c.args).not.toContain("--send");
    for (const c of x.calls.filter((c) => c.args[1] === "navigate"))
      expect(c.args.slice(-5)).toEqual(["--entry", "a2", "--send", "-", "--json"]);
    expect(arms(r).map((a) => a.delivered)).toEqual([true, true]);
  });

  it("the source moves on between arms: arm 2 still navigates to the selected entry", async () => {
    const x = fakeExec();
    let reads = 0;
    // The precheck read sees a2 as the leaf; by arm 2 the live source appended u3/a3.
    const r = await forkSession(
      deps(x.exec, { source: async () => source(reads++ === 0 ? "a2" : "a3") }),
      req(),
    );
    expect(r.ok).toBe(true);
    const navs = x.calls.filter((c) => c.args[1] === "navigate");
    expect(navs.map((c) => c.args[c.args.indexOf("--entry") + 1])).toEqual(["a2", "a2"]);
  });

  it("a fork needs `mu agent navigate`, even at the leaf: refused before anything launches", async () => {
    const x = fakeExec();
    const { navigate: _n, ...d } = deps(x.exec);
    const r = await forkSession(d, req());
    expect(r).toMatchObject({ ok: false, code: "unsupported" });
    expect(x.calls).toEqual([]);
  });
});

describe("3: an unpinned fork gets mural's shutdown signal", () => {
  it("shutdown during arm 1's spawn: no navigate, arm 2 never spawns", async () => {
    const ac = new AbortController();
    const x = fakeExec(okReply, (c) => {
      if (c.args[1] === "spawn") ac.abort();
    });
    const r = await forkSession(deps(x.exec, { signal: () => ac.signal }), req());
    expect(x.calls.map((c) => c.args[1])).toEqual(["spawn"]);
    expect(x.calls[0]?.signal).toBe(ac.signal);
    expect(arms(r)[0]).toMatchObject({ status: "spawned", delivered: false });
    expect(arms(r)[0]?.message).toMatch(/shutting down/);
    expect(arms(r)[1]).toMatchObject({ status: "failed" });
    expect(arms(r)[1]?.message).toMatch(/shutting down/);
  });

  it("the app route threads the split launcher's signal: after stop() nothing spawns", async () => {
    let launcher: SplitLauncher | undefined;
    const st = forkStack({
      linked: false,
      deep: true,
      split: (mu) => {
        launcher = createSplitLauncher({ mu, caller: "mural:s3fix", pollMs: 0 });
        return launcher;
      },
    });
    await launcher?.stop();
    expect(launcher?.signal.aborted).toBe(true);
    const r = (await st.s.post("fork", {
      sessionKey: `pi:${STACK_SRC}`,
      entryId: "e4",
      workstream: "w",
      arms: [{ prompt: "try A" }],
    })) as { data?: unknown };
    expect(st.spawned).toEqual([]);
    expect(st.navigated).toEqual([]);
    expect(arms(r)[0]).toMatchObject({ status: "failed" });
    expect(arms(r)[0]?.message).toMatch(/shutting down/);
  });
});

describe("4: honest navigate outcomes", () => {
  const nav =
    (o: Out): Reply =>
    (args, n) =>
      args[1] === "navigate" ? o : okReply(args, n);
  const one = async (o: Out) => {
    const x = fakeExec(nav(o));
    const r = await forkSession(deps(x.exec), req({ arms: [{ prompt: "try A" }] }));
    return { r, arm: arms(r)[0], calls: x.calls };
  };
  const doc = (o: Record<string, unknown>) => JSON.stringify({ ok: false, ...o });

  it("mu: moved, but the text was not sent -> moved, prompt not sent (never 'not moved')", async () => {
    const { arm } = await one({
      code: 1,
      stdout: doc({
        error: "AgentNavigateRefusedError",
        message:
          "pi refused to navigate agent fork to entry a2: moved to entry a2, but the text was not sent: boom",
      }),
    });
    expect(arm).toMatchObject({ status: "spawned", delivered: false });
    expect(arm?.message).toMatch(/moved to entry a2/);
    expect(arm?.message).toMatch(/prompt was not sent/);
    expect(arm?.message).not.toMatch(/not moved/);
  });

  for (const [what, o] of [
    [
      "mu's delivery: unknown (AgentSendIndeterminateError)",
      {
        code: 1,
        stdout: doc({
          error: "AgentSendIndeterminateError",
          message: "agent fork: navigate was written to its control socket but no reply arrived",
          delivery: "unknown",
          msgId: "m1",
        }),
      },
    ],
    [
      "pi's navigate timed out (the move may still happen)",
      {
        code: 1,
        stdout: doc({
          error: "AgentNavigateRefusedError",
          message: "pi refused to navigate agent fork to entry a2: navigate timed out",
        }),
      },
    ],
    [
      "moved, the text's run did not start in time",
      {
        code: 1,
        stdout: doc({
          error: "AgentNavigateRefusedError",
          message:
            "pi refused to navigate agent fork to entry a2: moved to entry a2, but the text's run did not start in time",
        }),
      },
    ],
    ["mural's exec timeout", { code: 1, stdout: "", errorCode: "ETIMEDOUT" }],
  ] as const) {
    it(`${what} -> delivered "unknown", check the pane`, async () => {
      const { r, arm } = await one(o as Out);
      expect(arm).toMatchObject({ status: "spawned", delivered: "unknown" });
      expect(arm?.message).toMatch(/branch move \/ prompt delivery unconfirmed/);
      expect(arm?.message).toMatch(/check the pane before re-sending/);
      expect(arm?.message).not.toMatch(/not moved|not sent/);
      expect(r.ok).toBe(true);
    });
  }

  it("a definite refusal (busy) is still 'not moved, not sent'", async () => {
    const { arm } = await one({
      code: 4,
      stdout: doc({ error: "AgentBusyError", message: "agent fork is busy" }),
    });
    expect(arm).toMatchObject({ status: "spawned", delivered: false });
    expect(arm?.message).toMatch(/not moved to entry a2.*busy/);
  });

  it("detour leg-2 cancellation ('moved to entry <detour>, then: navigation was cancelled') is classified as moved, never 'not moved'", async () => {
    const { arm } = await one({
      code: 4,
      stdout: doc({
        error: "AgentNavigateError",
        message: "moved to entry 9c725cf6, then: navigation was cancelled",
      }),
    });
    expect(arm).toMatchObject({ status: "spawned", delivered: false });
    expect(arm?.message).not.toMatch(/not moved/);
    expect(arm?.message).toMatch(/moved to entry 9c725cf6/);
  });
});

describe("5: Continue here always sends", () => {
  it("POST /api/actions/navigate without text is refused (pi writes nothing for a bare move)", async () => {
    const st = forkStack({ linked: false, deep: true, branch: true });
    const navs: unknown[] = [];
    st.s.f.actions.navigate = async (...a) => {
      navs.push(a);
      return { ok: true, code: "ok" };
    };
    const target = { kind: "mu", workstream: "w", agent: "boss", harness: "pi" };
    const bare = await st.s.post("navigate", { target, entryId: "b4" });
    expect(bare).toMatchObject({ ok: false, code: "usage" });
    expect(navs).toEqual([]);
    const sent = await st.s.post("navigate", { target, entryId: "b4", text: "go" });
    expect(sent.ok).toBe(true);
    expect(navs).toHaveLength(1);
  });
});
