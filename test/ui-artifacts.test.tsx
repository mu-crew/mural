import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ArtifactPreviewBody, HtmlPreview } from "../src/client/components/ArtifactPreview";
import { type FileLinks, FileLinksContext, MarkdownBody } from "../src/client/components/Markdown";
import { ArtifactsPanel, DRAWER_TABS, ThreadDrawer } from "../src/client/components/ThreadDrawer";
import {
  collectArtifacts,
  type FileInfo,
  loadFileInfo,
  toolPath,
} from "../src/client/lib/artifacts";
import {
  dirOf,
  joinRel,
  parseFileRef,
  splitLinks,
  splitLinksAndTasks,
  withBase,
} from "../src/client/lib/links";
import type { ConversationTree, TurnNode } from "../src/shared/types";

const files: FileLinks = { openFile: vi.fn(), openHtml: vi.fn() };
const md = (text: string, ctx: FileLinks | null = files) =>
  renderToStaticMarkup(
    <FileLinksContext.Provider value={ctx}>
      <MarkdownBody text={text} />
    </FileLinksContext.Provider>,
  );

describe("splitLinks", () => {
  it("detects urls, md links and file paths with positions", () => {
    const parts = splitLinks(
      "see https://a.dev/x?y=1, [doc](docs/x.md) and src/a.ts:12:3 plus ~/n/report.html. /abs/p/q.py",
    );
    expect(parts.filter((p) => typeof p !== "string")).toEqual([
      { type: "url", text: "https://a.dev/x?y=1", href: "https://a.dev/x?y=1" },
      { type: "file", text: "doc", path: "docs/x.md" },
      { type: "file", text: "src/a.ts:12:3", path: "src/a.ts", line: 12, col: 3 },
      { type: "file", text: "~/n/report.html", path: "~/n/report.html" },
      { type: "file", text: "/abs/p/q.py", path: "/abs/p/q.py" },
    ]);
    expect(parts.join("")).toContain(", ");
  });

  it("does not link prose lookalikes or url internals", () => {
    expect(splitLinks("v1.2.3 e.g. foo.bar and a.ts.bak")).toEqual([
      "v1.2.3 e.g. foo.bar and a.ts.bak",
    ]);
    const [u] = splitLinks("https://x.com/a/b.ts") as { type: string }[];
    expect(splitLinks("https://x.com/a/b.ts")).toHaveLength(1);
    expect(u?.type).toBe("url");
    expect(splitLinks("[x](javascript:alert(1))")).toEqual(["[x](javascript:alert(1))"]);
  });

  it("trims trailing punctuation and unbalanced parens from urls", () => {
    expect(splitLinks("(see https://a.dev/x).")[1]).toMatchObject({ href: "https://a.dev/x" });
  });

  it("parseFileRef takes a whole string", () => {
    expect(parseFileRef("report.html")).toEqual({ path: "report.html" });
    expect(parseFileRef("src/a.ts:7")).toEqual({ path: "src/a.ts", line: 7 });
    expect(parseFileRef("hello world")).toBeNull();
  });

  it("composes with task refs", () => {
    const parts = splitLinksAndTasks("fix task_a in src/a.ts", new Map([["task_a", "ws/task_a"]]));
    expect(parts).toContainEqual({ ref: "task_a", taskKey: "ws/task_a" });
    expect(parts).toContainEqual(expect.objectContaining({ type: "file", path: "src/a.ts" }));
  });
});

describe("splitLinks false positives", () => {
  const linked = (t: string) =>
    splitLinks(t).filter((p) => typeof p !== "string" && p.type === "file").length;
  it.each([
    "console.log",
    "res.json",
    "process.env",
    "import.meta.env",
    "mutex.lock",
    "Node.js",
    "docs.rs",
    "bun.sh",
    "a.c",
    "foo.ts(x)",
    "user@host.md",
  ])("does not link %s", (t) => {
    expect(linked(`see ${t} here`)).toBe(0);
    expect(parseFileRef(t)).toBeNull();
  });
  it.each(["src/a.ts:12", "docs/x.md", "./report.html", "~/notes.md", "report.html"])(
    "links %s",
    (t) => {
      expect(linked(`see ${t} here`)).toBe(1);
      expect(parseFileRef(t)).not.toBeNull();
    },
  );
  it("malformed href renders plain text", () => {
    expect(md("[x](%E0%A4%A)")).toContain("<span>x</span>");
  });
});

describe("Markdown links", () => {
  it("http links open a new tab with noopener", () => {
    const h = md("[x](https://a.dev) and https://b.dev/p");
    expect(h.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(2);
  });

  it("linkifies file paths in prose, inline code and md links", () => {
    const h = md("edit src/a.ts:3 then `docs/x.md` and [r](report.html)");
    expect(h).toContain('data-file-link="src/a.ts"');
    expect(h).toContain('data-file-link="docs/x.md"');
    expect(h).toContain('data-file-link="report.html"');
  });

  it("without a preview context paths stay text and unsafe hrefs have no link", () => {
    const h = md("edit src/a.ts [x](javascript:alert(1))", null);
    expect(h).not.toContain("data-file-link");
    expect(h).not.toContain("javascript:");
  });

  it("fenced html gets Open full", () => {
    expect(md("```html\n<b>hi</b>\n```")).toContain("data-open-full-html");
    expect(md("```ts\nconst a = 1\n```")).not.toContain("data-open-full-html");
  });
});

const turn = (id: string, o: Partial<TurnNode> = {}): TurnNode => ({
  id,
  parentId: null,
  role: "assistant",
  text: "",
  headings: [],
  toolCalls: [],
  timestamp: "2026-11-26T08:00:00Z",
  ...o,
});
const tree = (nodes: TurnNode[]): ConversationTree => ({
  sessionKey: "s",
  harness: "pi",
  capability: "tree",
  resolution: {} as ConversationTree["resolution"],
  rootIds: [],
  activeLeafId: null,
  branchPoints: [],
  nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
});
const call = (name: string, path: string) => ({ name, input: JSON.stringify({ path }) });

describe("artifacts", () => {
  it("toolPath reads write/edit/read inputs", () => {
    expect(toolPath(call("write", "a.md"))).toEqual({ path: "a.md", source: "write" });
    expect(toolPath({ name: "Read", input: '{"file_path":"/x/y.ts"}' })).toEqual({
      path: "/x/y.ts",
      source: "read",
    });
    expect(toolPath(call("bash", "a.md"))).toBeNull();
  });

  it("collectArtifacts: newest first, deduped, html pinned", () => {
    const t = tree([
      turn("t1", { toolCalls: [call("write", "old.ts"), call("write", "dup.ts")] }),
      turn("t2", { toolCalls: [call("write", "report.html")], text: "see src/b.ts" }),
      turn("t3", {
        toolCalls: [call("edit", "dup.ts")],
        text: "```html\n<p>x</p>\n```",
      }),
      turn("t4", { toolCalls: [call("read", "new.md")], htmlArtifacts: [{ html: "<i/>" }] }),
    ]);
    const a = collectArtifacts(t);
    expect(a.map((x) => [x.path, x.source])).toEqual([
      ["html-block:t4#0", "html_block"],
      ["html-block:t3#0", "html_block"],
      ["report.html", "write"],
      ["new.md", "read"],
      ["dup.ts", "edit"],
      ["src/b.ts", "link"],
      ["old.ts", "write"],
    ]);
    expect(a[2]?.kind).toBe("html");
  });

  it("ArtifactsPanel lists with kind icons and drawer has the tab", () => {
    const h = renderToStaticMarkup(
      <ArtifactsPanel
        artifacts={[
          { path: "r.html", kind: "html", source: "write", turnId: "t" },
          { path: "a.ts", kind: "code", source: "edit", turnId: "t" },
        ]}
      />,
    );
    expect(h).toContain('data-artifact-ref="r.html"');
    expect(h).toContain("🌐");
    expect(h).toContain("📄");
    expect(DRAWER_TABS.map((t) => t.id)).toContain("artifacts");
    const d = renderToStaticMarkup(
      <ThreadDrawer
        open
        tab="artifacts"
        onTab={() => {}}
        onClose={() => {}}
        outline={[]}
        onJump={() => {}}
        taskKey={null}
        graph={undefined}
        artifacts={[{ path: "r.html", kind: "html", source: "write", turnId: "t" }]}
      />,
    );
    expect(d).toContain("data-artifacts");
  });
});

const info = (o: Partial<FileInfo>): FileInfo => ({
  path: "/w/f",
  kind: "code",
  size: 10,
  mime: "text/plain",
  truncated: false,
  rawUrl: "/artifact/r1/f",
  ...o,
});

describe("ArtifactPreviewBody", () => {
  it("html file: sandboxed /artifact src (relative assets resolve), no same-origin, toggle, new-tab link", () => {
    const h = renderToStaticMarkup(
      <ArtifactPreviewBody
        info={info({
          kind: "html",
          path: "/w/r.html",
          text: "<h1>R</h1>",
          rawUrl: "/artifact/r1/r.html",
        })}
      />,
    );
    expect(h).toContain('sandbox="allow-scripts"');
    expect(h).not.toContain("allow-same-origin");
    expect(h).toContain('src="/artifact/r1/r.html"');
    expect(h).not.toContain("srcDoc=");
    expect(h).toContain('data-html-mode="source"');
    expect(h).toContain('href="/artifact/r1/r.html"');
    expect(h).toContain('rel="noopener noreferrer"');
  });

  it("html source mode shows code", () => {
    expect(renderToStaticMarkup(<HtmlPreview html="<b/>" title="t" />)).toContain("<iframe");
  });

  it("inline HTML (no file) still uses a sandboxed srcdoc", () => {
    const h = renderToStaticMarkup(<HtmlPreview html="<h1>R</h1>" title="t" />);
    expect(h).toContain("srcDoc=");
    expect(h).toContain('sandbox="allow-scripts"');
    expect(h).not.toContain("allow-same-origin");
  });

  it("code: line numbers and highlighted line", () => {
    const h = renderToStaticMarkup(
      <ArtifactPreviewBody info={info({ text: "a\nb\nc", lang: "ts" })} line={2} />,
    );
    expect(h).toContain('data-line="3"');
    expect(h).toMatch(/data-line="2"[^>]*bg-yellow-500/);
  });

  it("markdown renders GFM cleanly (comment action lives in ArtifactPreview header menu)", () => {
    const base = info({ kind: "markdown", text: "# Hi\n\n- [x] done" });
    const h = renderToStaticMarkup(<ArtifactPreviewBody info={base} />);
    expect(h).toContain("data-md-preview");
    expect(h).toContain("<h1>Hi</h1>");
    expect(h).not.toContain("comment-artifact");
  });

  it("image, binary and truncated fall back sensibly", () => {
    expect(renderToStaticMarkup(<ArtifactPreviewBody info={info({ kind: "image" })} />)).toContain(
      'src="/artifact/r1/f"',
    );
    const b = renderToStaticMarkup(
      <ArtifactPreviewBody info={info({ kind: "binary", size: 5 })} />,
    );
    expect(b).toContain("data-artifact-fallback");
    expect(b).toContain("Open in new tab");
    expect(renderToStaticMarkup(<ArtifactPreviewBody info={info({ kind: "code" })} />)).toContain(
      "data-artifact-fallback",
    );
  });
});

describe("loadFileInfo", () => {
  const res = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("requests /api/files with path and session", async () => {
    const f = res(200, info({}));
    const r = await loadFileInfo("src/a b.ts", "s/1", f);
    expect(r.state).toBe("ok");
    expect(f).toHaveBeenCalledWith("/api/files?path=src%2Fa%20b.ts&session=s%2F1");
  });

  it("404/403/network errors become plain notices", async () => {
    expect(await loadFileInfo("x", "s", res(404, { error: "no such file" }))).toEqual({
      state: "notice",
      message: "Not found: no such file",
    });
    expect(await loadFileInfo("x", "s", res(403, { error: "outside root" }))).toMatchObject({
      state: "notice",
      message: "Access denied: outside root",
    });
    const boom = vi.fn(async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    expect(await loadFileInfo("x", "s", boom)).toMatchObject({ state: "notice" });
  });
});

describe("doc-relative link helpers", () => {
  it("parses ./ and ../ hrefs as file refs", () => {
    expect(parseFileRef("./peer.md")?.path).toBe("./peer.md");
    expect(parseFileRef("../src/auth.ts:7")).toMatchObject({ path: "../src/auth.ts", line: 7 });
  });
  it("attaches the doc dir only to relative refs", () => {
    expect(withBase({ path: "./x.md" }, "/r/docs")).toEqual({ path: "./x.md", base: "/r/docs" });
    expect(withBase({ path: "/abs/x.md" }, "/r/docs")).toEqual({ path: "/abs/x.md" });
    expect(withBase({ path: "~/x.md" }, "/r/docs")).toEqual({ path: "~/x.md" });
  });
  it("joins relative image paths against the doc dir", () => {
    expect(dirOf("/r/docs/spec.md")).toBe("/r/docs");
    expect(joinRel("/r/docs", "../img/a.png")).toBe("/r/img/a.png");
    expect(joinRel("/r/docs", "./a.png")).toBe("/r/docs/a.png");
  });
});
