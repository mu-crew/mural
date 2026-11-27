import {
  appendFileSync,
  mkdtempSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSessionAdapter, PiJsonlReader } from "../src/server/adapters/session/index.js";
import type { SessionBinding } from "../src/shared/types.js";

const binding: SessionBinding = {
  sessionKey: "k",
  harness: "pi",
  host: "local",
  resolution: "ctl",
  taskKey: null,
  role: "worker",
  active: true,
};
const T = "2026-01-01T00:00:00Z";
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const header = { type: "session", version: 3, id: "sess-1", timestamp: T, cwd: "/x" };
const user = (id: string, parentId: string | null, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role: "user", content: [{ type: "text", text }] },
});
const asst = (id: string, parentId: string | null, content: unknown[]) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role: "assistant", content },
});

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sess-"));
  file = join(dir, "s.jsonl");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const write = (...o: unknown[]) => writeFileSync(file, o.map(line).join(""));
const read = () => createSessionAdapter().readSession({ ...binding, sessionFile: file });

describe("PiJsonlReader", () => {
  it("reads a linear session, skipping non-message entries", () => {
    write(
      header,
      { type: "model_change", id: "m1", parentId: null, timestamp: T },
      user("u1", "m1", "# Hello\nhi"),
      { type: "thinking_level_change", id: "t1", parentId: "u1", timestamp: T },
      asst("a1", "t1", [
        { type: "thinking", thinking: "x" },
        { type: "text", text: "yo" },
      ]),
      { type: "message", id: "s1", parentId: "a1", message: { role: "system", content: "big" } },
      { type: "usage", id: "us", parentId: "a1", timestamp: T },
    );
    const t = read();
    expect(t.capability).toBe("tree");
    expect(t.sessionId).toBe("sess-1");
    expect(Object.keys(t.nodes)).toEqual(["u1", "a1"]);
    expect(t.rootIds).toEqual(["u1"]);
    expect(t.nodes.a1?.parentId).toBe("u1");
    expect(t.nodes.u1?.headings).toEqual(["Hello"]);
    expect(t.activeLeafId).toBe("a1");
    expect(t.branchPoints).toEqual([]);
  });

  it("extracts branchPoints from /tree siblings and uses last appended as active leaf", () => {
    write(
      header,
      user("u1", null, "q"),
      asst("a1", "u1", [{ type: "text", text: "a" }]),
      user("u2", "a1", "first try"),
      asst("a2", "u2", [{ type: "text", text: "b" }]),
      user("u3", "a1", "second try"),
      { type: "label", id: "l1", parentId: "u3", targetId: "a1", label: "fork" },
      asst("a3", "u3", [{ type: "text", text: "c" }]),
    );
    const t = read();
    expect(t.branchPoints).toEqual([{ nodeId: "a1", label: "fork", leafIds: ["a2", "a3"] }]);
    expect(t.activeLeafId).toBe("a3");
  });

  it("exposes /fork parentSession as forkedFrom, not a branch", () => {
    write({ ...header, parentSession: "/p/old.jsonl" }, user("u1", null, "q"));
    const t = read();
    expect(t.forkedFrom).toEqual({ sessionRef: "/p/old.jsonl" });
    expect(t.branchPoints).toEqual([]);
  });

  it("drops truncated trailing line and skips malformed lines", () => {
    write(header, user("u1", null, "q"));
    appendFileSync(file, "{not json}\n");
    appendFileSync(file, '{"type":"message","id":"u2","pare');
    const t = read();
    expect(Object.keys(t.nodes)).toEqual(["u1"]);
    expect(t.degraded).toContain("malformed_lines");
  });

  it("valid-JSON non-object lines (null, 3, []) degrade the line, not the whole transcript", () => {
    write(header, user("u1", null, "q"));
    appendFileSync(file, "null\n3\n[]\n");
    appendFileSync(file, line(asst("a1", "u1", [{ type: "text", text: "still here" }])));
    const t = read();
    expect(t.capability).toBe("tree");
    expect(Object.keys(t.nodes)).toEqual(["u1", "a1"]);
    expect(t.degraded).toContain("malformed_lines");
  });

  it("resets on inode change and equal-size atomic rewrite", () => {
    const r = new PiJsonlReader();
    write(header, user("u1", null, "aaaa"));
    expect(Object.keys(r.read(binding, file).nodes)).toEqual(["u1"]);
    // equal-size rewrite in place (same inode, newer mtime)
    write(header, user("u2", null, "aaaa"));
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(Object.keys(r.read(binding, file).nodes)).toEqual(["u2"]);
    // atomic replace by rename: new inode, larger file
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, [header, user("u3", null, "a"), asst("a3", "u3", [])].map(line).join(""));
    renameSync(tmp, file);
    expect(Object.keys(r.read(binding, file).nodes)).toEqual(["u3", "a3"]);
  });

  it("tolerates empty-content aborted assistant turns", () => {
    write(header, user("u1", null, "q"), asst("a1", "u1", []));
    expect(read().nodes.a1?.text).toBe("");
  });

  it("caches incrementally by offset and reparses on shrink", () => {
    const r = new PiJsonlReader();
    write(header, user("u1", null, "q"));
    const t1 = r.read(binding, file);
    const off = r.state(file)?.offset ?? 0;
    expect(off).toBeGreaterThan(0);
    // unchanged -> same tree object
    expect(r.read(binding, file)).toEqual(t1);
    // partial append stays in tail, offset unchanged
    const full = line(asst("a1", "u1", [{ type: "text", text: "yo" }]));
    appendFileSync(file, full.slice(0, 20));
    expect(Object.keys(r.read(binding, file).nodes)).toEqual(["u1"]);
    expect(r.state(file)?.offset).toBe(off);
    expect(r.state(file)?.partialTail).toBe(full.slice(0, 20));
    appendFileSync(file, full.slice(20));
    expect(Object.keys(r.read(binding, file).nodes)).toEqual(["u1", "a1"]);
    // shrink -> reparse from 0
    write(header, user("z1", null, "new"));
    expect(Object.keys(r.read(binding, file).nodes)).toEqual(["z1"]);
  });

  it("extracts diffs, tool output, images and html artifacts", () => {
    const small = Buffer.from("tiny").toString("base64");
    const big = Buffer.alloc(40 * 1024, 1).toString("base64");
    write(
      header,
      user("u1", null, "go"),
      asst("a1", "u1", [
        { type: "text", text: "see\n```html\n<html><title>Demo</title></html>\n```" },
        {
          type: "toolCall",
          id: "c1",
          name: "edit",
          arguments: { path: "a.ts", edits: [{ oldText: "x", newText: "y" }] },
        },
        {
          type: "toolCall",
          id: "c2",
          name: "edit",
          arguments: { path: "b.ts", edits: [{ oldText: "p", newText: "q" }] },
        },
        { type: "toolCall", id: "c3", name: "shot", arguments: {} },
      ]),
      {
        type: "message",
        id: "r1",
        parentId: "a1",
        timestamp: T,
        message: {
          role: "toolResult",
          toolCallId: "c1",
          toolName: "edit",
          isError: false,
          durationMs: 5,
          content: [{ type: "text", text: "ok" }],
          details: { patch: "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-x\n+y\n" },
        },
      },
      {
        type: "message",
        id: "r2",
        parentId: "r1",
        timestamp: T,
        message: {
          role: "toolResult",
          toolCallId: "c2",
          toolName: "edit",
          isError: true,
          content: [{ type: "text", text: "z".repeat(70 * 1024) }],
        },
      },
      {
        type: "message",
        id: "r3",
        parentId: "r2",
        timestamp: T,
        message: {
          role: "toolResult",
          toolCallId: "c3",
          toolName: "shot",
          content: [
            { type: "image", data: small, mimeType: "image/png" },
            { type: "image", data: big, mimeType: "image/png" },
          ],
        },
      },
    );
    const t = read();
    const n = t.nodes.a1;
    expect(Object.keys(t.nodes)).toEqual(["u1", "a1"]);
    expect(t.activeLeafId).toBe("a1");
    expect(n?.htmlArtifacts?.[0]?.title).toBe("Demo");
    const [c1, c2] = n?.toolCalls ?? [];
    expect(c1?.diffs?.[0]).toMatchObject({ path: "a.ts", language: "ts", format: "unified" });
    expect(c1?.diffs?.[0]?.hunks).toContain("+y");
    expect(c1?.durationMs).toBe(5);
    expect(c2?.isError).toBe(true);
    expect(c2?.truncated).toBe(true);
    expect(c2?.output?.length).toBe(64 * 1024);
    expect(c2?.diffs?.[0]?.hunks).toContain("-p\n+q"); // fallback from edits[]
    expect(n?.images?.[0]?.src).toMatch(/^data:image\/png;base64,/);
    expect(n?.images?.[1]).toMatchObject({ blobId: "a1:1", bytes: 40 * 1024 });
    expect(n?.images?.[1]?.src).toBeUndefined();
  });

  it("maps compaction and branch_summary to summary nodes", () => {
    write(header, user("u1", null, "q"), {
      type: "compaction",
      id: "c1",
      parentId: "u1",
      timestamp: T,
      summary: "S",
    });
    const n = read().nodes.c1;
    expect(n).toMatchObject({ role: "summary", kind: "compaction", text: "S" });
  });
});

describe("delegate custom messages", () => {
  it("are addressable nodes; other custom messages are still skipped", () => {
    write(
      header,
      user("u1", null, "q"),
      {
        type: "custom_message",
        id: "k1",
        parentId: "u1",
        customType: "mu-keep-driving",
        content: "Delegate answer: call x",
      },
      { type: "custom_message", id: "o1", parentId: "k1", customType: "other", content: "no" },
      asst("a1", "o1", [{ type: "text", text: "a" }]),
    );
    const t = read();
    expect(Object.keys(t.nodes)).toEqual(["u1", "k1", "a1"]);
    expect(t.nodes.k1).toMatchObject({ role: "system", kind: "mu-keep-driving", parentId: "u1" });
    expect(t.nodes.a1?.parentId).toBe("k1");
  });
});

describe("GlanceFallbackReader via adapter", () => {
  it("returns pane_only preserving SGR color codes (stripping non-SGR) for non-pi harnesses", () => {
    const t = createSessionAdapter().readSession({
      ...binding,
      harness: "claude",
      glance: "\u001b[31mred\u001b[0m \u001b[2Jtext",
    });
    expect(t).toMatchObject({
      capability: "pane_only",
      fallbackGlance: "\u001b[31mred\u001b[0m text",
      rootIds: [],
      activeLeafId: null,
    });
  });

  it("falls back for remote, and flags a missing session file", () => {
    const a = createSessionAdapter();
    expect(
      a.readSession({ ...binding, resolution: "remote", sessionFile: file, glance: "g" })
        .capability,
    ).toBe("pane_only");
    const t = a.readSession({ ...binding, sessionFile: join(dir, "nope.jsonl"), glance: "g" });
    expect(t.capability).toBe("pane_only");
    expect(t.degraded).toEqual(["session_file_missing"]);
  });
});
