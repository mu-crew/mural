// Slice 3: a child made by `pi --fork <src>` (the WHOLE source tree copied) then pi's
// navigateTree(entry) and a new prompt `c1`. Read with the real PiJsonlReader and, end to end,
// on the real projector + app (test/fork-stack.ts): the fork point is the parent of the first new
// entry on the child's active branch (never the source's old leaf), prompt 1 forks from the root,
// the Goal observes the arm against `LAUNCH source: thread:pi:<src>@<entry>` ("at" and "before"),
// and the arm's answer never reaches into inherited history.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { forkOriginEntryId, PiJsonlReader } from "../src/server/adapters/session/pi-jsonl.js";
import type { ForkResultData } from "../src/shared/fork.js";
import { latestAnswerNode } from "../src/shared/relay.js";
import type { ActionResult, ConversationTree, GoalData } from "../src/shared/types";
import { forkStack, SRC } from "./fork-stack.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

const P = "11111111-0000-4000-8000-00000000000a";
const C = "22222222-0000-4000-8000-00000000000b";
const T = "2026-11-29T00:00:00Z";
const jl = (xs: unknown[]) => `${xs.map((x) => JSON.stringify(x)).join("\n")}\n`;
const msg = (id: string, parentId: string | null, role: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role, content: [{ type: "text", text }] },
});
// The source: u1 -> a1 -> u2 -> a2, plus a /tree branch u3 -> a3 off a1 (a3 is the live leaf).
const parent = [
  msg("u1", null, "user", "q1"),
  msg("a1", "u1", "assistant", "parent answer 1"),
  msg("u2", "a1", "user", "q2"),
  msg("a2", "u2", "assistant", "parent answer 2 (historical branch)"),
  msg("u3", "a1", "user", "q3"),
  msg("a3", "u3", "assistant", "parent answer 3 (leaf)"),
];

function files(from: string | null, answered: boolean) {
  const dir = mkTmp("mural-s3-");
  const pf = join(dir, `2026-11-29T00-00-00-000Z_${P}.jsonl`);
  const cf = join(dir, `2026-11-29T00-01-00-000Z_${C}.jsonl`);
  writeFileSync(pf, jl([{ type: "session", id: P, cwd: dir }, ...parent]));
  writeFileSync(
    cf,
    jl([
      { type: "session", id: C, cwd: dir, parentSession: pf },
      ...parent,
      msg("c1", from, "user", "arm prompt"),
      ...(answered ? [msg("c2", "c1", "assistant", "the arm's own answer")] : []),
    ]),
  );
  return { pf, cf };
}
const read = (cf: string) =>
  new PiJsonlReader().read(
    { sessionKey: `pi:${C}`, harness: "pi", host: "local", resolution: "ctl" } as never,
    cf,
  );

describe("PiJsonlReader: fork origin of a navigated child", () => {
  it("at a historical entry (a2): origin a2, not the source's old leaf a3", () => {
    const { pf, cf } = files("a2", false);
    const t = read(cf);
    expect(t.forkedFrom).toEqual({ sessionRef: pf, sessionKey: `pi:${P}`, nodeId: "a2" });
    // a2 is the parent's answer, inherited: never the arm's.
    expect(latestAnswerNode(t)).toBeNull();
    expect(latestAnswerNode(t, "a2")).toBeNull();
  });

  it("before a user prompt (u2 -> its parent a1): origin a1; the arm's answer is its own", () => {
    const { cf } = files("a1", true);
    const t = read(cf);
    expect(t.forkedFrom?.nodeId).toBe("a1");
    expect(latestAnswerNode(t)).toEqual({ id: "c2", text: "the arm's own answer" });
  });

  it("before prompt 1: the new branch starts at the root", () => {
    const { pf, cf } = files(null, false);
    const t = read(cf);
    expect(t.forkedFrom).toEqual({ sessionRef: pf, sessionKey: `pi:${P}`, atRoot: true });
    expect(latestAnswerNode(t)).toBeNull();
    expect(latestAnswerNode(read(files(null, true).cf))?.id).toBe("c2");
  });

  it("forkOriginEntryId: the branch point, null for the root, the copied leaf before any prompt", () => {
    const { pf } = files("a2", false);
    const entries = (from: string | null, extra = true) => [
      { type: "session", id: C, parentSession: pf },
      ...parent,
      ...(extra ? [msg("c1", from, "user", "x")] : []),
    ];
    expect(forkOriginEntryId(entries("a2"), pf)).toBe("a2");
    expect(forkOriginEntryId(entries(null), pf)).toBeNull();
    expect(forkOriginEntryId(entries(null, false), pf)).toBe("a3");
    // A file sharing no entry with the parent is no copy: unknown, never "the root".
    expect(
      forkOriginEntryId([{ type: "session", id: C }, msg("z1", null, "user", "x")], pf),
    ).toBeUndefined();
  });
});

// ---- end to end: route -> spawn + navigate -> child transcript -> Goal --------------------

type Fork = ActionResult & { data?: ForkResultData };
const json = async <T>(s: ReturnType<typeof forkStack>["s"], path: string) =>
  (await s.app.request(path, { headers: { host: "127.0.0.1" } })).json() as Promise<T>;
const body = (entryId: string) => ({
  sessionKey: `pi:${SRC}`,
  entryId,
  workstream: "w",
  arms: [{ prompt: "try A" }, { prompt: "try B" }],
  goal: { workstream: "w", id: "g" },
});

describe("entry-level fork on the real projector", () => {
  for (const [entry, position, origin] of [
    ["e2", "at a non-leaf assistant entry", { nodeId: "e2" }],
    ["e3", "before a user prompt", { nodeId: "e2" }],
    ["e1", "before prompt 1 (root)", { atRoot: true }],
  ] as const) {
    it(`${position}: spawn + navigate; the arm is observed and answers only itself`, async () => {
      const { s, spawned, navigated } = forkStack({
        linked: true,
        deep: true,
        writeChildOf: 0,
        answered: true,
      });
      const r = (await s.post("fork", body(entry))) as Fork;
      expect(r.ok).toBe(true);
      expect(spawned.map((a) => a.prompt)).toEqual([undefined, undefined]);
      expect(navigated.map((n) => [n.entryId, n.prompt])).toEqual([
        [entry, "try A"],
        [entry, "try B"],
      ]);
      const arm = r.data?.arms[0]?.uuid as string;
      const t = await json<ConversationTree>(s, `/api/sessions/pi:${arm}`);
      expect(t.forkedFrom).toMatchObject({ sessionKey: `pi:${SRC}`, ...origin });
      expect(latestAnswerNode(t)?.id).toBe("c2");
      const g = await json<GoalData>(s, "/api/goals/w/g");
      const set = g.sets?.[0];
      expect(set?.source).toBe(`thread:pi:${SRC}@${entry}`);
      expect(set?.slots.map((x) => [x.observed, x.via, x.answer?.entryId])).toEqual([
        [true, "parentSession", "c2"],
        [false, undefined, undefined],
      ]);
    });
  }

  it("an arm forked elsewhere in the same source is not observed against this entry", async () => {
    // LAUNCH names @e3 ("before e3": branch at e2) but the child branched at the root.
    const { s, child } = forkStack({ linked: true, deep: true });
    const r = (await s.post("fork", body("e3"))) as Fork;
    child(r.data?.arms[0]?.uuid as string, null, "try A");
    const g = await json<GoalData>(s, "/api/goals/w/g");
    expect(g.sets?.[0]?.slots.map((x) => x.observed)).toEqual([false, false]);
  });

  it("the fork dialog's context states the position of the selected entry", async () => {
    const { s } = forkStack({ linked: false, deep: true });
    const ctx = async (entry?: string) =>
      json<{ position?: string; entryUnknown?: string }>(
        s,
        `/api/fork/context?session=pi:${SRC}${entry ? `&entry=${entry}` : ""}`,
      );
    expect((await ctx()).position).toBe("leaf");
    expect((await ctx("e4")).position).toBe("leaf");
    expect((await ctx("e2")).position).toBe("at");
    expect((await ctx("e3")).position).toBe("before");
    expect((await ctx("zz")).entryUnknown).toMatch(/zz/);
  });
});
