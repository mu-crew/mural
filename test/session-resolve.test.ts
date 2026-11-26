import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseResumeCommand,
  resolveByCwd,
  resolveHarnessSessionFile,
  shellSplit,
} from "../src/server/adapters/session/resolve.js";

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), "mural-res-")));
const touch = (f: string, content = "", mtimeSec?: number) => {
  mkdirSync(join(f, ".."), { recursive: true });
  writeFileSync(f, content);
  if (mtimeSec) utimesSync(f, mtimeSec, mtimeSec);
  return f;
};

describe("parseResumeCommand", () => {
  it("pi --session path / id / =form / quoted", () => {
    expect(parseResumeCommand("pi", "pi --session /a/b/s.jsonl")).toEqual({
      sessionFile: "/a/b/s.jsonl",
    });
    expect(parseResumeCommand("pi", "pi --session=/a/s.jsonl")).toEqual({
      sessionFile: "/a/s.jsonl",
    });
    expect(parseResumeCommand("pi", `pi --session "/a b/s.jsonl"`)).toEqual({
      sessionFile: "/a b/s.jsonl",
    });
    expect(parseResumeCommand("pi", "pi --session abc-123")).toEqual({ sessionId: "abc-123" });
  });
  it("claude and cursor --resume uuid", () => {
    expect(parseResumeCommand("claude", "claude --resume 1b2c-3d")).toEqual({
      sessionId: "1b2c-3d",
    });
    expect(parseResumeCommand("cursor", "cursor-agent --resume=1b2c")).toEqual({
      sessionId: "1b2c",
    });
  });
  it("codex resume uuid", () => {
    expect(parseResumeCommand("codex", "codex resume 0199-aa")).toEqual({ sessionId: "0199-aa" });
    expect(parseResumeCommand("codex", "codex -m x resume 0199-aa")).toEqual({
      sessionId: "0199-aa",
    });
  });
  it("rejects missing, flag-like, unsafe and unknown", () => {
    expect(parseResumeCommand("pi", null)).toBeUndefined();
    expect(parseResumeCommand("pi", "pi")).toBeUndefined();
    expect(parseResumeCommand("pi", "pi --session")).toBeUndefined();
    expect(parseResumeCommand("claude", "claude --resume --foo")).toBeUndefined();
    expect(parseResumeCommand("claude", "claude --resume ../x;rm")).toBeUndefined();
    expect(parseResumeCommand("codex", "codex")).toBeUndefined();
    expect(parseResumeCommand("pi", "claude --resume abc")).toBeUndefined();
    expect(parseResumeCommand("other", "x --resume abc")).toBeUndefined();
  });
});

describe("resolveHarnessSessionFile precedence", () => {
  it("exact sessionFile beats resume_command beats cwd", () => {
    const root = tmp();
    const exact = touch(join(root, "exact.jsonl"));
    const viaResume = touch(join(root, "pi", "--r--", "resume.jsonl"));
    const env = { PI_SESSIONS_DIR: join(root, "pi") };
    touch(
      join(root, "pi", "--w-x--", "2026_cwd.jsonl"),
      `${JSON.stringify({ type: "session", cwd: "/w/x" })}\n`,
    );
    const base = { harness: "pi", cwd: "/w/x", env };
    const resumeCommand = `pi --session ${viaResume}`;
    expect(resolveHarnessSessionFile({ ...base, sessionFile: exact, resumeCommand })).toBe(exact);
    expect(resolveHarnessSessionFile({ ...base, sessionFile: "/gone", resumeCommand })).toBe(
      viaResume,
    );
    expect(
      resolveHarnessSessionFile({ ...base, resumeCommand: "pi --session /gone.jsonl" }),
    ).toContain("2026_cwd.jsonl");
  });

  it("resume ids resolve in claude and codex trees", () => {
    const root = tmp();
    const cl = touch(join(root, "claude/projects/-p/uu-1.jsonl"));
    const cx = touch(
      join(root, "codex/sessions/2026/01/02/rollout-2026-01-02T00-00-00-cx-1.jsonl"),
    );
    const env = { CLAUDE_CONFIG_DIR: join(root, "claude"), CODEX_HOME: join(root, "codex") };
    expect(
      resolveHarnessSessionFile({ harness: "claude", resumeCommand: "claude --resume uu-1", env }),
    ).toBe(cl);
    expect(
      resolveHarnessSessionFile({ harness: "codex", resumeCommand: "codex resume cx-1", env }),
    ).toBe(cx);
  });

  it("pi resume id finds the uuid file in any cwd dir", () => {
    const root = tmp();
    const f = touch(join(root, "pi", "--q--", "2026-01-01_abc-9.jsonl"));
    expect(
      resolveHarnessSessionFile({
        harness: "pi",
        resumeCommand: "pi --session abc-9",
        env: { PI_SESSIONS_DIR: join(root, "pi") },
      }),
    ).toBe(f);
  });

  it("unknown harness and nothing known yield undefined", () => {
    expect(resolveHarnessSessionFile({ harness: "x", cwd: "/a", env: {} })).toBeUndefined();
    expect(resolveHarnessSessionFile({ harness: "pi", env: {} })).toBeUndefined();
  });
});

describe("resolveByCwd", () => {
  it("pi: newest jsonl in --<cwd>--", () => {
    const root = tmp();
    const env = { PI_SESSIONS_DIR: root };
    touch(join(root, "--home-me-proj--", "old.jsonl"), "", 1000);
    const n = touch(join(root, "--home-me-proj--", "new.jsonl"), "", 2000);
    touch(join(root, "--other--", "newest.jsonl"), "", 3000);
    expect(resolveByCwd("pi", "/home/me/proj", env)).toBe(n);
    expect(resolveByCwd("pi", "/nope", env)).toBeUndefined();
  });

  it("claude: newest jsonl in encoded cwd dir", () => {
    const root = tmp();
    const env = { CLAUDE_CONFIG_DIR: root };
    touch(join(root, "projects/-home-me-my-proj/a.jsonl"), "", 1000);
    const n = touch(join(root, "projects/-home-me-my-proj/b.jsonl"), "", 2000);
    touch(join(root, "projects/-home-me-my-proj/notes.txt"), "", 3000);
    expect(resolveByCwd("claude", "/home/me/my.proj", env)).toBe(n);
    expect(resolveByCwd("claude", "/elsewhere", env)).toBeUndefined();
  });

  it("codex: newest file whose first-line cwd matches, newest day first", () => {
    const root = tmp();
    const env = { CODEX_HOME: root };
    const meta = (cwd: string) =>
      `${JSON.stringify({ type: "session_meta", payload: { cwd } })}\n{}\n`;
    const day = (d: string, n: string) => join(root, "sessions/2026/01", d, `rollout-${n}.jsonl`);
    touch(day("01", "a"), meta("/w"), 1000);
    touch(day("02", "b"), meta("/other"), 3000);
    const hit = touch(day("02", "c"), meta("/w"), 2000);
    touch(day("02", "d"), "not json\\n", 4000);
    expect(resolveByCwd("codex", "/w", env)).toBe(hit);
    expect(resolveByCwd("codex", "/none", env)).toBeUndefined();
  });

  it("codex: falls back to an older day when the newest has no match", () => {
    const root = tmp();
    const env = { CODEX_HOME: root };
    const old = touch(
      join(root, "sessions/2025/12/30/rollout-z.jsonl"),
      `${JSON.stringify({ payload: { cwd: "/w" } })}\n`,
    );
    touch(
      join(root, "sessions/2026/01/02/rollout-y.jsonl"),
      `${JSON.stringify({ payload: { cwd: "/o" } })}\n`,
    );
    expect(resolveByCwd("codex", "/w", env)).toBe(old);
  });

  it("unknown harness", () => {
    expect(resolveByCwd("x", "/w", {})).toBeUndefined();
  });
});

describe("shell tokenizer + executable checks", () => {
  it("shellSplit handles quotes, escapes and concatenation", () => {
    expect(shellSplit(`a --s="/work dir/a.jsonl" 'b c'd e\\ f`)).toEqual([
      "a",
      "--s=/work dir/a.jsonl",
      "b cd",
      "e f",
    ]);
    expect(shellSplit(`a "unterminated`)).toBeUndefined();
    expect(shellSplit(`a ""`)).toEqual(["a", ""]);
  });
  it('pi --session="quoted path"', () => {
    expect(parseResumeCommand("pi", `pi --session="/work dir/a.jsonl"`)).toEqual({
      sessionFile: "/work dir/a.jsonl",
    });
  });
  it("skips env assignments; flags only after the executable", () => {
    expect(parseResumeCommand("codex", `NOTE="use resume stale" codex resume current`)).toEqual({
      sessionId: "current",
    });
    expect(parseResumeCommand("claude", `A=1 B='x y' /usr/bin/claude --resume u1`)).toEqual({
      sessionId: "u1",
    });
    expect(parseResumeCommand("codex", `echo resume sid`)).toBeUndefined();
    expect(parseResumeCommand("pi", `X="--session /etc/passwd" pi`)).toBeUndefined();
  });
  it("codex id must match exactly, not as a suffix", () => {
    const root = tmp();
    const f = touch(join(root, "sessions/2026/01/02/rollout-2026-01-02T00-00-00-abc-123.jsonl"));
    const env = { CODEX_HOME: root };
    const r = (id: string) =>
      resolveHarnessSessionFile({ harness: "codex", resumeCommand: `codex resume ${id}`, env });
    expect(r("abc-123")).toBe(f);
    expect(r("123")).toBeUndefined();
    expect(r("c-123")).toBeUndefined();
  });
});

describe("pi --session path safety", () => {
  const setup = () => {
    const root = tmp();
    const env = { PI_SESSIONS_DIR: join(root, "pi") };
    const inRoot = touch(join(root, "pi", "--a--", "s.jsonl"));
    const outside = touch(join(root, "outside.jsonl"));
    return { root, env, inRoot, outside };
  };
  const run = (resumeCommand: string, env: NodeJS.ProcessEnv, cwd?: string) =>
    resolveHarnessSessionFile({
      harness: "pi",
      resumeCommand,
      env,
      cwd,
      delegateSessionsDir: "/nonexistent",
    });
  it("accepts a file inside the sessions root, rejects outside", () => {
    const { env, inRoot, outside, root } = setup();
    expect(run(`pi --session ${inRoot}`, env)).toBe(inRoot);
    expect(run(`pi --session ${outside}`, env)).toBeUndefined();
    expect(run(`pi --session ${root}/pi/../outside.jsonl`, env)).toBeUndefined();
  });
  it("rejects non-.jsonl and symlink escapes", () => {
    const { root, env } = setup();
    const txt = touch(join(root, "pi", "--a--", "s.txt"));
    expect(run(`pi --session ${txt}`, env)).toBeUndefined();
    const ln = join(root, "pi", "--a--", "link.jsonl");
    symlinkSync(join(root, "outside.jsonl"), ln);
    expect(run(`pi --session ${ln}`, env)).toBeUndefined();
  });
  it("relative paths resolve against pane cwd only", () => {
    const { root, env, inRoot } = setup();
    expect(run("pi --session s.jsonl", env)).toBeUndefined();
    expect(run("pi --session s.jsonl", env, join(root, "pi", "--a--"))).toBe(inRoot);
    expect(run("pi --session ../outside.jsonl", env, join(root, "pi", "--a--"))).toBeUndefined();
  });
  it("accepts delegate sessions dir", () => {
    const root = tmp();
    const f = touch(join(root, "del", "ws", "t.jsonl"));
    expect(
      resolveHarnessSessionFile({
        harness: "pi",
        resumeCommand: `pi --session ${f}`,
        env: { PI_SESSIONS_DIR: join(root, "pi") },
        delegateSessionsDir: join(root, "del"),
      }),
    ).toBe(f);
  });
});

describe("cwd verification + bounded reads", () => {
  it("pi: /x/y vs /x-y collision verifies recorded cwd", () => {
    const root = tmp();
    const env = { PI_SESSIONS_DIR: root };
    const hdr = (c: string) => `${JSON.stringify({ type: "session", cwd: c })}\n`;
    touch(join(root, "--x-y--", "other.jsonl"), hdr("/x-y"), 3000);
    const mine = touch(join(root, "--x-y--", "mine.jsonl"), hdr("/x/y"), 1000);
    expect(resolveByCwd("pi", "/x/y", env)).toBe(mine);
    expect(resolveByCwd("pi", "/x-y", env)).toContain("other.jsonl");
  });
  it("claude: rejects a recorded-cwd mismatch", () => {
    const root = tmp();
    const env = { CLAUDE_CONFIG_DIR: root };
    touch(join(root, "projects/-x-y/a.jsonl"), `${JSON.stringify({ cwd: "/x-y" })}\n`);
    expect(resolveByCwd("claude", "/x/y", env)).toBeUndefined();
  });
  it("reads only a bounded head (huge first line does not matter)", () => {
    const root = tmp();
    const env = { CODEX_HOME: root };
    const f = join(root, "sessions/2026/01/02/rollout-z.jsonl");
    touch(f, `${JSON.stringify({ payload: { cwd: "/w" }, pad: "x".repeat(100_000) })}\n`);
    // cwd lies past the 4KB bound only if the line is truncated; the line is incomplete -> no match
    expect(resolveByCwd("codex", "/w", env)).toBeUndefined();
    touch(f, `${JSON.stringify({ payload: { cwd: "/w" } })}\n${"y".repeat(1_000_000)}`);
    expect(resolveByCwd("codex", "/w", env)).toBe(f);
  });
  it("codex: mtime across days beats newer calendar dir", () => {
    const root = tmp();
    const env = { CODEX_HOME: root };
    const m = `${JSON.stringify({ payload: { cwd: "/w" } })}\n`;
    const older = touch(join(root, "sessions/2026/01/02/rollout-a.jsonl"), m, 1000);
    const newer = touch(join(root, "sessions/2026/01/01/rollout-b.jsonl"), m, 5000);
    expect(older).not.toBe(newer);
    expect(resolveByCwd("codex", "/w", env)).toBe(newer);
  });
});

describe("round-2 hardening", () => {
  it("a FIFO named .jsonl never blocks and is never returned", () => {
    const root = tmp();
    const env = { PI_SESSIONS_DIR: join(root, "pi") };
    mkdirSync(join(root, "pi", "--w--"), { recursive: true });
    const fifo = join(root, "pi", "--w--", "p.jsonl");
    execFileSync("mkfifo", [fifo]);
    expect(
      resolveHarnessSessionFile({ harness: "pi", resumeCommand: `pi --session ${fifo}`, env }),
    ).toBeUndefined();
    expect(resolveByCwd("pi", "/w", env)).toBeUndefined(); // headCwd must not open it
  });

  it("symlink to a non-.jsonl file inside the root is rejected (path and uuid)", () => {
    const root = tmp();
    const pi = join(root, "pi");
    const env = { PI_SESSIONS_DIR: pi };
    const target = touch(join(pi, "--w--", "secret.txt"), "x");
    symlinkSync(target, join(pi, "--w--", "link.jsonl"));
    symlinkSync(target, join(pi, "--w--", "2026_zz-1.jsonl"));
    expect(
      resolveHarnessSessionFile({
        harness: "pi",
        resumeCommand: `pi --session ${join(pi, "--w--", "link.jsonl")}`,
        env,
      }),
    ).toBeUndefined();
    expect(
      resolveHarnessSessionFile({ harness: "pi", resumeCommand: "pi --session zz-1", env }),
    ).toBeUndefined();
  });

  it("uuid lookup rejects a symlink escaping the root", () => {
    const root = tmp();
    const outside = touch(join(root, "outside.jsonl"), "{}");
    mkdirSync(join(root, "claude", "projects", "p"), { recursive: true });
    symlinkSync(outside, join(root, "claude", "projects", "p", "cid-1.jsonl"));
    expect(
      resolveHarnessSessionFile({
        harness: "claude",
        sessionId: "cid-1",
        env: { CLAUDE_CONFIG_DIR: join(root, "claude") },
      }),
    ).toBeUndefined();
  });

  it("same-cwd pi panes: title match inside verified cwd beats newest", () => {
    const root = tmp();
    const env = { PI_SESSIONS_DIR: root };
    const hdr = JSON.stringify({ type: "session", cwd: "/w" });
    const info = (n: string) => JSON.stringify({ type: "session_info", name: n });
    const a = touch(join(root, "--w--", "a.jsonl"), `${hdr}\n${info("alpha")}\n`, 1000);
    const b = touch(join(root, "--w--", "b.jsonl"), `${hdr}\n${info("beta")}\n`, 2000);
    touch(join(root, "--other--", "c.jsonl"), `${hdr}\n${info("alpha")}\n`, 3000);
    const pick = (piSession: string) =>
      resolveHarnessSessionFile({ harness: "pi", cwd: "/w", piSession, env });
    expect(pick("alpha")).toBe(a);
    expect(pick("beta")).toBe(b);
    expect(pick("nomatch")).toBe(b); // falls back to newest in cwd
  });

  it("codex resume must be the subcommand", () => {
    expect(
      parseResumeCommand("codex", "codex exec --output-last-message resume sid"),
    ).toBeUndefined();
    expect(parseResumeCommand("codex", "codex --full-auto resume sid")).toEqual({
      sessionId: "sid",
    });
    expect(parseResumeCommand("codex", "codex resume sid")).toEqual({ sessionId: "sid" });
  });
});
