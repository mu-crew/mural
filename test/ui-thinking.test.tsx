import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveSession } from "../src/client/hooks/useLiveSession";
import { ThreadView } from "../src/client/views/ThreadView";
import type { ConversationTree } from "../src/shared/types";

const live = vi.hoisted(() => ({
  value: { tree: null, runningTool: undefined, connected: true, receivedAt: 0 } as LiveSession,
}));
vi.mock("../src/client/hooks/useLiveSession", () => ({
  useLiveSession: () => live.value,
  subscribeSession: () => () => {},
}));

const tree: ConversationTree = {
  sessionKey: "pi:t",
  harness: "pi",
  capability: "linear",
  resolution: "ctl",
  rootIds: ["u"],
  activeLeafId: "u",
  branchPoints: [],
  nodes: {
    u: {
      id: "u",
      parentId: null,
      role: "user",
      text: "hi",
      headings: [],
      toolCalls: [],
      timestamp: "2026-01-01T00:00:00.000Z",
    },
  },
};
const render = (agentState?: string) =>
  renderToStaticMarkup(<ThreadView sessionKey="pi:t" tree={tree} agentState={agentState} />);

beforeEach(() => {
  live.value = { tree: null, runningTool: undefined, connected: true, receivedAt: 0 };
});

describe("Thinking spinner", () => {
  it.each(["working", "busy", "running", "starting", "Working"])(
    "shows for agentState=%s with no running tool",
    (s) => {
      const html = render(s);
      expect(html).toContain("data-running-bar");
      expect(html).toContain("data-thinking-spinner");
    },
  );
  it.each(["idle", "blocked", undefined])("is absent for agentState=%s", (s) => {
    const html = render(s);
    expect(html).not.toContain("data-running-bar");
    expect(html).not.toContain("data-thinking-spinner");
  });
  it("a running tool shows its pill instead of the spinner", () => {
    live.value = { ...live.value, runningTool: { name: "bash", since: 0, elapsedMs: 12000 } };
    const html = render("idle");
    expect(html).toContain("data-running-bar");
    expect(html).toContain("bash");
    expect(html).not.toContain("data-thinking-spinner");
  });
});
