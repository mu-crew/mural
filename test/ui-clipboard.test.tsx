import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "../src/client/components/CopyButton";
import {
  copyImageFromUrl,
  copyText,
  extractPastedImages,
  formatTurnForCopy,
  MAX_PASTED_IMAGE_BYTES,
} from "../src/client/lib/clipboard";
import type { TurnNode } from "../src/shared/types";

afterEach(() => vi.unstubAllGlobals());

const turn = (p: Partial<TurnNode>): TurnNode => ({
  id: "t",
  parentId: null,
  role: "assistant",
  text: "",
  headings: [],
  toolCalls: [],
  timestamp: "",
  ...p,
});

describe("copyText", () => {
  it("uses the Clipboard API", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("hi")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hi");
  });

  it("falls back to execCommand when the API rejects", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    const ta = { setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn(), style: {}, value: "" };
    const execCommand = vi.fn().mockReturnValue(true);
    vi.stubGlobal("document", {
      createElement: () => ta,
      body: { appendChild: vi.fn() },
      activeElement: null,
      execCommand,
    });
    expect(await copyText("x")).toBe(true);
    expect(ta.value).toBe("x");
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("returns false with no clipboard and no document", async () => {
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("document", undefined);
    expect(await copyText("x")).toBe(false);
  });
});

describe("copyImageFromUrl", () => {
  it("writes a PNG ClipboardItem", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const blob = new Blob(["x"], { type: "image/png" });
    vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } });
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(public items: Record<string, Blob>) {}
      },
    );
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => blob }));
    expect(await copyImageFromUrl("/a.png")).toBe(true);
    expect(write.mock.calls[0]?.[0][0].items["image/png"]).toBe(blob);
  });

  it("falls back to copying the URL without ClipboardItem", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyImageFromUrl("/a.png")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("/a.png");
  });
});

describe("formatTurnForCopy", () => {
  it("renders prose, tool summaries, diffs and errors as markdown", () => {
    const md = formatTurnForCopy(
      turn({
        text: "Done.\n",
        toolCalls: [
          {
            name: "edit",
            summary: "a.ts",
            diffs: [{ path: "a.ts", format: "unified", hunks: "@@ -1 +1 @@\n-a\n+b\n" }],
          },
          { name: "bash", summary: "npm test", isError: true, output: "boom" },
          { name: "read", summary: "b.ts", output: "noisy output" },
        ],
      }),
    );
    expect(md).toBe(
      "Done.\n\n**edit** a.ts\n\na.ts\n```diff\n@@ -1 +1 @@\n-a\n+b\n```\n\n**bash** npm test (error)\n\n```\nboom\n```\n\n**read** b.ts",
    );
  });

  it("widens fences around embedded backticks", () => {
    const md = formatTurnForCopy(
      turn({
        toolCalls: [{ name: "bash", isError: true, output: "```\nx\n```" }],
      }),
    );
    expect(md).toContain("````\n```\nx\n```\n````");
  });
});

describe("extractPastedImages", () => {
  const dt = (files: File[]) => ({ files }) as unknown as DataTransfer;

  it("returns [] for null", async () => {
    expect(await extractPastedImages(null)).toEqual([]);
  });

  it("reads images, skipping non-images and oversized files", async () => {
    const ok = new File(["abc"], "p.png", { type: "image/png" });
    const text = new File(["abc"], "t.txt", { type: "text/plain" });
    const big = new File([new Uint8Array(MAX_PASTED_IMAGE_BYTES + 1)], "big.png", {
      type: "image/png",
    });
    const out = await extractPastedImages(dt([ok, text, big]));
    expect(out).toEqual([
      { name: "p.png", mimeType: "image/png", dataUrl: "data:image/png;base64,YWJj" },
    ]);
  });
});

describe("CopyButton", () => {
  it("renders an accessible icon button", () => {
    const html = renderToStaticMarkup(<CopyButton text="x" label="Copy turn" />);
    expect(html).toContain('aria-label="Copy turn"');
    expect(html).toContain("<svg");
    expect(html).not.toContain("Copied");
  });
});
