import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BreadcrumbBar, DagContextStrip } from "../src/client/components/Breadcrumb";
import { ActorBadge, CheckChip, classifyActor, harnessMark } from "../src/client/components/Vocab";
import { AgentsView } from "../src/client/views/AgentsView";
import { edgeStyle } from "../src/client/views/GraphView";
import { NextView, nextShape } from "../src/client/views/NextView";
import type { AgentSummary, NextItem } from "../src/shared/types";

const next = (o: Partial<NextItem>): NextItem => ({
  id: "x",
  source: "mu",
  kind: "blocked",
  urgency: 1,
  title: "T",
  summary: "s",
  actions: [],
  updatedAt: "2026-11-26T08:00:00Z",
  ...o,
});

describe("vocab", () => {
  it("classifies the 6 actor kinds and never says 'you'", () => {
    expect(classifyActor(null).kind).toBe("unknown");
    expect(classifyActor("user").kind).toBe("literal_user");
    expect(classifyActor("reaper").kind).toBe("daemon");
    expect(classifyActor("pi:abc").kind).toBe("session");
    expect(classifyActor("mtrojer", "mtrojer")).toMatchObject({
      kind: "os_user",
      label: "mtrojer?",
    });
    expect(classifyActor("worker-1").kind).toBe("agent");
    const html = renderToStaticMarkup(<ActorBadge name="$USER" />);
    expect(html).toContain("◌");
    expect(html).toContain("$USER?");
    expect(html.toLowerCase()).not.toContain("you");
  });

  it("maps harness marks", () => {
    expect(["pi", "claude", "codex", "cursor", "pane_only"].map(harnessMark)).toEqual([
      "π",
      "✻",
      "◈",
      "↗",
      "▤",
    ]);
  });

  it("check chip prints glyph", () => {
    expect(renderToStaticMarkup(<CheckChip verdict="refused" />)).toContain("◇");
    expect(renderToStaticMarkup(<CheckChip verdict="refused" />)).toContain("⊘");
  });

  it("breadcrumb checks use ◇, not ⎇", () => {
    const link = { kind: "delegate", key: "d", label: "d1", status: "open", title: "d" };
    const html = renderToStaticMarkup(
      <DagContextStrip
        ctx={
          {
            task: { key: "w/t", id: "t", title: "t", status: "open" },
            workstream: "w",
            blockedBy: [],
            unblocks: [],
            delegates: [link],
            attempts: [],
          } as never
        }
      />,
    );
    expect(html).toContain("◇ checks:");
    expect(html).not.toContain("⎇");
    expect(renderToStaticMarkup(<BreadcrumbBar />)).toContain("standalone");
  });

  it("next distinguishes task, thread, combined", () => {
    const items = [
      next({ id: "a", taskKey: "w/a" }),
      next({ id: "b", sessionKey: "claude:u1" }),
      next({ id: "c", sessionKey: "pi:u2", taskKey: "w/c" }),
    ];
    expect(items.map(nextShape)).toEqual(["task", "thread", "combined"]);
    const html = renderToStaticMarkup(<NextView items={items} onOpen={() => {}} />);
    expect(html).toContain('data-shape="task"');
    expect(html).toContain("rounded-none");
    expect(html).toContain("◖");
    expect(html).toContain("✻");
    expect(html).toContain("data-live");
    expect(html).toContain('data-chip="task"');
    expect(html).toContain("▭");
  });

  it("agents show thread mark and harness avatar", () => {
    const a = {
      id: "1",
      name: "w1",
      source: "mu",
      harness: "codex",
      state: "busy",
    } as AgentSummary;
    const html = renderToStaticMarkup(<AgentsView agents={[a]} onOpen={() => {}} keysEnabled />);
    expect(html).toContain("◖");
    expect(html).toContain("◈");
  });
});

describe("recorded vs inferred styling", () => {
  it("draws judges and spawned edges solid", () => {
    expect(edgeStyle("judges")).toEqual({ stroke: "#a78bfa" });
    for (const k of ["judges", "spawned", "blocks"] as const)
      expect(edgeStyle(k)).not.toHaveProperty("strokeDasharray");
  });
  it("renders a working agent sky-blue with the live dot", () => {
    const a = {
      id: "w",
      name: "w1",
      harness: "pi",
      state: "working",
      source: "mu",
    } as AgentSummary;
    const html = renderToStaticMarkup(<AgentsView agents={[a]} onOpen={() => {}} keysEnabled />);
    expect(html).toContain("text-sky-300");
    expect(html).toContain("data-live");
  });
});
