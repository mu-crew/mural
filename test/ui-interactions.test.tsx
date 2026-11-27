// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// Real-DOM click-throughs for flows that SSR tests cannot reach: the thread side-panel
// back history, and the Goal peek (steering, artifact takeover, ← back to the thread).
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearViewState, loadViewState, saveViewState } from "../src/client/lib/view-state";
import { GoalBody } from "../src/client/views/GoalView";
import { NextView } from "../src/client/views/NextView";
import { TaskDetailView } from "../src/client/views/TaskDetailView";
import { ThreadView } from "../src/client/views/ThreadView";
import type {
  AgentSummary,
  ConversationTree,
  FileInfo,
  GoalData,
  TaskDetail,
  TurnNode,
} from "../src/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Node >= 22 defines its own global `localStorage` getter (undefined without
// --localstorage-file) that shadows happy-dom's; give the tests a real in-memory Storage.
class MemStorage {
  #m = new Map<string, string>();
  get length() {
    return this.#m.size;
  }
  key(i: number) {
    return [...this.#m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.#m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.#m.set(k, String(v));
  }
  removeItem(k: string) {
    this.#m.delete(k);
  }
  clear() {
    this.#m.clear();
  }
}
Object.defineProperty(globalThis, "localStorage", { value: new MemStorage(), configurable: true });

const node = (id: string, parentId: string | null, o: Partial<TurnNode> = {}): TurnNode => ({
  id,
  parentId,
  role: "assistant",
  text: `text ${id}`,
  headings: [],
  toolCalls: [],
  timestamp: "2026-11-26T08:00:00Z",
  ...o,
});

const treeFor = (sessionKey: string): ConversationTree => ({
  sessionKey,
  harness: "pi",
  capability: "tree",
  resolution: "ctl",
  rootIds: ["u1"],
  activeLeafId: "a1",
  nodes: {
    u1: node("u1", null, { role: "user", text: "write the spec" }),
    a1: node("a1", "u1", { text: "Done, see `docs/spec.md`." }),
  },
  branchPoints: [],
});

const md = (path: string, text: string): FileInfo => ({
  path,
  kind: "markdown",
  lang: "markdown",
  size: text.length,
  mime: "text/markdown",
  truncated: false,
  text,
  rawUrl: `/artifact/r1${path}`,
});

let fetched: string[] = [];
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  fetched = [];
  localStorage.clear();
  vi.stubGlobal(
    "EventSource",
    class {
      addEventListener() {}
      removeEventListener() {}
      close() {}
    },
  );
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    fetched.push(url);
    const json = (b: unknown, status = 200) =>
      new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (url.startsWith("/api/sessions/")) {
      const key = decodeURIComponent(url.slice("/api/sessions/".length).split("/")[0] ?? "");
      return json(treeFor(key));
    }
    if (url.startsWith("/api/files?")) {
      const q = new URLSearchParams(url.slice(url.indexOf("?") + 1));
      const p = q.get("path");
      if (p === "docs/spec.md") return json(md("/w/docs/spec.md", "Next: [peer](./peer.md)"));
      if (p === "./peer.md" && q.get("base") === "/w/docs")
        return json(md("/w/docs/peer.md", "# Peer doc"));
      return json({ error: "not found" }, 404);
    }
    return json({}, 404);
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const click = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const $ = (sel: string) => container.querySelector(sel);
const title = () => $("[data-preview-title]")?.textContent;

describe("thread side panel back history", () => {
  it("doc link → linked doc (resolved against the doc's dir) → ← back → ← closes", async () => {
    await act(async () => root.render(<ThreadView sessionKey="pi:s1" tree={treeFor("pi:s1")} />));
    await settle();
    await click($('[data-file-link="docs/spec.md"]'));
    expect(title()).toBe("docs/spec.md");

    await click($('[data-file-link="./peer.md"]'));
    expect(title()).toBe("./peer.md");
    expect(fetched.some((u) => u.includes("base=%2Fw%2Fdocs"))).toBe(true);
    expect($("[data-md-preview]")?.textContent).toContain("Peer doc");

    await click($('[data-action="panel-back"]'));
    expect(title()).toBe("docs/spec.md");
    await click($('[data-action="panel-back"]'));
    expect($("[data-artifact-preview]")).toBeNull();
  });
});

const goal: GoalData = {
  goalKey: "ws/g",
  workstream: "ws",
  id: "g",
  title: "Goal",
  status: "OPEN",
  nodes: [
    {
      key: "ws/g",
      id: "g",
      title: "Goal",
      kind: "task",
      status: "OPEN",
      substate: "todo",
      owner: null,
      model: null,
      unblocksCount: 0,
      sessionBindings: [],
      branchCount: 0,
    },
    {
      key: "ws/t",
      id: "t",
      title: "Build it",
      kind: "task",
      status: "IN_PROGRESS",
      substate: "active",
      owner: "w1",
      model: null,
      unblocksCount: 1,
      sessionBindings: [],
      branchCount: 0,
    },
  ],
  edges: [{ from: "ws/t", to: "ws/g", kind: "blocks" }],
  blocksDownstream: { "ws/t": 1, "ws/g": 0 },
  waves: [],
  returns: [],
  forks: [],
  provenance: [],
  liveOwners: {
    "ws/t": {
      agent: "w1",
      sessionKey: "pi:w1",
      receipt: { source: "mu:agents", precision: "entity", durability: "live_only" },
    },
  },
};

const worker: AgentSummary = {
  id: "mu:ws/w1",
  sessionKey: "pi:w1",
  name: "w1",
  source: "both",
  harness: "pi",
  state: "busy",
  workstream: "ws",
  taskKey: "ws/t",
  role: { role: "worker", source: "mu:agents", inferred: false },
  updatedAt: "2026-11-26T08:00:00Z",
};

describe("Goal peek", () => {
  it("is steerable, lets artifacts take over the panel, and ← returns to the thread", async () => {
    await act(async () =>
      root.render(
        <GoalBody
          workstream="ws"
          id="g"
          data={goal}
          agents={[worker]}
          steerFor={() => ({
            target: { kind: "mu", workstream: "ws", agent: "w1", harness: "pi" },
            blocked: false,
          })}
        />,
      ),
    );
    await settle();
    await click($('[data-active-agent="w1"]'));
    expect($("[data-peek] [data-composer]")).toBeTruthy();
    expect($('[data-peek] [data-banner="no-target"]')).toBeNull();
    expect($('[data-peek] [data-role="worker"]')).toBeTruthy();

    await click($('[data-peek] [data-file-link="docs/spec.md"]'));
    expect($("[data-peek-preview]")).toBeTruthy();
    expect($("[data-peek-preview] [data-preview-title]")?.textContent).toBe("docs/spec.md");
    expect($("[data-peek] [data-composer]")).toBeNull();

    await click($('[data-peek-preview] [data-action="panel-back"]'));
    expect($("[data-peek-preview]")).toBeNull();
    expect($("[data-peek] [data-composer]")).toBeTruthy();
  });
});

const key = (k: string, target: EventTarget = document.body) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  });

describe("keyboard ownership", () => {
  const renderGoal = () =>
    act(async () =>
      root.render(
        <GoalBody
          workstream="ws"
          id="g"
          data={goal}
          agents={[worker]}
          steerFor={() => ({
            target: { kind: "mu", workstream: "ws", agent: "w1", harness: "pi" },
            blocked: false,
          })}
        />,
      ),
    );
  const brushed = () =>
    $('[data-outline-row][aria-current="true"]')?.getAttribute("data-outline-row");

  it("with a peek open, k moves the peek thread, not the Goal board behind it", async () => {
    await renderGoal();
    await settle();
    const before = brushed();
    await click($('[data-active-agent="w1"]'));
    const afterOpen = brushed();
    expect(afterOpen).toBe("ws/t"); // last row: k would move the board up if it still listened
    await key("k");
    await settle();
    expect(brushed()).toBe(afterOpen);
    expect($("[data-peek] [data-item-id][data-active]")).toBeTruthy();
    // Esc (nothing open inside the thread) clears its highlight first, then closes the peek.
    await key("Escape");
    await key("Escape");
    await settle();
    expect($("[data-peek]")).toBeNull();
    // With the peek closed, the board owns the keys again (ws/t is the last row: k moves up).
    await key("k");
    expect(brushed()).not.toBe(afterOpen);
    void before;
  });

  it("Task page: Esc clears the note highlight and never reaches App (page stays open)", async () => {
    const detail: TaskDetail = {
      key: "ws/t",
      workstream: "ws",
      id: "t",
      title: "T",
      status: "OPEN",
      substate: "todo",
      owner: null,
      notes: [
        { seq: 1, kind: "brief", author: "me", at: "2026-01-01", text: "GOAL: x" },
        { seq: 2, kind: "note", author: "me", at: "2026-01-02", text: "more" },
      ],
      verdicts: [],
      delegates: [],
      hints: [],
    } as unknown as TaskDetail;
    let appEsc = 0;
    const app = (e: KeyboardEvent) => e.key === "Escape" && appEsc++;
    window.addEventListener("keydown", app);
    await act(async () =>
      root.render(<TaskDetailView workstream="ws" id="t" detail={detail} onComment={() => {}} />),
    );
    await key("j");
    expect($('[data-note-idx="0"][data-active="true"]')).toBeTruthy();
    await key("Escape");
    expect($("[data-note-idx][data-active]")).toBeNull();
    expect(appEsc).toBe(0);
    window.removeEventListener("keydown", app);
  });

  it("Enter on a focused button is not swallowed by the thread's active-item handler", async () => {
    await act(async () => root.render(<ThreadView sessionKey="pi:s1" tree={treeFor("pi:s1")} />));
    await settle();
    await key("j"); // an active item exists now
    const btn = $('[data-file-link="docs/spec.md"]') as HTMLButtonElement;
    btn.focus();
    const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    await act(async () => {
      btn.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(false);
  });
});

const longTree = (sessionKey: string, turns: number): ConversationTree => {
  const nodes: Record<string, TurnNode> = {};
  let parent: string | null = null;
  for (let i = 0; i < turns; i++) {
    const id = `t${i}`;
    nodes[id] = node(id, parent, { role: i % 2 ? "assistant" : "user", text: `turn ${i}` });
    parent = id;
  }
  return {
    sessionKey,
    harness: "pi",
    capability: "tree",
    resolution: "ctl",
    rootIds: ["t0"],
    activeLeafId: parent ?? "t0",
    nodes,
    branchPoints: [],
  };
};

describe("Back restores where you were", () => {
  beforeEach(() => clearViewState());

  it("thread: the highlighted turn is restored by id, and a saved scroll beats land-at-latest", async () => {
    await act(async () => root.render(<ThreadView sessionKey="pi:r1" tree={treeFor("pi:r1")} />));
    await settle();
    await key("j");
    const id = $("[data-item-id][data-active]")?.getAttribute("data-item-id");
    expect(id).toBeTruthy();
    await act(async () => root.render(<div />));
    saveViewState("thread:pi:r1", { scrollTop: 123 });
    await act(async () => root.render(<ThreadView sessionKey="pi:r1" tree={treeFor("pi:r1")} />));
    await settle();
    expect($("[data-item-id][data-active]")?.getAttribute("data-item-id")).toBe(id);
    // land-at-latest (scrollTop = scrollHeight) must not override the restored position.
    expect(($("[data-thread-scroller]") as HTMLElement).scrollTop).toBe(123);
  });

  it("thread: the highlight follows its turn even after live turns slide the window", async () => {
    await act(async () =>
      root.render(<ThreadView sessionKey="pi:r2" tree={longTree("pi:r2", 30)} />),
    );
    await settle();
    await key("k"); // highlight the latest item
    const id = $("[data-item-id][data-active]")?.getAttribute("data-item-id");
    await act(async () => root.render(<div />));
    // A new turn arrived while away: the 12-item window shifted by one.
    await act(async () =>
      root.render(<ThreadView sessionKey="pi:r2" tree={longTree("pi:r2", 31)} />),
    );
    await settle();
    expect($("[data-item-id][data-active]")?.getAttribute("data-item-id")).toBe(id);
  });

  it("Goal board: the brushed row survives a remount", async () => {
    const board = () => <GoalBody workstream="ws" id="g" data={goal} agents={[]} />;
    await act(async () => root.render(board()));
    await settle();
    await key("k");
    await key("j");
    const row = $('[data-outline-row][aria-current="true"]')?.getAttribute("data-outline-row");
    await act(async () => root.render(<div />));
    await act(async () => root.render(board()));
    await settle();
    expect($('[data-outline-row][aria-current="true"]')?.getAttribute("data-outline-row")).toBe(
      row,
    );
  });

  it("Next: scroll is saved even when the list was empty on first mount", async () => {
    const page = (items: Parameters<typeof NextView>[0]["items"]) => (
      <main style={{ overflow: "auto", height: "100px" }}>
        <NextView items={items} onOpen={() => {}} keysEnabled={false} />
      </main>
    );
    await act(async () => root.render(page([])));
    await act(async () =>
      root.render(
        page([
          {
            id: "n1",
            source: "mu",
            kind: "human_needed",
            urgency: 80,
            title: "Decide",
            summary: "s",
            actions: [],
            updatedAt: "2026-01-01T00:00:00Z",
          },
        ]),
      ),
    );
    const main = container.querySelector("main") as HTMLElement;
    main.scrollTop = 40;
    await act(async () => {
      main.dispatchEvent(new Event("scroll"));
    });
    expect(loadViewState("next").scrollTop).toBe(40);
  });
});

const runTree = (sessionKey: string): ConversationTree => ({
  sessionKey,
  harness: "pi",
  capability: "tree",
  resolution: "ctl",
  rootIds: ["u1"],
  activeLeafId: "a3",
  nodes: {
    u1: node("u1", null, { role: "user", text: "do it" }),
    a1: node("a1", "u1", { text: "", toolCalls: [{ name: "bash" }, { name: "read" }] }),
    a2: node("a2", "a1", { text: "", toolCalls: [{ name: "edit" }, { name: "bash" }] }),
    a3: node("a3", "a2", { text: "Done, see `docs/spec.md`." }),
  },
  branchPoints: [],
});

describe("review round 2", () => {
  beforeEach(() => clearViewState());

  it("with a comment box open, thread keys stand down and Esc closes only the box", async () => {
    await act(async () => root.render(<ThreadView sessionKey="pi:c1" tree={treeFor("pi:c1")} />));
    await settle();
    await key("k");
    const active = $("[data-item-id][data-active]")?.getAttribute("data-item-id");
    await key("r"); // comment on the active turn
    expect($("[data-comment-box]")).toBeTruthy();
    // focus is on a kind chip, not the textarea
    ($("[data-comment-box] button") as HTMLElement).focus();
    await key("k"); // active is the last item: k would move it if the thread still listened
    expect($("[data-item-id][data-active]")?.getAttribute("data-item-id")).toBe(active);
    await key("Escape");
    expect($("[data-comment-box]")).toBeNull();
    expect($("[data-item-id][data-active]")?.getAttribute("data-item-id")).toBe(active);
  });

  it("Enter on a focused button is not swallowed even when the active item is a work run", async () => {
    await act(async () => root.render(<ThreadView sessionKey="pi:w9" tree={runTree("pi:w9")} />));
    await settle();
    expect($("[data-work-run]")).toBeTruthy();
    await key("j");
    await key("j"); // u1 -> work run
    expect($("[data-item-id][data-active]")?.getAttribute("data-item-id")).toMatch(/^wr:/);
    const btn = $('[data-file-link="docs/spec.md"]') as HTMLButtonElement;
    btn.focus();
    const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    await act(async () => {
      btn.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(false);
  });

  it("StrictMode: Goal keeps its restored selection", async () => {
    const board = () => (
      <StrictMode>
        <GoalBody workstream="ws" id="g" data={goal} agents={[]} />
      </StrictMode>
    );
    await act(async () => root.render(board()));
    await settle();
    await key("k");
    await key("j");
    const row = $('[data-outline-row][aria-current="true"]')?.getAttribute("data-outline-row");
    await act(async () => root.render(<div />));
    await act(async () => root.render(board()));
    await settle();
    expect($('[data-outline-row][aria-current="true"]')?.getAttribute("data-outline-row")).toBe(
      row,
    );
  });

  it("StrictMode: a thread keeps its saved scroll over land-at-latest", async () => {
    saveViewState("thread:pi:sm", { scrollTop: 77 });
    await act(async () =>
      root.render(
        <StrictMode>
          <ThreadView sessionKey="pi:sm" tree={treeFor("pi:sm")} />
        </StrictMode>,
      ),
    );
    await settle();
    expect(($("[data-thread-scroller]") as HTMLElement).scrollTop).toBe(77);
  });
});
