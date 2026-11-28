// w2fix_fork: wave-2 review findings on `f` fork, on the real projector + Hono app with the
// real pi transcript reader (test/fork-stack.ts) and pi's real entry shapes.
//   C1  a source ending on session_info / custom:namesession still observes its arms
//   C3  (= S4) an arm with no answer of its own has no answer: inherited history is not it
//   C9  a retried fork (same requestId) re-spawns only the failed arms under the same LAUNCH
import { afterAll, describe, expect, it } from "vitest";
import type { ForkResultData } from "../src/shared/fork.js";
import { latestAnswerNode } from "../src/shared/relay.js";
import type { ActionResult, ConversationTree, GoalData } from "../src/shared/types";
import { forkStack, SRC } from "./fork-stack.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);

type Fork = ActionResult & { data?: ForkResultData & { requestId?: string } };
const body = {
  sessionKey: `pi:${SRC}`,
  entryId: "e2",
  workstream: "w",
  arms: [{ prompt: "try A" }, { prompt: "try B" }],
  goal: { workstream: "w", id: "g" },
};
const json = async <T>(s: ReturnType<typeof forkStack>["s"], path: string) =>
  (await s.app.request(path, { headers: { host: "127.0.0.1" } })).json() as Promise<T>;
const launches = (s: ReturnType<typeof forkStack>["s"]) =>
  s.f.calls.filter((c) => c.startsWith("taskNote:w/g:LAUNCH [v1]"));

describe("C1: the fork origin is the TurnNode owning the last shared entry", () => {
  it("a source ending on namesession: the fork names @e2 and its arm is observed", async () => {
    const { s } = forkStack({ linked: true, tail: true, writeChildOf: 0 });
    const r = (await s.post("fork", body)) as Fork;
    expect(r.ok).toBe(true);
    expect(launches(s)[0]).toContain(`source: thread:pi:${SRC}@e2`);
    const arm = r.data?.arms[0]?.uuid as string;
    const t = await json<ConversationTree>(s, `/api/sessions/pi:${arm}`);
    expect(t.forkedFrom).toMatchObject({ sessionKey: `pi:${SRC}`, nodeId: "e2" });
    const g = await json<GoalData>(s, "/api/goals/w/g");
    expect(g.sets?.[0]?.slots.map((x) => [x.observed, x.via])).toEqual([
      [true, "parentSession"],
      [false, undefined],
    ]);
  });
});

describe("C3 / S4: inherited history is not the arm's answer", () => {
  it("an arm that has not answered: no answer, relay refuses on both paths", async () => {
    const { s } = forkStack({ linked: true, tail: true, writeChildOf: 0 });
    const r = (await s.post("fork", body)) as Fork;
    const arm = r.data?.arms[0]?.uuid as string;
    const t = await json<ConversationTree>(s, `/api/sessions/pi:${arm}`);
    expect(latestAnswerNode(t)).toBeNull();
    // Even when asked from an inherited entry: that answer is the parent's.
    expect(latestAnswerNode(t, "e2")).toBeNull();
    const thread = await s.post("relay", { sessionKey: `pi:${arm}` });
    expect(thread).toMatchObject({ ok: false, code: "refused" });
    expect(thread.message).toMatch(/no assistant answer/);
    const set = await s.post("relay", {
      workstream: "w",
      goal: "g",
      set: r.data?.set,
      refs: [`thread:pi:${arm}`],
    });
    expect(set).toMatchObject({ ok: false, code: "refused" });
    expect(set.message).toMatch(/no assistant answer/);
  });

  it("an arm that answered: its own entry, never the parent's", async () => {
    const { s } = forkStack({ linked: true, tail: true, writeChildOf: 0, answered: true });
    const r = (await s.post("fork", body)) as Fork;
    const arm = r.data?.arms[0]?.uuid as string;
    const t = await json<ConversationTree>(s, `/api/sessions/pi:${arm}`);
    expect(latestAnswerNode(t)).toEqual({ id: "c2", text: "arm A's own answer" });
  });

  it("a source that is no fork keeps walking its whole branch", () => {
    const n = (id: string, parentId: string | null, role: "user" | "assistant", text: string) => ({
      id,
      parentId,
      role,
      text,
    });
    const t = {
      activeLeafId: "u2",
      nodes: { a1: n("a1", null, "assistant", "old"), u2: n("u2", "a1", "user", "q") },
    } as unknown as ConversationTree;
    expect(latestAnswerNode(t)?.id).toBe("a1");
  });
});

describe("C9: fork is idempotent per requestId", () => {
  it("a retry re-spawns only the failed arm, same uuid, under the same LAUNCH", async () => {
    // Attempt 1 (arm B, first request) fails; everything else succeeds.
    const { s, spawned } = forkStack({ linked: true, failSpawn: (n) => n === 1 });
    const first = (await s.post("fork", { ...body, requestId: "req-1" })) as Fork;
    expect(first).toMatchObject({ ok: false, code: "failed" });
    expect(first.data?.requestId).toBe("req-1");
    expect(first.data?.arms.map((a) => a.status)).toEqual(["spawned", "failed"]);
    const again = (await s.post("fork", { ...body, requestId: "req-1" })) as Fork;
    expect(again.ok).toBe(true);
    expect(again.data?.requestId).toBe("req-1");
    expect(again.data?.set).toBe(first.data?.set);
    expect(again.data?.arms.map((a) => [a.uuid, a.status])).toEqual(
      first.data?.arms.map((a) => [a.uuid, "spawned"]),
    );
    expect(launches(s)).toHaveLength(1);
    // Arm A once, arm B twice (the failure, then the retry): never a second arm A.
    expect(spawned.map((a) => a.prompt)).toEqual(["try A", "try B"]);
    expect(spawned[1]?.uuid).toBe(first.data?.arms[1]?.uuid);
    // A third identical POST is a no-op that reports the same result.
    const third = (await s.post("fork", { ...body, requestId: "req-1" })) as Fork;
    expect(third).toMatchObject({ ok: true, data: { set: first.data?.set } });
    expect(spawned).toHaveLength(2);
    expect(launches(s)).toHaveLength(1);
  });

  it("a requestId reused with a different request is refused, nothing launched", async () => {
    const { s, spawned } = forkStack({ linked: true, failSpawn: (n) => n === 1 });
    await s.post("fork", { ...body, requestId: "req-2" });
    const n = spawned.length;
    const other = await s.post("fork", {
      ...body,
      requestId: "req-2",
      arms: [{ prompt: "something else" }, { prompt: "try B" }],
    });
    expect(other).toMatchObject({ ok: false, code: "refused" });
    expect(spawned).toHaveLength(n);
    expect(launches(s)).toHaveLength(1);
  });

  it("a LAUNCH note that failed to write is retried before any spawn", async () => {
    const { s, spawned } = forkStack({ linked: true });
    const real = s.f.actions.taskNote;
    let fail = true;
    s.f.actions.taskNote = async (...a) => {
      if (fail) {
        fail = false;
        return { ok: false, code: "failed", message: "db busy" };
      }
      return real(...a);
    };
    const first = (await s.post("fork", { ...body, requestId: "req-3" })) as Fork;
    expect(first.ok).toBe(false);
    expect(spawned).toEqual([]);
    const again = (await s.post("fork", { ...body, requestId: "req-3" })) as Fork;
    expect(again.ok).toBe(true);
    expect(launches(s)).toHaveLength(1);
    expect(spawned).toHaveLength(2);
  });

  it("without a requestId every POST is a new fork (unchanged)", async () => {
    const { s, spawned } = forkStack({ linked: true });
    await s.post("fork", body);
    await s.post("fork", body);
    expect(launches(s)).toHaveLength(2);
    expect(spawned).toHaveLength(4);
  });
});
