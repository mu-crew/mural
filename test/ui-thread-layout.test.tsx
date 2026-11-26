import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PastedImagePills, withImageRefs } from "../src/client/components/PastedImages";
import { diffStats, rowDuration, toolTarget, toolVerb } from "../src/client/lib/work-runs";

describe("tool row helpers", () => {
  it("counts +/- lines excluding file headers", () => {
    expect(
      diffStats([{ path: "a", format: "unified", hunks: "--- a\n+++ a\n@@\n-x\n+y\n+z" }]),
    ).toEqual({
      add: 2,
      del: 1,
    });
  });
  it("maps verbs, falling through to the raw name", () => {
    expect(toolVerb("bash")).toBe("ran");
    expect(toolVerb("weird_tool")).toBe("weird_tool");
  });
  it("derives a target and duration", () => {
    expect(toolTarget({ name: "read", input: '{"path":"src/a.ts"}' })).toBe("src/a.ts");
    expect(toolTarget({ name: "x", summary: "s" })).toBe("s");
    expect(rowDuration(140)).toBe("140 ms");
  });
});

describe("pasted images", () => {
  const img = { name: "p.png", mimeType: "image/png", dataUrl: "data:image/png;base64,AA" };
  it("appends markdown refs and renders pills", () => {
    expect(withImageRefs("hi", [img])).toBe("hi\n\n![p.png](data:image/png;base64,AA)");
    expect(withImageRefs("hi", [])).toBe("hi");
    expect(renderToStaticMarkup(<PastedImagePills images={[img]} onRemove={() => {}} />)).toContain(
      'data-pasted-image="p.png"',
    );
  });
});
