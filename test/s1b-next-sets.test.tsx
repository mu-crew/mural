// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// s1b_review: Next set cards (spec §2.2, §5) on the real projector + Hono app over a REAL mu DB
// (delegate calls registered and finished through the mu SDK): one card per undecided set of
// the pinned Goal, `J` opens its Join Review, the card leaves on JOIN and resurfaces when new
// evidence arrives. Results without a VERDICT line read "no verdict".
import {
  addBlockEdge,
  addNote,
  addTask,
  closeTask,
  ensureWorkstream,
  finishDelegate,
  markDelegate,
  openDb,
  registerDelegateCall,
} from "@mu-crew/mu";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { formatLaunch } from "../src/shared/conventions.js";
import {
  key,
  keys,
  mount,
  q,
  settle,
  stack,
  stubEventSource,
  type,
  unmount,
  until,
} from "./fsj1a-stack.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  stubEventSource();
  window.location.hash = "#/goal/w/g";
});
afterEach(async () => {
  await unmount();
  for (const c of closers.splice(0)) c();
  vi.unstubAllGlobals();
});

function muLive() {
  const dir = mkTmp("mural-s1b-next-");
  const path = `${dir}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  ensureWorkstream(db, "scratch");
  const mu = createMuAdapter({ dbPath: path });
  closers.push(() => {
    mu.close();
    db.close();
  });
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    MU_DB_PATH: path,
    MU_STATE_DIR: dir,
  };
  return { db, mu, env };
}

const card = (id: string) => q(`[data-set-card="${id}"]`);
const toNext = async () => {
  await keys("g", "n");
  await settle();
  expect(q('section[aria-label="Next"]')).not.toBeNull();
};

describe("Next set cards on a real mu DB", () => {
  it("appear for an undecided set, J opens its review, leave on JOIN, resurface on new evidence", async () => {
    const { db, mu, env } = muLive();
    addTask(db, { localId: "g", workstream: "w", title: "g" });
    addTask(db, { localId: "a", workstream: "w", title: "a" });
    addBlockEdge(db, "w", "g", "a");
    closeTask(db, "a", { workstream: "w", evidence: "done" });
    const caller = "pi:00000000-0000-4000-8000-00000000000a";
    for (const callId of ["c1", "c2"])
      registerDelegateCall(db, {
        callId,
        caller,
        workstream: "scratch",
        wave: "w1",
        request: { text: "judge", label: callId },
        record: { workstream: "w", task: "a" },
        state: "starting",
      });
    markDelegate(db, "c1", "running");
    finishDelegate(db, "c1", { outcome: "done", text: "looks fine", author: "d1", record: false });
    markDelegate(db, "c2", "running");
    addNote(
      db,
      "g",
      formatLaunch({
        set: "s1",
        kind: "wave",
        source: "task:w/g",
        checkout: { kind: "none" },
        slots: ["delegate:c1", "delegate:c2"],
      }),
      { workstream: "w", author: "mural" },
    );
    const s = stack({ tasks: [], mu, muEnv: env });
    closers.push(() => s.projector.close());
    s.route();
    await mount(<App />);
    await s.tick();
    await until(() => !!q('[data-set="s1"]'));

    await toNext();
    await until(() => !!card("s1"));
    expect(card("s1")?.getAttribute("data-reason")).toBe("undecided");
    expect(card("s1")?.textContent).toContain("w/g");
    expect(card("s1")?.textContent).toContain("0/2 decided");

    // J on the focused set card: the Goal opens with that set's Join Review.
    await key("J");
    await until(() => !!q('[data-join-review="s1"]'));
    expect(window.location.hash).toMatch(/^#\/goal\/w\/g/);
    const verdictOf = (ref: string) =>
      q(`[data-join-row="${ref}"] [data-verdict-label]`)?.textContent ?? "";
    expect(verdictOf("delegate:c1")).toBe("no verdict");

    // A decision needs a rationale (slice 4).
    await type("Rationale", "c1 holds, c2 later");
    await keys("y", "j", "d", "a");
    await until(() => !!q("[data-join-result]"));
    expect(q("[data-join-result]")?.getAttribute("role")).toBe("status");
    await s.tick();
    // A real v15 mu records it as a typed decision: solid, by its content id.
    await until(() => !!q('[data-set="s1"] [data-set-decision="typed"]'));
    await key("Escape");
    expect(q("[data-join-review]")).toBeNull();

    await toNext();
    await settle();
    expect(card("s1")).toBeNull();

    // New evidence: the deferred call finishes (mu SDK), mu moves in scratch only.
    finishDelegate(db, "c2", {
      outcome: "done",
      text: "VERDICT: REFUTED\nbroken",
      author: "d2",
      record: false,
    });
    await s.tick();
    await until(() => !!card("s1"));
    expect(card("s1")?.getAttribute("data-reason")).toBe("new_evidence");
    expect(card("s1")?.textContent).toContain("new evidence since decision");
    // Named by the typed decision's id (never a note number: no `#undefined`).
    expect(card("s1")?.getAttribute("data-decision-kind")).toBe("typed");
    expect(card("s1")?.getAttribute("data-decision-id")).toMatch(/^[0-9a-f]{64}$/);
    expect(card("s1")?.textContent).not.toContain("undefined");
  });
});
