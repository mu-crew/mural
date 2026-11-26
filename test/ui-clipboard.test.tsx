import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "../src/client/components/CopyButton";
import {
  copyImageFromUrl,
  copyText,
  extractPastedImages,
  formatTurnForCopy,
  hasPastedImage,
  MAX_PASTED_IMAGE_BYTES,
  MAX_PASTED_IMAGES,
  safeImageName,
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
  const dt = (files: File[], items: unknown[] = []) =>
    ({ files, items }) as unknown as DataTransfer;
  const png = (name = "p.png", body: BlobPart = "abc") =>
    new File([body], name, { type: "image/png" });

  it("returns nothing for null", async () => {
    expect(await extractPastedImages(null)).toEqual({ images: [], notice: null });
  });

  it("reads raster images and reports oversized ones", async () => {
    const text = new File(["abc"], "t.txt", { type: "text/plain" });
    const big = png("big.png", new Uint8Array(MAX_PASTED_IMAGE_BYTES + 1));
    const out = await extractPastedImages(dt([png(), text, big]));
    expect(out.images).toEqual([
      { name: "p.png", mimeType: "image/png", dataUrl: "data:image/png;base64,YWJj" },
    ]);
    expect(out.notice).toContain("big.png");
    expect(out.notice).toContain("256 KB");
  });

  it("rejects SVG and other non-raster image types", async () => {
    const svg = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    const out = await extractPastedImages(dt([svg]));
    expect(out.images).toEqual([]);
    expect(out.notice).toContain("unsupported type image/svg+xml");
  });

  it("falls back to dt.items when dt.files is empty", async () => {
    const f = png("item.png");
    const item = { kind: "file", type: "image/png", getAsFile: () => f };
    const out = await extractPastedImages(dt([], [item]));
    expect(out.images.map((i) => i.name)).toEqual(["item.png"]);
  });

  it("caps at 4 images (accounting for room) and says so", async () => {
    const six = Array.from({ length: 6 }, (_, i) => png(`${i}.png`));
    const out = await extractPastedImages(dt(six));
    expect(out.images).toHaveLength(MAX_PASTED_IMAGES);
    expect(out.notice).toContain("max 4 images");
    expect((await extractPastedImages(dt([png()]), 0)).images).toEqual([]);
  });

  it("sanitizes markdown-breaking characters in names", async () => {
    const out = await extractPastedImages(dt([png("a[1](x).png")]));
    expect(out.images[0]?.name).toBe("a_1__x_.png");
    expect(safeImageName("ok.png")).toBe("ok.png");
  });

  it("detects image pastes via files or items", () => {
    expect(hasPastedImage(dt([png()]))).toBe(true);
    expect(hasPastedImage(dt([], [{ kind: "file", type: "image/png" }]))).toBe(true);
    expect(hasPastedImage(dt([], [{ kind: "string", type: "text/plain" }]))).toBe(false);
    expect(hasPastedImage(null)).toBe(false);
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
