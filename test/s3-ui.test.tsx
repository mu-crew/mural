// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// Slice 3 UI over the real projector + app (test/fork-stack.ts): fork from any turn (Prompt Rail
// "Fork from here", `f` on a selected turn) and historical /tree branch revival ("Continue here &
// send" moves a live idle pi agent with `mu agent navigate`; "Fork from here" opens the dialog at
// the branch's leaf on any session). Esc closes only the topmost layer.
import { act } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { clearViewState } from "../src/client/lib/view-state";
import { ThreadView } from "../src/client/views/ThreadView";
import type { ActionTarget } from "../src/shared/types";
import { forkStack, SRC } from "./fork-stack.js";
import { click, key, mount, q, stubEventSource, type, unmount, until } from "./fsj1a-stack.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
beforeEach(() => {
  localStorage.clear();
  clearViewState();
  stubEventSource();
});
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

const dialog = () => q("[data-write-modal=fork]");
const fill = (label: string, value: string) =>
  act(async () => {
    const el = q(`[aria-label="${label}"]`) as HTMLTextAreaElement | null;
    if (!el) throw new Error(`no field ${label}`);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
async function openThread() {
  window.location.hash = `#/thread/${encodeURIComponent(`pi:${SRC}`)}`;
  await mount(<App />);
  await until(() => !!q("[data-prompt-rail]"));
}
async function submitFork() {
  await type("Workstream", "w");
  await type("Arms", "1");
  await fill("Arm 1 prompt", "try A");
  expect((q("[data-fork-submit]") as HTMLButtonElement).disabled).toBe(false);
  await click("[data-fork-submit]");
  await until(() => !!q("[data-fork-result]"));
}

describe("Prompt Rail: fork from any prompt", () => {
  it("⋯ → Fork from here opens the dialog before that prompt; it forks via navigate", async () => {
    const { navigated, spawned } = forkStack({ linked: false, deep: true });
    await openThread();
    await click('[data-prompt-anchor="e3"] [aria-label="Prompt actions"]');
    const item = q("[data-rail-fork]") as HTMLButtonElement;
    expect(item.disabled).toBe(false);
    await click("[data-rail-fork]");
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("before"));
    expect(q("[data-fork-position]")?.textContent).toMatch(/before user prompt e3/);
    expect(q("[data-source]")?.textContent).toContain("@ e3");
    expect(q("[data-fork-refused]")).toBeNull();
    const submit = q("[data-fork-submit]") as HTMLButtonElement;
    const requirement = () =>
      document.getElementById(submit.getAttribute("aria-describedby") ?? "");
    expect(submit.disabled).toBe(true);
    expect(requirement()?.textContent).toContain("workstream");
    await type("Workstream", "w");
    await type("Arms", "1");
    expect(submit.disabled).toBe(true);
    expect(requirement()?.textContent).toContain("Arm 1");
    await submitFork();
    expect(spawned).toHaveLength(1);
    expect(navigated.map((n) => [n.entryId, n.prompt])).toEqual([["e3", "try A"]]);
    // Esc closes only the dialog: the rail and the thread stay.
    await key("Escape");
    expect(dialog()).toBeNull();
    expect(q("[data-prompt-rail]")).not.toBeNull();
  });

  it("`f` with a prompt's menu open forks from that prompt; Esc first closes the menu", async () => {
    forkStack({ linked: false, deep: true });
    await openThread();
    await click('[data-prompt-anchor="e1"] [aria-label="Prompt actions"]');
    await until(() => !!q("[data-rail-fork]"));
    await key("f");
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("root"));
    expect(q("[data-fork-position]")?.textContent).toMatch(/before user prompt e1.*root/);
    expect(q("[data-rail-fork]")).toBeNull(); // the menu closed behind the dialog
    await key("Escape");
    expect(dialog()).toBeNull();
    // Menu open, Esc: closes the menu, never the thread.
    await click('[data-prompt-anchor="e3"] [aria-label="Prompt actions"]');
    await until(() => !!q("[data-rail-fork]"));
    await key("Escape");
    expect(q("[data-rail-fork]")).toBeNull();
    expect(q("[data-prompt-rail]")).not.toBeNull();
  });
});

describe("Thread actions menu", () => {
  it("forks from the prompt whose actions menu was opened", async () => {
    forkStack({ linked: false, deep: true });
    await openThread();
    await click('[data-turn="e3"] [aria-label="Thread actions"]');
    const item = q('[data-action-id="fork_branch"]') as HTMLButtonElement;
    expect(item.disabled).toBe(false);
    await click('[data-action-id="fork_branch"]');
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("before user prompt e3"));
    expect(q('[data-action-id="fork_branch"]')).toBeNull();
  });

  it("forks from the last turn of a work run when using its menu", async () => {
    forkStack({ linked: false, deep: true, workRun: true });
    await openThread();
    await click('[data-work-run="wr:r1"] [aria-label="Thread actions"]');
    await click('[data-action-id="fork_branch"]');
    expect(q("[data-source]")?.textContent).toContain("@ r2");
  });

  it("forks from the turn in a tool anchor when using the header menu", async () => {
    forkStack({ linked: false, deep: true, workRun: true });
    window.location.hash = `#/thread/${encodeURIComponent(`pi:${SRC}`)}?turn=r1:r1-read`;
    await mount(<App />);
    await until(() => !!q("[data-prompt-rail]"));
    await click('[aria-label="Thread actions"]');
    await click('[data-action-id="fork_branch"]');
    expect(q("[data-source]")?.textContent).toContain("@ r1");
  });

  it("forks from the linked prompt when using the header menu", async () => {
    forkStack({ linked: false, deep: true });
    window.location.hash = `#/thread/${encodeURIComponent(`pi:${SRC}`)}?turn=e1`;
    await mount(<App />);
    await until(() => !!q("[data-prompt-rail]"));
    await click('[aria-label="Thread actions"]');
    await click('[data-action-id="fork_branch"]');
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("before user prompt e1"));
  });
});

describe("`f` on a selected turn", () => {
  it("a non-leaf assistant turn forks at that entry, nothing refused", async () => {
    forkStack({ linked: false, deep: true });
    await openThread();
    await key("k"); // last item (e4)… up to e2
    await key("k");
    await key("k");
    await key("f");
    await until(() => !!q("[data-fork-position]"));
    expect(q("[data-fork-position]")?.textContent).toMatch(/at entry e2/);
    expect(q("[data-fork-refused]")).toBeNull();
    expect(q("[data-fork-entry]")).toBeNull(); // the disabled pi ask #12 button is gone
  });

  it("the active leaf: whole-session fork at the leaf (bare spawn, then navigate to the leaf)", async () => {
    const { spawned, navigated } = forkStack({ linked: false, deep: true });
    await openThread();
    await key("f");
    await until(() => !!q("[data-fork-position]"));
    expect(q("[data-fork-position]")?.textContent).toMatch(/at the active leaf/);
    await submitFork();
    expect(spawned).toHaveLength(1);
    expect(navigated.map((n) => [n.entryId, n.prompt])).toEqual([["e4", "try A"]]);
  });
});

describe("historical branch: Continue here / Fork from here", () => {
  const target: ActionTarget = { kind: "mu", workstream: "w", agent: "boss", harness: "pi" };
  function setup() {
    const st = forkStack({ linked: false, deep: true, branch: true });
    const navs: unknown[][] = [];
    st.s.f.actions.navigate = async (t, entryId, text) => {
      navs.push([t, entryId, text]);
      return { ok: true, code: "ok", data: { entryId, state: text ? "busy" : "idle" } };
    };
    return { ...st, navs };
  }
  const view = (o: { target?: ActionTarget; agentState?: string } = {}) => (
    <ThreadView sessionKey={`pi:${SRC}`} initialLeafId="b4" {...o} />
  );

  it("a live idle pi agent: Continue here & send moves it and sends on that branch", async () => {
    const { navs } = setup();
    await mount(view({ target, agentState: "idle" }));
    await until(() => !!q("[data-banner=historical]"));
    expect(q("[data-banner=historical]")?.textContent).not.toMatch(/read-only/);
    // Never a bare move (s3fix): pi writes nothing for it, so the button waits for a message.
    expect((q("[data-action=continue-here]") as HTMLButtonElement).disabled).toBe(true);
    // With a message: navigate + send on that branch, from the box (⌘↵ path = the send button).
    await fill("Message", "carry on from the other idea");
    await click("[data-action=send]");
    await until(() => navs.length === 1);
    expect(navs[0]).toEqual([target, "b4", "carry on from the other idea"]);
  });

  it("a busy agent cannot be moved; Fork from here still works", async () => {
    const { navs } = setup();
    await mount(view({ target, agentState: "busy" }));
    await until(() => !!q("[data-banner=historical]"));
    expect((q("[data-action=continue-here]") as HTMLButtonElement).disabled).toBe(true);
    expect((q("[data-action=fork-here]") as HTMLButtonElement).disabled).toBe(false);
    expect(navs).toEqual([]);
  });

  it("a closed session (no target): only Fork from here, at the branch leaf; Esc closes only it", async () => {
    const { navigated } = setup();
    await mount(view());
    await until(() => !!q("[data-banner=historical]"));
    expect(q("[data-action=continue-here]")).toBeNull();
    await click("[data-action=fork-here]");
    await until(() => !!q("[data-fork-position]"));
    expect(q("[data-fork-position]")?.textContent).toMatch(/at entry b4/);
    expect(q("[data-source]")?.textContent).toContain("@ b4");
    await submitFork();
    expect(navigated.map((n) => n.entryId)).toEqual(["b4"]);
    await key("Escape");
    expect(dialog()).toBeNull();
    expect(q("[data-banner=historical]")).not.toBeNull();
  });
});
