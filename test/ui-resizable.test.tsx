import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clampWidth,
  DEFAULT_WIDTH,
  loadWidth,
  maxWidthFor,
  ResizablePanel,
  saveWidth,
} from "../src/client/components/ResizablePanel";

afterEach(() => vi.unstubAllGlobals());

function stubStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  });
  return m;
}

describe("ResizablePanel width helpers", () => {
  it("clamps to 320..min(1200, 90vw)", () => {
    expect(maxWidthFor(2000)).toBe(1200);
    expect(maxWidthFor(1000)).toBe(900);
    expect(clampWidth(100, 1440)).toBe(320);
    expect(clampWidth(5000, 1440)).toBe(1200);
    expect(clampWidth(5000, 1000)).toBe(900);
    expect(clampWidth(500, 300)).toBe(320);
  });

  it("persists per storageKey and clamps on load", () => {
    const m = stubStorage();
    saveWidth("a", 640);
    expect(m.get("mural.panel.a")).toBe("640");
    expect(loadWidth("a", 1440)).toBe(640);
    expect(loadWidth("b", 1440)).toBe(DEFAULT_WIDTH);
    m.set("mural.panel.c", "99999");
    expect(loadWidth("c", 1440)).toBe(1200);
    m.set("mural.panel.d", "junk");
    expect(loadWidth("d", 1440)).toBe(DEFAULT_WIDTH);
  });
});

describe("ResizablePanel markup", () => {
  it("renders slots, separator, expand and collapse", () => {
    stubStorage({ "mural.panel.k": "700" });
    const html = renderToStaticMarkup(
      <ResizablePanel
        storageKey="k"
        title="My title"
        headerActions={<button type="button">act</button>}
        onClose={() => {}}
      >
        <p>body</p>
      </ResizablePanel>,
    );
    expect(html).toContain("My title");
    expect(html).toContain(">act<");
    expect(html).toContain("<p>body</p>");
    expect(html).toContain('role="separator"');
    expect(html).toContain("cursor-col-resize");
    expect(html).toContain("width:700px");
    expect(html).toContain('aria-label="Expand panel"');
    expect(html).toContain('aria-label="Collapse panel"');
  });

  it("omits collapse without onClose", () => {
    stubStorage();
    const html = renderToStaticMarkup(<ResizablePanel storageKey="k">x</ResizablePanel>);
    expect(html).not.toContain("Collapse panel");
  });
});

describe("ResizablePanel sidebar back", () => {
  it("renders a ← back button only when onBack is given", () => {
    const withBack = renderToStaticMarkup(
      <ResizablePanel storageKey="t" title="x" onBack={() => {}}>
        body
      </ResizablePanel>,
    );
    const without = renderToStaticMarkup(
      <ResizablePanel storageKey="t" title="x">
        body
      </ResizablePanel>,
    );
    expect(withBack).toContain('data-action="panel-back"');
    expect(without).not.toContain('data-action="panel-back"');
  });
});
