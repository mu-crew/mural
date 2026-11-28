// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// `f` by keyboard on the mounted App over the real projector + app (test/fork-stack.ts): the
// Thread header opens the fork dialog (copies full history, the mux), Esc closes only it, a
// selected entry other than the active leaf is refused, a pinned fork reports its arms as
// "launch requested", an unpinned fork shows on the Context shelf, and `f` stays Fit in the
// Graph tab.
import { act } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { ENTRY_FORK_TOOLTIP } from "../src/client/components/ForkDialog";
import { clearViewState } from "../src/client/lib/view-state";
import { forkStack, SRC } from "./fork-stack.js";
import {
  click,
  key,
  mount,
  q,
  settle,
  stubEventSource,
  type,
  unmount,
  until,
} from "./fsj1a-stack.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
beforeEach(() => {
  localStorage.clear();
  clearViewState(); // a restored active turn would be a selected entry (leaf mismatch)
  stubEventSource();
});
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

const dialog = () => q("[data-write-modal=fork]");
const thread = `#/thread/${encodeURIComponent(`pi:${SRC}`)}`;
const fill = (label: string, value: string) =>
  act(async () => {
    const el = q(`[aria-label="${label}"]`) as HTMLTextAreaElement | null;
    if (!el) throw new Error(`no field ${label}`);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
async function openThread() {
  window.location.hash = thread;
  await mount(<App />);
  await until(() => !!q("[data-thread-scroller]"));
}

describe("f in the Thread", () => {
  it("opens the fork dialog: copies full history, the mux; Esc closes only the dialog", async () => {
    forkStack({ linked: false });
    await openThread();
    await key("f");
    await until(() => !!q("[data-fork-mux]")?.textContent?.includes("rex (MU_MUX)"));
    expect(q("[data-fork-copies]")?.textContent).toContain("copies full history");
    expect(q("[data-fork-mux]")?.textContent).toBe(
      "Forks land on the mux mural runs under (rex (MU_MUX)).",
    );
    expect(q("[data-fork-entry]")?.getAttribute("title")).toBe(ENTRY_FORK_TOOLTIP);
    expect((q("[data-fork-entry]") as HTMLButtonElement).disabled).toBe(true);
    // Behind the dialog, view keys stand down: j does not move the thread.
    await key("j");
    expect(q("[data-item-id][data-active=true]")).toBeNull();
    await key("Escape");
    expect(dialog()).toBeNull();
    expect(q("[data-thread-scroller]")).not.toBeNull();
    await key("j"); // the dialog gone, j moves again
    expect(q("[data-item-id][data-active=true]")).not.toBeNull();
  });

  it("refuses a selected entry that is not the active leaf", async () => {
    forkStack({ linked: false });
    await openThread();
    await key("k"); // select the first turn from the bottom… then walk to the top
    await key("0");
    await key("f");
    await until(() => !!q("[data-fork-refused=leaf]"));
    expect(q("[data-fork-refused=leaf]")?.textContent).toMatch(/leaf mismatch/);
    expect((q("[data-fork-submit]") as HTMLButtonElement).disabled).toBe(true);
  });

  it("pinned: forks N arms through the route and reports each as launch requested", async () => {
    const { spawned } = forkStack({ linked: true });
    localStorage.setItem("mural.goal", JSON.stringify({ workstream: "w", id: "g" }));
    await openThread();
    await key("f");
    await until(() => !!q("[data-fork-record]")?.textContent?.includes("LAUNCH [v1]"));
    expect(q("[data-fork-refused]")).toBeNull();
    expect(q("[data-fork-record]")?.textContent).toContain("goal w/g");
    await fill("Arm 1 prompt", "try A");
    await fill("Arm 2 prompt", "try B");
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-result]"));
    expect(spawned.map((a) => a.prompt)).toEqual(["try A", "try B"]);
    const arms = [...document.querySelectorAll("[data-fork-arm]")].map((e) => e.textContent);
    expect(arms).toHaveLength(2);
    for (const a of arms) expect(a).toMatch(/spawned \(fork\).*launch requested/);
  });

  it("unpinned: writes nothing to mu and shows the arms on the Context shelf", async () => {
    const { s, spawned } = forkStack({ linked: false });
    await openThread();
    await key("f");
    await until(() => !!q("[data-fork-record]")?.textContent?.includes("Unpinned"));
    expect(q("[data-fork-refused]")).toBeNull();
    await type("Workstream", "w");
    await fill("Arm 1 prompt", "a");
    await fill("Arm 2 prompt", "b");
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-result]"));
    expect(s.f.calls.filter((c) => c.startsWith("taskNote"))).toEqual([]);
    await key("Escape");
    await until(() => !!q("[data-fork-shelf]"));
    const shelf = [...document.querySelectorAll("[data-shelf-fork]")];
    expect(shelf.map((e) => e.getAttribute("data-shelf-fork"))).toEqual(
      spawned.map((a) => `pi:${a.uuid}`),
    );
    expect(q("[data-fork-shelf] [data-launch-requested]")?.className).toContain("border-dashed");
  });
});

describe("f in the Graph tab", () => {
  it("is Fit there, never the fork dialog", async () => {
    const { s } = forkStack({ linked: false });
    window.location.hash = "#/graph/w";
    await mount(<App />);
    await s.tick();
    await until(() => !!q("[data-graph-view], .react-flow"), 5000).catch(() => {});
    await key("f");
    await settle();
    expect(dialog()).toBeNull();
  });
});
