import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseApplyPatch } from "../src/server/adapters/session/codex-jsonl.js";
import {
  ClaudeJsonlReader,
  CodexJsonlReader,
  createSessionAdapter,
  resolveHarnessSessionFile,
} from "../src/server/adapters/session/index.js";
import type { SessionBinding } from "../src/shared/types.js";

const b = (harness: string): SessionBinding => ({
  sessionKey: "k",
  harness,
  host: "local",
  resolution: "hook_session_id",
  taskKey: null,
  role: "worker",
  active: true,
});
const T = "2026-01-01T00:00:00Z";
const jl = (...o: unknown[]) => o.map((x) => `${JSON.stringify(x)}\n`).join("");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rd-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const cu = (uuid: string, parentUuid: string | null, content: unknown, extra = {}) => ({
  type: "user",
  uuid,
  parentUuid,
  sessionId: "s1",
  timestamp: T,
  message: { role: "user", content },
  ...extra,
});
const ca = (uuid: string, parentUuid: string | null, mid: string, block: unknown) => ({
  type: "assistant",
  uuid,
  parentUuid,
  sessionId: "s1",
  timestamp: T,
  message: { id: mid, role: "assistant", content: [block] },
});

describe("ClaudeJsonlReader", () => {
  const file = () => join(dir, "c.jsonl");

  it("a valid-JSON null line degrades that line, not the transcript", () => {
    writeFileSync(
      file(),
      `${jl(cu("u1", null, "hello"))}null\n${jl(ca("a1", "u1", "m1", { type: "text", text: "hi" }))}`,
    );
    const t = new ClaudeJsonlReader().read(b("claude"), file());
    expect(t.capability).toBe("tree");
    expect(Object.keys(t.nodes)).toEqual(["u1", "a1"]);
  });

  it("folds blocks, treats tool_result siblings as non-branches, finds real branches", () => {
    writeFileSync(
      file(),
      jl(
        { type: "queue-operation" },
        cu("u1", null, "hello"),
        ca("a1", "u1", "m1", { type: "thinking", thinking: "hm" }),
        ca("a2", "a1", "m1", { type: "text", text: "# Plan\nok" }),
        ca("a3", "a2", "m1", {
          type: "tool_use",
          id: "t1",
          name: "Edit",
          input: { file_path: "/x/a.ts", old_string: "a", new_string: "b" },
        }),
        ca("a4", "a3", "m1", {
          type: "tool_use",
          id: "t2",
          name: "Bash",
          input: { command: "ls" },
        }),
        cu("r1", "a3", [{ type: "tool_result", tool_use_id: "t1", content: "done" }]),
        cu("r2", "a4", [
          {
            type: "tool_result",
            tool_use_id: "t2",
            content: [{ type: "text", text: "out" }],
            is_error: true,
          },
        ]),
        ca("a5", "r2", "m2", { type: "text", text: "fin" }),
        cu("u2", "a5", "retry A"),
        cu("u3", "a5", "retry B"),
        { type: "last-prompt", leafUuid: "u3" },
      ),
    );
    const t = new ClaudeJsonlReader().read(b("claude"), file());
    expect(t.capability).toBe("tree");
    expect(t.sessionId).toBe("s1");
    expect(Object.keys(t.nodes)).toEqual(["u1", "a1", "a5", "u2", "u3"]);
    const a = t.nodes.a1;
    expect(a?.text).toBe("# Plan\nok");
    expect(a?.headings).toEqual(["Plan"]);
    expect(a?.toolCalls.map((c) => [c.id, c.output, c.status])).toEqual([
      ["t1", "done", "ok"],
      ["t2", "out", "error"],
    ]);
    expect(a?.toolCalls[0]?.diffs?.[0]?.hunks).toContain("-a\n+b");
    expect(t.nodes.a5?.parentId).toBe("a1");
    // only the two user prompts are a branch, not the tool_result siblings
    expect(t.branchPoints).toEqual([{ nodeId: "a5", leafIds: ["u2", "u3"] }]);
    expect(t.activeLeafId).toBe("u3");
  });

  it("images, forkedFrom, compaction bridge, incremental append and truncation", () => {
    const img = {
      type: "image",
      source: { type: "base64", media_type: "image/png", data: "QUJD" },
    };
    writeFileSync(
      file(),
      jl(
        cu("u1", null, [{ type: "text", text: "see" }, img], {
          forkedFrom: { sessionId: "p", messageUuid: "pm" },
        }),
      ),
    );
    const r = new ClaudeJsonlReader();
    const t1 = r.read(b("claude"), file());
    expect(t1.nodes.u1?.images?.[0]?.src).toBe("data:image/png;base64,QUJD");
    expect(t1.forkedFrom).toEqual({ sessionRef: "p", nodeId: "pm" });
    appendFileSync(
      file(),
      jl({
        type: "system",
        subtype: "compact_boundary",
        uuid: "c1",
        parentUuid: null,
        logicalParentUuid: "u1",
        content: "sum",
      }),
    );
    appendFileSync(file(), '{"type":"user","uuid":"par'); // partial tail
    const t2 = r.read(b("claude"), file());
    expect(t2.nodes.c1).toMatchObject({ role: "summary", kind: "compaction", parentId: "u1" });
    expect(t2.rootIds).toEqual(["u1"]);
    const off = r.state(file())?.offset;
    expect(off).toBeLessThan(r.state(file())?.size ?? 0);
    truncateSync(file(), 0);
    writeFileSync(file(), jl(cu("z", null, "fresh")));
    expect(Object.keys(r.read(b("claude"), file()).nodes)).toEqual(["z"]);
  });
});

describe("CodexJsonlReader", () => {
  const file = () => join(dir, "x.jsonl");
  const ri = (ordinal: number, payload: unknown) => ({
    timestamp: T,
    ordinal,
    type: "response_item",
    payload,
  });
  const patch =
    "*** Begin Patch\n*** Update File: src/a.ts\n@@\n ctx\n-old\n+new\n*** Add File: b.txt\n+hi\n*** End Patch";

  it("builds linear turns with forked_from_id, apply_patch diffs and image data URLs", () => {
    writeFileSync(
      file(),
      jl(
        {
          timestamp: T,
          ordinal: 0,
          type: "session_meta",
          payload: { id: "cx1", forked_from_id: "cx0" },
        },
        ri(1, {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "<environment_context>x" }],
        }),
        ri(2, {
          type: "message",
          role: "user",
          content: [
            { type: "input_text", text: "do it" },
            { type: "input_image", image_url: "data:image/png;base64,QUJD" },
          ],
        }),
        ri(3, { type: "reasoning", summary: [] }),
        ri(4, {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "# Go" }],
        }),
        ri(5, { type: "custom_tool_call", name: "apply_patch", input: patch, call_id: "c1" }),
        ri(6, { type: "custom_tool_call_output", call_id: "c1", output: "ok" }),
        ri(7, {
          type: "function_call",
          name: "exec_command",
          arguments: '{"cmd":"ls"}',
          call_id: "c2",
        }),
        ri(8, { type: "function_call_output", call_id: "c2", output: "files" }),
        { timestamp: T, ordinal: 9, type: "event_msg", payload: { type: "item_completed" } },
      ),
    );
    const t = new CodexJsonlReader().read(b("codex"), file());
    expect(t.capability).toBe("linear");
    expect(t.sessionId).toBe("cx1");
    expect(t.forkedFrom).toEqual({ sessionRef: "cx0" });
    const nodes = Object.values(t.nodes);
    expect(nodes.map((n) => n.role)).toEqual(["system", "user", "assistant"]);
    expect(nodes[1]?.images?.[0]?.src).toBe("data:image/png;base64,QUJD");
    expect(nodes[2]?.parentId).toBe(nodes[1]?.id);
    const calls = nodes[2]?.toolCalls ?? [];
    expect(calls.map((c) => c.output)).toEqual(["ok", "files"]);
    expect(calls[0]?.diffs?.map((d) => d.path)).toEqual(["src/a.ts", "b.txt"]);
    expect(t.branchPoints).toEqual([]);
    expect(t.activeLeafId).toBe(nodes[2]?.id);
  });

  it("emits a final assistant answer after tool calls as its own turn", () => {
    writeFileSync(
      file(),
      jl(
        ri(1, { type: "message", role: "user", content: [{ type: "input_text", text: "go" }] }),
        ri(2, { type: "function_call", name: "exec_command", arguments: "{}", call_id: "c1" }),
        ri(3, { type: "function_call_output", call_id: "c1", output: "ok" }),
        ri(4, {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "done" }],
        }),
      ),
    );
    const t = new CodexJsonlReader().read(b("codex"), file());
    const [, tool, final] = Object.values(t.nodes);
    expect(tool?.toolCalls).toHaveLength(1);
    expect(tool?.text).toBe("");
    expect(final).toMatchObject({ role: "assistant", text: "done", toolCalls: [] });
    expect(final?.parentId).toBe(tool?.id);
    expect(t.activeLeafId).toBe(final?.id);
  });

  it("parseApplyPatch emits unified diffs", () => {
    const [u, a] = parseApplyPatch(patch);
    expect(u?.hunks).toBe("--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n ctx\n-old\n+new\n");
    expect(a?.hunks).toBe("--- /dev/null\n+++ b/b.txt\n@@ -0,0 +1,1 @@\n+hi\n");
  });
});

describe("adapter wiring + resolution", () => {
  it("createSessionAdapter reads claude and codex files", () => {
    const f = join(dir, "c.jsonl");
    writeFileSync(f, jl(cu("u1", null, "hi")));
    const t = createSessionAdapter().readSession({ ...b("claude"), sessionFile: f });
    expect(t.capability).toBe("tree");
    expect(t.nodes.u1?.text).toBe("hi");
  });

  it("resolveHarnessSessionFile finds pi, claude and codex files", () => {
    const env = {
      PI_SESSIONS_DIR: join(dir, "pi"),
      CLAUDE_CONFIG_DIR: join(dir, "cl"),
      CODEX_HOME: join(dir, "cx"),
    };
    mkdirSync(join(dir, "pi/--x--"), { recursive: true });
    mkdirSync(join(dir, "cl/projects/-x"), { recursive: true });
    mkdirSync(join(dir, "cx/sessions/2026/01/02"), { recursive: true });
    const pi = join(dir, "pi/--x--/2026_abc-123.jsonl");
    const cl = join(dir, "cl/projects/-x/sid1.jsonl");
    const cx = join(dir, "cx/sessions/2026/01/02/rollout-2026-01-02T00-00-00-sid2.jsonl");
    writeFileSync(pi, jl({ type: "session_info", name: "my pane" }));
    writeFileSync(cl, "");
    writeFileSync(cx, "");
    expect(resolveHarnessSessionFile({ harness: "pi", sessionId: "abc-123", env })).toBe(pi);
    expect(resolveHarnessSessionFile({ harness: "pi", piSession: "my pane", cwd: "/x", env })).toBe(
      pi,
    );
    expect(resolveHarnessSessionFile({ harness: "claude", sessionId: "sid1", env })).toBe(cl);
    expect(resolveHarnessSessionFile({ harness: "codex", sessionId: "sid2", env })).toBe(cx);
    expect(resolveHarnessSessionFile({ harness: "codex", sessionId: "nope", env })).toBeUndefined();
    expect(
      resolveHarnessSessionFile({ harness: "claude", sessionFile: cl, sessionId: "../x", env }),
    ).toBe(cl);
    expect(
      resolveHarnessSessionFile({ harness: "claude", sessionId: "../x", env }),
    ).toBeUndefined();
  });
});
