// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// w2fix3, client side on the mounted <App/>, the real projector + Hono app and a REAL disposable
// mu DB (mural's writes through the real `mu` CLI; a delegate's own registration / finish
// through the real SDK):
//   4  the mounted Goal re-reads its Close guard when a LAUNCH's launch window expires
//   5  failed / refused / cancelled / pruned delegate: slots are incomplete, never pending
//   6  a pinned Join Review preview re-reads when its slot's evidence changes
import { type Db, finishDelegate, markDelegate, registerDelegateCall } from "@mu-crew/mu";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { formatLaunch, LAUNCH_WINDOW_MS } from "../src/shared/conventions.js";
import type { GoalData } from "../src/shared/types";
import { key, mount, q, stack, stubEventSource, unmount, until } from "./fsj1a-stack.js";
import { muWorld } from "./real-mu.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void | Promise<void>)[] = [];
beforeEach(() => {
  localStorage.clear();
  stubEventSource();
  window.location.hash = "#/goal/w/g";
});
afterEach(async () => {
  await unmount();
  vi.useRealTimers();
  for (const c of closers.splice(0).reverse()) await c();
  vi.unstubAllGlobals();
});

const CALLER = "pi:00000000-0000-4000-8000-0000000000f3";
const launch = (slots: string[]) =>
  formatLaunch({ set: "w1", kind: "wave", source: "task:w/g", checkout: { kind: "none" }, slots });
async function world(slots: string[]) {
  const m = muWorld(closers);
  const r = await m.cli(
    ["task", "note", "g", "-w", "w", "--author", "mural", "--json", "-"],
    launch(slots),
  );
  expect(r.code).toBe(0);
  const s = stack({ tasks: [], mu: m.mu, muEnv: m.env });
  closers.push(() => s.projector.close());
  s.route();
  return { m, s };
}
/** A delegate call judging w/g, registered (what `mu delegates register` writes). */
const registered = (db: Db, id: string) =>
  registerDelegateCall(db, {
    callId: id,
    caller: CALLER,
    workstream: "w",
    request: { text: `check ${id}`, label: id },
    record: { workstream: "w", task: "g" },
  });
/** ... and running (what `mu delegates run` writes). */
const running = (db: Db, id: string) => {
  registered(db, id);
  markDelegate(db, id, "starting");
  markDelegate(db, id, "running", { agent: `d-${id}` });
};
const tally = () => q('[data-set="w1"] [data-set-tally]');

describe("4: the launch window expires on the mounted Goal", () => {
  it("C refuses inside the window and enables once it expires, with no refresh and no mu move", async () => {
    const { s } = await world(["delegate:w-w1-a", "delegate:w-w1-b"]);
    const g = (await (await fetch("/api/goals/w/g")).json()) as GoalData;
    const at = Date.parse(g.sets?.[0]?.launchedAt ?? "");
    expect(Number.isFinite(at)).toBe(true);
    // 2s before the window ends (the clock keeps running).
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(at + LAUNCH_WINDOW_MS - 2000);
    await mount(<App />);
    await s.tick();
    await until(() => !!q("[data-close-refused]"));
    await key("C");
    await until(() => !!q("[data-write-modal=close] [data-close-refused]"));
    expect(q("[data-write-modal=close] [data-close-refused]")?.textContent).toMatch(
      /not observed yet/,
    );
    // No tick, no mu write: only the window's own expiry.
    await until(() => !!q("[data-write-modal=close] [data-submit]"), 10_000);
    expect(q("[data-write-modal=close] [data-close-refused]")).toBeNull();
  }, 30_000);
});

describe("5: a settled delegate: slot that is not done is incomplete, never pending", () => {
  it("one part done, one failed, one refused: 1 available, 2 incomplete, 0 pending; the review says failed / refused", async () => {
    const { m, s } = await world(["delegate:c1", "delegate:c2", "delegate:c3"]);
    running(m.db, "c1");
    running(m.db, "c2");
    registered(m.db, "c3");
    finishDelegate(m.db, "c1", { outcome: "done", text: "VERDICT: CONFIRMED\nok", author: "d-c1" });
    finishDelegate(m.db, "c2", { outcome: "failed", text: "timed out", author: "d-c2" });
    markDelegate(m.db, "c3", "refused");
    await mount(<App />);
    await s.tick();
    await until(() => !!tally());
    expect(tally()?.textContent?.startsWith("1 available")).toBe(true);
    expect(q('[data-set="w1"] [data-set-pending]')).toBeNull();
    expect(q('[data-set="w1"] [data-set-incomplete]')?.textContent).toBe("2 incomplete");
    await key("v");
    await until(() => !!q('[data-join-review="w1"]'));
    const state = (ref: string) =>
      q(`[data-join-row="${ref}"] [data-state]`)?.textContent?.toLowerCase();
    expect(state("delegate:c2")).toBe("failed");
    expect(state("delegate:c3")).toBe("refused");
  }, 30_000);
});

describe("6: a pinned preview follows its slot's evidence", () => {
  it("a running part is pinned (no report yet); it finishes: the open preview shows its report", async () => {
    const { m, s } = await world(["delegate:c1", "delegate:c2"]);
    running(m.db, "c1");
    running(m.db, "c2");
    await mount(<App />);
    await s.tick();
    await until(() => !!tally());
    await key("v");
    await until(() => !!q('[data-join-review="w1"]'));
    await key("Enter");
    const preview = '[data-join-preview="delegate:c1"]';
    await until(() => !!q(`${preview} [data-preview-missing]`));
    expect(q(`${preview} [data-preview-missing]`)?.textContent).toMatch(/no report/);
    const text = "VERDICT: CONFIRMED\nthe part holds";
    finishDelegate(m.db, "c1", { outcome: "done", text, author: "d-c1" });
    await s.tick();
    await until(() => q(`[data-join-row="delegate:c1"] [data-state]`)?.textContent === "confirmed");
    await until(() => q(`${preview} [data-preview-body]`)?.textContent === text, 10_000);
  }, 30_000);
});
