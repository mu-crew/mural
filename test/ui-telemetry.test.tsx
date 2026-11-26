import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cleanGlanceForWeb } from "../src/client/components/AnsiText";
import { fmtTokens, shortCwd, TelemetryStrip } from "../src/client/components/TelemetryStrip";
import { telemetryOf } from "../src/server/projector";

describe("telemetry strip", () => {
  it("shortens cwd and tokens", () => {
    expect(shortCwd("/Users/me/x/y")).toBe("~/x/y");
    expect(shortCwd("/srv/x")).toBe("/srv/x");
    expect(fmtTokens(950)).toBe("950");
    expect(fmtTokens(12_345)).toBe("12k");
    expect(fmtTokens(2_500_000)).toBe("2.5M");
  });

  it("renders the single line", () => {
    const html = renderToStaticMarkup(
      <TelemetryStrip
        telemetry={{
          cwd: "/Users/me/repo",
          provider: "anthropic",
          model: "opus",
          effort: "high",
          contextPct: 42.4,
          contextWindow: 200000,
          cacheRead: 1500,
          cacheWrite: 20,
          costTotal: 1.234,
        }}
      />,
    );
    for (const s of ["~/repo", "anthropic/opus", "high", "42%", "/200k", "R1.5k", "W20", "$1.23"])
      expect(html).toContain(s);
    expect(renderToStaticMarkup(<TelemetryStrip />)).toBe("");
  });

  it("projects pane fields", () => {
    const pane = {
      model: "m",
      provider: "p",
      effort: null,
      context_pct: 10,
      context_tokens: null,
      context_window: 1000,
      usage: { cache_read: 1, cache_write: 2, cost_total: 0.5 },
    } as never;
    expect(telemetryOf(pane, "/w")).toEqual({
      cwd: "/w",
      model: "m",
      provider: "p",
      contextPct: 10,
      contextWindow: 1000,
      cacheRead: 1,
      cacheWrite: 2,
      costTotal: 0.5,
    });
    expect(telemetryOf(undefined, null)).toBeUndefined();
  });

  it("strips pi's footer from glance", () => {
    const g = "hello\nworld\n\n~/repo (main)\n↑12k ↓3k R45k W2k $0.123 12.3%/200k\n";
    expect(cleanGlanceForWeb(g)).toBe("hello\nworld");
    expect(cleanGlanceForWeb("~/keep\nplain")).toBe("~/keep\nplain");
  });
});
