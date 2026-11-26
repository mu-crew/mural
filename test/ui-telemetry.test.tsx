import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cleanGlanceForWeb } from "../src/client/components/AnsiText";
import { fmtTokens, shortCwd, TelemetryStrip } from "../src/client/components/TelemetryStrip";
import { telemetryOf } from "../src/server/projector";
import { pane } from "./fakes";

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

  it("projects murmur 3.0 pane fields", () => {
    expect(telemetryOf(pane({ resume_cwd: "/r" }), null)).toEqual({ cwd: "/r" });
    expect(telemetryOf(pane({ cwd: "/c", resume_cwd: "/r" }), null)).toEqual({ cwd: "/c" });
    expect(telemetryOf(pane({ cwd: "/c" }), "/w")).toEqual({ cwd: "/w" });
    expect(telemetryOf(pane(), null)).toBeUndefined();
    expect(telemetryOf(undefined, null)).toBeUndefined();
  });

  it("strips pi's footer from glance", () => {
    const g = "hello\nworld\n\n~/repo (main)\n↑12k ↓3k R45k W2k $0.123 12.3%/200k\n";
    expect(cleanGlanceForWeb(g)).toBe("hello\nworld");
    // SGR-coloured footer, as pi paints it.
    const sgr = "hello\n\x1b[2m~/repo (main)\x1b[0m\n\x1b[2m↑12k ↓3k R45k $0.123 12.3%/200k\x1b[0m";
    expect(cleanGlanceForWeb(sgr)).toBe("hello");
    expect(cleanGlanceForWeb("~/keep\nplain")).toBe("~/keep\nplain");
  });

  // UPSTREAM GAP (src/client AnsiText FOOTER_USAGE_RE only matches `↑..$cost`): before the first
  // turn pi shows just the context gauge. Flips to a failure (remove `.fails`) once it is stripped.
  it.fails("strips the pre-first-turn footer (0.0%/200k (auto))", () => {
    expect(cleanGlanceForWeb("x\n~/r (main)\n0.0%/200k (auto)")).toBe("x");
  });
});
