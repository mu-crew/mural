// Slice 2 (1): Close goes through `mu task close --if-ready` (upstream #10 / fsj U3) with the
// prose on stdin. Real disposable mu DB, real adapter, real projector, real mu CLI.
import {
  addBlockEdge,
  addTask,
  closeTask,
  ensureWorkstream,
  getTask,
  listNotes,
  openDb,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createCliActions } from "../src/server/actions.js";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import { createProjector } from "../src/server/projector.js";
import { fakes } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const closers: (() => void)[] = [];
afterEach(() => {
  for (const c of closers.splice(0).reverse()) c();
});
afterAll(cleanupTmp);

/** w: root <- a (work), plus an optional finding blocker; the real CLI on the same DB. */
function stack() {
  const dir = mkTmp("mural-s2-close-");
  const path = `${dir}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  addTask(db, { localId: "root", workstream: "w", title: "Goal" });
  addTask(db, { localId: "a", workstream: "w", title: "work" });
  addBlockEdge(db, "w", "root", "a");
  const mu = createMuAdapter({ dbPath: path });
  const f = fakes();
  const actions = createCliActions({
    env: { PATH: process.env.PATH, HOME: process.env.HOME, MU_DB_PATH: path, MU_STATE_DIR: dir },
  });
  const projector = createProjector({
    mu,
    murmur: f.murmur,
    session: f.session,
    actions,
    env: {},
    delegateSessionsDir: mkTmp("mural-s2-ds-"),
  });
  closers.push(() => {
    projector.close();
    db.close();
  });
  const app = createApp({ projector });
  const close = async (body: Record<string, unknown>) =>
    (await (
      await app.request("/api/actions/close", {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify({ workstream: "w", task: "root", ...body }),
      })
    ).json()) as { ok: boolean; code: string; message?: string };
  const root = () => getTask(db, "root", "w");
  return { db, close, root };
}

describe("slice2 1: Close is mu task close --if-ready, prose on stdin", () => {
  it("a CLOSED/rejected work blocker: mu refuses (exit 4), the goal stays open", async () => {
    const s = stack();
    closeTask(s.db, "a", { workstream: "w", as: "rejected", why: "bad" });
    const r = await s.close({ evidence: "tests pass" });
    expect(r).toMatchObject({ ok: false, code: "conflict" });
    expect(r.message).toContain("rejected");
    // mu, not mural's guard, refused it.
    expect(r.message).not.toContain("guard");
    expect(s.root()?.status).toBe("OPEN");
  });

  it("an open blocker: --if-ready is a no-op, reported as refused (never ok)", async () => {
    const s = stack();
    const r = await s.close({ evidence: "tests pass" });
    expect(r).toMatchObject({ ok: false, code: "refused" });
    expect(r.message).toContain("a");
    expect(s.root()?.status).toBe("OPEN");
  });

  it("a rejected finding counts as decided: closes, with multi-line evidence read from stdin", async () => {
    const s = stack();
    closeTask(s.db, "a", { workstream: "w", evidence: "done" });
    addTask(s.db, { localId: "f1", workstream: "w", title: "finding", triage: true } as never);
    addBlockEdge(s.db, "w", "root", "f1");
    closeTask(s.db, "f1", { workstream: "w", as: "rejected", why: "not a bug" });
    const evidence = "-npm run check exit 0\nsecond line";
    const r = await s.close({ evidence });
    expect(r).toMatchObject({ ok: true, code: "ok" });
    expect(s.root()).toMatchObject({ status: "CLOSED", substate: "done" });
    expect(listNotes(s.db, "root", "w").at(-1)?.content).toBe(`CLOSE: ${evidence}`);
  });

  it("a non-done close reads --why from stdin", async () => {
    const s = stack();
    closeTask(s.db, "a", { workstream: "w", evidence: "done" });
    const why = "-superseded by v2\nsee notes";
    const r = await s.close({ as: "superseded", why });
    expect(r).toMatchObject({ ok: true, code: "ok" });
    expect(s.root()).toMatchObject({ status: "CLOSED", substate: "superseded" });
    expect(listNotes(s.db, "root", "w").at(-1)?.content).toContain(why);
  });
});
