// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// r10 smoke (refutations.md): 20 mixed results (half without verdicts, one 28K report, one
// missing source), a 77-entry roster and 5 forks, reviewed by keyboard only.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JoinReview } from "../src/client/components/JoinReview";
import { GoalBody } from "../src/client/views/GoalView";
import type {
  ActionResult,
  DecisionSubmission,
  GoalData,
  GoalSet,
  SetSlot,
} from "../src/shared/types";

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

const BIG = "x".repeat(28254);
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
    };
  });
const waveSet: GoalSet = {
  id: "wave1",
  kind: "wave",
  source: "task:w/g",
  noteSeq: 1,
  receipt: "mural-convention:launch-note",
  slots: waveSlots(),
};
const forkSet: GoalSet = {
  id: "forks",
  kind: "fork",
  source: "task:w/g",
  noteSeq: 2,
  receipt: "mural-convention:launch-note",
  slots: Array.from({ length: 5 }, (_, i) => ({
    ref: `thread:pi:0000000${i}-0000-0000-0000-000000000000`,
    observed: i < 4,
    ...(i < 4 ? { via: "parentSession" as const, state: "forked" } : {}),
  })),
};

const LANDING = { units: [], detached: [], guard: { ok: true } };
const reports: Record<string, string> = { "scratch/t5": BIG, "scratch/t6": "short report" };
const stubFetch = () =>
  vi.stubGlobal("fetch", async (url: string) => {
    const m = /\/api\/tasks\/scratch\/(t\d+)$/.exec(url);
    if (m) {
      const text = reports[`scratch/${m[1]}`];
      return text
        ? new Response(
            JSON.stringify({ notes: [{ seq: 1, kind: "report", author: "w", at: "", text }] }),
          )
        : new Response("{}", { status: 404 });
    }
    if (url.includes("/landing")) return new Response(JSON.stringify(LANDING));
    return new Response("{}");
  });

const posts: { path: string; body: DecisionSubmission & { repo?: string } }[] = [];
const post = async (path: string, body: unknown): Promise<ActionResult> => {
  posts.push({ path, body: body as DecisionSubmission });
  return { ok: true, code: "ok" };
};

async function mount(set: GoalSet) {
  stubFetch();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(<JoinReview workstream="w" goal="g" set={set} onClose={() => {}} post={post} />);
  });
}
const key = (k: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
const keys = async (...ks: string[]) => {
  for (const k of ks) await key(k);
};
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
const q = (s: string) => document.querySelector(s) as HTMLElement;
const rows = () => [...document.querySelectorAll("[data-join-row]")];
const cur = () => q('[data-join-row][aria-current="true"]')?.getAttribute("data-join-row");
const typeIn = (label: string, value: string) =>
  act(async () => {
    const el = document.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const record = () => q("[data-join-record]") as HTMLButtonElement;

describe("Join Review r10 smoke", () => {
  it("pages 77 candidates 10 at a time and reaches every id with j/k only", async () => {
    await mount(waveSet);
    expect(rows()).toHaveLength(10);
    expect(q("[data-join-page]").textContent).toBe("1/8");
    const seen = new Set<string>();
    for (let n = 0; n < 77; n++) {
      seen.add(cur() as string);
      expect(rows().length).toBeLessThanOrEqual(10);
      await key("j");
    }
    expect(seen.size).toBe(77);
    expect(q("[data-join-page]").textContent).toBe("8/8");
    expect(rows()).toHaveLength(7);
    await keys("k", "[");
    expect(cur()).toBe(id(66));
    expect(q("[data-join-page]").textContent).toBe("7/8");
  });

  it("row shows id, label, state, verdict, report length and receipts; no verdict is not unverified", async () => {
    await mount(waveSet);
    const r1 = q(`[data-join-row="${id(1)}"]`);
    expect(r1.textContent).toContain("judge 1");
    expect(r1.querySelector("[data-state]")?.textContent).toBe("● answered");
    expect(r1.textContent).toContain("120 chars");
    expect(r1.textContent).toContain("seen via delegate");
    expect(q(`[data-join-row="${id(2)}"] [data-state]`).textContent).toBe("confirmed");
    expect(q(`[data-join-row="${id(5)}"]`).textContent).toContain("28254 chars");
    expect(q(`[data-join-row="${id(20)}"]`)?.textContent ?? "").not.toBe("x"); // on page 2
  });

  it("pins two across a filter change; never more than two bodies; third pin evicts the oldest", async () => {
    await mount(waveSet);
    await keys("j", "j", "j", "j"); // d05 (28K report)
    await key("Enter");
    await settle();
    expect(q("[data-preview-body]").textContent).toHaveLength(28254);
    await key("j"); // d06
    await key("Enter");
    await settle();
    await typeIn("Filter candidates", "judge 1");
    expect(document.querySelectorAll("[data-join-preview]")).toHaveLength(2);
    // pins survive the filter although neither row matches "judge 1"
    expect(rows().some((r) => r.getAttribute("data-join-row") === id(5))).toBe(false);
    await typeIn("Filter candidates", "");
    await keys(..."jjjjjj", "Enter"); // filter reset the cursor to d01: walk to d07
    await settle();
    const previews = [...document.querySelectorAll("[data-join-preview]")].map((e) =>
      e.getAttribute("data-join-preview"),
    );
    expect(previews).toEqual([id(6), id(7)]);
    expect(document.querySelectorAll("[data-preview-body]").length).toBeLessThanOrEqual(2);
  });

  it("a missing source and an unobserved slot are stated, not invented", async () => {
    await mount(waveSet);
    await keys("G"); // d77, never launched
    await key("Enter");
    await settle();
    expect(q("[data-preview-missing]").textContent).toContain("not observed");
    await keys("0", "]", "j", "j", "j", "j", "j", "j", "j", "j", "j"); // d20: done, no report
    expect(cur()).toBe(id(20));
    expect(q(`[data-join-row="${id(20)}"]`).textContent).toContain("report missing");
    await key("Enter");
    await settle();
    expect(document.body.textContent).toContain("source missing");
    expect(document.querySelectorAll("[data-join-preview]")).toHaveLength(2);
  });

  it("`a` stays disabled until every candidate is decided; nothing untouched becomes a drop", async () => {
    await mount(waveSet);
    expect(record().disabled).toBe(true);
    await typeIn("Rationale", "reviewed");
    // decide 76 of 77 (leave d40 untouched); mix verdicts; toggle and re-decide one
    for (let n = 1; n <= 77; n++) {
      if (n !== 40) await key(n % 3 === 0 ? "d" : n % 2 === 0 ? "n" : "y");
      await key("j");
    }
    expect(record().disabled).toBe(true);
    await key("a");
    expect(posts).toHaveLength(0);
    expect(q("[data-join-progress]").textContent).toContain("76/77");
    await keys("0", "[");
    // jump to d40 (page 4): 39 j presses
    await keys(..."j".repeat(39));
    expect(cur()).toBe(id(40));
    expect(q(`[data-join-row="${id(40)}"]`).getAttribute("data-decision")).toBeNull();
    await key("d");
    expect(record().disabled).toBe(false);
    await key("a");
    await settle();
    expect(posts).toHaveLength(1);
    // A structured decision (slice 4): every candidate's disposition, the rationale, no parents.
    const j = posts[0]?.body;
    expect(j?.dispositions).toHaveLength(77);
    expect(j?.dispositions.find((e) => e.ref === id(40))?.verdict).toBe("defer");
    expect(j?.dispositions.find((e) => e.ref === id(1))?.verdict).toBe("keep");
    expect(j?.dispositions.find((e) => e.ref === id(2))?.verdict).toBe("drop");
    expect(j?.rationale).toBe("reviewed");
    expect(j?.parents).toEqual([]);
    expect(q("[data-join-result]").textContent).toContain("recorded by mural (note, unvalidated)");
  });

  it("5 forks: the unobserved one is 'launch requested' and is decided like the rest", async () => {
    await mount(forkSet);
    expect(rows()).toHaveLength(5);
    expect(rows().filter((r) => r.textContent?.includes("launch requested"))).toHaveLength(1);
    expect(q("[data-join-page]").textContent).toBe("1/1");
    for (let n = 0; n < 4; n++) await keys("y", "j");
    expect(record().disabled).toBe(true);
    await key("n");
    // Complete, but a decision also needs a rationale (slice 4).
    expect(record().disabled).toBe(true);
    await typeIn("Rationale", "forks reviewed");
    expect(record().disabled).toBe(false);
  });

  it("Esc blurs a focused field first, then closes the review", async () => {
    stubFetch();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const onClose = vi.fn();
    await act(async () => {
      root?.render(
        <JoinReview workstream="w" goal="g" set={forkSet} onClose={onClose} post={post} />,
      );
    });
    await key("r");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Rationale");
    await key("Escape");
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute("aria-label")).not.toBe("Rationale");
    await key("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Goal page integration", () => {
  const data = {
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
    sets: [forkSet],
    acceptances: [{ seq: 3, author: "pi", text: "ACCEPT: w/a — fine" }],
  } as unknown as GoalData;

  it("draws sets with launch-requested dashed, untyped acceptance, and `v` opens the review", async () => {
    stubFetch();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<GoalBody workstream="w" id="g" data={data} />);
    });
    expect(q('[data-set="forks"]').textContent).toContain("1 launch requested");
    expect(q("[data-launch-requested]").className).toContain("border-dashed");
    expect(q("[data-untyped-acceptance]").textContent).toContain("untyped acceptance");
    expect(q("[data-set-decision]")).toBeNull();
    expect(q("[data-join-review]")).toBeNull();
    await key("v");
    expect(q("[data-join-review]")).not.toBeNull();
    await key("Escape");
    expect(q("[data-join-review]")).toBeNull();
  });

  it("a recorded decision is labelled as an unvalidated note", async () => {
    stubFetch();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const decided = {
      ...data,
      sets: [
        {
          ...forkSet,
          decision: {
            id: "note:4",
            kind: "legacy",
            seq: 4,
            entries: [],
            rationale: "",
            receipt: "mural-convention:review-note",
          },
        },
      ],
    } as unknown as GoalData;
    await act(async () => {
      root?.render(<GoalBody workstream="w" id="g" data={decided} />);
    });
    const d = q("[data-set-decision]");
    expect(d.textContent).toContain("recorded by mural (note, unvalidated)");
    expect(d.className).toContain("border-dashed");
  });
});
