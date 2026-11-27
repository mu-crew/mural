import { describe, expect, it, vi } from "vitest";
import { describeResult } from "../src/client/lib/api.js";
import { createCliActions, type Exec, type ExecOutcome } from "../src/server/actions.js";
import { renderFeedback } from "../src/shared/feedback.js";
import type { ActionTarget, InlineComment } from "../src/shared/types.js";

const mu = (harness = "claude"): ActionTarget => ({
  kind: "mu",
  workstream: "ws-1",
  agent: "worker_2",
  harness,
});
const TOKEN = "j1:abc_-DEF";
const mm: ActionTarget = { kind: "murmur", jumpTarget: TOKEN };
const out = (o: Partial<ExecOutcome> = {}): ExecOutcome => ({
  code: 0,
  stdout: "",
  stderr: "",
  ...o,
});
const ok = (data: unknown) => out({ stdout: JSON.stringify({ ok: true, data }) });
const errJson = (code: number, error: string, message = "m") =>
  out({ code, stdout: JSON.stringify({ ok: false, error, message, exit: code }) });

function setup(result: ExecOutcome, env: NodeJS.ProcessEnv = { PATH: "/bin" }) {
  const exec = vi.fn<Exec>(async () => result);
  return { exec, a: createCliActions({ exec, env }) };
}

describe("send", () => {
  it("mu: argv + stdin text + timeout + scrubbed env", async () => {
    const { exec, a } = setup(ok({ delivered: true }), {
      PATH: "/bin",
      MU_DB_PATH: "/db",
      TMUX: "x",
      MU_AGENT_NAME: "me",
      MU_WORKSTREAM: "w",
      MU_PI_FOO: "1",
    });
    const r = await a.send(mu(), "-hello\nworld");
    expect(r).toMatchObject({ ok: true, code: "ok" });
    const call0 = exec.mock.calls[0];
    expect(call0).toBeDefined();
    if (!call0) throw new Error();
    const [file, args, opts] = call0;
    expect(file).toBe("mu");
    expect(args).toEqual(["agent", "send", "--json", "-w", "ws-1", "worker_2", "-"]);
    expect(opts.input).toBe("-hello\nworld");
    expect(opts.timeout).toBe(20_000);
    expect(opts.maxBuffer).toBeGreaterThanOrEqual(1024 * 1024);
    expect(opts.env).toEqual({ PATH: "/bin", MU_DB_PATH: "/db", TMUX: "x", NO_COLOR: "1" });
  });
  it("murmur: prompt via stdin", async () => {
    const { exec, a } = setup(out({ stdout: "{}" }));
    expect((await a.send(mm, "hi")).code).toBe("ok");
    expect(exec.mock.calls[0]?.[0]).toBe("murmur");
    expect(exec.mock.calls[0]?.[1]).toEqual(["prompt", TOKEN, "-", "--json"]);
    expect(exec.mock.calls[0]?.[2].input).toBe("hi");
  });
  it("delivered:false -> undelivered", async () => {
    const { a } = setup(
      ok({ delivered: false, undelivered: { reason: "x", message: "busy pane" } }),
    );
    expect(await a.send(mu(), "hi")).toMatchObject({
      ok: false,
      code: "undelivered",
      message: "busy pane",
    });
  });
  it("validates names, jump token and empty text without spawning", async () => {
    const { exec, a } = setup(out());
    expect((await a.send({ ...(mu() as object), agent: "-x" } as ActionTarget, "hi")).code).toBe(
      "bad_target",
    );
    expect((await a.send({ kind: "murmur", jumpTarget: "garbage" }, "hi")).code).toBe("bad_target");
    expect((await a.send(mu(), "  ")).code).toBe("usage");
    expect(exec).not.toHaveBeenCalled();
  });
  it.each([
    [2, "CommanderError", "usage"],
    [2, "AgentSteerUnsupportedError", "unsupported"],
    [3, "AgentNotFoundError", "not_found"],
    [4, "AgentBusyError", "conflict"],
    [5, "NoMultiplexerError", "substrate"],
    [1, "AgentCtlUnreachableError", "failed"],
  ])("exit %i %s -> %s", async (code, error, expected) => {
    const { a } = setup(errJson(code, error, "boom"));
    expect(await a.send(mu(), "hi")).toMatchObject({ ok: false, code: expected, message: "boom" });
  });
  it("non-JSON failure uses stderr", async () => {
    const { a } = setup(out({ code: 1, stderr: " bad \n" }));
    expect(await a.send(mu(), "hi")).toMatchObject({ code: "failed", message: "bad" });
  });
  it("maps ETIMEDOUT and ENOENT", async () => {
    expect((await setup(out({ code: null, errorCode: "ETIMEDOUT" })).a.send(mu(), "hi")).code).toBe(
      "timeout",
    );
    expect((await setup(out({ code: null, errorCode: "ENOENT" })).a.send(mu(), "hi")).code).toBe(
      "binary_missing",
    );
  });
});

describe("answer", () => {
  it("hook harness: options before --, keys after", async () => {
    const { exec, a } = setup(ok({ ack: "confirmed" }));
    expect(await a.answer(mu("codex"), ["-1", "y"])).toMatchObject({ ok: true, code: "ok" });
    expect(exec.mock.calls[0]?.[1]).toEqual([
      "agent",
      "answer",
      "--json",
      "-w",
      "ws-1",
      "worker_2",
      "--",
      "-1",
      "y",
    ]);
    expect(exec.mock.calls[0]?.[2].timeout).toBe(20_000);
  });
  it("ack unknown -> unconfirmed (ok)", async () => {
    const { a } = setup(ok({ ack: "unknown" }));
    expect(await a.answer(mu(), ["1"])).toMatchObject({ ok: true, code: "unconfirmed" });
  });
  it("pi and murmur targets are unsupported without spawning", async () => {
    const { exec, a } = setup(out());
    expect((await a.answer(mu("pi"), ["1"])).code).toBe("unsupported");
    expect((await a.answer(mm, ["1"])).code).toBe("unsupported");
    expect((await a.answer(mu(), ["a\nb"])).code).toBe("usage");
    expect((await a.answer(mu(), [])).code).toBe("usage");
    expect(exec).not.toHaveBeenCalled();
  });
  it("exit 4 -> conflict, exit 3 -> not_found", async () => {
    expect((await setup(errJson(4, "AgentNotBlockedError")).a.answer(mu(), ["1"])).code).toBe(
      "conflict",
    );
    expect((await setup(errJson(3, "AgentNotFoundError")).a.answer(mu(), ["1"])).code).toBe(
      "not_found",
    );
  });
});

describe("abort", () => {
  it("mu: argv, default timeout 40s", async () => {
    const { exec, a } = setup(ok({ aborted: true }));
    expect((await a.abort(mu())).code).toBe("ok");
    expect(exec.mock.calls[0]?.[1]).toEqual(["agent", "abort", "--json", "-w", "ws-1", "worker_2"]);
    expect(exec.mock.calls[0]?.[2].timeout).toBe(40_000);
  });
  it("mu: --timeout adds 10s to exec timeout; aborted:false -> already_idle", async () => {
    const { exec, a } = setup(ok({ aborted: false }));
    expect(await a.abort(mu(), { timeoutS: 5 })).toMatchObject({ ok: true, code: "already_idle" });
    expect(exec.mock.calls[0]?.[1]).toEqual([
      "agent",
      "abort",
      "--json",
      "-w",
      "ws-1",
      "worker_2",
      "--timeout",
      "5",
    ]);
    expect(exec.mock.calls[0]?.[2].timeout).toBe(15_000);
  });
  it("rejects bad timeout; murmur uses stop; exit 5 -> substrate", async () => {
    const { exec, a } = setup(out({ stdout: "{}" }));
    expect((await a.abort(mu(), { timeoutS: 0 })).code).toBe("usage");
    // A murmur without a confirmed stop (no `stopped`): a delivered Escape is never "done".
    const stopped = await a.abort(mm);
    expect(stopped).toMatchObject({ ok: true, code: "unconfirmed" });
    expect(stopped.message).toMatch(/Escape/);
    expect(exec.mock.calls[0]?.[1]).toEqual(["stop", TOKEN, "--json"]);
    expect((await setup(errJson(5, "AgentAbortTimeoutError")).a.abort(mu())).code).toBe(
      "substrate",
    );
  });
});

describe("murmur stop receipts (stopped: true|false|null)", () => {
  const receipt = (code: number, r: Record<string, unknown>) =>
    out({ code, stdout: JSON.stringify({ action: "stop", jump_target: TOKEN, ...r }) });
  it("stopped: true is done", async () => {
    const r = await setup(
      receipt(0, { ok: true, via: "ctl", ctl_fallback: null, stopped: true, state: "idle" }),
    ).a.abort(mm);
    expect(r).toMatchObject({ ok: true, code: "ok" });
  });
  it("stopped: false (still working at the bound) is an error", async () => {
    const r = await setup(
      receipt(1, {
        ok: false,
        reason: "not_stopped",
        message: "still working after 5s",
        via: "escape",
        stopped: false,
        state: "running",
      }),
    ).a.abort(mm);
    expect(r).toMatchObject({ ok: false, code: "failed", message: "still working after 5s" });
  });
  it("stopped: null (state unreadable) is unconfirmed, not a guess", async () => {
    const r = await setup(
      receipt(1, { ok: false, reason: "unconfirmed", message: "m", stopped: null, state: null }),
    ).a.abort(mm);
    expect(r).toMatchObject({ ok: true, code: "unconfirmed" });
  });
  it("not_found still classifies by message", async () => {
    const r = await setup(
      receipt(1, { ok: false, reason: "not_found", message: "pane %4 is no longer here" }),
    ).a.abort(mm);
    expect(r.code).toBe("pane_gone");
  });
});

describe("jump", () => {
  it("argv without and with client; 15s timeout; client echoed", async () => {
    const { exec, a } = setup(out({ stdout: "{}" }));
    expect((await a.jump(TOKEN)).code).toBe("ok");
    expect(exec.mock.calls[0]?.[1]).toEqual(["jump", TOKEN, "--json"]);
    expect(exec.mock.calls[0]?.[2].timeout).toBe(15_000);
    const r = await a.jump(TOKEN, { client: "/dev/ttys001" });
    expect(exec.mock.calls[1]?.[1]).toEqual(["jump", TOKEN, "--client", "/dev/ttys001", "--json"]);
    expect(r.client).toBe("/dev/ttys001");
  });
  it("validates token and client", async () => {
    const { exec, a } = setup(out());
    expect((await a.jump("nope")).code).toBe("bad_target");
    expect((await a.jump(TOKEN, { client: "--evil" })).code).toBe("usage");
    expect((await a.jump(TOKEN, { client: "a b" })).code).toBe("usage");
    expect(exec).not.toHaveBeenCalled();
  });
  it.each([
    ["not a valid jump target.", "bad_target"],
    ["%12 is no longer here.", "pane_gone"],
    ["w is gone -- its pane no longer exists.", "pane_gone"],
    ["murmur is not initialised on this node; run: murmur init", "not_initialised"],
    ["open terminal failed: not a terminal", "no_client"],
    ["could not attach to w (tmux switch-client failed).", "no_client"],
    ["something odd", "failed"],
  ])("exit 1 %s -> %s", async (stderr, code) => {
    expect(await setup(out({ code: 1, stderr })).a.jump(TOKEN)).toMatchObject({ ok: false, code });
  });
  const SSH =
    "cannot reach mac over ssh. Nothing here ever prompts for auth, so check the host is awake and reachable, or connect once by hand to see the real error.";
  const REMOTE: [string, string][] = [
    [SSH, "peer_unreachable"],
    ["No peer configured for host abcd1234. Try: murmur peer add <target>", "peer_unreachable"],
    ["no peer for linuxpc", "peer_unreachable"],
    ["mac has no tmux server running, so its agents are gone.", "no_tmux"],
    [
      "could not focus shell in Rex on linuxpc (session.focus_block failed). Set its Rex host with `murmur peer set lp --rex-host <label>`.",
      "rex_host_unset",
    ],
  ];
  it.each(REMOTE)("remote failure %s -> %s on jump, prompt and stop", async (message, code) => {
    const o = out({ code: 1, stdout: JSON.stringify({ ok: false, message }) });
    for (const r of [
      await setup(o).a.jump(TOKEN),
      await setup(o).a.send(mm, "hi"),
      await setup(o).a.abort(mm),
    ]) {
      expect(r).toMatchObject({ ok: false, code, message });
      const d = describeResult(r);
      expect(d.tone).toBe("warning");
      expect(d.text).toContain(message);
      if (r.hint) expect(d.text).toContain(r.hint);
      expect(d.text).not.toMatch(/in v1|cannot be jumped/);
    }
  });
  it("no_client carries a hint; timeout and ENOENT map", async () => {
    expect((await setup(out({ code: 1, stderr: "not a terminal" })).a.jump(TOKEN)).hint).toMatch(
      /tmux attach/,
    );
    expect((await setup(out({ code: null, errorCode: "ETIMEDOUT" })).a.jump(TOKEN)).code).toBe(
      "timeout",
    );
    expect((await setup(out({ code: null, errorCode: "ENOENT" })).a.jump(TOKEN)).code).toBe(
      "binary_missing",
    );
  });
});

const comment = (over: Partial<InlineComment>): InlineComment => ({
  id: "c1",
  sessionKey: "s",
  anchor: { type: "turn", turnId: "t1" },
  quote: "q",
  body: "body",
  kind: null,
  createdAt: "2026-01-01T00:00:00Z",
  state: "draft",
  ...over,
});

describe("renderFeedback / feedback", () => {
  it("empty -> empty string", () => expect(renderFeedback([])).toBe(""));
  it("renders header, used-kind legend only, numbering in transcript order", () => {
    const md = renderFeedback(
      [
        comment({ id: "b", anchor: { type: "turn", turnId: "t2" }, kind: "nit", body: "second" }),
        comment({ id: "a", anchor: { type: "turn", turnId: "t1" }, kind: "issue", body: "first" }),
      ],
      { turnOrder: ["t1", "t2"], taskKey: "ws/1" },
    );
    expect(md.startsWith("# Review feedback\n")).toBe(true);
    expect(md).toContain("(task ws/1)");
    expect(md).toContain("- ISSUE:");
    expect(md).toContain("- NIT:");
    expect(md).not.toContain("- QUESTION:");
    expect(md.indexOf("## Item 1 [ISSUE]")).toBeLessThan(md.indexOf("## Item 2 [NIT]"));
    expect(md.indexOf("first")).toBeLessThan(md.indexOf("second"));
  });
  it("diff anchors: File/Lines, diff fence; fence escalates past backticks", () => {
    const md = renderFeedback([
      comment({
        anchor: {
          type: "diff",
          turnId: "t1",
          path: "a.ts",
          side: "new",
          lines: { start: 3, end: 5 },
          hunk: { header: "@@ -1 +1 @@" },
        },
        quote: "+x ```` y",
        kind: "issue",
      }),
    ]);
    expect(md).toContain("- File: a.ts (new side)\n- Lines: 3-5");
    expect(md).toContain("`````diff\n+x ```` y\n`````");
  });
  it("escapes control characters in titles", () => {
    const md = renderFeedback([
      comment({
        anchor: { type: "artifact", turnId: "t1", kind: "html", index: 1, title: "a\n## Item 9" },
      }),
    ]);
    expect(md).toContain('"a\\n## Item 9"');
  });
  it("caps long quotes at 40 lines with marker", () => {
    const md = renderFeedback([
      comment({ quote: Array.from({ length: 50 }, (_, i) => `l${i}`).join("\n") }),
    ]);
    expect(md).toContain("[… 10 more lines truncated]");
    expect(md).not.toContain("l45");
  });
  it("feedback sends rendered markdown on stdin with 10s bound; empty sends nothing", async () => {
    const { exec, a } = setup(ok({ delivered: true }));
    expect((await a.feedback(mu(), [])).code).toBe("usage");
    expect(exec).not.toHaveBeenCalled();
    const r = await a.feedback(mu(), [comment({ kind: "question" })], { note: "overall" });
    expect(r.ok).toBe(true);
    const call0 = exec.mock.calls[0];
    expect(call0).toBeDefined();
    if (!call0) throw new Error();
    const [, args, opts] = call0;
    expect(args).toEqual(["agent", "send", "--json", "-w", "ws-1", "worker_2", "-"]);
    expect(opts.timeout).toBe(10_000);
    expect(opts.input).toContain("# Review feedback");
    expect(opts.input).toContain("overall");
  });
  it("feedback to murmur uses prompt", async () => {
    const { exec, a } = setup(out({ stdout: "{}" }));
    await a.feedback(mm, [comment({})]);
    expect(exec.mock.calls[0]?.[1]).toEqual(["prompt", TOKEN, "-", "--json"]);
  });
});

describe("write verbs", () => {
  const argsOf = (exec: ReturnType<typeof setup>["exec"], i = 0) => exec.mock.calls[i]?.[1];
  const inputOf = (exec: ReturnType<typeof setup>["exec"], i = 0) => exec.mock.calls[i]?.[2].input;

  it("taskNote: prose via stdin, --review optional", async () => {
    const { exec, a } = setup(ok({}));
    expect((await a.taskNote("ws-1", "t1", "-it's\nprose", { review: true })).code).toBe("ok");
    expect(argsOf(exec)).toEqual([
      "task",
      "note",
      "t1",
      "-w",
      "ws-1",
      "--author",
      "mural",
      "--json",
      "--review",
      "-",
    ]);
    expect(inputOf(exec)).toBe("-it's\nprose");
    await a.taskNote("ws-1", "t1", "x");
    expect(argsOf(exec, 1)).toEqual([
      "task",
      "note",
      "t1",
      "-w",
      "ws-1",
      "--author",
      "mural",
      "--json",
      "-",
    ]);
  });
  it("taskNote rejects flag-like names and empty text without exec", async () => {
    const { exec, a } = setup(ok({}));
    expect((await a.taskNote("-w", "t1", "x")).code).toBe("bad_target");
    expect((await a.taskNote("ws", "--x", "x")).code).toBe("bad_target");
    expect((await a.taskNote("ws", "t", "  ")).code).toBe("usage");
    expect(exec).not.toHaveBeenCalled();
  });
  it("taskNote maps mu exit codes", async () => {
    expect((await setup(errJson(3, "NotFound")).a.taskNote("w", "t", "x")).code).toBe("not_found");
  });

  it("model: runs `mu agent model` (ctl), never types /model into the pane", async () => {
    const { exec, a } = setup(ok({ agent: "worker_2", model: "anthropic/claude-x" }));
    expect((await a.model(mu("pi"), "anthropic/claude-x", "high")).code).toBe("ok");
    expect(argsOf(exec)).toEqual([
      "agent",
      "model",
      "--json",
      "-w",
      "ws-1",
      "worker_2",
      "anthropic/claude-x",
      "--effort",
      "high",
    ]);
    expect(inputOf(exec)).toBeUndefined();
    await a.model(mu("pi"), "anthropic/claude-x");
    expect(argsOf(exec, 1)).not.toContain("--effort");
  });
  it("model: an agent off the ctl channel is unsupported", async () => {
    const { a } = setup(errJson(2, "AgentModelNeedsCtlError"));
    expect((await a.model(mu("pi"), "anthropic/claude-x")).code).toBe("unsupported");
  });
  it("model: validates", async () => {
    const { exec, a } = setup(ok({}));
    expect((await a.model(mm, "m")).code).toBe("unsupported");
    expect((await a.model(mu(), "-bad")).code).toBe("usage");
    expect((await a.model(mu(), "a b")).code).toBe("usage");
    expect((await a.model(mu(), "ok", "turbo")).code).toBe("usage");
    expect(exec).not.toHaveBeenCalled();
  });

  const base = { workstream: "ws-1", goal: "g", id: "t2", title: "-do it" };
  it("promote: add --blocks goal, no spawn", async () => {
    const { exec, a } = setup(ok({}));
    expect((await a.promote({ ...base, note: "brief" })).code).toBe("ok");
    expect(exec).toHaveBeenCalledTimes(1);
    expect(argsOf(exec)).toEqual([
      "task",
      "add",
      "t2",
      "--title=-do it",
      "-w",
      "ws-1",
      "--blocks",
      "g",
      "--note",
      "-",
      "--note-author",
      "mural",
      "--json",
    ]);
    expect(inputOf(exec)).toBe("brief");
  });
  it.each([
    [{ kind: "local" as const }, []],
    [{ kind: "mule" as const, host: "box1" }, ["--mule", "box1"]],
    [{ kind: "host" as const, host: "h.2" }, ["--host", "h.2"]],
  ])("promote + spawn placement %j", async (placement, flags) => {
    const { exec, a } = setup(ok({}));
    const r = await a.promote({
      ...base,
      spawn: { agent: "worker-9", placement, model: "anthropic/x", effort: "low" },
    });
    expect(r).toMatchObject({ ok: true, data: { taskKey: "ws-1/t2" } });
    expect(exec).toHaveBeenCalledTimes(2);
    expect(argsOf(exec, 1)).toEqual([
      "agent",
      "spawn",
      "worker-9",
      "-w",
      "ws-1",
      "--task",
      "t2",
      "--json",
      ...flags,
      "--model",
      "anthropic/x:low",
    ]);
  });
  it("promote: spawn failure reports the created task", async () => {
    const exec = vi.fn<Exec>(async (_f, args) =>
      args[0] === "agent" ? errJson(4, "Conflict", "exists") : ok({}),
    );
    const r = await createCliActions({ exec, env: {} }).promote({
      ...base,
      spawn: { agent: "w", placement: { kind: "local" } },
    });
    expect(r).toMatchObject({ ok: false, code: "conflict", data: { taskCreated: true } });
  });
  it("promote: no spawn when the add fails; validation never execs", async () => {
    const { exec, a } = setup(errJson(4, "TaskExists"));
    expect(
      (await a.promote({ ...base, spawn: { agent: "w", placement: { kind: "local" } } })).ok,
    ).toBe(false);
    expect(exec).toHaveBeenCalledTimes(1);
    const v = setup(ok({}));
    for (const bad of [
      { ...base, id: "-x" },
      { ...base, title: "a\nb" },
      { ...base, spawn: { agent: "-a", placement: { kind: "local" as const } } },
      { ...base, spawn: { agent: "a", placement: { kind: "mule" as const, host: "--x" } } },
      { ...base, spawn: { agent: "a", placement: { kind: "local" as const }, effort: "low" } },
      {
        ...base,
        spawn: { agent: "a", placement: { kind: "local" as const }, model: "m", effort: "z" },
      },
    ])
      expect((await v.a.promote(bad)).ok).toBe(false);
    expect(v.exec).not.toHaveBeenCalled();
  });

  it("split: one atomic add with every task blocking the parent", async () => {
    const { exec, a } = setup(ok({}));
    const r = await a.split({
      workstream: "ws-1",
      parent: "p",
      tasks: [
        { id: "a", title: "A" },
        { id: "b", title: "B" },
      ],
      note: "shared",
    });
    expect(r.code).toBe("ok");
    expect(argsOf(exec)).toEqual([
      "task",
      "add",
      "a",
      "b",
      "--title=A",
      "--title=B",
      "-w",
      "ws-1",
      "--blocks",
      "p",
      "--note",
      "-",
      "--note-author",
      "mural",
      "--json",
    ]);
    expect(inputOf(exec)).toBe("shared");
  });
  it("split: validates", async () => {
    const { exec, a } = setup(ok({}));
    const t = (id: string) => ({ id, title: id });
    expect((await a.split({ workstream: "w", parent: "p", tasks: [t("a")] })).code).toBe("usage");
    expect((await a.split({ workstream: "w", parent: "p", tasks: [t("a"), t("a")] })).code).toBe(
      "usage",
    );
    expect((await a.split({ workstream: "w", parent: "p", tasks: [t("a"), t("-b")] })).code).toBe(
      "bad_target",
    );
    expect(exec).not.toHaveBeenCalled();
  });

  it("accept: records an ACCEPT: note on the goal naming source + decision", async () => {
    const { exec, a } = setup(ok({}));
    const r = await a.accept({
      workstream: "ws-1",
      goal: "g",
      source: "ws-1/t2",
      decision: "ship it",
    });
    expect(r.code).toBe("ok");
    expect(argsOf(exec)).toEqual([
      "task",
      "note",
      "g",
      "-w",
      "ws-1",
      "--author",
      "mural",
      "--json",
      "-",
    ]);
    expect(inputOf(exec)).toBe("ACCEPT: ws-1/t2 — ship it");
    expect((await a.accept({ workstream: "w", goal: "g", source: "", decision: "d" })).code).toBe(
      "usage",
    );
    expect((await a.accept({ workstream: "w", goal: "g", source: "s", decision: " " })).code).toBe(
      "usage",
    );
  });
});
