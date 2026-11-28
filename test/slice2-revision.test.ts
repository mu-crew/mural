// Slice 2 (3), known issue 2.3 (round-6 client review): goalRevision, the key that re-reads the
// Goal's landing evidence, moves with every field the guard reads. Goal data from a real
// disposable mu DB through the real adapter and projector.
import {
  addBlockEdge,
  addTask,
  claimTask,
  deleteAgent,
  ensureWorkstream,
  insertAgent,
  openDb,
} from "@mu-crew/mu";
import { afterAll, describe, expect, it } from "vitest";
import { goalRevision } from "../src/client/views/GoalView.js";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { createProjector } from "../src/server/projector.js";
import type { GoalData } from "../src/shared/types.js";
import { fakes } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

async function setup() {
  const path = `${mkTmp("mural-s2r-mu-")}/mu.db`;
  const db = openDb({ path });
  for (const ws of ["w", "x"]) ensureWorkstream(db, ws);
  addTask(db, { localId: "root", workstream: "w", title: "Goal" });
  addTask(db, { localId: "merge_unit", workstream: "w", title: "merge" });
  addBlockEdge(db, "w", "root", "merge_unit");
  insertAgent(db, { name: "merger", workstream: "x", paneId: "%1" });
  await claimTask(db, "merge_unit", { workstream: "w", agentName: "merger", agentWorkstream: "x" });
  const f = fakes();
  const projector = createProjector({
    mu: createMuAdapter({ dbPath: path }),
    murmur: f.murmur,
    session: f.session,
    actions: f.actions,
    env: {},
    delegateSessionsDir: mkTmp("mural-s2r-ds-"),
  });
  const goal = async (): Promise<GoalData> => {
    const g = await projector.goal("w", "root");
    if (!g.ok) throw new Error(g.message);
    return g.data;
  };
  const done = () => {
    projector.close();
    db.close();
  };
  return { db, goal, done };
}

describe("slice2 3: goalRevision covers every field the guard reads", () => {
  it("a respawned namesake owner (same name, new incarnation) moves it", async () => {
    const s = await setup();
    const before = await s.goal();
    const unit = before.nodes.find((n) => n.id === "merge_unit");
    expect(unit).toMatchObject({ owner: "merger", ownerWorkstream: "x" });
    // The pane dies, mu reaps the row (owner cleared), a namesake respawns and reclaims.
    deleteAgent(s.db, "merger", "x");
    insertAgent(s.db, { name: "merger", workstream: "x", paneId: "%2" });
    await claimTask(s.db, "merge_unit", {
      workstream: "w",
      agentName: "merger",
      agentWorkstream: "x",
    });
    const after = await s.goal();
    const u2 = after.nodes.find((n) => n.id === "merge_unit");
    expect(u2?.owner).toBe("merger");
    expect(u2?.ownerIncarnation).not.toBe(unit?.ownerIncarnation);
    expect(goalRevision(after)).not.toBe(goalRevision(before));
    s.done();
  });

  it("ownerWorkstream, setsUnreadable and a slot's unknown each move it", async () => {
    const s = await setup();
    const g = await s.goal();
    const base = goalRevision(g);
    const nodes = g.nodes.map((n) => (n.id === "merge_unit" ? { ...n, ownerWorkstream: null } : n));
    expect(goalRevision({ ...g, nodes })).not.toBe(base);
    expect(goalRevision({ ...g, setsUnreadable: true })).not.toBe(base);
    const set = (unknown?: string) => ({
      id: "s1",
      kind: "wave" as const,
      source: "task:w/root",
      noteSeq: 1,
      receipt: "mural-convention:launch-note" as const,
      slots: [{ ref: "delegate:c1", observed: false, ...(unknown ? { unknown } : {}) }],
    });
    expect(goalRevision({ ...g, sets: [set("2 calls match")] })).not.toBe(
      goalRevision({ ...g, sets: [set()] }),
    );
    s.done();
  });
});
