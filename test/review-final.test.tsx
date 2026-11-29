// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// Final-gate regressions: every review delivery path goes through the durable outbox state
// machine; unknown-delivery retries need confirmation; stale Esc layers never freeze keys.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BranchSwitcher } from "../src/client/components/BranchSwitcher";
import { CommentBox, Composer } from "../src/client/components/Composer";
import { ReviewOutbox } from "../src/client/components/ReviewOutbox";
import { OUTBOX_KEY, type OutboxItem, sendToAgent, useOutbox } from "../src/client/lib/outbox";
import { escapeLayerOpen } from "../src/client/lib/useEscapeCapture";
import { TaskDetailView } from "../src/client/views/TaskDetailView";
import type {
  ActionResult,
  ActionTarget,
  AgentSummary,
  ConversationTree,
  InlineComment,
  TaskDetail,
  TurnNode,
} from "../src/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const target: ActionTarget = { kind: "mu", workstream: "ws", agent: "w1", harness: "pi" };
const item = (id: string, o: Partial<OutboxItem> = {}): OutboxItem => ({
  id,
  sessionKey: "pi:s1",
  taskKey: "ws/t",
  anchor: { type: "turn", turnId: "a1" },
  quote: "q",
  body: `body ${id}`,
  kind: null,
  createdAt: "2026-11-27T00:00:00Z",
  state: "draft",
  ...o,
});
const stored = () => JSON.parse(mem.getItem(OUTBOX_KEY) ?? "[]") as OutboxItem[];
const agent: AgentSummary = {
  id: "mu:ws/w1",
  sessionKey: "pi:s1",
  name: "w1",
  source: "mu",
  harness: "pi",
  state: "busy",
  workstream: "ws",
  target,
  updatedAt: "2026-11-27T00:00:00Z",
};

/** The Composer's ModelSelector reads GET /api/models; no other fetch is expected here. */
const offlineFetch = async (input: unknown) => {
  if (String(input) === "/api/models") return new Response("{}", { status: 404 });
  throw new Error(`unexpected fetch ${String(input)}`);
};

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("fetch", offlineFetch);
  mem.clear();
  mem.fail = false;
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});
const $ = (s: string) => el.querySelector(s) as HTMLElement | null;
const click = (s: string) =>
  act(async () => {
    const b = $(s);
    expect(b, s).toBeTruthy();
    b?.click();
  });

let outbox: ReturnType<typeof useOutbox> | null = null;
function OutboxProbe() {
  outbox = useOutbox();
  return null;
}

describe("durable delivery on every path", () => {
  it("useOutbox.set reports a failed write, so the Review Outbox never POSTs unsaved state", async () => {
    await act(async () => root.render(createElement(OutboxProbe)));
    mem.fail = true;
    expect(outbox?.set([item("x")])).toBe(false);
    mem.fail = false;
    expect(outbox?.set([item("x")])).toBe(true);
  });

  it("Composer 'Send review' moves items through sending and cannot double-send", async () => {
    mem.setItem(OUTBOX_KEY, JSON.stringify([item("c1")]));
    let release: (r: ActionResult) => void = () => {};
    let posts = 0;
    const post = (path: string) => {
      if (path === "feedback") posts++;
      return new Promise<ActionResult>((r) => {
        release = r;
      });
    };
    const comments: InlineComment[] = [
      { ...item("c1"), state: "draft" } as unknown as InlineComment,
    ];
    await act(async () =>
      root.render(
        <Composer
          target={target}
          post={post}
          comments={comments}
          initialTrayOpen
          agentState="busy"
        />,
      ),
    );
    await click('[data-action="send-review"]');
    expect(stored().find((i) => i.id === "c1")?.state).toBe("sending");
    // A second attempt while in flight finds nothing sendable.
    await click('[data-action="send-review"]');
    expect(posts).toBe(1);
    await act(async () => release({ ok: true, code: "ok" }));
    expect(stored().find((i) => i.id === "c1")?.state).toBe("sent");
  });

  it("re-filing an unknown-delivery note needs an explicit confirmation", async () => {
    const items = [item("n1", { state: "indeterminate", error: "timeout" })];
    let posts = 0;
    const post = async (): Promise<ActionResult> => {
      posts++;
      return { ok: true, code: "ok" };
    };
    await act(async () =>
      root.render(
        <ReviewOutbox
          items={items}
          agents={[agent]}
          get={() => items}
          set={() => true}
          post={post}
        />,
      ),
    );
    const note = [...el.querySelectorAll("button")].find((b) =>
      /note/i.test(b.textContent ?? ""),
    ) as HTMLButtonElement;
    await act(async () => note.click());
    expect(posts).toBe(0);
    expect($("[data-confirm-note]")?.textContent).toContain("Confirm");
    await click("[data-confirm-note]");
    expect(posts).toBe(1);
  });

  it("a busy CommentBox disables both + Outbox and Send now", async () => {
    await act(async () =>
      root.render(
        <CommentBox label="c" onSave={() => {}} onSendNow={() => {}} busy onCancel={() => {}} />,
      ),
    );
    // With text typed (an empty box disables them anyway), busy must still disable both.
    const area = $("[data-comment-box] textarea") as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(area, "ship 1h");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(($('[data-action="add-outbox"]') as HTMLButtonElement).disabled).toBe(true);
    expect(($('[data-action="send-now"]') as HTMLButtonElement).disabled).toBe(true);
  });
});

const n = (id: string, parentId: string | null, role: "user" | "assistant"): TurnNode => ({
  id,
  parentId,
  role,
  text: `${role} ${id}`,
  headings: [],
  toolCalls: [],
  timestamp: "2026-11-26T08:00:00Z",
});
const branched: ConversationTree = {
  sessionKey: "pi:b",
  harness: "pi",
  capability: "tree",
  resolution: "ctl",
  rootIds: ["u1"],
  activeLeafId: "a2",
  nodes: {
    u1: n("u1", null, "user"),
    a1: n("a1", "u1", "assistant"),
    u2: n("u2", "a1", "user"),
    a2: n("a2", "u2", "assistant"),
    u3: n("u3", "a1", "user"),
    a3: n("a3", "u3", "assistant"),
  },
  branchPoints: [{ nodeId: "a1", leafIds: ["a2", "a3"] }],
};

describe("stale Esc layers", () => {
  it("an open branch switcher whose branches vanish stops being an Esc layer", async () => {
    await act(async () =>
      root.render(
        <BranchSwitcher tree={branched} viewLeafId="a2" onSelect={() => {}} defaultOpen />,
      ),
    );
    expect(escapeLayerOpen()).toBe(true);
    const linear = { ...branched, branchPoints: [] };
    await act(async () =>
      root.render(<BranchSwitcher tree={linear} viewLeafId="a2" onSelect={() => {}} defaultOpen />),
    );
    expect(escapeLayerOpen()).toBe(false);
  });
});

describe("Beautify late replies", () => {
  it("a delayed error for inputs that have since changed is dropped, not shown", async () => {
    let release: (r: Response) => void = () => {};
    const realFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      new Promise<Response>((r) => {
        release = r;
      })) as typeof fetch;
    const detail = (substate: string) =>
      ({
        key: "ws/t",
        workstream: "ws",
        id: "t",
        title: "T",
        status: "OPEN",
        substate,
        owner: null,
        notes: [{ seq: 1, kind: "brief", author: "me", at: "x", text: "GOAL: a" }],
        verdicts: [],
        delegates: [],
        hints: [],
      }) as unknown as TaskDetail;
    try {
      await act(async () =>
        root.render(<TaskDetailView workstream="ws" id="t" detail={detail("todo")} />),
      );
      await click("[data-beautify]");
      // Live refresh while the request is pending: substate changed.
      await act(async () =>
        root.render(<TaskDetailView workstream="ws" id="t" detail={detail("active")} />),
      );
      await act(async () => {
        release(new Response(JSON.stringify({ error: "pi failed" }), { status: 502 }));
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(el.textContent).not.toContain("pi failed");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("gate round", () => {
  it("an item already sending in another request is never posted again", async () => {
    let store: OutboxItem[] = [item("a")];
    const get = () => store;
    const set = (x: OutboxItem[]) => {
      store = x;
      return true;
    };
    let posts = 0;
    let release: (r: ActionResult) => void = () => {};
    const slow = () => {
      posts++;
      return new Promise<ActionResult>((r) => {
        release = r;
      });
    };
    const first = sendToAgent(get, set, ["a"], { target }, { post: slow });
    expect(store[0]?.state).toBe("sending");
    // e.g. Outbox "Confirm resend" while the Composer's request is still pending
    expect(
      await sendToAgent(get, set, ["a"], { target }, { post: slow, confirmed: true }),
    ).toBeNull();
    expect(posts).toBe(1);
    release({ ok: true, code: "ok" });
    await first;
    expect(store[0]?.state).toBe("sent");
  });

  it("a failed durable write reverts the in-memory state and reports an error, posting nothing", async () => {
    const before = [item("a")];
    let shown = before;
    const set = (x: OutboxItem[]) => {
      shown = x;
      return x === before; // only the revert "succeeds"
    };
    let posts = 0;
    const r = await sendToAgent(
      () => before,
      set,
      ["a"],
      { target },
      {
        post: async () => {
          posts++;
          return { ok: true, code: "ok" };
        },
      },
    );
    expect(posts).toBe(0);
    expect(r).toMatchObject({ ok: false, code: "failed" });
    expect(shown[0]?.state).toBe("draft");
  });

  it("Send review refuses (no partial 'Done') when a tray draft is not durably stored", async () => {
    mem.setItem(OUTBOX_KEY, JSON.stringify([item("kept")]));
    let posts = 0;
    const post = async (): Promise<ActionResult> => {
      posts++;
      return { ok: true, code: "ok" };
    };
    const comments = [
      { ...item("kept") },
      { ...item("memory-only") },
    ] as unknown as InlineComment[];
    await act(async () =>
      root.render(
        <Composer
          target={target}
          post={post}
          comments={comments}
          initialTrayOpen
          agentState="busy"
        />,
      ),
    );
    await click('[data-action="send-review"]');
    expect(posts).toBe(0);
    expect($('[role="status"]')?.textContent).toContain("not saved");
  });

  it("a busy CommentBox without send-now also blocks 'Add to review'", async () => {
    await act(async () =>
      root.render(<CommentBox label="c" onSave={() => {}} busy onCancel={() => {}} />),
    );
    const area = $("[data-comment-box] textarea") as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(area, "x");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const add = [...el.querySelectorAll("button")].find((b) =>
      /Add to review/.test(b.textContent ?? ""),
    ) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
  });
});

describe("gate round 2", () => {
  it("a stale view (another tab already claimed the item durably) does not POST it again", async () => {
    // Tab A saved `x` as sending; tab B's cached Outbox still shows it as a draft.
    mem.setItem(OUTBOX_KEY, JSON.stringify([item("x", { state: "sending" })]));
    let staleView: OutboxItem[] = [item("x")];
    let posts = 0;
    const r = await sendToAgent(
      () => staleView,
      (x) => {
        staleView = x;
        return true;
      },
      ["x"],
      { target },
      {
        post: async () => {
          posts++;
          return { ok: true, code: "ok" };
        },
      },
    );
    expect(posts).toBe(0);
    expect(r).toBeNull();
  });

  it("a definite failure may be retried; an unknown one only with confirmation", async () => {
    let posts = 0;
    const post = async (): Promise<ActionResult> => {
      posts++;
      return { ok: true, code: "ok" };
    };
    mem.setItem(OUTBOX_KEY, JSON.stringify([item("f", { state: "failed", error: "x" })]));
    let v: OutboxItem[] = [item("f", { state: "failed", error: "x" })];
    const set = (x: OutboxItem[]) => {
      v = x;
      mem.setItem(OUTBOX_KEY, JSON.stringify(x));
      return true;
    };
    await sendToAgent(() => v, set, ["f"], { target }, { post });
    expect(posts).toBe(1);
    mem.setItem(OUTBOX_KEY, JSON.stringify([item("u", { state: "indeterminate" })]));
    v = [item("u", { state: "indeterminate" })];
    await sendToAgent(() => v, set, ["u"], { target }, { post });
    expect(posts).toBe(1);
    await sendToAgent(() => v, set, ["u"], { target }, { post, confirmed: true });
    expect(posts).toBe(2);
  });
});
