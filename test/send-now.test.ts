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
  getItem(k: string) {
    return this.#m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.fail) throw new Error("QuotaExceeded");
    this.#m.set(k, v);
  }
  removeItem(k: string) {
    this.#m.delete(k);
  }
  clear() {
    this.#m.clear();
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
