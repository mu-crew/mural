import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BranchSwitcher, branchOptions } from "../src/client/components/BranchSwitcher";
import { Composer, composerMode, HISTORICAL_BANNER } from "../src/client/components/Composer";
import { DiffViewer } from "../src/client/components/DiffViewer";
import { HtmlArtifactFrame } from "../src/client/components/HtmlArtifactFrame";
import { MarkdownBody } from "../src/client/components/Markdown";
import { describeResult } from "../src/client/lib/api";
import { collapseContext, parseUnified, segments, toSplit, wordDiff } from "../src/client/lib/diff";
import { highlight } from "../src/client/lib/highlight";
import { assetSrc, imageSrc, pathTo, turnMatches } from "../src/client/lib/thread";
import { TaskDetailView } from "../src/client/views/TaskDetailView";
import { ThreadView } from "../src/client/views/ThreadView";
import type { ConversationTree, InlineComment, TaskDetail, TurnNode } from "../src/shared/types";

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
    expect(html).toContain("+1");
    expect(html).toContain("split");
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
    const html = renderToStaticMarkup(<MarkdownBody text={tree.nodes.a1!.text} />);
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
    expect(html).toContain("active");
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
    expect(describeResult({ ok: false, code: "no_client" }, { jumpTarget: "%3" }).text).toContain(
      "tmux attach -t %3",
    );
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
    expect(turnMatches(tree.nodes.u1!, "FIX")).toBe(true);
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
