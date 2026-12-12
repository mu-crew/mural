// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseStackTrace, StackTrace } from "../src/client/components/ai-elements/stack-trace";
import { Terminal } from "../src/client/components/ai-elements/terminal";
import {
  type FileLinks,
  FileLinksContext,
  MarkdownBody,
  TaskLinksContext,
} from "../src/client/components/Markdown";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mount = async (node: React.ReactNode) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(node));
  return el;
};

describe("MarkdownBody (streamdown)", () => {
  it("repairs an unclosed fence mid-stream", () => {
    const h = renderToStaticMarkup(<MarkdownBody text={"intro\n\n```ts\nconst a = 1;"} />);
    expect(h).toContain("data-code-block");
    expect(h).toContain("const a = 1;");
    expect(h).not.toContain("```");
  });

  it("repairs an unclosed link and bold", () => {
    const h = renderToStaticMarkup(<MarkdownBody text={"see **bold and [lnk](https://x.io"} />);
    expect(h).toContain("<strong>");
    expect(h).not.toContain("**");
  });

  it("keeps task refs and file links clickable", () => {
    const files: FileLinks = { openFile: () => {}, openHtml: () => {} };
    const refs = { tokens: new Map([["up", "w/up"]]), titles: new Map([["w/up", "Up"]]) };
    const h = renderToStaticMarkup(
      <TaskLinksContext.Provider value={{ refs: refs as never, onOpen: () => {} }}>
        <FileLinksContext.Provider value={files}>
          <MarkdownBody text={"Blocked on `up`, see `src/a.ts:3` and [doc](docs/x.md)."} />
        </FileLinksContext.Provider>
      </TaskLinksContext.Provider>,
    );
    expect(h).toContain('data-task-ref="w/up"');
    expect(h).toContain('data-file-link="src/a.ts"');
    expect(h).toContain('data-file-link="docs/x.md"');
  });

  it("fires task and file link callbacks on click", async () => {
    const openFile = vi.fn();
    const onOpen = vi.fn();
    const refs = { tokens: new Map([["up", "w/up"]]), titles: new Map([["w/up", "Up"]]) };
    const el = await mount(
      <TaskLinksContext.Provider value={{ refs: refs as never, onOpen }}>
        <FileLinksContext.Provider value={{ openFile, openHtml: () => {} }}>
          <MarkdownBody text={"Blocked on `up`, see `src/a.ts:3` and [doc](docs/x.md)."} />
        </FileLinksContext.Provider>
      </TaskLinksContext.Provider>,
    );
    await act(async () => (el.querySelector("[data-task-ref]") as HTMLElement).click());
    expect(onOpen).toHaveBeenCalledWith("w/up", false);
    await act(async () => (el.querySelector('[data-file-link="src/a.ts"]') as HTMLElement).click());
    expect(openFile).toHaveBeenCalledWith(expect.objectContaining({ path: "src/a.ts", line: 3 }));
    await act(async () =>
      (el.querySelector('[data-file-link="docs/x.md"]') as HTMLElement).click(),
    );
    expect(openFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: "docs/x.md" }));
  });

  it("re-renders cleanly as streamed text grows through incomplete markdown", async () => {
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(<MarkdownBody text={"| a | b |\n|---|---|\n| 1"} />));
    expect(el.querySelector("table")).toBeTruthy();
    await act(async () => root.render(<MarkdownBody text={"**bold `co"} />));
    expect(el.textContent).not.toContain("**");
    await act(async () =>
      root.render(<MarkdownBody text={"```ts\nlet x = 1;\n```\n\nafter [l](https://a.io)"} />),
    );
    expect(el.querySelector("[data-code-block]")?.textContent).toContain("let x = 1;");
    expect(el.querySelector('a[href="https://a.io"]')).toBeTruthy();
  });

  it("resolves relative images against baseDir and renders fenced diffs", () => {
    const files: FileLinks = { openFile: () => {}, openHtml: () => {}, baseDir: "/r/docs" };
    const h = renderToStaticMarkup(
      <FileLinksContext.Provider value={files}>
        <MarkdownBody text={"![p](pic.png)\n\n```diff\n@@ -1 +1 @@\n-a\n+b\n```"} />
      </FileLinksContext.Provider>,
    );
    expect(h).toContain("%2Fr%2Fdocs%2Fpic.png");
    expect(h).toContain("data-diff-viewer");
    expect(h).not.toContain("data-code-block");
  });
});

describe("Terminal", () => {
  it("renders command, ANSI colour and exit badges", () => {
    const h = renderToStaticMarkup(
      <Terminal command="npm test" output={"\x1b[31mFAIL\x1b[0m ok"} exitCode={1} />,
    );
    expect(h).toContain("npm test");
    expect(h).toMatch(/<span style="color:#f38ba8[^"]*">FAIL<\/span>/);
    expect(h).not.toContain("\x1b");
    expect(h).toContain('data-exit-code="1"');
    expect(h).toContain('data-status="error"');
    expect(renderToStaticMarkup(<Terminal command="x" output="" exitCode={0} />)).toContain(
      'data-exit-code="0"',
    );
  });

  it("auto-expands on first output and has a compact mode", async () => {
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(<Terminal command="ls" output="" />));
    expect(el.querySelector("[data-terminal-output]")).toBeNull();
    expect(el.querySelector("[data-terminal-status=running]")).toBeTruthy();
    await act(async () => root.render(<Terminal command="ls" output="a.txt" />));
    expect(el.querySelector("[data-terminal-output]")?.textContent).toBe("a.txt");
    const c = renderToStaticMarkup(<Terminal output="hi" compact />);
    expect(c).toContain("data-compact");
    expect(c).not.toContain("$ ");
  });
});

const STACK = [
  "TypeError: boom",
  "    at run (/app/src/a.ts:10:5)",
  "    at Object.<anonymous> (/app/node_modules/vitest/dist/x.js:1:2)",
  "    at node:internal/process/task_queues:95:5",
  "    at /app/src/b.ts:3:1",
].join("\n");

describe("StackTrace", () => {
  it("parses title and classifies frames", () => {
    const p = parseStackTrace(STACK);
    expect(p.title).toBe("TypeError: boom");
    expect(p.frames.map((f) => f.internal)).toEqual([false, true, true, false]);
    expect(p.frames[0]?.ref).toEqual({ path: "/app/src/a.ts", line: 10, col: 5 });
  });

  it("parses async ESM file:// frames and Vitest ❯ frames", () => {
    const p = parseStackTrace(
      [
        "Error: x",
        "    at async file:///app/src/c.ts:10:2",
        "    at async run (file:///app/src/d.ts:4:7)",
        " ❯ src/e.test.ts:12:3",
      ].join("\n"),
    );
    expect(p.title).toBe("Error: x");
    expect(p.frames.map((f) => f.ref)).toEqual([
      { path: "/app/src/c.ts", line: 10, col: 2 },
      { path: "/app/src/d.ts", line: 4, col: 7 },
      { path: "src/e.test.ts", line: 12, col: 3 },
    ]);
    expect(p.frames.every((f) => !f.internal)).toBe(true);
  });

  it("collapses internal frames and calls onOpenFile for app frames", async () => {
    const onOpen = vi.fn();
    const el = await mount(<StackTrace text={STACK} onOpenFile={onOpen} />);
    expect(el.querySelectorAll("[data-frame=app]").length).toBe(2);
    expect(el.querySelectorAll("[data-frame=internal]").length).toBe(0);
    await act(async () => (el.querySelector("[data-file-link]") as HTMLElement).click());
    expect(onOpen).toHaveBeenCalledWith({ path: "/app/src/a.ts", line: 10, col: 5 });
    await act(async () => (el.querySelector("[data-stack-toggle]") as HTMLElement).click());
    expect(el.querySelectorAll("[data-frame=internal]").length).toBe(2);
  });

  it("wires clicks to FileLinksContext", async () => {
    const openFile = vi.fn();
    const el = await mount(
      <FileLinksContext.Provider value={{ openFile, openHtml: () => {} }}>
        <StackTrace text={STACK} />
      </FileLinksContext.Provider>,
    );
    await act(async () => (el.querySelector("[data-file-link]") as HTMLElement).click());
    expect(openFile).toHaveBeenCalled();
  });
});
