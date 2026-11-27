import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { settleBody } from "../node_modules/@mu-crew/mu/extension/settle-events.js";
import {
  findDelegateSessionFile,
  legacySessionKey,
  paneSessionKey,
  parseSessionKey,
  uuidFromSessionFile,
  uuidSessionKey,
} from "../src/server/adapters/session/identity.js";
import {
  extractCallLinks,
  forkOriginEntryId,
  PiJsonlReader,
} from "../src/server/adapters/session/pi-jsonl.js";
import { createProjector } from "../src/server/projector.js";
import { fakes, muOverview, pane } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

const U1 = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
const U2 = "01a216a7-30ad-71c7-a551-ffc2af6e74df";
const CALL = `pi:${U1}:2524ed-1`;

const jl = (rows: unknown[]) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;
const msg = (id: string, parentId: string | null, message: unknown) => ({
  type: "message",
  id,
  parentId,
  timestamp: "2026-01-01T00:00:00.000Z",
  message,
});

describe("session keys", () => {
  it("round-trips uuid, pane and legacy keys", () => {
    expect(parseSessionKey(uuidSessionKey("pi", U1.toUpperCase()))).toEqual({
      kind: "uuid",
      harness: "pi",
      id: U1,
    });
    const k = paneSessionKey("h1", "socket:/tmp/x:y", "%12");
    expect(parseSessionKey(k)).toEqual({
      kind: "pane",
      hostId: "h1",
      server: "socket:/tmp/x:y",
      paneId: "%12",
    });
    expect(parseSessionKey(legacySessionKey(["local", "default", "%1", "Title"]))).toMatchObject({
      kind: "legacy",
    });
    expect(parseSessionKey("nonsense").kind).toBe("unknown");
  });

  it("reads the uuid out of each harness's file name", () => {
    expect(uuidFromSessionFile(`/x/2026-11-26T06-59-45-454Z_${U1}.jsonl`)).toBe(U1);
    expect(uuidFromSessionFile(`/x/${U1}.jsonl`)).toBe(U1);
    expect(uuidFromSessionFile(`/x/rollout-2026-11-26T06-59-45-${U1}.jsonl`)).toBe(U1);
    expect(uuidFromSessionFile("/x/notes.jsonl")).toBeUndefined();
  });
});

describe("extractCallLinks", () => {
  const call = (id: string) => ({
    type: "toolCall",
    id,
    name: "mu_delegate",
    arguments: {
      label: "rev",
      workstream: "scratch",
      wave: "review",
      record: { workstream: "w", task: "t1" },
    },
  });
  const result = (toolCallId: string, callId: string) => ({
    role: "toolResult",
    toolCallId,
    toolName: "mu_delegate",
    content: [{ type: "text", text: "Delegated" }],
    details: { call_id: callId, task: "scratch/delegate_rev_1" },
  });

  it("links call_id to the caller turn and to the settle entry that shows it", () => {
    const links = extractCallLinks([
      { type: "session", id: U1 },
      msg("u1", null, { role: "user", content: "go" }),
      msg("a1", "u1", { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-delegate",
        id: "s1",
        parentId: "r1",
        content: `1 delegate answer is recorded:\n- scratch/delegate-rev (done, REFUTED, recorded on w/t1; call ${CALL}): mu task notes x.`,
        details: { calls: [CALL] },
      },
    ]);
    expect(links.calls).toEqual([
      expect.objectContaining({
        callId: CALL,
        callerTurnId: "a1",
        workstream: "scratch",
        wave: "review",
        record: { workstream: "w", task: "t1" },
        delegateTask: "scratch/delegate_rev_1",
        returnEntryId: "s1",
        returnTurnId: "s1",
        returnKind: "delegate_settle",
        verdict: "REFUTED",
      }),
    ]);
  });

  it("a wake pointer alone is not a return", () => {
    const [l] = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-delegate",
        id: "w1",
        parentId: "r1",
        content: `A delegate answer is recorded; the settle shows it:\n- x (call ${CALL})`,
        details: { wake: 1, calls: [CALL] },
      },
    ]).calls;
    expect(l?.callerTurnId).toBe("a1");
    expect(l?.returnEntryId).toBeUndefined();
    expect(l?.offBranchEntryId).toBeUndefined();
  });

  it("an answer on a non-active branch is not returned (labelled off-branch)", () => {
    const [l] = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-keep-driving",
        id: "k1", // abandoned arm
        parentId: "r1",
        content: `[mu] keep driving\n\nIts result:\n{"events":[{"kind":"delegate","ref":"delegate:${CALL}"}]}\n\nDelegate answer: call ${CALL}, task scratch/delegate_rev_1, done, REFUTED.\nreport`,
      },
      msg("u2", "r1", { role: "user", content: "other way" }), // active leaf, sibling of k1
    ]).calls;
    expect(l?.returnEntryId).toBeUndefined();
    expect(l?.offBranchEntryId).toBe("k1");
    // the same entry as the active leaf's ancestor does count
    const [m] = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-keep-driving",
        id: "k1",
        parentId: "r1",
        content: `[mu] keep driving\n\nIts result:\n{"events":[{"kind":"delegate","ref":"delegate:${CALL}"}]}\n\nDelegate answer: call ${CALL}, task scratch/delegate_rev_1, done, REFUTED.\nreport`,
      },
    ]).calls;
    expect(m).toMatchObject({ returnEntryId: "k1", returnTurnId: "k1" });
  });

  const cmCall = (id: string, code: string) => ({
    type: "toolCall",
    id,
    name: "codemode",
    arguments: { code },
  });
  const delegated = (id: string, n = 1) =>
    `Delegated to scratch/delegate-x${n} (task scratch/delegate_x${n}_1, call ${id}). Its answer arrives with your next settle; carry on. Do not poll.`;
  const cmResult = (toolCallId: string, text: string, calls: unknown[]) => ({
    role: "toolResult",
    toolCallId,
    toolName: "codemode",
    content: [{ type: "text", text: `Script completed\nOutput:\n${text}` }],
    details: { calls },
  });
  const okDelegate = (n: number) => ({
    id: `x/${n}`,
    name: "mu_delegate",
    args: '{"label":"x"}',
    status: "ok",
  });

  it("codemode: one real invocation plus an unrelated producer-shaped line claims nothing", () => {
    const OTHER = `pi:${U2}:77aa00-3`;
    const links = extractCallLinks([
      msg("a1", null, {
        role: "assistant",
        content: [cmCall("cm1", "await tools.mu_delegate({label:'x'}); console.log(note)")],
      }),
      msg("r1", "a1", cmResult("cm1", delegated(OTHER), [okDelegate(1)])),
    ]).calls;
    expect(links.find((c) => c.callId === OTHER)?.callerTurnId).toBeUndefined();
  });

  it("codemode results carry no per-id mapping today: printed ids stay unattributed", () => {
    const [l] = extractCallLinks([
      msg("u1", null, { role: "user", content: "go" }),
      msg("a1", "u1", {
        role: "assistant",
        content: [
          cmCall("cm1", "console.log(await tools.mu_delegate({label:'x'}))"),
          cmCall("cm2", "await tools.read({path:'a'})"),
        ],
      }),
      msg("r1", "a1", cmResult("cm1", delegated(CALL), [okDelegate(1)])),
      msg("r2", "r1", cmResult("cm2", `unrelated ${CALL}9`, [])),
    ]).calls;
    expect(l?.callerTurnId).toBeUndefined();
    expect(extractCallLinks([]).calls).toEqual([]);
  });

  it("codemode output that only echoes an id never claims the call", () => {
    const OLD = `pi:${U1}:2524ed-7`;
    const NEW = `pi:${U1}:2524ed-8`;
    // A snippet that mentions mu_delegate but never invoked it: no structured call.
    const [echo] = extractCallLinks([
      msg("a1", null, {
        role: "assistant",
        content: [
          cmCall("cm1", `// mu_delegate earlier\nconsole.log(${JSON.stringify(delegated(OLD))})`),
        ],
      }),
      msg("r1", "a1", cmResult("cm1", delegated(OLD), [])),
    ]).calls;
    expect(echo?.callerTurnId).toBeUndefined();
    // A real invocation that also echoes an id already seen earlier: only the new id is its own.
    const links = extractCallLinks([
      {
        type: "custom_message",
        customType: "mu-delegate",
        id: "s0",
        parentId: null,
        content: `answer for ${OLD}`,
        details: { calls: [OLD] },
      },
      msg("a1", "s0", {
        role: "assistant",
        content: [cmCall("cm1", "console.log(await tools.mu_delegate({label:'x'}), old)")],
      }),
      msg(
        "r1",
        "a1",
        cmResult("cm1", `${delegated(NEW, 1)}\n${delegated(OLD, 2)}`, [okDelegate(1)]),
      ),
    ]).calls;
    expect(links.find((c) => c.callId === NEW)?.callerTurnId).toBeUndefined();
    expect(links.find((c) => c.callId === OLD)?.callerTurnId).toBeUndefined();
  });

  it("only producer answer headers in a keep-driving settle are deliveries", () => {
    const B = `${CALL}9`;
    const links = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-keep-driving",
        id: "k1",
        parentId: "r1",
        content: [
          "[mu] keep driving",
          "",
          "Work you own is still running, so the settle ran `mu wait --ready --on-stall exit --json` for you. Its result:",
          `{"events":[{"kind":"delegate","ref":"delegate:${CALL}"}]}`,
          "",
          `Delegate answer: call ${CALL}, task scratch/delegate_rev_1, done, CONFIRMED.`,
          `I am done, but do not yet have the answer to B (call ${B}).`,
          `- scratch/d2 done (call ${B})`,
          "",
          `Owed: 1 delegate still running (call ${B}).`,
        ].join("\n"),
      },
    ]).calls;
    expect(links.find((c) => c.callId === CALL)).toMatchObject({
      returnEntryId: "k1",
      returnKind: "delegate_settle",
      verdict: "CONFIRMED",
    });
    const b = links.find((c) => c.callId === B);
    expect(b?.returnEntryId).toBeUndefined();
    expect(b?.verdict).toBeUndefined();
  });

  it("a header naming another task than the call's own is not its delivery", () => {
    const [l] = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-keep-driving",
        id: "k1",
        parentId: "r1",
        content: `[mu] x\n\nIts result:\n{"firing":{"kind":"delegate","ref":"delegate:${CALL}"}}\n\nDelegate answer: call ${CALL}, task scratch/other_task, done.`,
      },
    ]).calls;
    expect(l?.returnEntryId).toBeUndefined();
  });

  it("an unrecorded whole answer (structured call_id) is a delivery", () => {
    const [l] = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-delegate",
        id: "s1",
        parentId: "r1",
        content: "Delegate scratch/rev finished: REFUTED ...",
        details: { name: "rev", workstream: "scratch", call_id: CALL, outcome: "done" },
      },
    ]).calls;
    expect(l).toMatchObject({ returnEntryId: "s1", returnKind: "delegate_settle" });
  });

  it("a mu-return message is not a native return (relays are their own state)", () => {
    const [l] = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-return",
        id: "m1",
        parentId: "r1",
        content: `digest: call ${CALL} done`,
      },
    ]).calls;
    expect(l?.returnEntryId).toBeUndefined();
  });

  it("defaults workstream and splits ws/task records when omitted", () => {
    const [l] = extractCallLinks([
      msg("a1", null, {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "mu_delegate",
            arguments: { record: { task: "mural-030/foo" } },
          },
        ],
      }),
      msg("r1", "a1", { ...result("tc1", CALL), details: { call_id: CALL, workstream: "ws9" } }),
    ]).calls;
    expect(l?.workstream).toBe("ws9");
    expect(l?.record).toEqual({ workstream: "mural-030", task: "foo" });
    const [d] = extractCallLinks([
      msg("a1", null, {
        role: "assistant",
        content: [{ type: "toolCall", id: "tc1", name: "mu_delegate", arguments: {} }],
      }),
      msg("r1", "a1", result("tc1", CALL)),
    ]).calls;
    expect(d?.workstream).toBe("scratch");
  });

  it("does not count 'Interrupted ... dropped' notices as a return", () => {
    const [l] = extractCallLinks([
      msg("a1", null, { role: "assistant", content: [call("tc1")] }),
      msg("r1", "a1", result("tc1", CALL)),
      {
        type: "custom_message",
        customType: "mu-delegate",
        id: "s1",
        parentId: "r1",
        content: `Interrupted: 1 delegate answer recorded but not shown\n- x (done; call ${CALL})`,
        details: { dropped: [CALL] },
      },
    ]).calls;
    expect(l?.callerTurnId).toBe("a1");
    expect(l?.returnEntryId).toBeUndefined();
  });

  it("a branch summary never implies a return", () => {
    const [l] = extractCallLinks([
      msg("u1", null, { role: "user", content: "go" }),
      {
        type: "branch_summary",
        id: "b1",
        parentId: "u1",
        fromId: "u1",
        summary: `explored; delegate ${CALL} was queued; nothing returned`,
      },
    ]).calls;
    expect(l?.returnEntryId).toBeUndefined();
    expect(l?.returnKind).toBeUndefined();
  });
});

describe("keep-driving deliveries (mu's own settleBody)", () => {
  const A = `pi:${U1}:2524ed-1`;
  const B = `pi:${U1}:2524ed-2`;
  const C = `pi:${U1}:2524ed-3`;
  const issue = (tc: string, id: string, task: string, turn: string, parent: string | null) => [
    msg(turn, parent, {
      role: "assistant",
      content: [{ type: "toolCall", id: tc, name: "mu_delegate", arguments: { label: task } }],
    }),
    msg(`${turn}r`, turn, {
      role: "toolResult",
      toolCallId: tc,
      toolName: "mu_delegate",
      content: [{ type: "text", text: "Delegated" }],
      details: { call_id: id, task: `scratch/${task}` },
    }),
  ];
  type Row = { callId: string; task: string; workstream: string; state: string; wave?: string };
  /** The keep-driving entry exactly as mu's nudge.ts words it around `settleBody`. */
  const settle = async (rows: Row[], events: string[], reports: Record<string, string>) => {
    const ok = (data: Record<string, unknown>) => ({ ok: true, data });
    const body = await settleBody(
      {
        wait: async () => ({
          code: 1,
          stdout: JSON.stringify({ ok: false, error: "WaitNothingError" }),
          stderr: "",
        }),
        mu: async (args) => {
          if (args[0] === "delegates" && args[1] === "show")
            return ok({ call: rows.find((r) => r.callId === args[2]) });
          if (args[0] === "delegates" && args[1] === "list")
            return ok({ items: rows.filter((r) => r.wave === args[3]) });
          if (args[0] === "task" && args[1] === "notes") {
            const r = rows.find((x) => x.task === args[2]);
            return ok({ items: [{ kind: "report", content: reports[r?.callId ?? ""] ?? "" }] });
          }
          return undefined;
        },
        aborted: () => false,
      },
      { events: events.map((id) => ({ kind: "delegate", ref: `delegate:${id}` })) },
      "Work you own is still running, so the settle ran `mu wait --ready` for you.",
      new Set(),
    );
    const content = ["[mu] keep driving", "", ...body.head, ...body.blocks.flatMap((b) => ["", b])];
    return { shown: body.shown, content: content.join("\n") };
  };
  const row = (callId: string, task: string, state = "done", wave?: string): Row => ({
    callId,
    task,
    workstream: "scratch",
    state,
    ...(wave ? { wave } : {}),
  });
  const quote = (id: string, task: string) =>
    `My answer.\n\nDelegate answer: call ${id}, task scratch/${task}, done.\nquoted from elsewhere`;
  const linksFor = (content: string, details?: unknown) =>
    extractCallLinks([
      ...issue("tc1", A, "delegate_a_1", "a1", null),
      ...issue("tc2", B, "delegate_b_1", "a2", "a1r"),
      ...issue("tc3", C, "delegate_c_1", "a3", "a2r"),
      {
        type: "custom_message",
        customType: "mu-keep-driving",
        id: "k1",
        parentId: "a3r",
        content,
        ...(details ? { details } : {}),
      },
    ]).calls;
  const returned = (calls: ReturnType<typeof linksFor>) =>
    calls.filter((c) => c.returnEntryId === "k1").map((c) => c.callId);

  it("a report quoting another call's exact header after a blank line delivers only its own call", async () => {
    const s = await settle([row(A, "delegate_a_1"), row(B, "delegate_b_1")], [A], {
      [A]: quote(B, "delegate_b_1"),
    });
    expect(s.shown).toEqual([A]);
    expect(s.content).toContain(`\n\nDelegate answer: call ${B}, task scratch/delegate_b_1, done.`);
    expect(returned(linksFor(s.content))).toEqual([A]);
  });

  it("a wave settle delivers each shown call, never a pending sibling quoted in a report", async () => {
    const rows = [
      row(A, "delegate_a_1", "done", "w1"),
      row(B, "delegate_b_1", "done", "w1"),
      row(C, "delegate_c_1", "running", "w1"),
    ];
    const s = await settle(rows, [A, B], {
      [A]: quote(C, "delegate_c_1"),
      [B]: "B's answer",
    });
    expect(s.shown).toEqual([A, B]);
    expect(returned(linksFor(s.content)).sort()).toEqual([A, B]);
  });

  it("a structured shown list on the entry is the only delivery record", async () => {
    const s = await settle([row(A, "delegate_a_1"), row(B, "delegate_b_1")], [A, B], {
      [A]: "a",
      [B]: "b",
    });
    expect(returned(linksFor(s.content)).sort()).toEqual([A, B]);
    expect(returned(linksFor(s.content, { shown: [A] }))).toEqual([A]);
  });
});

describe("pi fork origin", () => {
  it("is the last entry id the child shares with the parent file", () => {
    const dir = mkTmp("fork-");
    const parentFile = join(dir, `2026-01-01T00-00-00-000Z_${U1}.jsonl`);
    const childFile = join(dir, `2026-01-02T00-00-00-000Z_${U2}.jsonl`);
    const shared = [
      msg("u1", null, { role: "user", content: "a" }),
      msg("a1", "u1", { role: "assistant", content: [{ type: "text", text: "b" }] }),
    ];
    writeFileSync(
      parentFile,
      jl([
        { type: "session", id: U1 },
        ...shared,
        msg("a2", "a1", { role: "assistant", content: "later" }),
      ]),
    );
    writeFileSync(
      childFile,
      jl([
        { type: "session", id: U2, parentSession: parentFile },
        ...shared,
        msg("u9", "a1", { role: "user", content: "new angle" }),
      ]),
    );
    const entries = jl([
      { type: "session", id: U2 },
      ...shared,
      msg("u9", "a1", { role: "user", content: "x" }),
    ])
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(forkOriginEntryId(entries, parentFile)).toBe("a1");
    expect(forkOriginEntryId(entries, join(dir, "gone.jsonl"))).toBeUndefined();

    const tree = new PiJsonlReader().read(
      { sessionKey: "k", harness: "pi", host: "local", resolution: "ctl" } as never,
      childFile,
    );
    expect(tree.forkedFrom).toEqual({
      sessionRef: parentFile,
      sessionKey: `pi:${U1}`,
      nodeId: "a1",
    });
  });
});

describe("projector identity", () => {
  const mkP = (f: ReturnType<typeof fakes>, extra: Record<string, unknown> = {}) =>
    createProjector({
      mu: f.mu,
      murmur: f.murmur,
      session: f.session,
      actions: f.actions,
      now: () => 5_000,
      env: { PI_CODING_AGENT_DIR: join(tmpdir(), "no-such-pi-dir") },
      listClients: async () => [],
      ...extra,
    });

  const agent = {
    id: "mu:w/worker-1",
    name: "worker-1",
    source: "mu" as const,
    harness: "pi",
    state: "working",
    workstream: "w",
    taskKey: "w/a",
    target: { kind: "mu" as const, workstream: "w", agent: "worker-1", harness: "pi" },
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("keys a local pi session by uuid, unchanged by rename; old pane links still resolve", async () => {
    const dir = mkTmp("id-");
    const file = join(dir, `2026-01-01T00-00-00-000Z_${U1}.jsonl`);
    writeFileSync(file, jl([{ type: "session", id: U1 }]));
    const ov = muOverview({
      agents: [agent],
      panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: null, sessionFile: file } },
    });
    const keyFor = async (title: string) => {
      const f = fakes({
        ov,
        panes: [pane({ pane: "%7", agent_name: "worker-1", workstream: "w", pane_title: title })],
      });
      const p = mkP(f);
      const snap = await p.snapshot();
      return { key: snap.agents[0]?.sessionKey as string, p };
    };
    const a = await keyFor("Brainstorm");
    const b = await keyFor("Renamed");
    expect(a.key).toBe(`pi:${U1}`);
    expect(b.key).toBe(a.key);
    const legacy = legacySessionKey(["h1", "default", "%7", "Brainstorm"]);
    expect(await a.p.session(legacy)).toMatchObject({ ok: true });
  });

  it("resolves closed local and delegate sessions by uuid on demand", async () => {
    const dir = mkTmp("closed-");
    const piDir = join(dir, "pi");
    mkdirSync(join(piDir, "sessions", "--x--"), { recursive: true });
    writeFileSync(join(piDir, "sessions", "--x--", `2026-01-01T00-00-00-000Z_${U1}.jsonl`), "");
    const droot = join(dir, "delegate-sessions");
    mkdirSync(join(droot, "scratch", "delegate_x_1"), { recursive: true });
    writeFileSync(
      join(droot, "scratch", "delegate_x_1", `2026-01-01T00-00-00-000Z_${U2}.jsonl`),
      "",
    );
    expect(findDelegateSessionFile(droot, U2)?.task).toBe("delegate_x_1");

    const seen: string[] = [];
    const f = fakes();
    f.session.readSession = (src) => {
      seen.push(`${src.sessionKey}|${src.role}|${src.taskKey}`);
      return {
        sessionKey: src.sessionKey,
        harness: "pi",
        capability: "tree",
        resolution: src.resolution,
        rootIds: [],
        activeLeafId: null,
        nodes: {},
        branchPoints: [],
      };
    };
    const p = mkP(f, { env: { PI_CODING_AGENT_DIR: piDir }, delegateSessionsDir: droot });
    expect(await p.session(`pi:${U1}`)).toMatchObject({ ok: true });
    expect(await p.session(`pi:${U2}`)).toMatchObject({ ok: true });
    expect(seen).toEqual([`pi:${U1}|standalone|null`, `pi:${U2}|delegate|scratch/delegate_x_1`]);
    expect(await p.session("pi:01a216a7-30ad-71c7-a551-000000000000")).toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it("uses pane: keys only when there is no uuid (pane_only / remote)", async () => {
    const f = fakes({ panes: [pane({ pane: "%3", harness: "cursor" })] });
    const snap = await mkP(f).snapshot();
    expect(snap.agents[0]?.sessionKey).toBe("pane:h1:default:%3");
    expect(await mkP(f).session("pane:h1:default:%3")).toMatchObject({ ok: true });
  });

  it("names the tmux server in pane: keys (rex, label)", async () => {
    const rex = fakes({
      panes: [pane({ pane: "%3", server: { kind: "rex" }, harness: "cursor" })],
    });
    expect((await mkP(rex).snapshot()).agents[0]?.sessionKey).toBe("pane:h1:rex:%3");
    const lab = fakes({
      panes: [pane({ pane: "%3", server: { kind: "label", value: "x" }, harness: "cursor" })],
    });
    expect((await mkP(lab).snapshot()).agents[0]?.sessionKey).toBe("pane:h1:label:x:%3");
  });
});
