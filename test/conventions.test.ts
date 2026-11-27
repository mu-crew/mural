import { describe, expect, it } from "vitest";
import {
  formatJoin,
  formatLanded,
  formatLaunch,
  type Join,
  type Landed,
  type Launch,
  parseJoin,
  parseLanded,
  parseLaunch,
} from "../src/shared/conventions.js";

const U = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
const U2 = "11a216a7-30ad-71c7-a551-ffc2af6e74de";
const mural = (text: string) => ({ author: "mural", text });
const yes = () => true;

const launch: Launch = {
  set: "s1",
  kind: "fork",
  source: `thread:pi:${U}@e12`,
  checkout: { kind: "worktree", root: "/repo", base: "abcdef1" },
  slots: [`thread:pi:${U2}`, "task:w/a", "delegate:judge-1"],
};
const join: Join = {
  set: "s1",
  supersedes: 7,
  entries: [
    { verdict: "keep", ref: `thread:pi:${U2}`, reason: "best" },
    { verdict: "drop", ref: "task:w/a", reason: "dup" },
    { verdict: "defer", ref: "delegate:judge-1", reason: "later" },
  ],
  evidence: [{ ref: "task:w/a", sha256: "a".repeat(64) }],
  rationale: "first line\nsecond line",
};
const landed: Landed = {
  unit: "w/a",
  sourceSha: "abcdef1",
  repo: "/repo",
  ref: "main",
  landed: "1234567",
  verified: "attested",
};

describe("conventions [v1]", () => {
  it("LAUNCH renders the spec form byte for byte and round-trips", () => {
    const text = formatLaunch(launch);
    expect(text).toBe(
      [
        "LAUNCH [v1] set=s1 kind=fork",
        `source: thread:pi:${U}@e12`,
        "checkout: worktree root=/repo base=abcdef1",
        `slot 1: thread:pi:${U2}`,
        "slot 2: task:w/a",
        "slot 3: delegate:judge-1",
      ].join("\n"),
    );
    expect(parseLaunch(mural(text), yes)).toEqual(launch);
    expect(
      parseLaunch(mural(formatLaunch({ ...launch, checkout: { kind: "none" } })), yes)?.checkout,
    ).toEqual({
      kind: "none",
    });
  });

  it("JOIN renders the spec form byte for byte and round-trips", () => {
    const text = formatJoin(join);
    expect(text.split("\n").slice(0, 5)).toEqual([
      "JOIN [v1] set=s1 supersedes=7",
      `keep thread:pi:${U2} — best`,
      "drop task:w/a — dup",
      "defer delegate:judge-1 — later",
      `evidence task:w/a sha256=${"a".repeat(64)}`,
    ]);
    expect(parseJoin(mural(text), yes)).toEqual(join);
  });

  it("LANDED round-trips", () => {
    expect(formatLanded(landed)).toBe(
      "LANDED [v1] unit=w/a@abcdef1 target=/repo:main landed=1234567 verified=attested",
    );
    expect(parseLanded(mural(formatLanded(landed)))).toEqual(landed);
  });

  it("rejects a non-mural author", () => {
    const x = (text: string) => ({ author: "pi-worker", text });
    expect(parseLaunch(x(formatLaunch(launch)), yes)).toBeNull();
    expect(parseJoin(x(formatJoin(join)), yes)).toBeNull();
    expect(parseLanded(x(formatLanded(landed)))).toBeNull();
  });

  it("rejects an unknown ref", () => {
    const known = new Set(join.entries.map((e) => e.ref));
    expect(parseJoin(mural(formatJoin(join)), (r) => known.has(r))).not.toBeNull();
    known.delete("task:w/a");
    expect(parseJoin(mural(formatJoin(join)), (r) => known.has(r))).toBeNull();
    expect(parseLaunch(mural(formatLaunch(launch)), (r) => r !== launch.source)).toBeNull();
    expect(parseLaunch(mural(formatLaunch(launch)), (r) => r !== "task:w/a")).toBeNull();
    expect(parseLanded(mural(formatLanded(landed)), (u) => u !== "w/a")).toBeNull();
    expect(() =>
      formatJoin({ ...join, entries: [{ verdict: "keep", ref: "bogus", reason: "" }] }),
    ).toThrow();
  });

  it("rejects a wrong sentinel or shape", () => {
    expect(parseLaunch(mural(formatLaunch(launch).replace("[v1]", "[v2]")), yes)).toBeNull();
    expect(parseLaunch(mural(` ${formatLaunch(launch)}`), yes)).toBeNull();
    expect(parseLaunch(mural(`prose\n${formatLaunch(launch)}`), yes)).toBeNull();
    expect(parseLaunch(mural(formatLaunch(launch).replace("slot 2", "slot 3")), yes)).toBeNull();
    expect(parseJoin(mural(formatJoin(join).replace("JOIN [v1]", "JOIN [v0]")), yes)).toBeNull();
    expect(parseJoin(mural(formatJoin(join).replace("keep ", "accept ")), yes)).toBeNull();
    expect(parseLanded(mural(formatLanded(landed).replace("[v1]", "[v9]")))).toBeNull();
    expect(parseLanded(mural(`${formatLanded(landed)}\nextra`))).toBeNull();
  });
});
