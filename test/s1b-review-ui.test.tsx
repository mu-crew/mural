// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// s1b_review, client side: keyboard bindings for `p` Promote and `R` relay (Join Review row and
// Thread), `L` inside Join Review (attest dialog over the review; Esc: dialog, then review),
// "no verdict" rows, and the observed "relayed by mural" mark. Client-only fixtures with the
// fetch stubbed; the requests the keys post are asserted here, their argv in
// s1b-review-server.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { SHORTCUTS } from "../src/client/components/ShortcutHelp";
import { ThreadView } from "../src/client/views/ThreadView";
import { formatRelay } from "../src/shared/relay";
import type { ConversationTree, GoalData, GoalSet, TurnNode } from "../src/shared/types";
import { click, key, keys, mount, q, settle, type, unmount } from "./fsj1a-stack.js";

const SRC = "pi:0a0a0a0a-0000-4000-8000-000000000001";
const ARM = "pi:0b0b0b0b-0000-4000-8000-000000000002";

const set = (): GoalSet => ({
  id: "s1",
  kind: "wave",
  source: `thread:${SRC}@e1`,
  noteSeq: 1,
  receipt: "mural-convention:launch-note",
  slots: [
    { ref: "task:w/a", observed: true, via: "task", taskKey: "w/a", label: "A", state: "closed" },
    {
      ref: "delegate:c1",
      observed: true,
      via: "delegate",
      callId: "c1",
      taskKey: "scratch/d-c1",
      state: "done",
      label: "judge",
    },
  ],
});
const goal = (): GoalData =>
  ({
    goalKey: "w/g",
    workstream: "w",
    id: "g",
    title: "G",
    status: "OPEN",
    nodes: [
      {
        key: "w/g",
        id: "g",
        title: "G",
        kind: "task",
        status: "OPEN",
        substate: "",
        owner: null,
        model: null,
        unblocksCount: 0,
        sessionBindings: [],
        branchCount: 0,
      },
      {
        key: "w/a",
        id: "a",
        title: "A",
        kind: "task",
        status: "CLOSED",
        substate: "done",
        owner: null,
        model: null,
        unblocksCount: 1,
        sessionBindings: [],
        branchCount: 0,
      },
    ],
    edges: [{ from: "w/a", to: "w/g", kind: "blocks" }],
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
    sets: [set()],
  }) as unknown as GoalData;
const landing = {
  target: { repo: "/r", ref: "main", source: "explicit" },
  units: [
    { key: "w/a", title: "A", rung: "unverified", solid: false, label: "landing unverified" },
  ],
  detached: [],
  guard: { ok: true },
};

let posts: { path: string; body: Record<string, unknown> }[] = [];
function stubFetch(o: { sessions?: Record<string, ConversationTree> } = {}) {
  posts = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (init?.method === "POST") {
      posts.push({ path: url, body: JSON.parse(String(init.body)) });
      return json({ ok: true, code: "ok" });
    }
    if (url.startsWith("/api/sessions/")) {
      const k = decodeURIComponent(url.slice("/api/sessions/".length).split("/")[0] ?? "");
      const t = o.sessions?.[k];
      return t ? json(t) : json({ error: "unknown session" }, 404);
    }
    if (url === "/api/goals" || url.startsWith("/api/goals?")) return json([]);
    if (url.includes("/landing")) return json(landing);
    if (url === "/api/goals/w/g") return json(goal());
    return json({}, 404);
  });
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "#/goal/w/g";
});
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

const review = () => q('[data-join-review="s1"]');
const dialog = (k: string) => q(`[data-write-modal="${k}"]`);
const row = (ref: string) => q(`[data-join-row="${ref}"]`);

describe("Join Review: L, p, R and no verdict", () => {
  it("a result without a VERDICT line shows `no verdict`", async () => {
    stubFetch();
    await mount(<App />);
    await key("v");
    expect(row("delegate:c1")?.querySelector('[data-verdict-label="none"]')?.textContent).toBe(
      "no verdict",
    );
    expect(row("task:w/a")?.querySelector('[data-verdict-label="none"]')).toBeNull();
  });

  it("L opens the attest dialog for the focused unit over the review; Esc: dialog, then review", async () => {
    stubFetch();
    await mount(<App />);
    await key("v");
    expect(review()).not.toBeNull();
    await key("L");
    expect(dialog("attest")?.getAttribute("aria-label")).toBe("Attest landed: w/a");
    expect(review()).not.toBeNull();
    // The review's keys stand down under the dialog.
    await key("Escape");
    expect(dialog("attest")).toBeNull();
    expect(review()).not.toBeNull();
    // A row with no code unit (a delegate answer) opens nothing.
    await keys("j", "L");
    expect(dialog("attest")).toBeNull();
    await key("Escape");
    expect(review()).toBeNull();
  });

  it("p promotes the focused row: origin = its ref, no spawn; Esc closes the dialog first", async () => {
    stubFetch();
    await mount(<App />);
    await keys("v", "j", "p");
    expect(dialog("promote-arm")).not.toBeNull();
    expect(dialog("promote-arm")?.textContent).toContain("delegate:c1");
    await key("Escape");
    expect(dialog("promote-arm")).toBeNull();
    expect(review()).not.toBeNull();
    await key("p");
    await type("Task id", "judge_followup");
    await click('[data-write-modal="promote-arm"] [data-submit]');
    await settle();
    const p = posts.filter((x) => x.path === "/api/actions/promote");
    expect(p).toHaveLength(1);
    expect(p[0]?.body).toMatchObject({
      workstream: "w",
      goal: "g",
      id: "judge_followup",
      origin: "delegate:c1",
    });
    expect(p[0]?.body).not.toHaveProperty("spawn");
    expect(dialog("promote-arm")?.querySelector("[role=status]")).not.toBeNull();
    await key("Escape");
    await key("Escape");
    expect(review()).toBeNull();
  });

  it("Enter pins a preview (p is Promote now)", async () => {
    stubFetch();
    await mount(<App />);
    await keys("v", "Enter");
    expect(row("task:w/a")?.getAttribute("data-pinned")).toBe("true");
  });

  it("R relays the kept rows, else the focused row", async () => {
    stubFetch();
    await mount(<App />);
    await keys("v", "j", "R");
    await settle();
    await keys("k", "y", "R");
    await settle();
    const r = posts.filter((x) => x.path === "/api/actions/relay").map((x) => x.body);
    expect(r).toEqual([
      { workstream: "w", goal: "g", set: "s1", refs: ["delegate:c1"] },
      { workstream: "w", goal: "g", set: "s1", refs: ["task:w/a"] },
    ]);
    expect(q("[data-relay-result]")?.textContent).toContain("relayed by mural");
    expect(q("[data-relay-result]")?.textContent).toContain("once observed");
  });
});

const turn = (id: string, parentId: string | null, o: Partial<TurnNode> = {}): TurnNode => ({
  id,
  parentId,
  role: "assistant",
  text: `text ${id}`,
  headings: [],
  toolCalls: [],
  timestamp: "2026-11-28T10:00:00Z",
  ...o,
});
const armTree = (): ConversationTree => ({
  sessionKey: ARM,
  harness: "pi",
  capability: "tree",
  resolution: "ctl",
  // Forked at a1: u2 -> a2 is the arm's own branch (an unknown fork point has no answer).
  forkedFrom: { sessionKey: SRC, sessionRef: "/s/src.jsonl", nodeId: "a1" },
  rootIds: ["u1"],
  activeLeafId: "a2",
  nodes: {
    u1: turn("u1", null, { role: "user", text: "q" }),
    a1: turn("a1", "u1"),
    u2: turn("u2", "a1", { role: "user", text: "try the cache" }),
    a2: turn("a2", "u2", { text: "cache works" }),
  },
  branchPoints: [],
});

describe("Thread: p and R", () => {
  it("p promotes this arm at its answer entry to the pinned Goal; R relays it to the fork parent", async () => {
    stubFetch();
    await mount(
      <ThreadView sessionKey={ARM} tree={armTree()} goal={{ workstream: "w", id: "g" }} />,
    );
    await key("p");
    expect(dialog("promote-arm")?.textContent).toContain(`thread:${ARM}@a2`);
    expect(dialog("promote-arm")?.textContent).toContain("w/g");
    await type("Task id", "cache_arm");
    await click('[data-write-modal="promote-arm"] [data-submit]');
    await settle();
    expect(posts.find((x) => x.path === "/api/actions/promote")?.body).toMatchObject({
      workstream: "w",
      goal: "g",
      id: "cache_arm",
      origin: `thread:${ARM}@a2`,
    });
    await key("Escape");
    expect(dialog("promote-arm")).toBeNull();
    await key("R");
    await settle();
    expect(posts.find((x) => x.path === "/api/actions/relay")?.body).toEqual({ sessionKey: ARM });
    expect(q("[data-thread-review]")?.textContent).toContain(SRC);
  });

  it("p without a pinned Goal says so and posts nothing; R without a fork parent refuses", async () => {
    stubFetch();
    const t = { ...armTree() };
    delete t.forkedFrom;
    await mount(<ThreadView sessionKey={ARM} tree={t} />);
    await key("p");
    expect(dialog("promote-arm")).toBeNull();
    expect(q("[data-thread-review]")?.textContent).toContain("pin a Goal");
    await key("R");
    expect(q("[data-thread-review]")?.textContent).toContain("no asking thread");
    expect(posts).toHaveLength(0);
  });

  it("shows `relayed by mural` only on an observed relay entry, never as ⇠", async () => {
    stubFetch();
    const t = armTree();
    const relay = formatRelay("r1abc", [{ ref: "delegate:c1", from: "report", text: "ok" }]);
    t.nodes.u3 = turn("u3", "a2", { role: "user", text: relay });
    t.activeLeafId = "u3";
    await mount(<ThreadView sessionKey={ARM} tree={t} />);
    const marks = document.querySelectorAll("[data-relayed-by-mural]");
    expect(marks).toHaveLength(1);
    expect(marks[0]?.closest("[data-turn]")?.getAttribute("data-turn")).toBe("u3");
    expect(marks[0]?.textContent).toContain("relayed by mural");
    expect(marks[0]?.textContent).not.toContain("⇠");
  });
});

describe("help lists the Slice 1b review keys", () => {
  it("p, R, L in review and J on Next", () => {
    const text = SHORTCUTS.map(([k, d]) => `${k} ${d}`).join("\n");
    expect(text).toMatch(/\bp\b.*Promote/);
    expect(text).toMatch(/\bR\b.*[Rr]elay/);
    expect(text).toMatch(/\bJ\b.*Join review/);
    expect(text).toMatch(/L.*inside a join review/i);
  });
});
