// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// fix2_join: client re-review repros (2.3 g-chords / peek over Join Review, 4.5 L, server 10
// report length, immutable fork ref preview, tally counts only existing results).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { JoinReview } from "../src/client/components/JoinReview";
import { GoalBody } from "../src/client/views/GoalView";
import type {
  ConversationTree,
  DecisionSubmission,
  GoalData,
  GoalSet,
  TurnNode,
} from "../src/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "EventSource",
    class {
      addEventListener() {}
      removeEventListener() {}
      close() {}
    },
  );
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  vi.unstubAllGlobals();
});

const FORK = (i: number) => `pi:0000000${i}-0000-0000-0000-000000000000`;
const SRC = FORK(9);
const forks = (): GoalSet => ({
  id: "forks",
  kind: "fork",
  source: `thread:${SRC}@e1`,
  noteSeq: 2,
  receipt: "mural-convention:launch-note",
  slots: Array.from({ length: 3 }, (_, i) => ({
    ref: `thread:${FORK(i)}`,
    observed: true,
    via: "parentSession" as const,
    state: "forked",
    sessionKey: FORK(i),
  })),
});
const goalData = (sets: GoalSet[], o: Partial<GoalData> = {}): GoalData =>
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
        sessionBindings: [{ sessionKey: SRC, harness: "pi", active: true }],
        branchCount: 0,
      },
    ],
    edges: [],
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [
      {
        parentSessionKey: SRC,
        childSessionKey: FORK(0),
        originEntryId: "e1",
        receipt: { source: "pi-jsonl:fork", precision: "entry", durability: "durable" },
      },
    ],
    provenance: [],
    liveOwners: {},
    sets,
    ...o,
  }) as unknown as GoalData;

const turn = (id: string, parentId: string | null, o: Partial<TurnNode> = {}): TurnNode => ({
  id,
  parentId,
  role: "assistant",
  text: `text ${id}`,
  headings: [],
  toolCalls: [],
  timestamp: "2026-11-26T08:00:00Z",
  ...o,
});
const tree = (sessionKey: string): ConversationTree => ({
  sessionKey,
  harness: "pi",
  capability: "tree",
  resolution: "ctl",
  rootIds: ["u1"],
  activeLeafId: "a2",
  nodes: {
    u1: turn("u1", null, { role: "user", text: "q" }),
    frozen: turn("frozen", "u1", { text: "frozen answer" }),
    u2: turn("u2", "frozen", { role: "user", text: "more" }),
    a2: turn("a2", "u2", { text: "later answer" }),
  },
  branchPoints: [],
});

function stubFetch(goal: () => GoalData, landing: unknown = { units: [], guard: { ok: true } }) {
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    const json = (b: unknown, status = 200) =>
      new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (url.startsWith("/api/sessions/"))
      return json(tree(decodeURIComponent(url.slice("/api/sessions/".length).split("/")[0] ?? "")));
    if (url === "/api/goals" || url.startsWith("/api/goals?")) return json([]);
    if (url.includes("/landing")) return json({ detached: [], ...(landing as object) });
    if (url === "/api/goals/w/g") return json(goal());
    return json({}, 404);
  });
}

const mountEl = async (el: React.ReactNode) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(el);
  });
};
const key = (k: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
const keys = async (...ks: string[]) => {
  for (const k of ks) await key(k);
};
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const q = (s: string) => document.querySelector(s) as HTMLElement | null;
const progress = () => q("[data-join-progress]")?.textContent ?? "";
/** A decision needs a rationale (slice 4) before `a` records. */
const rationale = (value: string) =>
  act(async () => {
    const el = document.querySelector('[aria-label="Rationale"]') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("fix2 client 2.3: App-level keys stand down while an Esc layer (Join Review) is open", () => {
  it("<App/>: g n / g g / g a inside an open Join Review keep the Goal and its decisions", async () => {
    stubFetch(() => goalData([forks()]));
    window.location.hash = "#/goal/w/g";
    await mountEl(<App />);
    await settle();
    expect(q("[data-goal-view]")).not.toBeNull();
    await key("v");
    await key("y");
    expect(progress()).toContain("1/3 decided");
    for (const second of ["n", "g", "a", "o"]) {
      await keys("g", second);
      await settle();
      expect(window.location.hash).toMatch(/^#\/goal\/w\/g/);
      expect(q("[data-join-review]")).not.toBeNull();
    }
    expect(progress()).toContain("1/3 decided");
  });
});

describe("fix2 client 2.3: a peek opened over Join Review owns the keys and is above it in Esc", () => {
  it("j drives the peek, y does not decide behind it, Esc closes the peek first", async () => {
    stubFetch(() => goalData([forks()]));
    await mountEl(<GoalBody workstream="w" id="g" data={goalData([forks()])} />);
    await key("v");
    expect(q("[data-join-review]")).not.toBeNull();
    const cursor = () => q('[data-join-row][aria-current="true"]')?.getAttribute("data-join-row");
    const before = cursor();
    await act(async () => {
      q("[data-fork] button")?.click();
    });
    await settle();
    expect(q("[data-peek]")).not.toBeNull();
    await key("j");
    expect(q('[data-peek] [data-active="true"]')).not.toBeNull();
    expect(cursor()).toBe(before);
    await key("y");
    expect(progress()).toContain("0/3 decided");
    await key("Escape"); // ThreadView: clears its active item
    await key("Escape");
    expect(q("[data-peek]")).toBeNull();
    expect(q("[data-join-review]")).not.toBeNull();
    // the review has its keys back
    await key("y");
    expect(progress()).toContain("1/3 decided");
    await key("Escape");
    expect(q("[data-join-review]")).toBeNull();
  });
});

describe("fix2 client 4.5: help matches where L works", () => {
  // Slice 1b (amended §3): L also works inside a join review; C stays a Goal-board key.
  it("the help says C is a Goal key outside a join review, and L works inside one", async () => {
    const { SHORTCUT_SECTIONS } = await import("../src/client/components/ShortcutHelp");
    const rows = SHORTCUT_SECTIONS.find((s) => s.title === "Goal")?.rows ?? [];
    const join = rows.find(([k]) => k.startsWith("y / n / d"));
    expect(join?.[1]).toMatch(/Esc the review first for C/);
    expect(rows.find(([k]) => k === "L")?.[1]).toMatch(/inside a join review/);
    expect(rows.find(([k]) => k === "C")?.[1]).toMatch(/not inside a join review/);
  });
});

describe("fix2 server 10 (UI): the Join Review row shows the report length in every state", () => {
  it("a failed delegate's 28,254-character report is shown", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    const set: GoalSet = {
      id: "w1",
      kind: "wave",
      source: "task:w/g",
      noteSeq: 1,
      receipt: "mural-convention:launch-note",
      slots: [
        {
          ref: "delegate:c1",
          observed: true,
          via: "delegate",
          callId: "c1",
          taskKey: "scratch/t1",
          state: "failed",
          reportLength: 28254,
        },
      ],
    };
    await mountEl(<JoinReview workstream="w" goal="g" set={set} onClose={() => {}} />);
    expect(q('[data-join-row="delegate:c1"] [data-report-length]')?.textContent).toBe(
      "28254 chars",
    );
  });
});

describe("fix2 regression: an immutable fork ref previews and hashes the referenced entry", () => {
  it("thread:…@frozen shows the frozen answer, not the later leaf, and records its hash", async () => {
    stubFetch(() => goalData([]));
    const ref = `thread:${FORK(0)}@frozen`;
    const set: GoalSet = {
      ...forks(),
      slots: [{ ref, observed: true, via: "parentSession", state: "forked", sessionKey: FORK(0) }],
    };
    const posts: DecisionSubmission[] = [];
    await mountEl(
      <JoinReview
        workstream="w"
        goal="g"
        set={set}
        onClose={() => {}}
        post={async (_p, b) => {
          posts.push(b as DecisionSubmission);
          return { ok: true, code: "ok" };
        }}
      />,
    );
    await key("Enter");
    await settle();
    expect(q("[data-preview-body]")?.textContent).toBe("frozen answer");
    await rationale("frozen wins");
    await keys("y", "a");
    await settle();
    // sha256("frozen answer")
    const { createHash } = await import("node:crypto");
    const h = createHash("sha256").update("frozen answer").digest("hex");
    expect(posts[0]?.evidence).toEqual([{ ref, sha256: h }]);
  });

  it("a ref without an entry is a moving leaf: shown as such and never hashed as evidence", async () => {
    stubFetch(() => goalData([]));
    const ref = `thread:${FORK(0)}`;
    const set: GoalSet = {
      ...forks(),
      slots: [{ ref, observed: true, via: "parentSession", state: "forked", sessionKey: FORK(0) }],
    };
    const posts: DecisionSubmission[] = [];
    await mountEl(
      <JoinReview
        workstream="w"
        goal="g"
        set={set}
        onClose={() => {}}
        post={async (_p, b) => {
          posts.push(b as DecisionSubmission);
          return { ok: true, code: "ok" };
        }}
      />,
    );
    await key("Enter");
    await settle();
    expect(q("[data-preview-body]")?.textContent).toBe("later answer");
    expect(q("[data-join-preview]")?.textContent).toMatch(/moving/);
    await rationale("leaf wins");
    await keys("y", "a");
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0]?.evidence).toEqual([]);
  });
});

describe("fix2 regression: set tally counts results that exist; landed stays visible", () => {
  const wave = (): GoalSet => ({
    id: "w1",
    kind: "wave",
    source: "task:w/g",
    noteSeq: 1,
    receipt: "mural-convention:launch-note",
    slots: [
      {
        ref: "delegate:c1",
        observed: true,
        via: "delegate",
        callId: "c1",
        taskKey: "s/t1",
        state: "running",
      },
      {
        ref: "delegate:c2",
        observed: true,
        via: "delegate",
        callId: "c2",
        taskKey: "s/t2",
        state: "done",
        verdict: "CONFIRMED",
      },
      { ref: "task:w/a", observed: true, via: "task", taskKey: "w/a", state: "closed" },
      { ref: "task:w/b", observed: true, via: "task", taskKey: "w/b", state: "in_progress" },
    ],
  });
  const tally = () => q('[data-set="w1"] [data-set-tally]')?.textContent ?? "";

  it("a running delegate or an open task is not available; landed counts verified units", async () => {
    stubFetch(() => goalData([wave()]), {
      target: { repo: "/r", ref: "main", source: "explicit" },
      units: [
        { key: "w/a", title: "A", rung: "landed", solid: true, label: "landed (main)" },
        { key: "w/b", title: "B", rung: "unverified", solid: false, label: "unverified" },
      ],
      guard: { ok: true },
    });
    await mountEl(<GoalBody workstream="w" id="g" data={goalData([wave()])} />);
    await settle();
    expect(tally()).toContain("2 available");
    expect(tally()).toContain("1 landed");
    expect(tally()).not.toContain("see Landing");
  });

  it("no landing target: landed is unknown, never 0", async () => {
    stubFetch(() => goalData([wave()]), { target: null, units: [], guard: { ok: true } });
    await mountEl(<GoalBody workstream="w" id="g" data={goalData([wave()])} />);
    await settle();
    expect(tally()).toContain("landed unknown");
    expect(tally()).not.toMatch(/\b0 landed/);
  });
});
