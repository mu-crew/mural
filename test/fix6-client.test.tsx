// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// fix6_client: views whose data spans workstreams re-read when ANY workstream's latestSeq moves.
// A task's delegates (and the graph's foreign delegate nodes / checks tallies) live in scratch,
// so a scratch-only move must refetch them; a snapshot that moves nothing must not.

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { muSeqKey } from "../src/client/lib/useJson";
import { mount, settle, stack, stubEventSource, unmount, until } from "./fsj1a-stack.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  stubEventSource();
});
afterEach(async () => {
  await unmount();
  for (const c of closers.splice(0)) c();
  vi.unstubAllGlobals();
});

/** The stack's app behind a fetch that counts requests to paths starting with `prefix`. */
function counted(prefix: string) {
  const s = stack({ tasks: [{ id: "a", status: "IN_PROGRESS" }] });
  closers.push(() => s.projector.close());
  s.route();
  const inner = globalThis.fetch;
  let n = 0;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    if (String(input).startsWith(prefix)) n++;
    return inner(input, init);
  });
  return { s, count: () => n };
}

describe("muSeqKey", () => {
  it("moves when any workstream's latestSeq moves, ignores order and counts", () => {
    const ws = (name: string, latestSeq: number, openTasks = 0) => ({
      name,
      latestSeq,
      openTasks,
      closedTasks: 0,
    });
    const k = muSeqKey([ws("w", 3), ws("scratch", 7)]);
    expect(muSeqKey([ws("scratch", 7), ws("w", 3, 9)])).toBe(k);
    expect(muSeqKey([ws("w", 3), ws("scratch", 8)])).not.toBe(k);
    expect(muSeqKey([ws("w", 3), ws("scratch", 7), ws("x", 1)])).not.toBe(k);
    expect(muSeqKey(undefined)).toBe("");
  });
});

describe.each([
  ["task detail", "#/task/w/a", "/api/tasks/w/a"],
  ["graph", "#/graph/w", "/api/graphs/w"],
])("%s re-reads on a scratch-only move", (_name, hash, prefix) => {
  it("refetches when scratch moves, not when nothing moved", async () => {
    window.location.hash = hash;
    const { s, count } = counted(prefix);
    await mount(<App />);
    await s.tick();
    await until(() => count() > 0); // the graph view is lazy-loaded
    const before = count();

    await s.tick(); // nothing moved
    expect(count()).toBe(before);

    s.bump("scratch"); // a delegate recording onto w/a, living in scratch
    await s.tick();
    await settle();
    expect(count()).toBe(before + 1);
  });
});
