import { describe, expect, it, vi } from "vitest";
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
    expect((await a.abort(mm)).code).toBe("ok");
    expect(exec.mock.calls[0]?.[1]).toEqual(["stop", TOKEN, "--json"]);
    expect((await setup(errJson(5, "AgentAbortTimeoutError")).a.abort(mu())).code).toBe(
      "substrate",
    );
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
