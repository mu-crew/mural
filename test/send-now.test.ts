// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
import { beforeEach, describe, expect, it } from "vitest";
import {
  loadOutbox,
  OUTBOX_KEY,
  type OutboxItem,
  sendNow,
  sendNowNotice,
} from "../src/client/lib/outbox";
import type { ActionResult } from "../src/shared/types";

// Node >= 22's own `localStorage` getter shadows happy-dom's; use an in-memory Storage.
class MemStorage {
  #m = new Map<string, string>();
  fail = false;
  /** Fail only the Nth write from now (1-based); 0 = off. */
  failNth = 0;
  #writes = 0;
  getItem(k: string) {
    return this.#m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.#writes++;
    if (this.fail || (this.failNth && this.#writes === this.failNth))
      throw new Error("QuotaExceeded");
    this.#m.set(k, v);
  }
  removeItem(k: string) {
    this.#m.delete(k);
  }
  clear() {
    this.#m.clear();
    this.#writes = 0;
    this.failNth = 0;
  }
}
const mem = new MemStorage();
Object.defineProperty(globalThis, "localStorage", { value: mem, configurable: true });

const item = (): OutboxItem => ({
  id: "c1",
  sessionKey: "pi:s1",
  taskKey: "ws/t",
  anchor: { type: "turn", turnId: "task" },
  quote: "",
  body: "ship 1h",
  kind: null,
  createdAt: "2026-11-27T00:00:00Z",
  state: "draft",
});
const stored = () => JSON.parse(mem.getItem(OUTBOX_KEY) ?? "[]") as OutboxItem[];

beforeEach(() => {
  mem.clear();
  mem.fail = false;
});

describe("sendNow (⌘↵)", () => {
  it("persists the item as sending before the request, then marks it sent", async () => {
    let duringPost: OutboxItem[] = [];
    const post = async (): Promise<ActionResult> => {
      duringPost = stored();
      return { ok: true, code: "ok" };
    };
    const o = await sendNow(item(), { kind: "note", taskKey: "ws/t" }, { post });
    expect(duringPost.map((i) => [i.id, i.state])).toEqual([["c1", "sending"]]);
    expect(o).toMatchObject({ persisted: true, item: { state: "sent", via: "note" } });
    expect(sendNowNotice(o, "Note posted")).toEqual({ ok: true, text: "Note posted" });
  });

  it("a reload mid-flight recovers the item as indeterminate (never silently resent)", async () => {
    let afterReload: OutboxItem[] = [];
    const post = async (): Promise<ActionResult> => {
      afterReload = loadOutbox(); // what a fresh page load would see
      return { ok: true, code: "ok" };
    };
    await sendNow(item(), { kind: "agent", target: { kind: "murmur", jumpTarget: "j" } }, { post });
    expect(afterReload[0]).toMatchObject({ id: "c1", state: "indeterminate" });
  });

  it("keeps timeouts as indeterminate and failures as failed, with their error", async () => {
    const timeout = await sendNow(
      item(),
      { kind: "agent", target: { kind: "murmur", jumpTarget: "j" } },
      { post: async () => ({ ok: false, code: "timeout", message: "slow" }) },
    );
    expect(timeout).toMatchObject({ item: { state: "indeterminate", error: "timeout: slow" } });
    expect(sendNowNotice(timeout, "x").ok).toBe(false);

    mem.clear();
    const failed = await sendNow(
      item(),
      { kind: "note", taskKey: "ws/t" },
      { post: async () => ({ ok: false, code: "failed", message: "boom" }) },
    );
    expect(failed).toMatchObject({ item: { state: "failed", error: "failed: boom" } });
    expect(stored()).toHaveLength(1);
  });

  it("reports persisted:false (keep the editor open) when the outbox cannot be written", async () => {
    mem.fail = true;
    let posted = false;
    const o = await sendNow(
      item(),
      { kind: "note", taskKey: "ws/t" },
      {
        post: async () => {
          posted = true;
          return { ok: true, code: "ok" };
        },
      },
    );
    expect(o).toEqual({ persisted: false });
    expect(posted).toBe(false);
  });
});

describe("no duplicate delivery", () => {
  it("does not POST when persisting the `sending` transition fails", async () => {
    mem.failNth = 2; // 1st write = draft (ok), 2nd write = sending (fails)
    let posted = 0;
    const o = await sendNow(
      item(),
      { kind: "note", taskKey: "ws/t" },
      {
        post: async () => {
          posted++;
          return { ok: true, code: "ok" };
        },
      },
    );
    expect(posted).toBe(0);
    expect(o).toMatchObject({ persisted: true, result: null });
    expect(sendNowNotice(o, "x").ok).toBe(false);
  });

  it("the thread tray never offers in-flight or unknown items as sendable drafts", async () => {
    const { useComments } = await import("../src/client/lib/comments");
    const items: OutboxItem[] = [
      { ...item(), id: "d", state: "draft" },
      { ...item(), id: "f", state: "failed", error: "x" },
      { ...item(), id: "s", state: "sending" },
      { ...item(), id: "i", state: "indeterminate", error: "timeout" },
    ];
    mem.setItem(OUTBOX_KEY, JSON.stringify(items));
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    let seen: string[] = [];
    function Probe() {
      seen = useComments("pi:s1").comments.map((c) => `${c.id}:${c.state}`);
      return null;
    }
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    expect(seen.sort()).toEqual(["d:draft", "f:draft"]);
    await act(async () => root.unmount());
  });
});
