import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BranchSwitcher, branchOptions } from "../src/client/components/BranchSwitcher";
import { DagContextStrip } from "../src/client/components/Breadcrumb";
import { Composer, composerMode, HISTORICAL_BANNER } from "../src/client/components/Composer";
import { DiffViewer } from "../src/client/components/DiffViewer";
import { HtmlArtifactFrame } from "../src/client/components/HtmlArtifactFrame";
import { MarkdownBody, TaskLinksContext } from "../src/client/components/Markdown";
import {
  LineagePanel,
  OutlinePanel,
  TaskPanelBody,
  ThreadActionsMenu,
  ThreadDrawer,
  verdictGlyph,
} from "../src/client/components/ThreadDrawer";
import { WorkRunCard } from "../src/client/components/WorkRunCard";
import { WorktreeDiffBody } from "../src/client/components/WorktreeDiffPanel";
import { subscribeSession } from "../src/client/hooks/useLiveSession";
import { describeResult } from "../src/client/lib/api";
import {
  buildDagContext,
  buildLineage,
  buildTaskRefMap,
  splitTaskRefs,
} from "../src/client/lib/dag-context";
import { collapseContext, parseUnified, segments, toSplit, wordDiff } from "../src/client/lib/diff";
import { highlight } from "../src/client/lib/highlight";
import {
  assetSrc,
  escapeOverlay,
  focusSearchOnSlash,
  imageSrc,
  leafForTurn,
  pathTo,
  turnMatches,
} from "../src/client/lib/thread";
import {
  bucketOf,
  buildOutline,
  forkPointOf,
  formatRunSummary,
  groupTurns,
  type ThreadItem,
} from "../src/client/lib/work-runs";
import { TaskDetailView } from "../src/client/views/TaskDetailView";
import { ThreadView } from "../src/client/views/ThreadView";
import { renderFeedback } from "../src/shared/feedback";
import type {
  ConversationTree,
  InlineComment,
  SessionBinding,
  TaskDetail,
  TurnNode,
  WorkGraph,
  WorkNode,
  WorktreeDiff,
} from "../src/shared/types";

const node = (id: string, parentId: string | null, o: Partial<TurnNode> = {}): TurnNode => ({
  id,
  parentId,
  role: "assistant",
  text: `text ${id}`,
  headings: [],
  toolCalls: [],
  timestamp: "2026-11-26T08:00:00Z",
  ...o,
});

const HUNKS = [
  "@@ -1,12 +1,12 @@",
  " a1",
  " a2",
  " a3",
  " a4",
  " a5",
  " a6",
  " a7",
  " a8",
  " a9",
  "-const total = price * 2;",
  "+const total = price * 3;",
  " b1",
].join("\n");

const tree: ConversationTree = {
  sessionKey: "pi:s1",
  harness: "pi",
  capability: "tree",
  resolution: "ctl",
  rootIds: ["u1"],
  activeLeafId: "a2",
  degraded: ["transcript has no tool output"],
  forkedFrom: { sessionRef: "parent.jsonl" },
  nodes: {
    u1: node("u1", null, { role: "user", text: "fix it" }),
    a1: node("a1", "u1", {
      text: "# Heading\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```\n\n![shot](/tmp/shot.png)",
      toolCalls: [{ name: "edit", diffs: [{ path: "src/a.ts", format: "unified", hunks: HUNKS }] }],
      htmlArtifacts: [{ title: "chart", html: "<script>1</script>" }],
      images: [{ blobId: "b1" }],
    }),
    a2: node("a2", "a1", { text: "branch A final" }),
    a3: node("a3", "a1", { text: "branch B alt" }),
    r1: node("r1", "u1", { text: "gone", retracted: true, kind: "retracted" }),
  },
  branchPoints: [{ nodeId: "a1", leafIds: ["a2", "a3"] }],
};

describe("diff lib", () => {
  it("parses unified hunks with line numbers and word-diff emphasis", () => {
    const rows = parseUnified(HUNKS);
    const del = rows.find((r) => r.kind === "del");
    const add = rows.find((r) => r.kind === "add");
    expect(del).toMatchObject({ oldNo: 10, text: "const total = price * 2;" });
    expect(add).toMatchObject({ newNo: 10 });
    expect(del?.emph?.map(([s, e]) => del.text.slice(s, e))).toEqual(["2"]);
    expect(add?.emph?.map(([s, e]) => add.text.slice(s, e))).toEqual(["3"]);
    expect(wordDiff("a b", "a b").a).toEqual([]);
  });
  it("collapses long context and pairs split rows", () => {
    const items = collapseContext(parseUnified(HUNKS));
    expect(items.some((i) => i.fold && i.rows.length === 3)).toBe(true);
    const split = toSplit(parseUnified(HUNKS));
    expect(split.some((s) => s.left?.kind === "del" && s.right?.kind === "add")).toBe(true);
  });
  it("splits syntax tokens at emphasis boundaries", () => {
    const segs = segments("ab cd", [{ content: "ab cd", color: "#fff" }], [[3, 5]]);
    expect(segs.map((s) => [s.text, s.emph])).toEqual([
      ["ab ", false],
      ["cd", true],
    ]);
  });
});

describe("shiki", () => {
  it("highlights multiple languages and degrades on unknown", async () => {
    const ts = await highlight("const x: number = 1;", "typescript");
    const py = await highlight("def f():\n  return 1", "python");
    expect(ts?.[0]?.some((t) => t.color)).toBe(true);
    expect(py).toHaveLength(2);
    expect(await highlight("x", "not-a-language")).toBeNull();
  });
});

describe("DiffViewer", () => {
  it("renders unified with gutters, fold, and mode toggle", () => {
    const html = renderToStaticMarkup(<DiffViewer path="src/a.ts" hunks={HUNKS} />);
    expect(html).toContain('data-mode="unified"');
    expect(html).toContain("3 unchanged lines");
    expect(html).toContain('data-emph="true"');
    expect(html).toMatch(/text-green-400">\+1</);
    expect(html).toMatch(/text-red-400">-1</);
    expect(html).toContain("split");
    expect(html).toContain('data-action="diff-expand"');
    expect(html).toContain("⤢ Expand");
    expect(html).toContain('aria-pressed="false"');
  });
  it("renders split mode", () => {
    const html = renderToStaticMarkup(
      <DiffViewer path="a.py" hunks={HUNKS} initialMode="split" expanded />,
    );
    expect(html).toContain('data-mode="split"');
    expect(html).not.toContain("unchanged lines");
  });
});

describe("HtmlArtifactFrame", () => {
  it("is sandboxed with allow-scripts only", () => {
    const html = renderToStaticMarkup(<HtmlArtifactFrame html="<b>x</b>" title="t" />);
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).not.toContain("allow-same-origin");
    expect(html).toContain("srcDoc="); // React emits the srcdoc attribute
  });
});

describe("Markdown + images", () => {
  it("renders GFM tables, code, and routes local images via /api/assets", () => {
    const html = renderToStaticMarkup(<MarkdownBody text={tree.nodes.a1?.text ?? ""} />);
    expect(html).toContain("<table");
    expect(html).toContain("data-code-block");
    expect(html).toContain("/api/assets?path=%2Ftmp%2Fshot.png");
  });
  it("does not execute raw html or javascript: images", () => {
    const html = renderToStaticMarkup(
      <MarkdownBody text={"<script>alert(1)</script>\n\n![x](javascript:alert(1))"} />,
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("javascript:");
  });
  it("resolves blob and data image sources", () => {
    expect(imageSrc({ blobId: "b" }, "pi:s1", "a1", 0)).toBe("/api/sessions/pi%3As1/blob/a1/0");
    expect(assetSrc("data:image/png;base64,AA")).toMatch(/^data:image/);
    expect(assetSrc("javascript:1")).toBeUndefined();
  });
});

describe("BranchSwitcher", () => {
  it("lists branch points only", () => {
    const opts = branchOptions(tree, "a2");
    expect(opts.map((o) => o.leafId)).toEqual(["a2", "a3"]);
    const html = renderToStaticMarkup(
      <BranchSwitcher tree={tree} viewLeafId="a2" onSelect={() => {}} defaultOpen />,
    );
    expect(html).toContain('data-branch-point="a1"');
    expect(html).not.toContain('data-branch-point="u1"');
    expect(html).toContain("live");
  });
  it("renders nothing without branch points", () => {
    expect(
      renderToStaticMarkup(
        <BranchSwitcher tree={{ ...tree, branchPoints: [] }} viewLeafId="a2" onSelect={() => {}} />,
      ),
    ).toBe("");
  });
});

describe("Composer", () => {
  it("shows one-click Abort & edit only right after a send", () => {
    expect(renderToStaticMarkup(<Composer target={mu} />)).not.toContain("abort-edit");
    const html = renderToStaticMarkup(<Composer target={mu} initialLastSent="do the thing" />);
    expect(html).toContain('data-action="abort-edit"');
    expect(
      renderToStaticMarkup(<Composer target={mu} initialLastSent="x" historical />),
    ).not.toContain("abort-edit");
  });
  const mu = { kind: "mu", workstream: "w", agent: "a", harness: "claude" } as const;
  it("selects actions by target (spec §9)", () => {
    expect(composerMode(mu, true).answer).toBe(true);
    expect(composerMode(mu, true).send).toBe(false);
    expect(composerMode({ ...mu, harness: "pi" }, true)).toMatchObject({
      send: true,
      answer: false,
    });
    expect(composerMode({ kind: "murmur", jumpTarget: "%1" }, false)).toMatchObject({
      send: true,
      abort: true,
      jump: true,
    });
  });
  it("locks with a banner on historical branches", () => {
    const html = renderToStaticMarkup(<Composer target={mu} historical />);
    expect(html).toContain(HISTORICAL_BANNER);
    expect(html).toMatch(/data-action="send"[^>]*disabled/);
    expect(html).toMatch(/data-action="abort"[^>]*disabled/);
  });
  it("asks for abort confirmation", () => {
    const html = renderToStaticMarkup(<Composer target={mu} initialConfirmAbort />);
    expect(html).toContain("Confirm abort");
  });
  it("shows review tray; send disabled on historical", () => {
    const c: InlineComment = {
      id: "c1",
      sessionKey: "pi:s1",
      anchor: { type: "turn", turnId: "gone" },
      quote: "q",
      body: "fix",
      kind: "issue",
      createdAt: "2026-11-26T08:00:00Z",
      state: "draft",
    };
    const live = renderToStaticMarkup(
      <Composer target={mu} comments={[c]} turnOrder={["u1"]} initialTrayOpen />,
    );
    expect(live).toContain("Review (1)");
    expect(live).toContain("detached");
    expect(live).toMatch(/data-action="send-review"(?![^>]*disabled="")/);
    const hist = renderToStaticMarkup(
      <Composer target={mu} comments={[c]} historical initialTrayOpen />,
    );
    expect(hist).toMatch(/data-action="send-review"[^>]*disabled=""/);
  });
  it("surfaces action results by severity", () => {
    expect(describeResult({ ok: false, code: "undelivered" }).tone).toBe("error");
    expect(describeResult({ ok: true, code: "unconfirmed" }).tone).toBe("warning");
    expect(describeResult({ ok: true, code: "already_idle" }).tone).toBe("note");
    expect(describeResult({ ok: true, code: "ok", client: "c1" }).text).toBe("Jumped (client c1)");
    // The opaque j1: jump token is never handed to tmux as a session name.
    const nc = describeResult({ ok: false, code: "no_client", hint: "run `tmux attach`" }).text;
    expect(nc).toContain("run `tmux attach`");
    expect(nc).not.toMatch(/tmux attach -t/);
    expect(describeResult({ ok: false, code: "no_client" }).text).toBe("No tmux client attached");
  });
});

describe("ThreadView", () => {
  const base = {
    sessionKey: "pi:s1",
    tree,
    target: { kind: "mu", workstream: "w", agent: "a", harness: "pi" } as const,
  };
  it("renders rich turns, banners, breadcrumb, placement badge", () => {
    const html = renderToStaticMarkup(
      <ThreadView
        {...base}
        crumbs={{ workstream: "w", upstream: ["t0"], current: "t1", unblocks: 2 }}
        binding={{
          sessionKey: "pi:s1",
          harness: "pi",
          host: "h",
          placement: { placement: "remote_loop", hostName: "dev0", transport: "lease" },
          resolution: "ctl",
          taskKey: "w/t1",
          role: "worker",
          active: true,
        }}
      />,
    );
    expect(html).toContain("data-breadcrumb");
    expect(html).toContain("unblocks 2");
    expect(html).toContain("remote loop · dev0 [lease]");
    expect(html).toContain("transcript has no tool output");
    expect(html).toContain("Forked from");
    expect(html).toContain("data-diff-viewer");
    expect(html).toContain('sandbox="allow-scripts"');
    expect(html).toContain("/api/sessions/pi%3As1/blob/a1/0");
    expect(html).toContain("branch A final");
    expect(html).not.toContain("branch B alt");
    expect(html).not.toContain('data-turn="r1"');
    expect(html).not.toContain("HISTORICAL");
    expect(html).not.toContain('data-banner="historical"');
  });
  it("locks the composer on a historical branch", () => {
    const html = renderToStaticMarkup(<ThreadView {...base} initialLeafId="a3" />);
    expect(html).toContain("branch B alt");
    expect(html).toContain('data-banner="historical"');
    expect(html).toMatch(/data-action="send"[^>]*disabled/);
  });
  it("filters turns with inline search", () => {
    const html = renderToStaticMarkup(<ThreadView {...base} initialQuery="src/a.ts" />);
    expect(html).toContain('data-turn="a1"');
    expect(html).not.toContain('data-turn="u1"');
    expect(html).toContain("1/3");
    expect(turnMatches(tree.nodes.u1 as TurnNode, "FIX")).toBe(true);
    expect(pathTo(tree, "a3").map((n) => n.id)).toEqual(["u1", "a1", "a3"]);
  });
  it("shows glance for pane_only sessions", () => {
    const html = renderToStaticMarkup(
      <ThreadView
        {...base}
        tree={{ ...tree, capability: "pane_only", fallbackGlance: "pane text" }}
      />,
    );
    expect(html).toContain("pane text");
  });
});

describe("TaskDetailView", () => {
  const detail: TaskDetail = {
    key: "w/t1",
    workstream: "w",
    id: "t1",
    title: "Build it",
    status: "open",
    substate: "working",
    owner: null,
    notes: [{ seq: 1, author: "me", at: "2026-11-26", kind: "note", text: "**bold** note" }],
    verdicts: [],
    delegates: [],
    hints: ["mu task show t1 -w w"],
  };
  it("renders sessionless task with notes and no composer", () => {
    const html = renderToStaticMarkup(<TaskDetailView workstream="w" id="t1" detail={detail} />);
    expect(html).toContain('data-banner="sessionless"');
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("mu task show t1 -w w");
    expect(html).not.toContain("data-composer");
  });
  it("links bound sessions", () => {
    const html = renderToStaticMarkup(
      <TaskDetailView
        workstream="w"
        id="t1"
        detail={detail}
        bindings={[
          {
            sessionKey: "pi:s1",
            harness: "pi",
            host: "h",
            resolution: "ctl",
            taskKey: "w/t1",
            role: "worker",
            active: true,
          },
        ]}
      />,
    );
    expect(html).toContain("Open thread");
    expect(html).not.toContain("sessionless");
  });
});

// ---- v0.2.0 thread UX ----------------------------------------------------

const BASE = { sessionKey: "s", branchHeadId: null, workstream: "w", taskKey: "w/t1" };
const at = (sec: number) => new Date(Date.UTC(2026, 10, 26, 8, 0, sec)).toISOString();
const tool = (id: string, sec: number, o: Partial<TurnNode> = {}, name = "bash"): TurnNode =>
  node(id, null, {
    text: "",
    timestamp: at(sec),
    toolCalls: [{ name }],
    ...o,
  });
const user = (id: string, sec: number) => node(id, null, { role: "user", timestamp: at(sec) });
const final = (id: string, sec: number) => node(id, null, { timestamp: at(sec), text: "done" });
const kinds = (items: ThreadItem[]) =>
  items.map((i) => (i.kind === "work_run" ? "run" : `${i.prominence}`));

describe("groupTurns", () => {
  it("collapses consecutive tool turns between prompt and final answer", () => {
    const items = groupTurns(
      [user("u", 0), tool("a", 1), tool("b", 14, {}, "read"), final("f", 20)],
      BASE,
    );
    expect(kinds(items)).toEqual(["user", "run", "final"]);
    const run = items[1];
    if (run?.kind !== "work_run") throw new Error("expected run");
    expect(run.id).toBe("wr:a");
    expect(run.turnIds).toEqual(["a", "b"]);
    expect(run.stats).toMatchObject({ toolCount: 2, durationMs: 19000, turnCount: 2 });
    expect(run.live).toBe(false);
    expect(run.anchor).toMatchObject({ sessionKey: "s", turnId: "a", taskKey: "w/t1" });
  });
  it("marks the trailing run live and keeps a lone call inline otherwise", () => {
    const live = groupTurns([user("u", 0), tool("a", 1)], BASE, {
      live: true,
      nowMs: Date.parse(at(15)),
    });
    expect(kinds(live)).toEqual(["user", "run"]);
    expect(live[1]).toMatchObject({ live: true, stats: { durationMs: 14000 } });
    expect(kinds(groupTurns([user("u", 0), tool("a", 1), final("f", 2)], BASE))).toEqual([
      "user",
      "meta",
      "final",
    ]);
  });
  it("keeps errors prominent outside the run", () => {
    const err = node("e", null, { timestamp: at(9), text: "boom", stopReason: "error" });
    const items = groupTurns([user("u", 0), tool("a", 1), tool("b", 2), err], BASE);
    expect(kinds(items)).toEqual(["user", "run", "error"]);
  });
  it("keeps runs with a diff or failed call as cards and counts them", () => {
    const diff = { path: "a.ts", format: "unified" as const, hunks: HUNKS };
    const t = tool("a", 1, {
      toolCalls: [
        { name: "edit", diffs: [diff] },
        { name: "bash", isError: true },
      ],
    });
    const [run] = groupTurns([t], BASE);
    expect(run).toMatchObject({ kind: "work_run", stats: { diffCount: 1, errorCount: 1 } });
  });
  it("splits runs at pinned turns and joins empty shells", () => {
    const turns = [tool("a", 1), tool("b", 2), tool("c", 3), tool("d", 4)];
    const items = groupTurns(turns, BASE, { pinned: new Set(["c"]) });
    expect(kinds(items)).toEqual(["run", "meta", "meta"]);
    const shells = [tool("a", 1, { toolCalls: [] }), tool("b", 2), tool("c", 3), tool("d", 4)];
    expect(kinds(groupTurns(shells, BASE))).toEqual(["run"]);
  });
  it("covers every input turn exactly once", () => {
    const turns = [
      user("u1", 0),
      tool("a", 1),
      tool("b", 2),
      final("f1", 3),
      user("u2", 4),
      tool("c", 5, { toolCalls: [] }),
      final("f2", 6),
      tool("d", 7),
    ];
    const flat = groupTurns(turns, BASE, { live: true }).flatMap((i) =>
      i.kind === "work_run" ? i.turnIds : [i.id],
    );
    expect(flat).toEqual(turns.map((t) => t.id));
  });
  it("formats summaries, buckets and fork points", () => {
    expect(bucketOf("Read")).toBe("read");
    expect(bucketOf("mcp__srv__edit")).toBe("edit");
    expect(bucketOf("mu_delegate")).toBe("delegate");
    expect(bucketOf("codemode")).toBe("other");
    const t = tool("a", 0, {
      toolCalls: [
        { name: "read" },
        { name: "read" },
        { name: "edit", diffs: [{ path: "x", format: "unified", hunks: "" }] },
        { name: "bash" },
        { name: "codemode" },
      ],
    });
    const [run] = groupTurns([t, final("f", 14)], BASE);
    if (run?.kind !== "work_run") throw new Error("expected run");
    expect(formatRunSummary(run.stats)).toBe(
      "Worked 14s · 2 reads, 1 edit, 1 bash, 1 tool · 1 diff",
    );
    expect(formatRunSummary(run.stats, true)).toMatch(/^Working 14s/);
    expect(forkPointOf(run)).toBe("a");
  });
  it("builds an outline of prompts, runs, answers and headings", () => {
    const a = { ...final("f", 3), headings: ["Plan", "Result"] };
    const outline = buildOutline(groupTurns([user("u", 0), tool("a", 1), tool("b", 2), a], BASE));
    expect(outline.map((e) => [e.kind, e.depth])).toEqual([
      ["prompt", 0],
      ["run", 1],
      ["final", 1],
      ["heading", 2],
      ["heading", 2],
    ]);
    expect(outline[1]?.label).toContain("2 bash");
  });
});

describe("subscribeSession", () => {
  const fake = () => {
    const handlers: Record<string, (e: MessageEvent) => void> = {};
    return {
      handlers,
      es: {
        addEventListener: (n: string, h: (e: MessageEvent) => void) => {
          handlers[n] = h;
        },
        removeEventListener: vi.fn((n: string) => void delete handlers[n]),
        close: vi.fn(),
        onopen: null as ((e: Event) => void) | null,
        onerror: null as ((e: Event) => void) | null,
      },
    };
  };
  it("delivers `session` frames, tracks connection, ignores junk, disposes cleanly", () => {
    const { es, handlers } = fake();
    const events: unknown[] = [];
    const conn: boolean[] = [];
    const dispose = subscribeSession(
      es as never,
      (e) => events.push(e),
      (c) => conn.push(c),
    );
    handlers.session?.({
      data: JSON.stringify({ tree, runningTool: { name: "bash", since: 1 } }),
    } as MessageEvent);
    handlers.session?.({ data: "{not json" } as MessageEvent);
    es.onerror?.(new Event("error"));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ runningTool: { name: "bash" } });
    expect(conn).toEqual([true, false]);
    dispose();
    expect(es.close).toHaveBeenCalledTimes(1);
    expect(es.removeEventListener).toHaveBeenCalledWith("session", expect.any(Function));
    expect(es.onerror).toBeNull();
  });
});

const wnode = (id: string, o: Partial<WorkNode> = {}): WorkNode => ({
  key: `w/${id}`,
  id,
  title: `Title ${id}`,
  kind: "task",
  status: "open",
  substate: "working",
  owner: null,
  model: null,
  unblocksCount: 0,
  sessionBindings: [],
  branchCount: 0,
  ...o,
});
const bindingFor = (sessionKey: string, active = true): SessionBinding => ({
  sessionKey,
  harness: "pi",
  host: "h",
  resolution: "ctl",
  taskKey: "w/t1",
  role: "worker",
  active,
});
const graph: WorkGraph = {
  workstream: "w",
  latestSeq: 1,
  nodes: [
    wnode("t1", { sessionBindings: [bindingFor("pi:s1"), bindingFor("pi:old", false)] }),
    wnode("up", { status: "closed", sessionBindings: [bindingFor("pi:up")] }),
    wnode("down1"),
    wnode("down2"),
    wnode("down3"),
    wnode("down4"),
    wnode("grand"),
    wnode("sib"),
    wnode("chk", { kind: "delegate", status: "CLOSED", substate: "Refuted" }),
  ],
  edges: [
    { from: "w/up", to: "w/t1", kind: "blocks" },
    { from: "w/up", to: "w/sib", kind: "blocks" },
    { from: "w/t1", to: "w/down1", kind: "blocks" },
    { from: "w/t1", to: "w/down2", kind: "blocks" },
    { from: "w/t1", to: "w/down3", kind: "blocks" },
    { from: "w/t1", to: "w/down4", kind: "blocks" },
    { from: "w/down1", to: "w/grand", kind: "blocks" },
    { from: "w/chk", to: "w/t1", kind: "judges" },
  ],
};
const taskBinding = bindingFor("pi:s1");

describe("DAG context strip", () => {
  it("builds blockers, unblocks, delegates and sibling attempts", () => {
    const ctx = buildDagContext(graph, taskBinding);
    expect(ctx.task).toMatchObject({ id: "t1", status: "open" });
    expect(ctx.blockedBy.map((l) => l.label)).toEqual(["up"]);
    expect(ctx.unblocks.map((l) => l.label)).toEqual(["down1", "down2", "down3", "down4"]);
    expect(ctx.delegates[0]).toMatchObject({ label: "chk", verdict: "refuted" });
    expect(ctx.attempts.map((l) => l.sessionKey)).toEqual(["pi:old"]);
  });
  it("ignores judges edges where the focused task is the delegate, and spawned edges into it", () => {
    const g: WorkGraph = {
      ...graph,
      edges: [
        { from: "w/t1", to: "w/chk", kind: "judges" },
        { from: "w/chk", to: "w/t1", kind: "spawned" },
      ],
    };
    expect(buildDagContext(g, taskBinding).delegates).toEqual([]);
    const spawned = buildDagContext(
      { ...graph, edges: [{ from: "w/t1", to: "w/chk", kind: "spawned" }] },
      taskBinding,
    );
    expect(spawned.delegates[0]).toMatchObject({ label: "chk", verdict: "refuted" });
  });
  it("shows a running delegate as pending", () => {
    const g: WorkGraph = {
      ...graph,
      nodes: graph.nodes.map((n) => (n.id === "chk" ? { ...n, status: "OPEN", substate: "" } : n)),
    };
    expect(buildDagContext(g, taskBinding).delegates[0]?.verdict).toBe("pending");
  });
  it("normalizes verdict case for the glyph and picks Esc overlays innermost-first", () => {
    expect(verdictGlyph("Refuted")).toBe("✗");
    expect(verdictGlyph("CONFIRMED")).toBe("✓");
    expect(verdictGlyph("Refused")).toBe("∅");
    expect(verdictGlyph("weird")).toBe("…");
    expect(escapeOverlay({ menuOpen: true, drawerOpen: true, tab: "outline" })).toBe("menu");
    expect(escapeOverlay({ menuOpen: false, drawerOpen: true, tab: "diff" })).toBe("diff");
    expect(escapeOverlay({ menuOpen: false, drawerOpen: true, tab: "task" })).toBe("drawer");
    expect(escapeOverlay({ menuOpen: false, drawerOpen: false, tab: "task" })).toBeNull();
  });
  it("degrades to just the task pill without a graph and renders nothing without a task", () => {
    const ctx = buildDagContext(undefined, taskBinding);
    expect(ctx.task?.id).toBe("t1");
    expect(ctx.blockedBy).toEqual([]);
    expect(buildDagContext(undefined, { ...taskBinding, taskKey: null }).task).toBeNull();
    expect(
      renderToStaticMarkup(<DagContextStrip ctx={buildDagContext(undefined, undefined)} />),
    ).toBe("");
  });
  it("renders clickable workstream, blockers, task pill, unblocks, delegates and attempts", () => {
    const html = renderToStaticMarkup(
      <DagContextStrip ctx={buildDagContext(graph, taskBinding)} />,
    );
    expect(html).toContain("data-dag-workstream");
    expect(html).toContain("⌂ w");
    expect(html).toContain("blocked by:");
    expect(html).toContain('data-dag-link="w/up"');
    expect(html).toContain("data-dag-task");
    expect(html).toContain("unblocks 4");
    expect(html).toContain('data-dag-link="w/down4"');
    expect(html).toContain("✗");
    expect(html).toContain("attempts:");
  });
  it("links upstream/downstream by session when bound, task page otherwise", () => {
    const ctx = buildDagContext(graph, taskBinding);
    expect(ctx.blockedBy[0]?.sessionKey).toBe("pi:up");
    expect(ctx.unblocks[0]?.sessionKey).toBeUndefined();
  });
});

describe("task id linking", () => {
  const refs = buildTaskRefMap(graph);
  it("links exact known ids only, bare or workstream-qualified", () => {
    expect(splitTaskRefs("after up and w/down1, not upload or up.ts", refs.tokens)).toEqual([
      "after ",
      { ref: "up", taskKey: "w/up" },
      " and ",
      { ref: "w/down1", taskKey: "w/down1" },
      ", not upload or up.ts",
    ]);
    expect(splitTaskRefs("nothing here", refs.tokens)).toEqual(["nothing here"]);
    expect(splitTaskRefs("up", new Map())).toEqual(["up"]);
  });
  it("renders links in prose and whole-code spans but not elsewhere", () => {
    const html = renderToStaticMarkup(
      <TaskLinksContext.Provider value={{ refs, onOpen: () => {} }}>
        <MarkdownBody text={"Blocked on up, see `down1` and `up.ts`.\n\n```\nup\n```"} />
      </TaskLinksContext.Provider>,
    );
    expect(html.match(/data-task-ref="w\/up"/g)).toHaveLength(1);
    expect(html).toContain('data-task-ref="w/down1"');
    expect(html).toContain("Title up");
    expect(html.match(/data-task-ref/g)).toHaveLength(2);
  });
  it("does not link without a provider", () => {
    expect(renderToStaticMarkup(<MarkdownBody text="see up" />)).not.toContain("data-task-ref");
  });
});

describe("WorkRunCard", () => {
  const diff = { path: "src/a.ts", format: "unified" as const, hunks: HUNKS };
  const turns = [
    tool("a", 1, {
      text: "reading files",
      toolCalls: [{ name: "read" }, { name: "bash", isError: true, summary: "npm test" }],
    }),
    tool("b", 5, { toolCalls: [{ name: "edit", diffs: [diff] }] }),
  ];
  const [run] = groupTurns([...turns, final("f", 9)], BASE);
  if (run?.kind !== "work_run") throw new Error("expected run");
  it("is a collapsed summary bar with failure chip and hoisted content", () => {
    const html = renderToStaticMarkup(
      <WorkRunCard run={run} expanded={false} onToggle={() => {}} prominent={<i data-hoisted />}>
        <b data-body />
      </WorkRunCard>,
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Worked 8s · 1 read, 1 edit, 1 bash · 1 diff");
    expect(html).toContain("1 failed");
    expect(html).toContain("text-red-400");
    expect(html).toContain("data-hoisted");
    expect(html).not.toContain("data-body");
  });
  it("shows the body when expanded and a live running tool", () => {
    const live = { ...run, live: true };
    const html = renderToStaticMarkup(
      <WorkRunCard
        run={live}
        expanded
        onToggle={() => {}}
        runningTool={{ name: "bash", since: 0, elapsedMs: 12000 }}
        prominent={<i data-hoisted />}
      >
        <b data-body />
      </WorkRunCard>,
    );
    expect(html).toContain("data-body");
    expect(html).not.toContain("data-hoisted");
    expect(html).toContain("Working");
    expect(html).toContain("⟳ bash · 12s");
  });
});

describe("ThreadView work runs", () => {
  const t: ConversationTree = {
    sessionKey: "pi:r",
    harness: "pi",
    capability: "linear",
    resolution: "ctl",
    rootIds: ["u"],
    activeLeafId: "f",
    branchPoints: [],
    nodes: {
      u: { ...user("u", 0), text: "please fix" },
      a: {
        ...tool("a", 1),
        parentId: "u",
        toolCalls: [{ name: "bash", summary: "ls" }, { name: "read" }],
      },
      b: {
        ...tool("b", 2),
        parentId: "a",
        toolCalls: [
          { name: "edit", diffs: [{ path: "src/a.ts", format: "unified", hunks: HUNKS }] },
        ],
        images: [{ blobId: "x" }],
      },
      f: { ...final("f", 5), parentId: "b", text: "All fixed" },
    },
  };
  const base = { sessionKey: "pi:r", tree: t };
  it("collapses tool turns while prompt, answer, diff and image stay visible", () => {
    const html = renderToStaticMarkup(<ThreadView {...base} />);
    expect(html).toContain("please fix");
    expect(html).toContain("All fixed");
    expect(html).toContain('data-work-run="wr:a"');
    expect(html).toContain('data-expanded="false"');
    expect(html).not.toContain('data-turn="a"');
    expect(html).toContain("data-diff-viewer");
    expect(html).toContain("/api/sessions/pi%3Ar/blob/b/0");
    expect(html).toContain("Worked 4s · 1 read, 1 edit, 1 bash · 1 diff");
  });
  it("auto-expands runs while searching", () => {
    const html = renderToStaticMarkup(<ThreadView {...base} initialQuery="ls" />);
    expect(html).toContain('data-expanded="true"');
    expect(html).toContain('data-turn="a"');
  });
  it("keeps the drawer closed by default with a toggle and a Thread Actions menu", () => {
    const html = renderToStaticMarkup(<ThreadView {...base} />);
    expect(html).not.toContain("data-thread-drawer");
    expect(html).toContain('data-action="toggle-drawer"');
    expect(html).toContain("data-thread-actions");
  });
  it("shows the DAG strip for task-bound sessions only", () => {
    const bound = renderToStaticMarkup(<ThreadView {...base} binding={taskBinding} />);
    expect(bound).toContain("data-dag-strip");
    expect(bound).toContain("data-dag-task");
    expect(renderToStaticMarkup(<ThreadView {...base} />)).not.toContain("data-dag-strip");
  });
});

describe("ThreadDrawer", () => {
  const outline = buildOutline(
    groupTurns([user("u", 0), tool("a", 1), tool("b", 2), final("f", 3)], BASE),
  );
  const common = {
    tab: "outline" as const,
    onTab: () => {},
    onClose: () => {},
    outline,
    onJump: () => {},
    taskKey: "w/t1",
    graph,
  };
  it("renders nothing when closed", () => {
    expect(renderToStaticMarkup(<ThreadDrawer {...common} open={false} />)).toBe("");
  });
  it("shows the three tabs with Outline active", () => {
    const html = renderToStaticMarkup(<ThreadDrawer {...common} open />);
    expect(html).toContain("Outline");
    expect(html).toContain("Task &amp; Verdicts");
    expect(html).toContain("Lineage");
    expect(html).toContain("data-outline-entry");
    expect(html).toContain('aria-selected="true"');
  });
  it("disables task tabs when unbound", () => {
    const html = renderToStaticMarkup(<ThreadDrawer {...common} open taskKey={null} />);
    expect(html).toContain("Not bound to a task");
  });
  it("shows the ephemeral diff tab content", () => {
    const html = renderToStaticMarkup(
      <ThreadDrawer {...common} open tab="diff" diff={<i data-diff-content />} />,
    );
    expect(html).toContain("data-diff-content");
    expect(html).toContain("width:560px");
  });
  it("renders outline entries, task verdicts/notes/hints and lineage", () => {
    expect(renderToStaticMarkup(<OutlinePanel entries={outline} onJump={() => {}} />)).toContain(
      "Answer",
    );
    const detail: TaskDetail = {
      key: "w/t1",
      workstream: "w",
      id: "t1",
      title: "Do it",
      status: "open",
      substate: "working",
      owner: "me",
      notes: [
        { seq: 1, author: "a", at: "t", kind: "brief", text: "first" },
        { seq: 2, author: "b", at: "t", kind: "evidence", text: "later" },
      ],
      verdicts: [{ delegate: "refuter", verdict: "refuted", summary: "bad" }],
      delegates: [{ callId: "c", agent: "refuter", status: "done" }],
      hints: ["mu task close t1"],
    };
    const html = renderToStaticMarkup(<TaskPanelBody detail={detail} />);
    expect(html).toContain("✗ refuter");
    expect(html.indexOf("later")).toBeLessThan(html.indexOf("first"));
    expect(html).toContain("mu task close t1");
    expect(html).toContain("Copy");
    const lin = renderToStaticMarkup(<LineagePanel graph={graph} taskKey="w/t1" branchCount={2} />);
    expect(lin).toContain('data-lineage-node="w/up"');
    expect(lin).toContain('data-lineage-node="w/grand"');
    expect(lin).toContain('data-lineage-node="w/sib"');
    expect(lin).toContain("2 branch points");
    const m = buildLineage(graph, "w/t1");
    expect(m.children.find((c) => c.key === "w/grand")?.depth).toBe(2);
  });
  it("lists thread actions with fork disabled and write actions gated on a workstream", () => {
    const html = renderToStaticMarkup(
      <ThreadActionsMenu
        defaultOpen
        context={{
          ...BASE,
          turnId: "a",
          item: { kind: "turn", id: "a" },
          capability: "tree",
          harness: "pi",
        }}
      />,
    );
    expect(html).toContain('data-action-id="copy_link"');
    expect(html).toMatch(/data-action-id="fork_branch"[^>]*disabled/);
    expect(html).toContain("Fork arrives in a later release");
  });
});

describe("Worktree diff", () => {
  const diff: WorktreeDiff = {
    base: "HEAD",
    generatedAt: "2026-11-26T08:00:00Z",
    untracked: ["notes.md"],
    files: [
      { path: "src/a.ts", status: "modified", additions: 1, deletions: 1, hunks: HUNKS },
      { path: "img.png", status: "added", binary: true, additions: 0, deletions: 0, hunks: "" },
    ],
    truncated: { reason: "files", shown: 2, total: 300 },
  };
  it("renders file list, DiffViewer, untracked names and truncation banner", () => {
    const html = renderToStaticMarkup(<WorktreeDiffBody diff={diff} workstream="w" agent="a" />);
    expect(html).toContain('data-file="src/a.ts"');
    expect(html).toMatch(/text-green-400">\+1</);
    expect(html).toContain("data-diff-viewer");
    expect(html).toContain("untracked (not in diff): notes.md");
    expect(html).toContain("Truncated (files)");
  });
  it("shows binary files and comment counts", () => {
    const comment: InlineComment = {
      id: "c1",
      sessionKey: "s",
      anchor: {
        type: "worktree",
        workstream: "w",
        agent: "a",
        path: "img.png",
        side: "new",
        lines: { start: 1, end: 1 },
        base: "HEAD",
        diffGeneratedAt: diff.generatedAt,
      },
      quote: "q",
      body: "why",
      kind: "question",
      createdAt: "x",
      state: "draft",
    };
    const html = renderToStaticMarkup(
      <WorktreeDiffBody
        diff={diff}
        workstream="w"
        agent="a"
        initialPath="img.png"
        comments={[comment]}
      />,
    );
    expect(html).toContain("binary file");
    expect(html).toContain("● 1");
    expect(renderFeedback([comment])).toContain("Revision: worktree vs HEAD");
  });
  it("shows the ± N files pill only with changes", () => {
    const pill = { files: 5, additions: 10, deletions: 2 };
    const html = renderToStaticMarkup(<Composer diffPill={pill} />);
    expect(html).toContain("± 5 files");
    expect(html).toContain("+10 −2");
    expect(renderToStaticMarkup(<Composer diffPill={{ ...pill, files: 0 }} />)).not.toContain("±");
    expect(renderToStaticMarkup(<Composer />)).not.toContain("±");
  });
});

describe("turn on another /tree branch", () => {
  const n = (id: string, parentId: string | null) => ({ ...user(id, 0), parentId });
  const t: ConversationTree = {
    sessionKey: "pi:b",
    harness: "pi",
    capability: "tree",
    resolution: "ctl",
    rootIds: ["r"],
    activeLeafId: "x2",
    branchPoints: [],
    nodes: {
      r: n("r", null),
      x1: n("x1", "r"),
      x2: n("x2", "x1"),
      y1: n("y1", "r"),
      y2: n("y2", "y1"),
    },
  };
  it("picks a leaf containing the turn, or null when already visible/unknown", () => {
    expect(leafForTurn(t, "y1", "x2")).toBe("y2");
    expect(leafForTurn(t, "x1", "x2")).toBeNull();
    expect(leafForTurn(t, "nope", "x2")).toBeNull();
  });
  it("`/` focuses search and stops propagation", () => {
    const calls: string[] = [];
    focusSearchOnSlash(
      { preventDefault: () => calls.push("prevent"), stopPropagation: () => calls.push("stop") },
      { focus: () => calls.push("focus") },
    );
    expect(calls).toEqual(["prevent", "stop", "focus"]);
  });
});
