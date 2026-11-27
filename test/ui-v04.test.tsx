import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Composer } from "../src/client/components/Composer";
import { ModelSelector } from "../src/client/components/ModelSelector";
import { ProvenanceBands } from "../src/client/components/ProvenanceBands";
import { ThreadActionsMenu } from "../src/client/components/ThreadDrawer";
import { TopBar } from "../src/client/components/TopBar";
import { TopologyStrip } from "../src/client/components/TopologyStrip";
import {
  buildAccept,
  buildPromote,
  buildSplit,
  parseSplitLines,
  slugId,
  WriteModal,
} from "../src/client/components/WriteModals";
import { buildStrip } from "../src/client/lib/goal-layout";
import { fileAsNote, type OutboxItem, scopeOutbox, taskComment } from "../src/client/lib/outbox";
import { bandsByTask, buildBands, threadHref } from "../src/client/lib/provenance";
import { writeContext } from "../src/client/lib/thread-actions";
import { GoalBody } from "../src/client/views/GoalView";
import { TaskDetailView } from "../src/client/views/TaskDetailView";
import type {
  ActionTarget,
  AgentSummary,
  GoalData,
  ModelsResponse,
  Provenance,
  TaskDetail,
  WorkNode,
} from "../src/shared/types";

const receipt = { source: "mu", precision: "tool_call", durability: "durable" } as const;
const prov = (sessionKey: string, taskKey: string, verb: string, turnId?: string): Provenance => ({
  sessionKey,
  taskKey,
  verb,
  at: "2026-11-26T10:00:00Z",
  receipt,
  ...(turnId ? { turnId } : {}),
});
const node = (id: string): WorkNode => ({
  key: `ws/${id}`,
  id,
  title: `t ${id}`,
  kind: "task",
  status: "OPEN",
  substate: "",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 0,
});
const PROV = [
  prov("pi:s1", "ws/a", "claim", "e1:tc1"),
  prov("pi:s1", "ws/a", "note", "e2"),
  prov("pi:s2", "ws/b", "close", "e9"),
];
const goal: GoalData = {
  goalKey: "ws/g",
  workstream: "ws",
  id: "g",
  title: "g",
  status: "OPEN",
  nodes: [node("g"), node("a"), node("b")],
  edges: [
    { from: "ws/a", to: "ws/g", kind: "blocks" },
    { from: "ws/b", to: "ws/g", kind: "blocks" },
  ],
  blocksDownstream: {},
  waves: [],
  returns: [],
  forks: [
    {
      parentSessionKey: "pi:s1",
      childSessionKey: "pi:s3",
      originEntryId: "e4",
      receipt: { source: "pi", precision: "entry", durability: "durable" },
    },
  ],
  provenance: PROV,
  liveOwners: {},
};
const models: ModelsResponse = {
  models: [
    { provider: "anthropic", model: "opus", id: "anthropic/opus", thinking: true },
    { provider: "openai", model: "gpt", id: "openai/gpt", thinking: false },
  ],
  efforts: ["low", "high"],
};
const muPi: ActionTarget = { kind: "mu", workstream: "ws", agent: "w1", harness: "pi" };

describe("thread bands", () => {
  it("groups exact provenance per session and links to the thread turn", () => {
    const bands = buildBands(PROV);
    expect(bands.map((b) => [b.sessionKey, b.taskKeys, b.verbs.length])).toEqual([
      ["pi:s1", ["ws/a"], 2],
      ["pi:s2", ["ws/b"], 1],
    ]);
    expect(threadHref("pi:s1", "e1:tc1")).toBe("#/thread/pi%3As1?turn=e1%3Atc1");
    expect(bandsByTask(bands).get("ws/a")?.[0]).toMatchObject({
      sessionKey: "pi:s1",
      turnId: "e2",
    });
  });

  it("renders session + verb chips and fork branches as thread links", () => {
    const html = renderToStaticMarkup(
      <ProvenanceBands bands={buildBands(PROV)} forks={goal.forks} />,
    );
    expect(html).toContain('href="#/thread/pi%3As1?turn=e1%3Atc1"');
    expect(html).toContain('data-band-verb="close"');
    expect(html).toContain('href="#/thread/pi%3As1?turn=e4"');
    expect(html).toContain('data-band-fork="pi:s3"');
  });

  it("GoalView shows bands and the topology strip pips", () => {
    const html = renderToStaticMarkup(
      <GoalBody workstream="ws" id="g" data={goal} keysEnabled={false} />,
    );
    expect(html).toContain("data-thread-bands");
    expect(html).toContain('data-strip-band="pi:s1"');
    expect(html).toContain('data-task="ws/b"');
  });

  it("strip without bands draws no pips", () => {
    const strip = buildStrip("ws/g", goal.nodes, goal.edges, null);
    expect(renderToStaticMarkup(<TopologyStrip strip={strip} />)).not.toContain("data-strip-band");
  });
});

describe("<ModelSelector> / Composer", () => {
  it("pi mu agent: read-only harness badge + model & effort selects", () => {
    const html = renderToStaticMarkup(
      <ModelSelector
        target={muPi}
        models={models}
        telemetry={{ model: "opus", provider: "anthropic", effort: "high" }}
      />,
    );
    expect(html).toContain("data-harness-badge");
    expect(html).toMatch(/aria-label="Model"/);
    expect(html).toContain("anthropic/opus");
    expect(html).toMatch(/<option value="high" selected/);
    expect(html).toMatch(/data-action="apply-model"[^>]*disabled=""/);
  });

  it("non-pi agents get the badge only", () => {
    const html = renderToStaticMarkup(
      <ModelSelector target={{ ...muPi, harness: "claude" }} models={models} />,
    );
    expect(html).toContain(">claude<");
    expect(html).not.toContain('aria-label="Model"');
  });

  it("Composer carries the selector in its footer", () => {
    const html = renderToStaticMarkup(<Composer target={muPi} models={models} />);
    expect(html).toContain("data-model-selector");
  });
});

describe("write modals", () => {
  it("slugs titles into mu task ids", () => {
    expect(slugId("Fix the  Parser!")).toBe("fix-the-parser");
    expect(slugId("???")).toBe("");
  });

  it("builds a promote request with 3-axis placement + model/effort", () => {
    const base = {
      workstream: "ws",
      goal: "g",
      id: "x",
      title: " T ",
      note: "",
      spawn: true,
      agent: "w2",
      placement: "local" as const,
      host: "",
      model: "anthropic/opus",
      effort: "high",
    };
    expect(buildPromote(base)).toEqual({
      workstream: "ws",
      goal: "g",
      id: "x",
      title: "T",
      spawn: { agent: "w2", placement: { kind: "local" }, model: "anthropic/opus", effort: "high" },
    });
    expect(
      (buildPromote({ ...base, placement: "remote_workspace", host: "dev0" }).spawn as never) &&
        (
          buildPromote({ ...base, placement: "remote_workspace", host: "dev0" }).spawn as {
            placement: unknown;
          }
        ).placement,
      // mu/docs/guide/placement.md: remote workspace = `--mule`, remote loop = `--host`.
    ).toEqual({ kind: "mule", host: "dev0" });
    expect(
      (
        buildPromote({ ...base, placement: "remote_loop", host: "dev0" }).spawn as {
          placement: unknown;
        }
      ).placement,
    ).toEqual({ kind: "host", host: "dev0" });
    expect(buildPromote({ ...base, spawn: false })).not.toHaveProperty("spawn");
    expect(buildPromote({ ...base, model: "", effort: "high" }).spawn as object).not.toHaveProperty(
      "effort",
    );
  });

  it("builds split and accept requests", () => {
    expect(parseSplitLines("a: Do A\n\nDo the B thing")).toEqual([
      { id: "a", title: "Do A" },
      { id: "do-the-b-thing", title: "Do the B thing" },
    ]);
    expect(buildSplit({ workstream: "ws", parent: "p", lines: "a: A\nb: B", note: " n " })).toEqual(
      {
        workstream: "ws",
        parent: "p",
        tasks: [
          { id: "a", title: "A" },
          { id: "b", title: "B" },
        ],
        note: "n",
      },
    );
    expect(
      buildAccept({ workstream: "ws", goal: "g", source: " pi:s1 @ e1 ", decision: " ok " }),
    ).toEqual({ workstream: "ws", goal: "g", source: "pi:s1 @ e1", decision: "ok" });
  });

  it("renders each modal; submit is disabled until the form is valid", () => {
    const ctx = { workstream: "ws", goal: "g", source: "pi:s1 @ e1" };
    const p = renderToStaticMarkup(<WriteModal kind="promote" context={ctx} onClose={() => {}} />);
    expect(p).toContain('data-write-modal="promote"');
    expect(p).toContain("Promoted from pi:s1 @ e1");
    expect(p).toMatch(/data-action="write-submit"[^>]*disabled=""/);
    const s = renderToStaticMarkup(<WriteModal kind="split" context={ctx} onClose={() => {}} />);
    expect(s).toContain("Parallel tasks");
    const a = renderToStaticMarkup(<WriteModal kind="accept" context={ctx} onClose={() => {}} />);
    expect(a).toContain('aria-label="Decision"');
    expect(a).toContain('value="pi:s1 @ e1"');
  });

  it("thread actions menu wires the three write actions, gated on a workstream", () => {
    const base = {
      sessionKey: "pi:s1",
      turnId: "t1",
      branchHeadId: null,
      taskKey: "ws/a",
      item: { kind: "turn" as const, id: "t1" },
      capability: "tree" as const,
      harness: "pi",
    };
    const on = renderToStaticMarkup(
      <ThreadActionsMenu defaultOpen context={{ ...base, workstream: "ws" }} />,
    );
    for (const id of ["promote_to_task", "split_to_task", "accept_join"])
      expect(on).not.toMatch(new RegExp(`data-action-id="${id}"[^>]*disabled=""`));
    const off = renderToStaticMarkup(
      <ThreadActionsMenu defaultOpen context={{ ...base, workstream: null }} />,
    );
    expect(off).toMatch(/data-action-id="accept_join"[^>]*disabled=""/);
    expect(writeContext({ ...base, workstream: "ws" })).toMatchObject({
      workstream: "ws",
      goal: "a",
      source: "pi:s1 @ t1",
    });
  });
});

describe("review outbox wiring", () => {
  const item = (id: string, p: Partial<OutboxItem> = {}): OutboxItem => ({
    id,
    sessionKey: "pi:s1",
    anchor: { type: "turn", turnId: "t" },
    quote: "",
    body: id,
    kind: null,
    createdAt: "2026-01-01T00:00:00Z",
    state: "draft",
    ...p,
  });
  const agent = (sessionKey: string, workstream: string): AgentSummary => ({
    id: sessionKey,
    sessionKey,
    name: sessionKey,
    source: "mu",
    harness: "pi",
    state: "busy",
    workstream,
    updatedAt: "",
  });

  it("TopBar badge is amber with a count and absent without a handler", () => {
    const props = {
      view: "next" as const,
      onView: () => {},
      nextCount: 0,
      graphCount: 0,
      reconnecting: false,
      onPalette: () => {},
    };
    const html = renderToStaticMarkup(<TopBar {...props} outboxCount={3} onOutbox={() => {}} />);
    expect(html).toMatch(/data-outbox-badge[^>]*text-amber-200/);
    expect(html).toContain("💬</span> 3");
    expect(renderToStaticMarkup(<TopBar {...props} />)).not.toContain("data-outbox-badge");
  });

  it("scopes by workstream filter via task key or agent; unknown stays visible", () => {
    const items = [
      item("a", { taskKey: "ws1/x" }),
      item("b", { taskKey: "ws2/y" }),
      item("c", { sessionKey: "pi:s9" }),
      item("d", { sessionKey: "pi:s2" }),
    ];
    const agents = [agent("pi:s2", "ws2")];
    expect(scopeOutbox(items, agents, null)).toHaveLength(4);
    expect(scopeOutbox(items, agents, "ws1").map((i) => i.id)).toEqual(["a", "c"]);
    expect(scopeOutbox(items, agents, "ws2").map((i) => i.id)).toEqual(["b", "c", "d"]);
  });

  it("task comments become outbox drafts for the task, even sessionless", () => {
    const c = taskComment(
      { key: "ws/a" },
      { body: "why?", kind: "question", note: { seq: 2, text: "n".repeat(300) } },
    );
    expect(c).toMatchObject({
      taskKey: "ws/a",
      sessionKey: "task:ws/a",
      state: "draft",
      anchor: { type: "turn", turnId: "note-2" },
    });
    expect(c.quote).toHaveLength(200);
    expect(
      taskComment({ key: "ws/a" }, { body: "x", kind: null, sessionKey: "pi:s1" }).sessionKey,
    ).toBe("pi:s1");
  });

  it("filing a task note posts the server's { workstream, task, text, review } shape", async () => {
    let items = [item("a", { taskKey: "ws/a" })];
    const calls: unknown[] = [];
    await fileAsNote(
      () => items,
      (n) => {
        items = n;
      },
      ["a"],
      "ws/a",
      {
        post: async (path, body) => {
          calls.push([path, body]);
          return { ok: true, code: "ok" };
        },
      },
    );
    expect(calls[0]).toMatchObject(["task-note", { workstream: "ws", task: "a", review: true }]);
    expect(items[0]?.state).toBe("sent");
  });

  const detail: TaskDetail = {
    key: "ws/a",
    workstream: "ws",
    id: "a",
    title: "A",
    status: "OPEN",
    substate: "",
    owner: null,
    notes: [{ seq: 1, author: "me", at: "now", kind: "note", text: "hello" }],
    verdicts: [],
    delegates: [],
    hints: [],
  };
  it("TaskDetailView offers comment buttons only when wired to the outbox", () => {
    const on = renderToStaticMarkup(
      <TaskDetailView workstream="ws" id="a" detail={detail} onComment={() => {}} />,
    );
    expect(on.match(/data-action="comment-task"/g)).toHaveLength(2);
    const off = renderToStaticMarkup(<TaskDetailView workstream="ws" id="a" detail={detail} />);
    expect(off).not.toContain("comment-task");
  });
});
