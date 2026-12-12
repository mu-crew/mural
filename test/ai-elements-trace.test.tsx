// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChainOfThought } from "@/components/ai-elements/chain-of-thought";
import { Reasoning } from "@/components/ai-elements/reasoning";
import { Subagent } from "@/components/ai-elements/subagent";
import { LARGE_OUTPUT_CHARS, Tool } from "@/components/ai-elements/tool";
import { WorkRunCard } from "@/components/WorkRunCard";
import type { WorkRun } from "@/lib/work-runs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement | undefined;
async function mount(node: ReactNode): Promise<HTMLElement> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
  return host;
}
async function rerender(node: ReactNode) {
  await act(async () => root?.render(node));
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});
const click = (el: Element | null | undefined) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const trigger = (h: HTMLElement) => h.querySelector<HTMLElement>("[data-slot=collapsible-trigger]");

describe("Tool", () => {
  it("renders running / done / error states", async () => {
    const h = await mount(
      <>
        <Tool call={{ name: "a", status: "running" }} />
        <Tool call={{ name: "b", summary: "ls", durationMs: 1500, output: "ok" }} />
        <Tool call={{ name: "c", isError: true, output: "boom" }} />
      </>,
    );
    const states = [...h.querySelectorAll("[data-tool]")].map((e) => e.getAttribute("data-status"));
    expect(states).toEqual(["running", "done", "error"]);
    expect(h.textContent).toContain("1.5s");
    expect(h.querySelector(".shimmer")).not.toBeNull();
    // failed call defaults expanded, done call does not
    expect(h.textContent).toContain("boom");
    expect(h.textContent).not.toContain("ok");
  });
  it("auto-opens when a running call fails, unless the user toggled it", async () => {
    const h = await mount(<Tool call={{ name: "a", status: "running", output: "boom" }} />);
    expect(h.textContent).not.toContain("boom");
    await rerender(<Tool call={{ name: "a", isError: true, output: "boom" }} />);
    expect(h.textContent).toContain("boom");
    await act(async () => root?.unmount());
    root = createRoot(host as HTMLElement);
    await rerender(<Tool call={{ name: "b", status: "running", output: "boom" }} />);
    await click(trigger(h));
    await click(trigger(h)); // user opened then closed
    await rerender(<Tool call={{ name: "b", isError: true, output: "boom" }} />);
    expect(h.textContent).not.toContain("boom");
  });
  it("expands inline on click", async () => {
    const h = await mount(<Tool call={{ name: "b", input: "in-text", output: "out-text" }} />);
    expect(h.textContent).not.toContain("out-text");
    await click(trigger(h));
    expect(h.textContent).toContain("in-text");
    expect(h.textContent).toContain("out-text");
  });
  it("offers a Sheet trigger for oversized output only", async () => {
    const big = "x".repeat(LARGE_OUTPUT_CHARS + 10);
    const h = await mount(<Tool call={{ name: "b", output: big }} />);
    await click(trigger(h));
    const sheet = h.querySelector("[data-tool-sheet-trigger]");
    expect(sheet).not.toBeNull();
    await click(sheet);
    expect(document.body.querySelector("[data-slot=sheet-content]")).not.toBeNull();
    await act(async () => root?.unmount());
    root = createRoot(host as HTMLElement);
    await rerender(<Tool call={{ name: "b", isError: true, output: "small" }} />);
    expect(host?.querySelector("[data-tool-sheet-trigger]")).toBeNull();
  });
});

describe("Reasoning", () => {
  it("opens while streaming and folds to Thought for Xs", async () => {
    const h = await mount(<Reasoning text="hmm" streaming />);
    expect(h.textContent).toContain("hmm");
    expect(h.querySelector(".shimmer")).not.toBeNull();
    await rerender(<Reasoning text="hmm" durationMs={3000} />);
    expect(h.textContent).toContain("Thought for 3.0s");
    expect(h.textContent).not.toContain("hmm");
  });
  it("says Thought without a duration and respects a manual toggle", async () => {
    const h = await mount(<Reasoning text="deep" streaming />);
    await click(trigger(h)); // user folds it mid-stream
    expect(h.textContent).not.toContain("deep");
    await rerender(<Reasoning text="deep" />);
    expect(h.textContent).toContain("Thought");
    expect(h.textContent).not.toContain("deep"); // still closed
    await click(trigger(h));
    expect(h.textContent).toContain("deep");
  });
});

describe("ChainOfThought / WorkRunCard", () => {
  it("renders trace-item from the shared Trace primitive", async () => {
    const h = await mount(
      <>
        <Reasoning text="t" />
        <ChainOfThought open={false} onOpenChange={() => {}} header="steps" />
      </>,
    );
    expect(h.querySelectorAll("[data-slot=trace-item]").length).toBe(2);
  });
  it("unmounts collapsed WorkRunCard children", async () => {
    const run = {
      id: "wr:b",
      kind: "work_run",
      live: false,
      turns: [],
      stats: { errorCount: 0, counts: {}, diffs: 0, durationMs: 0 },
    } as unknown as WorkRun;
    const card = (expanded: boolean) => (
      <WorkRunCard run={run} expanded={expanded} onToggle={() => {}}>
        <b data-turn="inner" />
      </WorkRunCard>
    );
    const h = await mount(card(true));
    expect(h.querySelector("[data-turn]")).not.toBeNull();
    await rerender(card(false));
    expect(h.querySelector("[data-turn]")).toBeNull();
  });
  it("WorkRunCard toggles via onToggle and mounts body lazily", async () => {
    const run = {
      id: "wr:a",
      kind: "work_run",
      live: false,
      turns: [],
      stats: { errorCount: 1, counts: {}, diffs: 0, durationMs: 0 },
    } as unknown as WorkRun;
    const onToggle = vi.fn();
    const card = (expanded: boolean) => (
      <WorkRunCard run={run} expanded={expanded} onToggle={onToggle}>
        <b data-body />
      </WorkRunCard>
    );
    const h = await mount(card(false));
    expect(h.querySelector("[data-body]")).toBeNull();
    expect(h.querySelector("[data-run-failed]")).not.toBeNull();
    await click(trigger(h));
    expect(onToggle).toHaveBeenCalledTimes(1);
    await rerender(card(true));
    expect(h.querySelector("[data-body]")).not.toBeNull();
    expect(h.querySelector("[data-expanded=true]")).not.toBeNull();
  });
});

describe("Subagent", () => {
  it("nests a Trace with model, brief, inner calls and result preview", async () => {
    const h = await mount(
      <Subagent
        call={{ name: "mu_delegate", durationMs: 65000, input: "write tests" }}
        model="opus"
        calls={[{ name: "read", summary: "a.ts" }]}
        result={"r".repeat(500)}
      />,
    );
    expect(h.querySelector("[data-subagent-model]")?.textContent).toBe("opus");
    expect(h.textContent).toContain("1m 5s");
    await click(trigger(h));
    expect(h.textContent).toContain("write tests");
    expect(h.querySelectorAll("[data-slot=trace-item]").length).toBe(2);
    expect(h.querySelector("[data-tool=read]")).not.toBeNull();
    expect(h.querySelector("[data-subagent-result]")?.textContent?.endsWith("…")).toBe(true);
  });
});
