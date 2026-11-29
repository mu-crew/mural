// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// `f` on the real projector + Hono app (test/fsj1a-stack.ts) with a real pi session file and
// the real session reader (test/fork-stack.ts): a pinned fork writes its LAUNCH [v1] note on
// the Goal before any spawn, and the Goal shows the arms as dashed "launch requested" slots
// until a child transcript with header lineage to the source appears.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import type { ForkContext, ForkResultData } from "../src/shared/fork.js";
import type { ActionResult, GoalData } from "../src/shared/types";
import { SRC, forkStack as setup } from "./fork-stack.js";
import { mount, q, settle, type stack, stubEventSource, unmount, until } from "./fsj1a-stack.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
beforeEach(() => {
  localStorage.clear();
  stubEventSource();
  window.location.hash = "#/goal/w/g";
});
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

/** Through the stack's routed fetch (the real app, loopback Host). */
const get = async <T,>(_s: ReturnType<typeof stack>, path: string) =>
  (await fetch(path)).json() as Promise<T>;
const fork = (s: ReturnType<typeof stack>, body: unknown) =>
  s.post("fork", body) as Promise<ActionResult & { data?: ForkResultData }>;
const body = {
  sessionKey: `pi:${SRC}`,
  entryId: "e2",
  workstream: "w",
  arms: [{ prompt: "try A" }, { prompt: "try B" }],
  goal: { workstream: "w", id: "g" },
};

describe("pinned fork on the real projector", () => {
  it("context: pinned, the mux, the active leaf", async () => {
    const { s, dir } = setup({ linked: true });
    const ctx = await get<ForkContext>(s, `/api/fork/context?session=pi:${SRC}&goalWs=w&goalId=g`);
    expect(ctx).toMatchObject({ pinned: true, activeLeafId: "e2", mux: "rex (MU_MUX)", cwd: dir });
    expect(ctx.unforkable).toBeUndefined();
  });

  it("LAUNCH then spawn; the Goal shows the arms dashed as launch requested", async () => {
    const { s, spawned, navigated, dir, launchedAfterNote } = setup({ linked: true });
    const r = await fork(s, body);
    expect(r.ok).toBe(true);
    expect(launchedAfterNote).toEqual([true, true]);
    expect(spawned.map((a) => [a.file.endsWith(`${SRC}.jsonl`), a.checkout])).toEqual([
      [true, { kind: "cwd", cwd: dir }],
      [true, { kind: "cwd", cwd: dir }],
    ]);
    expect(navigated.map((n) => [n.entryId, n.prompt])).toEqual([
      ["e2", "try A"],
      ["e2", "try B"],
    ]);
    const arms = r.data?.arms ?? [];
    expect(arms.map((a) => a.uuid)).toEqual(spawned.map((a) => a.uuid));

    const g = await get<GoalData>(s, "/api/goals/w/g");
    const set = g.sets?.find((x) => x.id === r.data?.set);
    expect(set).toMatchObject({
      kind: "fork",
      source: `thread:pi:${SRC}@e2`,
      receipt: "mural-convention:launch-note",
    });
    expect(set?.slots.map((x) => [x.ref, x.observed])).toEqual(
      arms.map((a) => [`thread:pi:${a.uuid}`, false]),
    );

    await mount(<App />);
    await until(() => !!q(`[data-set="${r.data?.set}"]`));
    const tally = q(`[data-set="${r.data?.set}"] [data-launch-requested]`);
    expect(tally?.textContent).toBe("2 launch requested");
    expect(tally?.className).toContain("border-dashed");
  }, 60_000); // mounts the App (lazy chunks): slow on a loaded host

  it("an arm whose child transcript names the source is observed; the other stays dashed", async () => {
    const { s } = setup({ linked: true, writeChildOf: 0 });
    const r = await fork(s, body);
    const g = await get<GoalData>(s, "/api/goals/w/g");
    expect(g.sets?.[0]?.slots.map((x) => [x.observed, x.via])).toEqual([
      [true, "parentSession"],
      [false, undefined],
    ]);
    await mount(<App />);
    await until(() => !!q(`[data-set="${r.data?.set}"]`));
    expect(q(`[data-set="${r.data?.set}"] [data-launch-requested]`)?.textContent).toBe(
      "1 launch requested",
    );
    await settle();
  }, 60_000); // mounts the App (lazy chunks): slow on a loaded host

  it("refuses an entry missing from the server's fresh read, writing nothing", async () => {
    const { s, spawned } = setup({ linked: true });
    const r = await fork(s, { ...body, entryId: "e9" });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toMatch(/e9 is not in the source transcript/);
    expect(s.f.calls.filter((c) => c.startsWith("taskNote"))).toEqual([]);
    expect(spawned).toEqual([]);
  });

  it("a thread with no recorded link to the Goal is not pinned and is refused as pinned", async () => {
    const { s, spawned } = setup({ linked: false });
    const ctx = await get<ForkContext>(s, `/api/fork/context?session=pi:${SRC}&goalWs=w&goalId=g`);
    expect(ctx.pinned).toBe(false);
    expect(ctx.pinReason).toMatch(/no recorded link/);
    const r = await fork(s, body);
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(spawned).toEqual([]);
    // Unpinned: launches, writes nothing to mu.
    const { goal: _g, ...unpinned } = body;
    const u = await fork(s, unpinned);
    expect(u.ok).toBe(true);
    expect(u.data?.launch).toBeUndefined();
    expect(s.f.calls.filter((c) => c.startsWith("taskNote"))).toEqual([]);
    expect(spawned).toHaveLength(2);
  });
});
