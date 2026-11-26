import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseResumeCommand,
  resolveByCwd,
  resolveHarnessSessionFile,
} from "../src/server/adapters/session/resolve.js";

const tmp = () => mkdtempSync(join(tmpdir(), "mural-res-"));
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
    const viaResume = touch(join(root, "resume.jsonl"));
    const env = { PI_SESSIONS_DIR: join(root, "pi") };
    touch(join(root, "pi", "--w-x--", "2026_cwd.jsonl"));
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
