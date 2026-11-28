// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// fix3_landing: one /landing read in GoalBody feeds the Landing panel and the set-row tally,
// so typing a target or recording L updates both.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalBody } from "../src/client/views/GoalView";
import type { GoalData, GoalSet } from "../src/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class MemStorage {
  #m = new Map<string, string>();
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
beforeEach(() => localStorage.clear());
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  vi.unstubAllGlobals();
});

const node = (id: string, status: string) => ({
  key: `w/${id}`,
  id,
  title: id,
  kind: "task",
  status,
  substate: status === "CLOSED" ? "done" : "",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 0,
});
const wave: GoalSet = {
  id: "w1",
  kind: "wave",
  source: "task:w/g",
  noteSeq: 1,
  receipt: "mural-convention:launch-note",
  slots: [{ ref: "task:w/a", observed: true, via: "task", taskKey: "w/a", state: "closed" }],
};
const data = {
  goalKey: "w/g",
  workstream: "w",
  id: "g",
  title: "G",
  status: "OPEN",
  nodes: [node("g", "OPEN"), node("a", "CLOSED")],
  edges: [{ from: "w/a", to: "w/g", kind: "blocks" }],
  blocksDownstream: {},
  waves: [],
  returns: [],
  forks: [],
  provenance: [],
  liveOwners: {},
  sets: [wave],
} as unknown as GoalData;

const unit = (solid: boolean) => ({
  key: "w/a",
  title: "a",
  rung: solid ? "attested" : "unverified",
  solid,
  label: solid ? "landed (attested, main)" : "landing unverified",
});
/** /landing answers with a target only when one is in the query; `attested` flips w/a. */
function stub() {
  const s = { attested: false, posts: 0 };
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b));
    if (init?.method === "POST" && url.includes("attest-landed")) {
      s.posts++;
      s.attested = true;
      return json({ ok: true, code: "ok" });
    }
    if (url.includes("/landing")) {
      const q = new URL(url, "http://x").searchParams;
      const target = q.get("target") ? { repo: q.get("repo"), ref: q.get("target") } : null;
      return json({
        target: target && { ...target, source: "explicit" },
        units: target ? [unit(s.attested)] : [],
        detached: [],
        guard: { ok: true },
      });
    }
    return new Response("{}", { status: 404 });
  });
  return s;
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const q = (s: string) => document.querySelector(s) as HTMLElement | null;
const tally = () => q('[data-set="w1"] [data-set-tally]')?.textContent ?? "";
const type = (label: string, value: string) =>
  act(async () => {
    const el = q(`[aria-label="${label}"]`) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const mount = async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(<GoalBody workstream="w" id="g" selected="w/a" data={data} />);
  });
  await settle();
};

describe("one landing read for the Landing panel and the set-row tally", () => {
  it("typing a target and recording L update the set-row tally", async () => {
    const s = stub();
    await mount();
    expect(tally()).toContain("landed unknown");
    await type("Landing repo", "/r");
    await type("Landing target ref", "main");
    await settle();
    expect(q("[data-landing-target]")?.textContent).toContain("/r:main");
    expect(tally()).toContain("0 landed");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "L", bubbles: true }));
    });
    await type("Landed sha", "abcdef1");
    await type("Source sha", "1234567");
    await act(async () => {
      q("[data-write-modal=attest] [data-submit]")?.click();
    });
    await settle();
    expect(s.posts).toBe(1);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(q('[data-landing-unit="w/a"]')?.getAttribute("data-rung")).toBe("attested");
    expect(tally()).toContain("1 landed");
  });
});
