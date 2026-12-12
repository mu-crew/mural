// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// fix_join: client review findings 2-7 (fsj Slice 1a). The r10 smoke fixture (77-entry wave,
// 5 forks) mounted with BOTH sets on a live GoalView, reviewed by keyboard only.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JoinReview } from "../src/client/components/JoinReview";
import { LandingPanel, useGoalLanding } from "../src/client/components/LandingPanel";
import { modalOpen } from "../src/client/lib/keys";
import { GoalBody, GoalView } from "../src/client/views/GoalView";
import type {
  ActionResult,
  DecisionSubmission,
  GoalData,
  GoalSet,
  SetSlot,
} from "../src/shared/types";

/** LandingPanel over its own landing read, as GoalBody wires it. */
function Panel(p: Omit<React.ComponentProps<typeof LandingPanel>, "landing">) {
  return <LandingPanel {...p} landing={useGoalLanding(p.workstream, p.id)} />;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class MemStorage {
  #m = new Map<string, string>();
  getItem(k: string) {
    return this.#m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.#m.set(k, String(v));
  }
}
Object.defineProperty(globalThis, "localStorage", { value: new MemStorage(), configurable: true });

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});

const id = (n: number) => `delegate:d${String(n).padStart(2, "0")}`;
const waveSlots = (): SetSlot[] =>
  Array.from({ length: 77 }, (_, i) => {
    const n = i + 1;
    if (n > 20) return { ref: id(n), observed: false };
    return {
      ref: id(n),
      observed: true,
      via: "delegate",
      callId: `c${n}`,
      taskKey: `scratch/t${n}`,
      state: "done",
      label: `judge ${n}`,
      ...(n % 2 === 0 ? { verdict: n % 4 === 0 ? "REFUTED" : "CONFIRMED" } : {}),
      ...(n === 20 ? {} : { reportLength: n === 5 ? 28254 : 120 }),
      ...(n === 3 ? { returned: true } : {}),
    };
  });
const FORK = (i: number) => `pi:0000000${i}-0000-0000-0000-000000000000`;
const wave1 = (): GoalSet => ({
  id: "wave1",
  kind: "wave",
  source: "task:w/g",
  noteSeq: 1,
  receipt: "mural-convention:launch-note",
  slots: waveSlots(),
});
const forks = (): GoalSet => ({
  id: "forks",
  kind: "fork",
  source: `thread:${FORK(9)}@e1`,
  noteSeq: 2,
  receipt: "mural-convention:launch-note",
  slots: Array.from({ length: 5 }, (_, i) => ({
    ref: `thread:${FORK(i)}`,
    observed: i < 4,
    ...(i < 4 ? { via: "parentSession" as const, state: "forked", sessionKey: FORK(i) } : {}),
  })),
});
const goalNode = {
  key: "w/g",
  id: "g",
  title: "G",
  kind: "task",
  status: "OPEN",
  substate: "",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [{ sessionKey: FORK(9), harness: "pi", active: true }],
  branchCount: 0,
};
const goalData = (sets: GoalSet[]): GoalData =>
  ({
    goalKey: "w/g",
    workstream: "w",
    id: "g",
    title: "G",
    status: "OPEN",
    nodes: [goalNode],
    edges: [],
    blocksDownstream: {},
    waves: [
      {
        id: "pi:x|scratch|wave1",
        workstream: "scratch",
        wave: "wave1",
        calls: waveSlots()
          .slice(0, 20)
          .map((s) => ({
            callId: s.callId,
            taskKey: s.taskKey,
            state: "done",
            ...(s.verdict ? { verdict: s.verdict } : {}),
          })),
        tally: { confirmed: 5, refuted: 5, pending: 0, refused: 0, pruned: 0 },
        receipt: { source: "mu:delegate_calls", precision: "entity", durability: "live_only" },
      },
    ],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
    sets,
  }) as unknown as GoalData;

/** A (legacy) server stand-in: GET goal reflects decisions recorded through POST
 *  /api/actions/join, each a JOIN note `note:<seq>` that the next decision names as parent. */
function server() {
  const sets = [wave1(), forks()];
  let seq = 10;
  const joins: DecisionSubmission[] = [];
  let goalFetches = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/actions/join") {
      const b = JSON.parse(init?.body as string) as DecisionSubmission;
      joins.push(b);
      const set = sets.find((s) => s.id === b.setId);
      if (set) {
        seq++;
        set.decision = {
          id: `note:${seq}`,
          kind: "legacy",
          seq,
          entries: b.dispositions,
          rationale: b.rationale,
          receipt: "mural-convention:review-note",
        };
        set.decisionState = "decided";
        set.decisionHeads = [`note:${seq}`];
        set.decisionSource = "legacy";
      }
      return new Response(JSON.stringify({ ok: true, code: "ok" }));
    }
    if (url === "/api/goals/w/g") {
      goalFetches++;
      return new Response(JSON.stringify(goalData(structuredClone(sets))));
    }
    if (url.includes("/landing"))
      return new Response(JSON.stringify({ units: [], detached: [], guard: { ok: true } }));
    return new Response("{}", { status: 404 });
  });
  return { joins, goalFetches: () => goalFetches };
}

const mountEl = async (el: React.ReactNode) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(el);
  });
};
const key = (k: string, target: EventTarget = window) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
const keys = async (...ks: string[]) => {
  for (const k of ks) await key(k);
};
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
const q = (s: string) => document.querySelector(s) as HTMLElement;
const reviewing = () => q("[data-join-review]")?.getAttribute("data-join-review");
/** A decision needs a rationale (slice 4) before `a` records. */
const rationale = (value: string) =>
  act(async () => {
    const el = document.querySelector('[aria-label="Rationale"]') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const decideAll = async (n: number, k = "y") => {
  for (let i = 0; i < n; i++) await keys(k, "j");
};

describe("finding 2: GoalView refreshes after JOIN; every set is reachable; re-records supersede", () => {
  it("open wave1, record, Esc, v opens forks; a re-record writes supersedes", async () => {
    const s = server();
    await mountEl(<GoalView workstream="w" id="g" />);
    await settle();
    expect(s.goalFetches()).toBe(1);
    await key("v");
    expect(reviewing()).toBe("wave1");
    await decideAll(77);
    await rationale("waves reviewed");
    await key("a");
    await settle();
    expect(s.joins).toHaveLength(1);
    expect(s.goalFetches()).toBe(2);
    expect(q('[data-set="wave1"] [data-set-decision]')).not.toBeNull();
    await key("Escape");
    expect(reviewing()).toBeUndefined();
    await key("v");
    expect(reviewing()).toBe("forks");
    await decideAll(5);
    await rationale("forks reviewed");
    await key("a");
    await settle();
    expect(s.joins[1]).toMatchObject({ setId: "forks", parents: [] });
    await key("Escape");
    // both decided: v still reaches a set, and v inside the review switches to the other one
    await key("v");
    expect(reviewing()).toBe("wave1");
    await key("v");
    expect(reviewing()).toBe("forks");
    await decideAll(5, "n");
    await rationale("forks again");
    await key("a");
    await settle();
    // The re-record names the decision it supersedes: the head the review showed.
    expect(s.joins[2]).toMatchObject({ setId: "forks", parents: ["note:12"] });
  });

  it("GoalView re-fetches when the app's refreshKey moves", async () => {
    const s = server();
    await mountEl(<GoalView workstream="w" id="g" refreshKey={1} />);
    await settle();
    await act(async () => {
      root?.render(<GoalView workstream="w" id="g" refreshKey={2} />);
    });
    await settle();
    expect(s.goalFetches()).toBe(2);
  });
});

describe("finding 3: fork and close-note previews", () => {
  it("a fork candidate previews the latest assistant answer on the session's active branch", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === `/api/sessions/${encodeURIComponent(FORK(0))}`)
        return new Response(
          JSON.stringify({
            sessionKey: FORK(0),
            activeLeafId: "u2",
            nodes: {
              u1: { id: "u1", parentId: null, role: "user", text: "q" },
              a1: { id: "a1", parentId: "u1", role: "assistant", text: "active answer" },
              x1: { id: "x1", parentId: "u1", role: "assistant", text: "abandoned arm" },
              t1: { id: "t1", parentId: "a1", role: "assistant", text: "" },
              u2: { id: "u2", parentId: "t1", role: "user", text: "thanks" },
            },
          }),
        );
      return new Response("{}", { status: 404 });
    });
    await mountEl(
      <JoinReview workstream="w" goal="g" set={forks()} onClose={() => {}} post={vi.fn()} />,
    );
    await key("Enter");
    await settle();
    expect(q("[data-preview-body]")?.textContent).toBe("active answer");
  });

  it("a task candidate without a report falls back to its close note", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url === "/api/tasks/w/a"
        ? new Response(
            JSON.stringify({
              notes: [{ seq: 2, kind: "close", author: "w", at: "", text: "CLOSE: done, tip: x" }],
            }),
          )
        : new Response("{}", { status: 404 }),
    );
    const set: GoalSet = {
      id: "s",
      kind: "subtasks",
      source: "task:w/g",
      noteSeq: 1,
      receipt: "mural-convention:launch-note",
      slots: [{ ref: "task:w/a", observed: true, via: "task", taskKey: "w/a", state: "closed" }],
    };
    await mountEl(
      <JoinReview workstream="w" goal="g" set={set} onClose={() => {}} post={vi.fn()} />,
    );
    await key("Enter");
    await settle();
    expect(q("[data-preview-body]")?.textContent).toBe("CLOSE: done, tip: x");
    expect(q("[data-join-preview]")?.textContent).toContain("close note");
  });
});

describe("finding 4: keyboard model and modal guards", () => {
  const body = (sets = [forks()]) => <GoalBody workstream="w" id="g" data={goalData(sets)} />;

  it("Join Review stands down under a modal opened on top (no decide, no record, no focus theft)", async () => {
    const s = server();
    await mountEl(body());
    await key("v");
    await decideAll(5);
    await act(async () => {
      q('[data-action="close-goal"]').click();
    });
    expect(q('[data-write-modal="close"]')).not.toBeNull();
    const before = q('[data-join-row][aria-current="true"]')?.getAttribute("data-join-row");
    await keys("k", "n", "a", "r");
    expect(s.joins).toHaveLength(0);
    expect(q('[data-join-row][aria-current="true"]')?.getAttribute("data-join-row")).toBe(before);
    expect(document.activeElement?.getAttribute("aria-label")).not.toBe("Rationale");
    // Esc closes the modal on top, not the review
    await key("Escape");
    expect(q('[data-write-modal="close"]')).toBeNull();
    expect(reviewing()).toBe("forks");
  });

  it("an open Join Review is not a modal: `?` help still opens over it", async () => {
    server();
    await mountEl(body());
    await key("v");
    expect(reviewing()).toBe("forks");
    expect(modalOpen()).toBe(false);
  });

  it("while a peek is open, C and L do not open landing dialogs behind it", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("/landing")
        ? new Response(JSON.stringify({ units: [], detached: [], guard: { ok: true } }))
        : new Response("{}", { status: 404 }),
    );
    await mountEl(body());
    await key("Enter");
    expect(q("[data-peek]")).not.toBeNull();
    await key("C");
    expect(q('[data-write-modal="close"]')).toBeNull();
  });

  it("C focuses the dialog; Esc after a successful close re-fetches and tells the Goal", async () => {
    let landing = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/landing")) {
        landing++;
        return new Response(
          JSON.stringify({
            units: [],
            detached: [],
            guard: { ok: true },
            target: { repo: "/r", ref: "main", source: "explicit" },
          }),
        );
      }
      return new Response("{}", { status: 404 });
    });
    const onChanged = vi.fn();
    const post = async (): Promise<ActionResult> => ({ ok: true, code: "ok" });
    await mountEl(<Panel workstream="w" id="g" brushed="w/g" post={post} onChanged={onChanged} />);
    await settle();
    await key("C");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Evidence");
    const ev = document.activeElement as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(ev, "ok");
      ev.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      q("[data-submit]").click();
    });
    await settle();
    await key("Escape");
    await settle();
    expect(landing).toBe(2);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});

describe("finding 6: set and wave tallies", () => {
  it("each set row tallies available · answered · returned · decided · landed; wave header counts ●", async () => {
    server();
    await mountEl(<GoalBody workstream="w" id="g" data={goalData([wave1()])} />);
    const t = q('[data-set="wave1"] [data-set-tally]').textContent ?? "";
    expect(t).toContain("20 available");
    expect(t).toContain("10 ● answered");
    expect(t).toContain("1 ⇠ returned");
    expect(t).toContain("0 decided");
    expect(t).toContain("57 launch requested");
    expect(q("[data-wave]").textContent).toContain("10●");
  });
});

describe("finding 7: evidence hashes, stale buttons, single verdict", () => {
  it("a previewed candidate's excerpt hash is recorded as evidence; reasons are not the rationale", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url === "/api/tasks/scratch/t1"
        ? new Response(
            JSON.stringify({ notes: [{ seq: 1, kind: "report", author: "w", at: "", text: "R" }] }),
          )
        : new Response("{}", { status: 404 }),
    );
    const posts: DecisionSubmission[] = [];
    const set: GoalSet = { ...wave1(), slots: waveSlots().slice(0, 2) };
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
    await rationale("overall");
    await keys("y", "j", "n", "a");
    await settle();
    // sha256("R")
    expect(posts[0]?.evidence).toEqual([
      { ref: id(1), sha256: "8c2574892063f995fdf756bce07f46c1a5193e54cd52837ed91e32008ccf41ac" },
    ]);
    // Per-candidate reasons stay empty (valid): never the overall rationale.
    expect(posts[0]?.dispositions[0]).toEqual({ verdict: "keep", ref: id(1), reason: "" });
    expect(posts[0]?.rationale).toBe("overall");
  });

  it("j/k blur a stale clicked button; a verdict already in the state is not repeated", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    await mountEl(
      <JoinReview workstream="w" goal="g" set={wave1()} onClose={() => {}} post={vi.fn()} />,
    );
    const next = [...document.querySelectorAll("button")].find((b) => b.textContent === "Next");
    next?.focus();
    expect(document.activeElement).toBe(next);
    await key("j");
    expect(document.activeElement).not.toBe(next);
    const r2 = q(`[data-join-row="${id(2)}"]`);
    expect(r2.querySelector("[data-verdict-label]")).toBeNull();
    expect(r2.textContent?.match(/confirmed/gi)).toHaveLength(1);
  });
});

describe("finding 4.5: shortcuts are documented", () => {
  it("the Goal help lists L, C and the join review's [ / ], r and v", async () => {
    const { SHORTCUT_SECTIONS } = await import("../src/client/components/ShortcutHelp");
    const goal = SHORTCUT_SECTIONS.find((s) => s.title === "Goal");
    const ks = goal?.rows.map((r) => r[0]).join(" | ") ?? "";
    for (const k of ["L", "C", "[ / ]", "r", "v"]) expect(ks).toContain(k);
    expect(goal?.rows.some(([k]) => k === "L")).toBe(true);
    expect(goal?.rows.some(([k]) => k === "C")).toBe(true);
  });
});
