import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PastedImagePills } from "../src/client/components/PastedImages";
import { SHORTCUT_SECTIONS } from "../src/client/components/ShortcutHelp";

const src = (p: string) => readFileSync(`src/client/${p}`, "utf8");

describe("review fixes (source-level guards; no DOM env)", () => {
  it("ResizablePanel resyncs width on key change and guards pointerdown", () => {
    const s = src("components/ResizablePanel.tsx");
    expect(s).toMatch(
      /setSaved\(loadWidth\(storageKey, vw\(\), defaultWidth\)\)[\s\S]*\[storageKey, defaultWidth\]/,
    );
    expect(s).toContain("e.button !== 0");
    expect(s.indexOf("cleanup.current?.();\n    const startX")).toBeGreaterThan(0);
  });

  it("ArtifactPreview fills height and Esc closes only the menu", () => {
    const s = src("components/ArtifactPreview.tsx");
    expect(s).toContain("flex h-full min-h-0");
    expect(s).toContain("useDismiss(menuOpen, menuRoot, () => setMenuOpen(false))");
    const h = src("lib/useEscapeCapture.ts");
    expect(h).toContain("stopImmediatePropagation");
    expect(h).toContain('addEventListener("keydown", onKey, true)');
  });

  it("PromptRail scrolls, dismisses popovers, and positions them fixed", () => {
    const s = src("components/PromptRail.tsx");
    expect(s).toContain("overflow-y-auto");
    expect(s).toContain("useEscapeCapture(popOpen, closePops)");
    expect(s).toContain("getBoundingClientRect");
    expect(s).toContain('document.addEventListener("mousedown"');
    expect(s).not.toContain("absolute right-8 top-0 z-30");
  });

  it("no bare `g` in Thread/Goal views; help matches", () => {
    expect(src("views/ThreadView.tsx")).not.toContain('e.key === "g"');
    expect(src("views/GoalView.tsx")).not.toContain('e.key === "g"');
    const rows = SHORTCUT_SECTIONS.filter(
      (x) => x.title !== "Global" && x.title !== "Navigation",
    ).flatMap((x) => x.rows.map((r) => r[0]));
    expect(rows).not.toContain("g");
    expect(rows).not.toContain("g / u");
    expect(rows).toContain("Home");
  });

  it("CommandPalette captures Esc; Answer input and CommentBox handle Esc", () => {
    expect(src("components/CommandPalette.tsx")).toContain("useEscapeCapture(open, onClose)");
    const c = src("components/Composer.tsx");
    expect(c).toMatch(/Escape"\) e\.currentTarget\.blur\(\)/);
    // CommentBox is an Esc layer (escape stack), so Esc cancels from any focus inside it.
    expect(c).toContain("useEscapeCapture(true, onCancel)");
  });

  it("paste keeps text for mixed pastes", () => {
    const s = src("components/PastedImages.tsx");
    expect(s).toContain('if (!dt.getData("text/plain")) e.preventDefault()');
  });

  it("paste notice renders as an alert", () => {
    const html = renderToStaticMarkup(
      <PastedImagePills images={[]} onRemove={() => {}} notice="Image not attached — x" />,
    );
    expect(html).toContain("data-paste-notice");
    expect(html).toContain("Image not attached");
  });

  it("Split Peek passes live telemetry to ThreadView", () => {
    const g = src("views/GoalView.tsx");
    expect(g).toContain("a.sessionKey === peek.sessionKey || a.id === peek.sessionKey");
    expect(g).toContain("telemetry={peekAgent?.telemetry}");
  });
});
