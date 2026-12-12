import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlacementBadge } from "../src/client/components/Badges";
import { CommandPalette, paletteText } from "../src/client/components/CommandPalette";
import { ShortcutHelp } from "../src/client/components/ShortcutHelp";
import { healthTone, TopBar } from "../src/client/components/TopBar";
import { fuzzyFilter, fuzzyScore } from "../src/client/lib/fuzzy";
import { navIndex } from "../src/client/lib/nav";
import { placementLabel } from "../src/client/lib/placement";
import { filterNext, NextView } from "../src/client/views/NextView";
import type { NextItem } from "../src/shared/types";

const t = "2026-11-26T08:00:00Z";
const item = (o: Partial<NextItem> & Pick<NextItem, "id" | "kind" | "source">): NextItem => ({
  urgency: 1,
  title: o.id,
  summary: `summary ${o.id}`,
  actions: ["open_task"],
  updatedAt: t,
  ...o,
});
const fixture: NextItem[] = [
  item({
    id: "m-blocked",
    source: "murmur",
    kind: "blocked",
    urgency: 5,
    actions: ["reply", "jump"],
  }),
  item({ id: "m-done", source: "murmur", kind: "done", urgency: 1, actions: ["jump"] }),
  item({ id: "mu-human", source: "mu", kind: "human_needed", urgency: 9 }),
  item({ id: "mu-refused", source: "mu", kind: "refused_delegate", urgency: 7 }),
  item({
    id: "both-blocked",
    source: "both",
    kind: "blocked",
    urgency: 6,
    actions: ["answer", "abort", "jump"],
    placement: { placement: "remote_loop", transport: "lease", hostName: "dev0" },
  }),
  item({ id: "mu-blocked", source: "mu", kind: "blocked", urgency: 3 }),
  item({ id: "mu-done", source: "mu", kind: "done", urgency: 2 }),
];

const html = (props: Partial<Parameters<typeof NextView>[0]> = {}) =>
  renderToStaticMarkup(<NextView items={fixture} onOpen={() => {}} {...props} />);

describe("filterNext", () => {
  it("sorts by urgency desc and includes all mu + murmur kinds", () => {
    const out = filterNext(fixture, {});
    expect(out.map((i) => i.id)).toEqual([
      "mu-human",
      "mu-refused",
      "both-blocked",
      "m-blocked",
      "mu-blocked",
      "mu-done",
      "m-done",
    ]);
    expect(new Set(out.map((i) => i.kind))).toEqual(
      new Set(["blocked", "done", "human_needed", "refused_delegate"]),
    );
  });
  it("filters by source (both matches either) and kind", () => {
    expect(filterNext(fixture, { source: "murmur" }).map((i) => i.id)).toEqual([
      "both-blocked",
      "m-blocked",
      "m-done",
    ]);
    expect(filterNext(fixture, { source: "mu", kind: "done" }).map((i) => i.id)).toEqual([
      "mu-done",
    ]);
  });
  it("fuzzy query", () => {
    expect(filterNext(fixture, { query: "refus" }).map((i) => i.id)).toEqual(["mu-refused"]);
  });
});

describe("NextView render", () => {
  it("renders badges and actions", () => {
    const out = html();
    expect(out.match(/data-testid="next-item"/g)).toHaveLength(7);
    expect(out).toContain("human need");
    expect(out).toContain("refused delegate");
    expect(out).toContain("remote loop · dev0 [lease]");
    expect(out).toContain('data-action="open_task"');
    expect(out).toContain('data-action="answer"');
    expect(out).toContain('data-action="abort"');
    expect(out).toContain('data-badge="source"');
  });
  it("applies initial filter and shows empty state", () => {
    const out = html({ initialFilter: { source: "mu", kind: "human_needed" } });
    expect(out.match(/data-testid="next-item"/g)).toHaveLength(1);
    expect(html({ items: [] })).toContain("Nothing needs you.");
  });
});

describe("helpers", () => {
  it("navIndex clamps j/k", () => {
    expect(navIndex("j", 0, 3)).toBe(1);
    expect(navIndex("j", 2, 3)).toBe(2);
    expect(navIndex("k", 0, 3)).toBe(0);
    expect(navIndex("k", 2, 3)).toBe(1);
    expect(navIndex("x", 0, 3)).toBeNull();
    expect(navIndex("j", 0, 0)).toBeNull();
  });
  it("fuzzy", () => {
    expect(fuzzyScore("gph", "Go to Graph")).not.toBeNull();
    expect(fuzzyScore("zzz", "Go to Graph")).toBeNull();
    expect(fuzzyFilter(["alpha", "beta"], "bt", (s) => s)).toEqual(["beta"]);
  });
  it("placementLabel", () => {
    expect(placementLabel(undefined)).toBe("local");
    expect(placementLabel({ placement: "remote_workspace", hostName: "dev0" })).toBe(
      "remote workspace · dev0",
    );
    expect(
      placementLabel({ placement: "remote_loop", hostName: "h", hostKind: "provisioned_host" }),
    ).toBe("remote loop · h [provisioned]");
    expect(renderToStaticMarkup(<PlacementBadge />)).toContain("local");
  });
});

describe("shell", () => {
  const ok = { status: "ok" as const };
  it("TopBar shows counts, pill and health", () => {
    const out = renderToStaticMarkup(
      <TopBar
        view="next"
        onView={() => {}}
        nextCount={4}
        graphCount={2}
        health={{ mu: ok, murmur: ok }}
        reconnecting
        onPalette={() => {}}
      />,
    );
    expect(out).toContain("Next (4)");
    expect(out).toContain("Graph (2)");
    expect(out).toContain("Reconnecting…");
    expect(out).toContain("bg-green-500");
  });
  it("healthTone", () => {
    expect(healthTone(ok, { status: "io_error" })).toBe("bg-red-500");
    expect(healthTone(ok, { status: "not_initialized" })).toBe("bg-orange-400");
  });
  it("palette and help render only when open", () => {
    const items = [{ id: "a", label: "Go to Graph", hint: "view", run: () => {} }];
    expect(
      renderToStaticMarkup(<CommandPalette open={false} items={items} onClose={() => {}} />),
    ).toBe("");
    const open = renderToStaticMarkup(<CommandPalette open items={items} onClose={() => {}} />);
    expect(open).toContain("Go to Graph");
    expect(paletteText(items[0] as (typeof items)[0])).toContain("view");
    expect(renderToStaticMarkup(<ShortcutHelp open={false} onClose={() => {}} />)).toBe("");
    expect(renderToStaticMarkup(<ShortcutHelp open onClose={() => {}} />)).toContain(
      "Command palette",
    );
  });
});

describe("snapshot stream", () => {
  it("receives named `event: snapshot` frames", async () => {
    const { subscribeSnapshots } = await import("../src/client/hooks/useMuralSnapshot");
    const listeners: Record<string, (e: MessageEvent) => void> = {};
    const es = {
      addEventListener: ((t: string, fn: (e: MessageEvent) => void) => {
        listeners[t] = fn;
      }) as EventSource["addEventListener"],
      close: () => {},
      onopen: null,
      onmessage: null,
      onerror: null,
    };
    const got: unknown[] = [];
    subscribeSnapshots(
      es,
      (s) => got.push(s),
      () => {},
    );
    listeners.snapshot?.({ data: '{"next":[]}' } as MessageEvent);
    expect(got).toEqual([{ next: [] }]);
  });
});

describe("Next actions", () => {
  it("findAgent matches sessionKey or id", async () => {
    const { lookupAgent: findAgent } = await import("../src/client/App");
    const agents = [{ id: "a1", sessionKey: "sk1" }] as never[];
    expect(findAgent(agents, "sk1")?.id).toBe("a1");
    expect(findAgent(agents, "a1")?.id).toBe("a1");
    expect(findAgent(agents, "zz")).toBeUndefined();
  });
  it("plans jump/abort/open_task without raw pane ids", async () => {
    const { planNextAction } = await import("../src/client/App");
    const base = item({ id: "x", kind: "blocked", source: "murmur" });
    const it = { ...base, jumpTarget: "sess:1.0", taskKey: "ws/t" };
    expect(planNextAction(it, "jump")).toEqual({
      kind: "post",
      path: "jump",
      body: { jumpTarget: "sess:1.0" },
    });
    expect(planNextAction({ ...it, jumpTarget: undefined }, "jump")).toBeNull();
    const target = { kind: "murmur" as const, jumpTarget: "sess:1.0" };
    expect(planNextAction(it, "abort", target)).toEqual({
      kind: "post",
      path: "abort",
      body: { target },
    });
    expect(planNextAction(it, "open_task")).toEqual({ kind: "open_task" });
    expect(planNextAction(it, "reply")).toEqual({ kind: "open" });
  });
});
