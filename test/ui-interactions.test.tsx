// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// Real-DOM click-throughs for flows that SSR tests cannot reach: the thread side-panel
// back history, and the Goal peek (steering, artifact takeover, ← back to the thread).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalBody } from "../src/client/views/GoalView";
import { ThreadView } from "../src/client/views/ThreadView";
import type {
  AgentSummary,
  ConversationTree,
  FileInfo,
  GoalData,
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
