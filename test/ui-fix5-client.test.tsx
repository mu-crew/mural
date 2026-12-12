// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// fix5_client: round-3 client repros (2.1 landing refresh key, 2.3 wave slots have no single
// verdict, 2.4b Esc in an input outside Join Review, 2.4c `v` only on Goal).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { slotState } from "../src/client/components/JoinReview";
import { SHORTCUT_SECTIONS } from "../src/client/components/ShortcutHelp";
import { GoalView } from "../src/client/views/GoalView";
import { formatLaunch } from "../src/shared/conventions";
import type { GoalData, GoalSet, SetSlot } from "../src/shared/types";
import { key, mount, q, rerender, settle, stack, stubEventSource, unmount } from "./fsj1a-stack.js";

const closers: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  stubEventSource();
  window.location.hash = "#/goal/w/g";
});
afterEach(async () => {
  await unmount();
  for (const c of closers.splice(0)) c();
  vi.unstubAllGlobals();
});

const waveSlot = (state: string, ref = `wave:${state}`): SetSlot => ({
  ref,
  observed: true,
  via: "delegate",
  label: "w1 · 2 calls",
  state,
});

describe("2.3: a wave: slot shows its aggregate state, never one verdict", () => {
  it("done -> available (not ● answered); incomplete -> incomplete (not pending); running", () => {
    expect(slotState(waveSlot("done"))).toBe("available");
    expect(slotState(waveSlot("incomplete"))).toBe("incomplete");
    expect(slotState(waveSlot("running"))).toBe("running");
    // a single delegate call keeps its roster bucket
    expect(
      slotState({
        ref: "delegate:c1",
        observed: true,
        via: "delegate",
        callId: "c1",
        state: "done",
      }),
    ).toBe("● answered");
  });

  it("the Goal set tally counts a done wave available, an incomplete one not pending", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({}), { status: 404 }));
    const set: GoalSet = {
      id: "s1",
      kind: "wave",
      source: "task:w/g",
      noteSeq: 1,
      receipt: "mural-convention:launch-note",
      slots: [waveSlot("done", "wave:a"), waveSlot("incomplete", "wave:b")],
    };
    await mount(<GoalView workstream="w" id="g" data={goal({ sets: [set] })} />);
    const tally = q('[data-set="s1"] [data-set-tally]')?.textContent ?? "";
    expect(tally).toContain("1 available");
    expect(tally).toContain("0 ● answered");
    expect(q('[data-set="s1"] [data-set-pending]')).toBeNull();
    expect(q('[data-set="s1"] [data-set-incomplete]')?.textContent).toContain("1 incomplete");
  });
});

function goal(o: Partial<GoalData> = {}): GoalData {
  return {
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
    ],
    edges: [],
    blocksDownstream: {},
    waves: [],
    returns: [],
    forks: [],
    provenance: [],
    liveOwners: {},
    ...o,
  } as unknown as GoalData;
}

describe("2.1: the Goal's one landing read follows the Goal's refresh and data revision", () => {
  const landingReads = () => {
    let n = 0;
    vi.stubGlobal("fetch", async (u: string) => {
      if (String(u).includes("/landing")) n++;
      return new Response(JSON.stringify({ detached: [], units: [], guard: { ok: true } }));
    });
    return () => n;
  };
  it("re-reads /landing when refreshKey moves, with the same node statuses", async () => {
    const reads = landingReads();
    const data = goal();
    await mount(<GoalView workstream="w" id="g" data={data} refreshKey={1} />);
    const before = reads();
    expect(before).toBeGreaterThan(0);
    await rerender(<GoalView workstream="w" id="g" data={data} refreshKey={2} />);
    expect(reads()).toBeGreaterThan(before);
  });
  it("re-reads /landing when an owner or a wave changes, with the same key:status", async () => {
    const reads = landingReads();
    const g0 = goal();
    await mount(<GoalView workstream="w" id="g" data={g0} />);
    let before = reads();
    const node = g0.nodes[0] as GoalData["nodes"][number];
    await rerender(
      <GoalView workstream="w" id="g" data={goal({ nodes: [{ ...node, owner: "x" }] })} />,
    );
    expect(reads()).toBeGreaterThan(before);
    before = reads();
    const wave = (state: string) =>
      ({
        id: "c|scratch|w1",
        workstream: "scratch",
        wave: "w1",
        calls: [{ callId: "c1", taskKey: "scratch/d", state }],
        tally: {
          confirmed: 0,
          refuted: 0,
          pending: state === "running" ? 1 : 0,
          refused: 0,
          pruned: 0,
        },
        receipt: { source: "mu:delegate_calls", precision: "entity", durability: "live_only" },
      }) as GoalData["waves"][number];
    await rerender(
      <GoalView
        workstream="w"
        id="g"
        data={goal({ nodes: [{ ...node, owner: "x" }], waves: [wave("done")] })}
      />,
    );
    expect(reads()).toBeGreaterThan(before);
  });
});

describe("2.4b/2.4c over the real stack: Esc in an outside input, v (not J) on Goal", () => {
  const launch = formatLaunch({
    set: "s1",
    kind: "subtasks",
    source: "task:w/g",
    checkout: { kind: "none" },
    slots: ["task:w/a"],
  });
  const mk = async () => {
    const s = stack({
      tasks: [{ id: "a", status: "CLOSED", substate: "done" }],
      goalNotes: [{ seq: 1, kind: "note", author: "mural", at: "", text: launch }],
    });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    return s;
  };

  it("Esc in the roster filter (outside the review) blurs it and keeps the review open", async () => {
    await mk();
    await key("v");
    expect(q('[data-join-review="s1"]')).not.toBeNull();
    await key("y");
    const input = q('[aria-label="Filter roster"]') as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(document.activeElement).not.toBe(input);
    expect(q('[data-join-review="s1"]')).not.toBeNull();
    expect(q("[data-join-progress]")?.textContent).toContain("1/1 decided");
    await key("Escape");
    expect(q("[data-join-review]")).toBeNull();
  });

  it("J does not open a review on Goal (J is Next's, Slice 1b); v does", async () => {
    await mk();
    await key("J");
    await settle();
    expect(q("[data-join-review]")).toBeNull();
    await key("v");
    expect(q('[data-join-review="s1"]')).not.toBeNull();
  });

  it("help lists v for Join review on Goal, without a J alias", () => {
    const rows = SHORTCUT_SECTIONS.find((x) => x.title === "Goal")?.rows ?? [];
    const join = rows.find(([, d]) => d === "Join review of a candidate set");
    expect(join?.[0]).toBe("v");
  });
});
