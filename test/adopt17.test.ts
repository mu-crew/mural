// adopt17: mu #17 (bdf34628) names the closed agent's workstream and incarnation (`agent_id`) on
// `agent.close`. closeRecords matches a typed close exact-incarnation against the claimant's
// `owner_id`; legacy closes (no agent_id) keep the conservative spawn-window fallback.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addTask,
  claimTask,
  closeTask,
  type Db,
  deleteAgent,
  emitEvent,
  ensureWorkstream,
  insertAgent,
  openDb,
} from "@mu-crew/mu";
import { describe, expect, it } from "vitest";
import { createMuAdapter } from "../src/server/adapters/mu.js";

const HEAD = "a".repeat(40);
const OFF = "b".repeat(40);
const BASE = "c".repeat(40);
/** An `agent.close` JSON payload; `id` omitted = a pre-#17 close (no workstream/agent_id). */
const closeJson = (name: string, head: string, id?: { ws: string; agentId: number }) =>
  JSON.stringify({
    text: `agent close ${name}`,
    name,
    ...(id ? { workstream: id.ws, agent_id: id.agentId } : {}),
    landing: {
      repo_root: "/r",
      target_ref: "refs/heads/main",
      base_sha: BASE,
      head_sha: head,
      preserved_ref: null,
    },
  });

/** A real mu DB with tasks `wu` in w and `xu` in x: run `setup`, read both close records. */
async function closeRecordsOf(setup: (db: Db) => Promise<void> | void) {
  const dir = mkdtempSync(join(tmpdir(), "mural-adopt17-"));
  const path = join(dir, "mu.db");
  const db = openDb({ path });
  try {
    ensureWorkstream(db, "w");
    ensureWorkstream(db, "x");
    addTask(db, { localId: "wu", workstream: "w", title: "w unit" });
    addTask(db, { localId: "xu", workstream: "x", title: "x unit" });
    await setup(db);
    const a = createMuAdapter({ dbPath: path });
    const w = (await a.readCloseRecord?.("w", "wu"))?.data;
    const x = (await a.readCloseRecord?.("x", "xu"))?.data;
    a.close();
    return { w, x };
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
/** `mu agent spawn`: the row, then mu's agent.spawn op; returns the incarnation. */
const spawn = (db: Db, ws: string, name: string, pane: string) => {
  const row = insertAgent(db, { name, workstream: ws, paneId: pane });
  emitEvent(db, ws, "agent.spawn", `agent spawn ${name} (cli=pi, pane=${pane})`, "op");
  return row.incarnation;
};
/** `mu agent close <ws>/<name>`: the row goes, then the op. */
const agentClose = (db: Db, ws: string, name: string, payload: string) => {
  deleteAgent(db, name, ws);
  emitEvent(db, ws, "agent.close", payload, "system");
};
const claim = (db: Db, ws: string, id: string) =>
  claimTask(db, id, { workstream: ws, agentName: "worker" });
const finish = (db: Db, ws: string, id: string) =>
  closeTask(db, id, { workstream: ws, evidence: "done" });

describe("adopt17: typed agent.close records match the claimant's exact incarnation", () => {
  it("two namesakes `worker` in x and w both close: each task gets its own landing", async () => {
    const r = await closeRecordsOf(async (db) => {
      const x = spawn(db, "x", "worker", "%1");
      const w = spawn(db, "w", "worker", "%2");
      await claim(db, "x", "xu");
      await claim(db, "w", "wu");
      finish(db, "x", "xu");
      finish(db, "w", "wu");
      agentClose(db, "x", "worker", closeJson("worker", OFF, { ws: "x", agentId: x }));
      agentClose(db, "w", "worker", closeJson("worker", HEAD, { ws: "w", agentId: w }));
    });
    expect(r.w).toMatchObject({ agent: "worker", landing: { headSha: HEAD } });
    expect(r.x).toMatchObject({ agent: "worker", landing: { headSha: OFF } });
  });

  it("the claimant vanishes without closing while a namesake closes: no record", async () => {
    const r = await closeRecordsOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      const x = spawn(db, "x", "worker", "%2");
      await claim(db, "w", "wu");
      finish(db, "w", "wu");
      deleteAgent(db, "worker", "w"); // ghost reap: no agent.close op
      agentClose(db, "x", "worker", closeJson("worker", HEAD, { ws: "x", agentId: x }));
    });
    expect(r.w).toBeNull();
  });

  it("the claimant vanishes and a namesake in its own workstream closes typed: no record", async () => {
    // Legacy fallback would accept this one close (one spawn workstream, one close in the
    // window); the typed agent_id names another incarnation, so it is not the claimant's.
    const r = await closeRecordsOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      await claim(db, "w", "wu");
      finish(db, "w", "wu");
      deleteAgent(db, "worker", "w");
      const again = insertAgent(db, { name: "worker", workstream: "w", paneId: "%3" });
      agentClose(
        db,
        "w",
        "worker",
        closeJson("worker", HEAD, { ws: "w", agentId: again.incarnation }),
      );
    });
    expect(r.w).toBeNull();
  });

  it("a legacy close (no agent_id) still resolves via the spawn-window fallback", async () => {
    const r = await closeRecordsOf(async (db) => {
      spawn(db, "w", "worker", "%1");
      await claim(db, "w", "wu");
      finish(db, "w", "wu");
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r.w).toMatchObject({ agent: "worker", landing: { headSha: HEAD } });
  });

  it("legacy closes of namesakes in two workstreams stay ambiguous: no record", async () => {
    const r = await closeRecordsOf(async (db) => {
      spawn(db, "x", "worker", "%1");
      spawn(db, "w", "worker", "%2");
      await claim(db, "w", "wu");
      finish(db, "w", "wu");
      agentClose(db, "x", "worker", closeJson("worker", OFF));
      agentClose(db, "w", "worker", closeJson("worker", HEAD));
    });
    expect(r.w).toBeNull();
  });
});
