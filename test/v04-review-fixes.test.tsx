import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/client/components/Composer";
import { ModelSelector } from "../src/client/components/ModelSelector";
import { postAction } from "../src/client/lib/api";
import { asComment } from "../src/client/lib/comments";
import {
  classifyResult,
  OUTBOX_EVENT,
  OUTBOX_KEY,
  type OutboxItem,
  saveOutbox,
} from "../src/client/lib/outbox";
import { entryIdOf, leafForTurn } from "../src/client/lib/thread";
import type { ConversationTree } from "../src/shared/types";

const src = (p: string) => readFileSync(`src/client/${p}`, "utf8");
afterEach(() => vi.unstubAllGlobals());

const muPi = { kind: "mu", workstream: "w", agent: "a", harness: "pi" } as const;
const models = { models: [{ id: "anthropic/opus" }], efforts: ["low", "high"] } as never;

describe("1. beautify", () => {
  it("piRunner closes stdin; client sends JSON body and reads `error`", async () => {
    const end = vi.fn();
    let argv: string[] = [];
    let cwd: unknown;
    vi.resetModules();
    vi.doMock("node:child_process", () => ({
      execFile: (
        _c: string,
        a: string[],
        o: { cwd?: string },
        cb: (e: null, out: string) => void,
      ) => {
        argv = a;
        cwd = o.cwd;
        cb(null, "ok");
        return { stdin: { end, on: () => {} } };
      },
    }));
    const { piRunner } = await import("../src/server/beautify");
    expect(await piRunner("SECRET-TASK-TEXT", "m")).toBe("ok");
    // The task text goes to pi on stdin, never argv (no E2BIG, not visible in `ps`).
    expect(end).toHaveBeenCalledWith("SECRET-TASK-TEXT");
    expect(argv.join(" ")).not.toContain("SECRET-TASK-TEXT");
    // No implicit context: neutral cwd and every discovery switched off.
    for (const f of [
      "--no-context-files",
      "--no-skills",
      "--no-extensions",
      "--no-tools",
      "--no-mcp",
    ])
      expect(argv).toContain(f);
    expect(cwd).toBeTruthy();
    vi.doUnmock("node:child_process");
    const s = src("views/TaskDetailView.tsx");
    expect(s).toContain('headers: { "content-type": "application/json" }, body: "{}"');
    expect(s).toContain("j.error ?? j.message");
  });
});

describe("2. model selector", () => {
  const sel = (p: object = {}) =>
    renderToStaticMarkup(
      <ModelSelector
        target={muPi}
        models={models}
        telemetry={{ model: "opus", provider: "anthropic" }}
        {...p}
      />,
    );
  it("mid-stream switching is enabled for a mu pi agent (mu agent model)", () => {
    const html = sel();
    expect(html).toContain("anthropic/opus");
    expect(html).not.toMatch(/aria-label="Model"[^>]*disabled=""/);
    expect(html).not.toMatch(/aria-label="Effort"[^>]*disabled=""/);
    // Apply stays disabled until something is picked.
    expect(html).toMatch(/data-action="apply-model"[^>]*disabled=""/);
  });
  it("a locked composer freezes the selects", () => {
    expect(sel({ disabled: true })).toMatch(/aria-label="Model"[^>]*disabled=""/);
  });
  it("Composer gates the selector on locked/historical/busy", () => {
    expect(src("components/Composer.tsx")).toContain("disabled={locked || historical || busy}");
    expect(renderToStaticMarkup(<Composer target={muPi} models={models} historical />)).toContain(
      "data-model-selector",
    );
  });
});

describe("3. provenance anchors", () => {
  const tree = {
    nodes: {
      a: { id: "a", parentId: null },
      x: { id: "x", parentId: "a" },
      y: { id: "y", parentId: "a" },
    },
    activeLeafId: "x",
  } as unknown as ConversationTree;
  it("entryIdOf strips the tool-call id", () => {
    expect(entryIdOf("e1:call_9")).toBe("e1");
    expect(entryIdOf("e1")).toBe("e1");
  });
  it("leafForTurn resolves <entryId>:<toolCallId> and jumpToTurn uses the entry id", () => {
    expect(leafForTurn(tree, "y:call_1", "x")).toBe("y");
    expect(src("views/ThreadView.tsx")).toContain("const id = entryIdOf(anchor);");
  });
});

describe("4. outbox escape + chords", () => {
  it("Esc is captured by the outbox; ?/u/g stand down for modals", () => {
    expect(src("components/ReviewOutbox.tsx")).toContain("useEscapeCapture(true,");
    const app = src("App.tsx");
    expect(app).toContain("(help || !modalOpen())");
    expect(app).toContain("palette || help || modalOpen()");
    expect(app).toMatch(/isTypingTarget\(e\.target\) \|\|\s+modalOpen\(\)/);
    expect(src("lib/keys.ts")).toContain("[data-review-outbox]");
  });
});

describe("5. network failure is indeterminate", () => {
  it("a thrown fetch yields `timeout`, which the outbox treats as indeterminate", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("connection reset");
    });
    const r = await postAction("feedback", {});
    expect(r).toMatchObject({ ok: false, code: "timeout" });
    expect(classifyResult(r).state).toBe("indeterminate");
  });
});

describe("6. comments share the outbox store", () => {
  it("saveOutbox emits the change event; asComment maps state", () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    });
    const seen: string[] = [];
    vi.stubGlobal("dispatchEvent", (e: Event) => void seen.push(e.type));
    const item: OutboxItem = {
      id: "c1",
      sessionKey: "s",
      anchor: { type: "turn", turnId: "t" },
      quote: "",
      body: "b",
      kind: "nit",
      createdAt: "now",
      state: "failed",
    };
    expect(saveOutbox([item])).toBe(true);
    expect(seen).toEqual([OUTBOX_EVENT]);
    expect(JSON.parse(m.get(OUTBOX_KEY) ?? "[]")).toHaveLength(1);
    expect(asComment(item).state).toBe("draft");
    expect(asComment({ ...item, state: "sent" }).state).toBe("sent");
  });
  it("useComments reads/writes the outbox key, not a private one", () => {
    const s = src("lib/comments.ts");
    expect(s).toContain("OUTBOX_KEY");
    expect(s).not.toContain("mural:review:");
    expect(src("lib/outbox.ts")).toContain("OUTBOX_EVENT, onChange");
  });
});
