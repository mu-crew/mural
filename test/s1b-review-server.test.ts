// s1b_review, server side at the argv boundary: `p` Promote an arm (extends
// /api/actions/promote: origin in the note, never dispatched) and `R` relay (mu agent send /
// murmur prompt with the digest on stdin, nothing written as a return). Real projector + Hono
// app (test/fsj1a-stack.ts) with mural's real CLI layer over a fake exec; real pi transcripts
// read by the real session adapter.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createCliActions, type Exec, type ExecOptions } from "../src/server/actions.js";
import { createSessionAdapter } from "../src/server/adapters/session/index.js";
import { formatLaunch } from "../src/shared/conventions.js";
import { relayIdOf } from "../src/shared/relay.js";
import { muOverview, pane } from "./fakes.js";
import { type StackTask, stack } from "./fsj1a-stack.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void)[] = [];
afterEach(() => {
  for (const c of closers.splice(0)) c();
});

const ASKER = "0a0a0a0a-0000-4000-8000-000000000001";
const ARM = "0b0b0b0b-0000-4000-8000-000000000002";
const jl = (...o: unknown[]) => `${o.map((x) => JSON.stringify(x)).join("\n")}\n`;
const msg = (id: string, parentId: string | null, role: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: "2026-11-28T10:00:00Z",
  message: { role, content: [{ type: "text", text }] },
});

/** A pi asker session and a fork arm whose header names it as parentSession. */
function transcripts() {
  const dir = mkTmp("mural-s1b-review-");
  const asker = join(dir, `2026-11-28T10-00-00-000Z_${ASKER}.jsonl`);
  const arm = join(dir, `2026-11-28T10-01-00-000Z_${ARM}.jsonl`);
  writeFileSync(
    asker,
    jl(
      { type: "session", id: ASKER, cwd: "/tmp/r", timestamp: "2026-11-28T10:00:00Z" },
      msg("u1", null, "user", "Fork this and compare"),
      msg("a1", "u1", "assistant", "Forking now."),
    ),
  );
  writeFileSync(
    arm,
    jl(
      {
        type: "session",
        id: ARM,
        cwd: "/tmp/r",
        parentSession: asker,
        timestamp: "2026-11-28T10:01:00Z",
      },
      msg("u1", null, "user", "Fork this and compare"),
      msg("a1", "u1", "assistant", "Forking now."),
      msg("u2", "a1", "user", "Try the cache approach"),
      msg("a2", "u2", "assistant", "ARM ANSWER: the cache approach works"),
    ),
  );
  return { asker, arm };
}

interface Call {
  file: string;
  args: string[];
  input: string | undefined;
}
function fakeExec(stdout = JSON.stringify({ ok: true, data: { delivered: true } })) {
  const calls: Call[] = [];
  const exec: Exec = async (file, args, opts: ExecOptions) => {
    calls.push({ file, args, input: opts.input });
    return { code: 0, stdout, stderr: "" };
  };
  return { calls, exec };
}

const agent = (name: string, taskKey: string) => ({
  id: `mu:w/${name}`,
  name,
  source: "mu" as const,
  harness: "pi",
  state: "working",
  workstream: "w",
  taskKey,
  target: { kind: "mu" as const, workstream: "w", agent: name, harness: "pi" },
  updatedAt: "2026-11-28T10:00:00.000Z",
});

/** The stack, with mural's real CLI layer over `exec` and live pi agents for the transcripts. */
function setup(o: { tasks?: StackTask[]; goalNotes?: StackTask["notes"]; live?: boolean } = {}) {
  const t = transcripts();
  const s = stack({ tasks: o.tasks ?? [], goalNotes: o.goalNotes ?? [] });
  closers.push(() => s.projector.close());
  const x = fakeExec();
  Object.assign(s.f.actions, createCliActions({ exec: x.exec, env: {} }));
  const real = createSessionAdapter();
  s.f.session.readSession = real.readSession.bind(real);
  if (real.readLinks) s.f.session.readLinks = real.readLinks.bind(real);
  if (o.live !== false) {
    s.f.state.ov = muOverview({
      agents: [agent("asker", "w/g"), agent("arm", "w/g")] as never,
      panes: {
        "mu:w/asker": { paneId: "%1", host: null, cwd: null, sessionFile: t.asker },
        "mu:w/arm": { paneId: "%2", host: null, cwd: null, sessionFile: t.arm },
      } as never,
    });
    s.f.state.panes = [
      pane({ pane: "%1", agent_name: "asker" }),
      pane({ pane: "%2", agent_name: "arm" }),
    ];
  }
  return { s, ...x, t };
}
const mural = (seq: number, text: string) => ({ seq, kind: "note", author: "mural", at: "", text });

describe("p: Promote an arm (extends /api/actions/promote)", () => {
  const body = {
    workstream: "w",
    goal: "g",
    id: "arm1",
    title: "Cache approach",
    origin: `thread:pi:${ARM}@a2`,
    note: "worth an obligation",
  };

  it("one `mu task add --blocks <goal> --note -`, origin in the note, never dispatched", async () => {
    const { s, calls } = setup();
    expect(await s.post("promote", body)).toMatchObject({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.file).toBe("mu");
    expect(calls[0]?.args).toEqual([
      "task",
      "add",
      "arm1",
      "--title=Cache approach",
      "-w",
      "w",
      "--blocks",
      "g",
      "--note",
      "-",
      "--note-author",
      "mural",
      "--json",
    ]);
    const note = calls[0]?.input ?? "";
    expect(note.split("\n")[0]).toBe(`origin: thread:pi:${ARM}@a2`);
    // Not a slot of any LAUNCH set on the Goal: labelled so (spec §2.3).
    expect(note).toContain("recorded after launch");
    expect(note).toContain("not dispatched");
    expect(note).toContain("worth an obligation");
    expect(calls.some((c) => c.args.includes("spawn"))).toBe(false);
  });

  it("an arm that is a LAUNCH slot names its set", async () => {
    const launch = formatLaunch({
      set: "s1",
      kind: "wave",
      source: "task:w/g",
      checkout: { kind: "none" },
      slots: ["delegate:c1", "delegate:c2"],
    });
    const { s, calls } = setup({ goalNotes: [mural(1, launch)] });
    expect(
      await s.post("promote", { ...body, origin: "delegate:c2", note: undefined }),
    ).toMatchObject({ ok: true });
    const note = calls[0]?.input ?? "";
    expect(note.split("\n")[0]).toBe("origin: delegate:c2");
    expect(note).toContain("set s1 (LAUNCH [v1] note #1 on w/g)");
    expect(note).not.toContain("recorded after launch");
  });

  it("refuses dispatch with an origin, and a non-ref origin; nothing runs", async () => {
    const { s, calls } = setup();
    const spawn = { agent: "w9", placement: { kind: "local" } };
    expect(await s.post("promote", { ...body, spawn })).toMatchObject({
      ok: false,
      code: "refused",
    });
    expect(await s.post("promote", { ...body, origin: "pi:not-a-ref" })).toMatchObject({
      ok: false,
    });
    expect(calls).toHaveLength(0);
  });
});

describe("R: relay results to the asking turn", () => {
  const forkSet = (src = `thread:pi:${ASKER}`) =>
    formatLaunch({
      set: "f1",
      kind: "fork",
      source: src,
      checkout: { kind: "none" },
      slots: [`thread:pi:${ARM}`],
    });

  it("Join Review rows: `mu agent send -w <ws> <asker> -` with the digest on stdin", async () => {
    const { s, calls } = setup({ goalNotes: [mural(1, forkSet())] });
    const r = await s.post("relay", {
      workstream: "w",
      goal: "g",
      set: "f1",
      refs: [`thread:pi:${ARM}`],
    });
    expect(r).toMatchObject({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.file).toBe("mu");
    expect(calls[0]?.args).toEqual(["agent", "send", "--json", "-w", "w", "asker", "-"]);
    const digest = calls[0]?.input ?? "";
    expect(relayIdOf(digest)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(digest).toContain(`thread:pi:${ARM}@a2`);
    expect(digest).toContain("ARM ANSWER: the cache approach works");
    // Nothing is written as a return: no mu note, no delegate verb.
    expect(calls.some((c) => c.args[0] === "task" || c.args[0] === "delegates")).toBe(false);
  });

  it("a thread: relays its latest answer to its fork parent", async () => {
    const { s, calls } = setup();
    expect(await s.post("relay", { sessionKey: `pi:${ARM}` })).toMatchObject({ ok: true });
    expect(calls.map((c) => c.args)).toEqual([
      ["agent", "send", "--json", "-w", "w", "asker", "-"],
    ]);
    expect(calls[0]?.input).toContain("ARM ANSWER: the cache approach works");
  });

  it("refuses (nothing sent) without a live asker, a thread source, or a set candidate", async () => {
    const { s, calls } = setup({ goalNotes: [mural(1, forkSet())], live: false });
    expect(await s.post("relay", { sessionKey: `pi:${ARM}` })).toMatchObject({ ok: false });
    const sub = setup({
      tasks: [{ id: "a", status: "CLOSED", substate: "done" }],
      goalNotes: [
        mural(
          1,
          formatLaunch({
            set: "t1",
            kind: "subtasks",
            source: "task:w/g",
            checkout: { kind: "none" },
            slots: ["task:w/a"],
          }),
        ),
      ],
    });
    expect(
      await sub.s.post("relay", { workstream: "w", goal: "g", set: "t1", refs: ["task:w/a"] }),
    ).toMatchObject({ ok: false, code: "refused" });
    const live = setup({ goalNotes: [mural(1, forkSet())] });
    expect(
      await live.s.post("relay", { workstream: "w", goal: "g", set: "f1", refs: ["task:w/zz"] }),
    ).toMatchObject({ ok: false, code: "refused" });
    expect([...calls, ...sub.calls, ...live.calls]).toHaveLength(0);
  });
});
