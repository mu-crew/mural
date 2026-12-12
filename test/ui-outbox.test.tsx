import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewOutbox } from "../src/client/components/ReviewOutbox";
import {
  beginSend,
  fileAsNote,
  groupMarkdown,
  groupOutbox,
  loadOutbox,
  migrateLegacy,
  OUTBOX_KEY,
  type OutboxItem,
  redirect,
  redirectTargets,
  resolveSend,
  sendToAgent,
} from "../src/client/lib/outbox";
import type { ActionResult, AgentSummary } from "../src/shared/types";

afterEach(() => vi.unstubAllGlobals());

function stubStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  vi.stubGlobal("localStorage", {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
  return m;
}

const item = (id: string, p: Partial<OutboxItem> = {}): OutboxItem => ({
  id,
  sessionKey: "pi:s1",
  anchor: { type: "turn", turnId: "t1" },
  quote: "q",
  body: `body ${id}`,
  kind: "issue",
  createdAt: "2026-01-01T00:00:00Z",
  state: "draft",
  ...p,
});
const agent = (p: Partial<AgentSummary> = {}): AgentSummary => ({
  id: "a1",
  sessionKey: "pi:s1",
  name: "worker-1",
  source: "mu",
  harness: "pi",
  state: "idle",
  taskKey: "T1",
  target: { kind: "mu", workstream: "ws", agent: "worker-1", harness: "pi" },
  updatedAt: "",
  ...p,
});
const ok: ActionResult = { ok: true, code: "ok" };
const state = (xs: OutboxItem[], id: string) => xs.find((x) => x.id === id)?.state;

describe("state machine", () => {
  it("draft/failed -> sending, but indeterminate needs explicit confirmation", () => {
    const xs = [item("d"), item("f", { state: "failed" }), item("i", { state: "indeterminate" })];
    const ids = ["d", "f", "i"];
    const a = beginSend(xs, ids);
    expect([state(a, "d"), state(a, "f"), state(a, "i")]).toEqual([
      "sending",
      "sending",
      "indeterminate",
    ]);
    expect(state(beginSend(xs, ["i"], { confirmed: true }), "i")).toBe("sending");
  });

  it("never re-sends sent or sending items", () => {
    const xs = [item("s", { state: "sent" }), item("g", { state: "sending" })];
    expect(beginSend(xs, ["s", "g"], { confirmed: true })).toEqual(xs);
  });

  it("only ok is sent; unconfirmed/timeout are indeterminate; others failed", () => {
    const sending = [item("a", { state: "sending" })];
    const r = (code: ActionResult["code"], okFlag = false) =>
      state(resolveSend(sending, ["a"], { ok: okFlag, code }), "a");
    expect(r("ok", true)).toBe("sent");
    expect(r("unconfirmed", true)).toBe("indeterminate");
    expect(r("timeout")).toBe("indeterminate");
    expect(r("undelivered")).toBe("failed");
    expect(r("not_found")).toBe("failed");
    // ok code without ok flag is not confirmation
    expect(r("ok", false)).toBe("failed");
  });

  it("does not touch items that are not sending when a result arrives", () => {
    const xs = [item("a")];
    expect(resolveSend(xs, ["a"], ok)).toEqual(xs);
  });

  it("recovers interrupted sends as indeterminate on load", () => {
    stubStorage({ [OUTBOX_KEY]: JSON.stringify([item("a", { state: "sending" })]) });
    expect(loadOutbox()[0]?.state).toBe("indeterminate");
  });

  it("redirect retargets drafts, keeps state, records origin, skips sent", () => {
    const xs = [item("a", { state: "indeterminate" }), item("b", { state: "sent" })];
    const out = redirect(xs, ["a", "b"], { sessionKey: "pi:s2", taskKey: "T2" });
    expect(out[0]).toMatchObject({
      sessionKey: "pi:s2",
      taskKey: "T2",
      state: "indeterminate",
      redirectedFrom: "pi:s1",
    });
    expect(out[1]).toEqual(xs[1]);
  });
});

describe("migration + grouping", () => {
  it("migrates drafts from legacy stores once, drops sent, removes old keys", () => {
    const legacy = (id: string, state: string) => ({ ...item(id), state });
    const m = stubStorage({
      "mural:review:pi:s1": JSON.stringify([legacy("a", "draft"), legacy("b", "sent")]),
      "mural:comments:pi:s9": JSON.stringify([{ ...legacy("c", "draft"), sessionKey: "" }]),
      other: "x",
    });
    const out = migrateLegacy([]);
    expect(out.map((i) => i.id).sort()).toEqual(["a", "c"]);
    expect(out.find((i) => i.id === "c")?.sessionKey).toBe("pi:s9");
    expect([...m.keys()].sort()).toEqual([OUTBOX_KEY, "other"].sort());
    expect(migrateLegacy(out)).toEqual(out);
  });

  it("keeps legacy keys when the outbox write fails", () => {
    const m = stubStorage({ "mural:review:pi:s1": JSON.stringify([item("a")]) });
    vi.stubGlobal("localStorage", {
      ...globalThis.localStorage,
      length: 1,
      key: () => "mural:review:pi:s1",
      getItem: (k: string) => m.get(k) ?? null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: (k: string) => void m.delete(k),
    });
    expect(migrateLegacy([])).toEqual([]);
    expect(m.has("mural:review:pi:s1")).toBe(true);
  });

  it("groups pending by destination and flags gone agents", () => {
    const xs = [
      item("a"),
      item("b"),
      item("c", { sessionKey: "pi:dead", taskKey: "T9" }),
      item("d", { state: "sent" }),
      item("e", { sessionKey: "pi:closed" }),
    ];
    const agents = [agent(), agent({ id: "x", sessionKey: "pi:closed", state: "dead" })];
    const gs = groupOutbox(xs, agents);
    expect(gs.map((g) => [g.sessionKey, g.items.length, g.live])).toEqual([
      ["pi:s1", 2, true],
      ["pi:dead", 1, false],
      ["pi:closed", 1, false],
    ]);
    expect(redirectTargets(agents).map((a) => a.id)).toEqual(["a1"]);
  });
});

describe("delivery", () => {
  const harness = (xs: OutboxItem[]) => {
    let cur = xs;
    return {
      get: () => cur,
      set: (n: OutboxItem[]) => {
        cur = n;
      },
    };
  };

  it("marks sent only after ok, and posts the feedback target", async () => {
    const h = harness([item("a")]);
    const post = vi.fn().mockImplementation(async () => {
      expect(state(h.get(), "a")).toBe("sending");
      return ok;
    });
    await sendToAgent(h.get, h.set, ["a"], agent(), { post });
    expect(post).toHaveBeenCalledWith(
      "feedback",
      expect.objectContaining({ target: agent().target }),
    );
    expect(state(h.get(), "a")).toBe("sent");
  });

  it("a network throw leaves the item indeterminate, not sent or failed", async () => {
    const h = harness([item("a")]);
    await sendToAgent(h.get, h.set, ["a"], agent(), {
      post: async () => {
        throw new Error("socket hang up");
      },
    });
    expect(state(h.get(), "a")).toBe("indeterminate");
  });

  it("does not post indeterminate items without confirmation", async () => {
    const h = harness([item("a", { state: "indeterminate" })]);
    const post = vi.fn().mockResolvedValue(ok);
    expect(await sendToAgent(h.get, h.set, ["a"], agent(), { post })).toBeNull();
    expect(post).not.toHaveBeenCalled();
    await sendToAgent(h.get, h.set, ["a"], agent(), { post, confirmed: true });
    expect(state(h.get(), "a")).toBe("sent");
  });

  it("files a concise review task note without thread boilerplate and marks via=note", async () => {
    const h = harness([item("a", { state: "failed", body: "Use 1h TTL for mobile" })]);
    const post = vi.fn().mockResolvedValue(ok);
    await fileAsNote(h.get, h.set, ["a"], "T1", { post, workstream: "ws" });
    const [path, body] = post.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe("task-note");
    expect(body).toMatchObject({ task: "T1", workstream: "ws", review: true });
    expect(String(body.text)).toContain("Use 1h TTL for mobile");
    expect(String(body.text)).not.toContain("# Review feedback");
    expect(String(body.text)).not.toContain("Anchor: turn");
    expect(h.get()[0]).toMatchObject({ state: "sent", via: "note" });
  });

  it("formats task and note-reply comments cleanly", async () => {
    const h = harness([
      item("t1", {
        anchor: { type: "turn", turnId: "task" },
        quote: "",
        body: "Prefer 1h TTL",
        kind: "suggestion",
      }),
      item("t2", {
        anchor: { type: "turn", turnId: "note-2" },
        quote: "Prefer 1h TTL",
        body: "Agreed, let's ship 1h",
        kind: null,
      }),
    ]);
    const post = vi.fn().mockResolvedValue(ok);
    await fileAsNote(h.get, h.set, ["t1", "t2"], "ws/T1", { post });
    const [, body] = post.mock.calls[0] as [string, Record<string, unknown>];
    const text = String(body.text);
    expect(text).toContain("1. [suggestion] Prefer 1h TTL");
    expect(text).toContain("2. Re: note #2");
    expect(text).toContain("> Prefer 1h TTL");
    expect(text).toContain("Agreed, let's ship 1h");
    expect(text).not.toContain("```");
  });

  it("failed note stays failed", async () => {
    const h = harness([item("a")]);
    await fileAsNote(h.get, h.set, ["a"], "T1", {
      post: async () => ({ ok: false, code: "failed", message: "boom" }),
    });
    expect(h.get()[0]).toMatchObject({ state: "failed", error: "failed: boom" });
  });

  it("renders group markdown", () => {
    expect(groupMarkdown({ items: [item("a")], taskKey: "T1" })).toContain("(task T1)");
  });
});

describe("<ReviewOutbox>", () => {
  const noop = () => {};
  const render = (items: OutboxItem[], agents: AgentSummary[]) =>
    renderToStaticMarkup(
      <ReviewOutbox items={items} agents={agents} get={() => items} set={noop} />,
    );

  it("shows empty state", () => {
    expect(render([item("a", { state: "sent" })], [])).toContain("Nothing undelivered");
  });

  it("live group: badge, Send, redirect, note, copy", () => {
    const html = render(
      [item("a")],
      [agent(), agent({ id: "a2", sessionKey: "pi:s2", name: "w2" })],
    );
    expect(html).toContain('data-destination="live"');
    expect(html).toContain(">Send<");
    expect(html).toContain("Redirect to live agent");
    expect(html).toContain(">w2<");
    expect(html).toContain("File as task note");
    expect(html).toContain("Copy Markdown");
  });

  it("gone group: no Send, flagged Gone, redirect still offered", () => {
    const html = render(
      [item("a", { state: "failed", error: "not_found" })],
      [agent({ sessionKey: "pi:other" })],
    );
    expect(html).toContain('data-destination="gone"');
    expect(html).not.toContain(">Send<");
    expect(html).toContain("Redirect to live agent");
    expect(html).toContain("not_found");
  });

  it("indeterminate group warns and requires a retry confirmation", () => {
    const html = render([item("a", { state: "indeterminate" })], [agent()]);
    expect(html).toContain("data-ack-unknown");
    expect(html).toContain("Retry…");
    expect(html).not.toContain(">Send<");
    expect(html).not.toContain("data-confirm-retry");
  });

  it("disables note filing when no task is known", () => {
    const html = render([item("a", { sessionKey: "pi:x" })], []);
    expect(html).toMatch(/disabled=""[^>]*>File as task note|File as task note/);
    expect(html).toContain("No task known");
  });
});
