import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SHORTCUT_SECTIONS, ShortcutHelp } from "../src/client/components/ShortcutHelp";
import {
  CHORD_MS,
  CHORD_TARGETS,
  chordStep,
  ESCAPE_ORDER,
  IDLE_CHORD,
  modalOpen,
} from "../src/client/lib/keys";
import { escapeOverlay } from "../src/client/lib/thread";

const src = (p: string) => readFileSync(`src/client/${p}`, "utf8");
const run = (keys: [string, number][]) => {
  let s = IDLE_CHORD;
  let view: string | undefined;
  for (const [k, t] of keys) {
    const r = chordStep(s, k, t);
    s = r.state;
    view = r.view;
  }
  return view;
};

describe("g-chords", () => {
  it("maps each second key to its tab", () => {
    expect(CHORD_TARGETS).toEqual({ n: "next", a: "agents", g: "graph", o: "goal" });
    for (const [k, v] of Object.entries(CHORD_TARGETS))
      expect(
        run([
          ["g", 0],
          [k, 100],
        ]),
      ).toBe(v);
  });
  it("times out after 1s", () => {
    expect(
      run([
        ["g", 0],
        ["n", CHORD_MS],
      ]),
    ).toBe("next");
    expect(
      run([
        ["g", 0],
        ["n", CHORD_MS + 1],
      ]),
    ).toBeUndefined();
  });
  it("plain g and bare letters never switch", () => {
    expect(run([["g", 0]])).toBeUndefined();
    expect(run([["n", 0]])).toBeUndefined();
    expect(run([["o", 0]])).toBeUndefined();
  });
  it("any other key disarms", () => {
    expect(
      run([
        ["g", 0],
        ["j", 10],
        ["n", 20],
      ]),
    ).toBeUndefined();
  });
  it("g g goes to graph, then a third g re-arms (no stuck state)", () => {
    expect(
      run([
        ["g", 0],
        ["g", 10],
      ]),
    ).toBe("graph");
    expect(
      run([
        ["g", 0],
        ["g", 10],
        ["g", 20],
        ["a", 30],
      ]),
    ).toBe("agents");
  });
  it("does not collide with view keys", () => {
    // Second keys must be free in every view handler.
    const second = Object.keys(CHORD_TARGETS).filter((k) => k !== "g");
    for (const f of [
      "views/ThreadView.tsx",
      "views/GraphView.tsx",
      "views/NextView.tsx",
      "views/AgentsView.tsx",
    ])
      for (const k of second) expect(src(f)).not.toContain(`e.key === "${k}"`);
  });
});

describe("modal guard", () => {
  it("detects help / palette dialogs", () => {
    expect(modalOpen({ querySelector: () => ({}) as Element })).toBe(true);
    expect(modalOpen({ querySelector: () => null })).toBe(false);
  });
  it("capture-phase handlers stand down while a modal is open", () => {
    for (const f of [
      "views/ThreadView.tsx",
      "components/ArtifactPreview.tsx",
      "components/ThreadDrawer.tsx",
      "components/PromptRail.tsx",
    ])
      expect(src(f)).toContain("modalOpen()");
  });
});

describe("Esc peel-off", () => {
  it("lists layers innermost first", () => {
    expect(ESCAPE_ORDER[0]).toBe("actions menu");
    expect(ESCAPE_ORDER.at(-1)).toBe("thread / task detail");
  });
  it("thread overlays: menu, then diff/drawer, then nothing (App closes thread)", () => {
    expect(escapeOverlay({ menuOpen: true, drawerOpen: true, tab: "diff" })).toBe("menu");
    expect(escapeOverlay({ menuOpen: false, drawerOpen: true, tab: "diff" })).toBe("diff");
    expect(escapeOverlay({ menuOpen: false, drawerOpen: true, tab: "outline" })).toBe("drawer");
    expect(escapeOverlay({ menuOpen: false, drawerOpen: false, tab: "outline" })).toBeNull();
  });
  it("composer Esc never traps focus", () => {
    expect(src("components/Composer.tsx")).toContain("e.currentTarget.blur()");
  });
});

describe("ShortcutHelp", () => {
  it("is organized by the six sections", () => {
    expect(SHORTCUT_SECTIONS.map((s) => s.title)).toEqual([
      "Global",
      "Navigation",
      "Graph",
      "Goal",
      "Thread",
      "Task",
    ]);
  });
  it("renders every section and row; closed renders nothing", () => {
    const html = renderToStaticMarkup(<ShortcutHelp open onClose={() => {}} />);
    for (const s of SHORTCUT_SECTIONS) {
      expect(html).toContain(`aria-label="${s.title}"`);
      for (const [k] of s.rows) expect(html).toContain(k);
    }
    expect(renderToStaticMarkup(<ShortcutHelp open={false} onClose={() => {}} />)).toBe("");
  });
  it("has no duplicate key within a section", () => {
    for (const s of SHORTCUT_SECTIONS) {
      const ks = s.rows.map((r) => r[0]);
      expect(new Set(ks).size).toBe(ks.length);
    }
  });
  // Each documented key must exist as a literal in the owning handler (1-to-1 guard).
  const handlers: Record<string, [string, string[]][]> = {
    Graph: [["views/GraphView.tsx", ['"/"', '"f"', '"0"', '"1"', '"+"', '"="', '"-"', '"Enter"']]],
    Goal: [
      ["views/GoalView.tsx", ['"j"', '"k"', '"Enter"', '" "', '"z"', '"u"', '"/"', '"Escape"']],
    ],
    Thread: [
      [
        "views/ThreadView.tsx",
        ['"Home"', '"G"', '"/"', '"\\\\"', '"1"', '"2"', '"3"', '"4"', '"d"', '"O"'],
      ],
      ["components/PromptRail.tsx", ['"["', '"]"']],
      ["components/Composer.tsx", ['"Enter"', '"Escape"']],
    ],
    Navigation: [
      ["lib/nav.ts", ['"j"', '"k"', '"G"', '"End"', '"Home"', '"0"']],
      ["views/NextView.tsx", ['"Enter"', '"/"', '"Escape"']],
      ["views/AgentsView.tsx", ['"Enter"', '"/"']],
      ["App.tsx", ['e.key !== "u"']],
    ],
    Task: [["views/TaskDetailView.tsx", ['"j"', '"k"', '"G"', '"Home"', '"r"', '"c"']]],
    Global: [["App.tsx", ['"?"', '"k"']]],
  };
  it("every documented handler key literal exists in its owning source", () => {
    for (const [section, files] of Object.entries(handlers)) {
      expect(SHORTCUT_SECTIONS.some((s) => s.title === section)).toBe(true);
      for (const [f, keys] of files) for (const k of keys) expect(src(f)).toContain(k);
    }
  });
  it("documents chords, Esc and palette", () => {
    const all = SHORTCUT_SECTIONS.flatMap((s) => s.rows.map((r) => r[0])).join("|");
    for (const k of ["g n", "g a", "g g", "g o", "⌘K", "?", "Esc", "Alt+[", "[ / ]", "Space"])
      expect(all).toContain(k);
  });
});
