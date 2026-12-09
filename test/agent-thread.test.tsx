// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentThread, type AgentThreadProps } from "@/components/ai-elements/agent-thread";
import { Checkpoint } from "@/components/ai-elements/checkpoint";
import { ThreadView } from "../src/client/views/ThreadView";
import type { ConversationTree, ToolCall, TurnNode } from "../src/shared/types";

const viewportProps = vi.hoisted(() => [] as { preserveScrollOnPrepend?: boolean }[]);
vi.mock("@shadcn/react/message-scroller", async (orig) => {
  const mod = await orig<typeof import("@shadcn/react/message-scroller")>();
  const Viewport = (p: React.ComponentProps<typeof mod.MessageScroller.Viewport>) => {
    viewportProps.push({ preserveScrollOnPrepend: p.preserveScrollOnPrepend });
    return <mod.MessageScroller.Viewport {...p} />;
  };
  return { ...mod, MessageScroller: { ...mod.MessageScroller, Viewport } };
});
vi.mock("../src/client/hooks/useLiveSession", () => ({
  useLiveSession: () => ({ tree: null, runningTool: undefined, connected: true, receivedAt: 0 }),
  subscribeSession: () => () => {},
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLElement | undefined;
async function mount(props: AgentThreadProps): Promise<HTMLElement> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(<AgentThread {...props} />));
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

const turn = (id: string, role: TurnNode["role"], extra: Partial<TurnNode> = {}): TurnNode => ({
  id,
  parentId: null,
  role,
  text: `${role} ${id}`,
  headings: [],
  toolCalls: [],
  timestamp: "2026-01-01T00:00:00Z",
  ...extra,
});
const anchor = (id: string) => ({
  sessionKey: "pi:t",
  turnId: id,
  branchHeadId: null,
  workstream: null,
  taskKey: null,
});
const item = (t: TurnNode) => ({
  kind: "turn" as const,
  id: t.id,
  turn: t,
  prominence: t.role === "user" ? ("user" as const) : ("final" as const),
  anchor: anchor(t.id),
});
const tree = {
  sessionKey: "pi:t",
  harness: "pi",
  capability: "tree",
  nodes: {},
} as never as ConversationTree;
const STACK = "Error: boom\n    at run (/repo/src/a.ts:10:5)\n    at main (/repo/src/b.ts:3:1)";
const calls: ToolCall[] = [
  { name: "read", summary: "a.ts", output: "contents" },
  { name: "mu_delegate", input: "check the thing", output: "refuted", durationMs: 2000 },
  { name: "bash", summary: "npm test", output: "ok", status: "done" },
  { name: "bash", summary: "node x.js", isError: true, output: STACK },
];

function props(items: ReturnType<typeof item>[], extra: Partial<AgentThreadProps> = {}) {
  return { tree, items, totalItems: items.length, turnCount: items.length, ...extra };
}

describe("AgentThread", () => {
  it("renders user and assistant turns with scroller anchors", async () => {
    const h = await mount(props([item(turn("u1", "user")), item(turn("a1", "assistant"))]));
    expect(h.querySelector('[data-turn="u1"][data-role="user"]')?.textContent).toContain("user u1");
    expect(h.querySelector('[data-turn="a1"]')?.textContent).toContain("assistant a1");
    expect(h.querySelector('[data-item-id="a1"]')).not.toBeNull();
    expect(h.querySelectorAll("[data-slot=message]").length).toBe(2);
  });

  it("renders tool calls on Tool, Subagent, Terminal and StackTrace", async () => {
    const h = await mount(
      props([item(turn("a1", "assistant", { toolCalls: calls }))], {
        getReasoning: () => ({ text: "pondering", durationMs: 1500 }),
      }),
    );
    expect(h.querySelector("[data-tool=read]")).not.toBeNull();
    expect(h.querySelector("[data-subagent=mu_delegate]")).not.toBeNull();
    const terms = [...h.querySelectorAll("[data-slot=terminal]")].map((e) =>
      e.getAttribute("data-status"),
    );
    expect(terms).toEqual(["done", "error"]);
    expect(h.querySelector("[data-frame=app]")?.textContent).toContain("/repo/src/a.ts:10:5");
    expect(h.textContent).toContain("Thought for 1.5s");
  });

  it("opens stack frames through onOpenFile", async () => {
    const onOpenFile = vi.fn();
    const h = await mount(
      props([item(turn("a1", "assistant", { toolCalls: [calls[3] as ToolCall] }))], { onOpenFile }),
    );
    await act(async () => h.querySelector<HTMLElement>("[data-file-link]")?.click());
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ path: "/repo/src/a.ts" }));
  });

  it("shows a Checkpoint before each prompt that forks at that turn", async () => {
    const onFork = vi.fn();
    const onRestore = vi.fn();
    const h = await mount(
      props([item(turn("u1", "user")), item(turn("a1", "assistant"))], { onFork, onRestore }),
    );
    expect(h.querySelectorAll("[data-checkpoint]").length).toBe(1);
    await act(async () => h.querySelector<HTMLElement>("[data-checkpoint-fork]")?.click());
    expect(onFork).toHaveBeenCalledWith("u1");
    await act(async () => h.querySelector<HTMLElement>("[data-checkpoint-restore]")?.click());
    expect(onRestore).toHaveBeenCalledWith("u1");
  });

  it("omits checkpoints when forking is unavailable", async () => {
    const h = await mount(props([item(turn("u1", "user"))]));
    expect(h.querySelector("[data-checkpoint]")).toBeNull();
    expect(
      (() => {
        const el = document.createElement("div");
        const r = createRoot(el);
        act(() => r.render(<Checkpoint turnId="x" />));
        const empty = el.innerHTML === "";
        act(() => r.unmount());
        return empty;
      })(),
    ).toBe(true);
  });

  it("puts the scroll controls on the viewport and lets the host own scrolling", async () => {
    const ref = { current: null as HTMLDivElement | null };
    const onScroll = vi.fn();
    const h = await mount(
      props([item(turn("u1", "user"))], {
        viewportRef: ref,
        onViewportScroll: onScroll,
        scrolling: "host",
      }),
    );
    const vp = h.querySelector<HTMLElement>("[data-thread-scroller]");
    expect(vp).not.toBeNull();
    expect(ref.current).toBe(vp);
    await act(async () => {
      vp?.dispatchEvent(new Event("scroll"));
    });
    expect(onScroll).toHaveBeenCalled();
    expect(h.querySelector('[aria-label="Scroll to latest"]')).toBeNull();
  });

  it("sticks to the bottom on mount in auto mode and offers a jump pill", async () => {
    const scrollTo = vi.fn(function (this: HTMLElement, o: ScrollToOptions) {
      this.scrollTop = o.top ?? 0;
    });
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    HTMLElement.prototype.scrollTo = scrollTo as never;
    const h = await mount(props([item(turn("u1", "user")), item(turn("a1", "assistant"))]));
    const vp = h.querySelector<HTMLElement>("[data-thread-scroller]");
    expect(vp?.scrollTop).toBe(900);
    expect(h.querySelector('[aria-label="Scroll to latest"]')).not.toBeNull();
    vi.restoreAllMocks();
    delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  });

  it("leaves prepend scroll preservation to the host in host mode only", async () => {
    viewportProps.length = 0;
    await mount(props([item(turn("u1", "user"))], { scrolling: "host" }));
    expect(viewportProps.at(-1)?.preserveScrollOnPrepend).toBe(false);
    act(() => root?.unmount());
    viewportProps.length = 0;
    await mount(props([item(turn("u1", "user"))]));
    expect(viewportProps.at(-1)?.preserveScrollOnPrepend).toBe(true);
  });

  it("keeps full delegate output, data-tool-call and raw stack output reachable", async () => {
    const long = `${"x".repeat(500)}TAIL`;
    const stack = `${STACK}\nCaused by: disk full`;
    const h = await mount(
      props([
        item(
          turn("a1", "assistant", {
            toolCalls: [
              { name: "mu_delegate", output: long, truncated: true },
              { name: "bash", summary: "node x.js", isError: true, output: stack, truncated: true },
              { name: "read", summary: "a.ts", output: "c" },
            ],
          }),
        ),
      ]),
    );
    expect(
      [...h.querySelectorAll("[data-tool-call]")].map((e) => e.getAttribute("data-tool-call")),
    ).toEqual(["mu_delegate", "bash", "read"]);
    await act(async () => h.querySelector<HTMLElement>("[data-subagent] button")?.click());
    expect(h.querySelector("[data-subagent-full]")?.textContent).toContain("TAIL");
    expect(h.querySelector("[data-stack-raw]")?.textContent).toContain("Caused by: disk full");
    expect(h.querySelectorAll("[data-output-truncated]").length).toBe(2);
  });

  it("renders the diff and the stack trace of a failed shell call", async () => {
    const call: ToolCall = {
      name: "bash",
      summary: "patch",
      isError: true,
      output: STACK,
      diffs: [{ path: "a.ts", format: "unified", hunks: "@@ -1 +1 @@\n-a\n+b", language: "ts" }],
    };
    const h = await mount(props([item(turn("a1", "assistant", { toolCalls: [call] }))]));
    expect(h.querySelector("[data-tool-call=bash] [data-slot=terminal]")).not.toBeNull();
    expect(h.querySelector("[data-tool-call=bash] [data-slot=stack-trace]")).not.toBeNull();
    expect(h.querySelector("[data-diff-chip]")).not.toBeNull();
    expect(h.textContent).toContain("a.ts");
  });

  it("ThreadView renders Reasoning for thinking turns", async () => {
    const t: ConversationTree = {
      sessionKey: "pi:t",
      harness: "pi",
      capability: "linear",
      resolution: "ctl",
      rootIds: ["a"],
      activeLeafId: "a",
      branchPoints: [],
      nodes: { a: turn("a", "assistant", { thinking: "pondering deeply" }) },
    };
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root?.render(<ThreadView sessionKey="pi:t" tree={t} />));
    expect(host.querySelector("[data-reasoning]")).not.toBeNull();
    expect(host.textContent).toContain("Thought");
  });
});
