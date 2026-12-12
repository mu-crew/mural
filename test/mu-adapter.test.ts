import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addBlockEdge,
  addNote,
  addTask,
  closeTask,
  type Db,
  ensureWorkstream,
  openDb,
  registerDelegateCall,
  SchemaTooNewError,
  withOpContext,
} from "@mu-crew/mu";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeUnblocksCounts, createMuAdapter } from "../src/server/adapters/mu.js";

let dir: string;
let path: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mural-mu-"));
  path = join(dir, "mu.db");
  db = openDb({ path });
  ensureWorkstream(db, "w");
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const add = (id: string) => addTask(db, { localId: id, workstream: "w", title: `T ${id}` });
const block = (blocker: string, blocked: string) => addBlockEdge(db, "w", blocked, blocker);
const close = (id: string) => closeTask(db, id, { workstream: "w", evidence: "done" });

describe("computeUnblocksCounts (pure)", () => {
  const open = (...ids: string[]) => ids.map((id) => ({ id, status: "OPEN" }));
  it("diamond a=3 b=1 c=1 d=0", () => {
    const m = computeUnblocksCounts(open("a", "b", "c", "d"), [
      { from: "a", to: "b" },
      { from: "a", to: "c" },
      { from: "b", to: "d" },
      { from: "c", to: "d" },
    ]);
    expect([m.get("a"), m.get("b"), m.get("c"), m.get("d")]).toEqual([3, 1, 1, 0]);
  });
  it("closed intermediate is walked, not counted: a=1", () => {
    const m = computeUnblocksCounts(
      [
        { id: "a", status: "OPEN" },
        { id: "b", status: "CLOSED" },
        { id: "d", status: "OPEN" },
      ],
      [
        { from: "a", to: "b" },
        { from: "b", to: "d" },
      ],
    );
    expect(m.get("a")).toBe(1);
  });
  it("cycle a<->b terminates with 1/1", () => {
    const m = computeUnblocksCounts(open("a", "b"), [
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ]);
    expect([m.get("a"), m.get("b")]).toEqual([1, 1]);
  });
});

describe("mu adapter", () => {
  it("not_initialized when the DB is missing", async () => {
    const a = createMuAdapter({ dbPath: join(dir, "nope.db") });
    const r = await a.readOverview();
    a.close();
    expect(r.health.status).toBe("not_initialized");
    expect(r.data).toBeNull();
  });

  it("version_mismatch when the SDK refuses the DB (SchemaTooNewError)", async () => {
    const a = createMuAdapter({
      dbPath: path,
      openDb: () => {
        throw new SchemaTooNewError(99, 13);
      },
    });
    const rs = [await a.readOverview(), await a.readWorkstreamGraph("w")];
    a.close();
    for (const r of rs) {
      expect(r.health.status).toBe("version_mismatch");
      expect(r.data).toBeNull();
    }
  });

  it("io_error on a corrupt file", async () => {
    const bad = join(dir, "bad.db");
    writeFileSync(bad, "not a sqlite database at all, just text".repeat(50));
    const a = createMuAdapter({ dbPath: bad });
    const r = await a.readOverview();
    a.close();
    expect(r.health.status).toBe("io_error");
  });

  it("happy path: overview, graph with blocks/judges, unblocksCount, closed collapsing", async () => {
    for (const id of ["a", "b", "c", "d", "old"]) add(id);
    block("a", "b");
    block("a", "c");
    block("b", "d");
    block("c", "d");
    close("old");
    addNote(db, "a", "hello", { workstream: "w", author: "me" });
    registerDelegateCall(db, {
      callId: "call1",
      caller: "me",
      workstream: "w",
      request: { text: "check it", model: "m1" },
      record: { workstream: "w", task: "a" },
    });

    const a = createMuAdapter({ dbPath: path });
    const ov = await a.readOverview();
    expect(ov.health.status).toBe("ok");
    const w = ov.data?.workstreams.find((x) => x.name === "w");
    expect(w?.closedTasks).toBe(1);
    expect(w?.openTasks).toBeGreaterThanOrEqual(4);

    const g = (await a.readWorkstreamGraph("w")).data;
    expect(g).not.toBeNull();
    const n = (id: string) => g?.nodes.find((x) => x.id === id);
    expect(n("a")?.unblocksCount).toBe(3);
    expect(n("d")?.unblocksCount).toBe(0);
    expect(n("old")).toBeUndefined();
    expect(g?.collapsedClosed).toBe(1);
    expect(g?.edges.filter((e) => e.kind === "blocks")).toHaveLength(4);
    expect(g?.edges).toContainEqual({ from: "w/a", to: "w/b", kind: "blocks" });
    expect(g?.edges.filter((e) => e.kind === "judges")).toHaveLength(1);
    expect(n("a")?.checksTally?.pending).toBe(1);
    const delegateNode = g?.nodes.find((x) => x.kind === "delegate");
    expect(delegateNode?.model).toBe("m1");

    const all = (await a.readWorkstreamGraph("w", { closed: true })).data;
    expect(all?.nodes.some((x) => x.id === "old")).toBe(true);
    expect(all?.collapsedClosed).toBeUndefined();

    const det = (await a.readTaskDetail("w", "a")).data;
    expect(det?.notes.map((x) => x.text)).toContain("hello");
    expect(det?.delegates[0]?.callId).toBe("call1");
    expect((await a.readTaskDetail("w", "zzz")).data).toBeNull();
    expect((await a.readWorkstreamGraph("missing")).data).toBeNull();

    // A delegate living in scratch that judges w/b shows on w's graph and in b's detail.
    registerDelegateCall(db, {
      callId: "call2",
      caller: "me",
      workstream: "scratch",
      request: { text: "refute b", label: "refute-b" },
      record: { workstream: "w", task: "b" },
    });
    const g2 = (await a.readWorkstreamGraph("w")).data;
    const foreign = g2?.nodes.find((x) => x.key.startsWith("scratch/"));
    expect(foreign?.kind).toBe("delegate");
    expect(foreign?.title).toBe("delegate: refute-b");
    expect(g2?.edges).toContainEqual({ from: foreign?.key, to: "w/b", kind: "judges" });
    expect(g2?.nodes.find((x) => x.id === "b")?.checksTally?.pending).toBe(1);
    const detB = (await a.readTaskDetail("w", "b")).data;
    expect(detB?.delegates.map((x) => x.callId)).toContain("call2");
    a.close();
  });
});

// Explicit roles need the scope's `workstream`: mu re-resolves the role in the SDK's own nested
// scope when the target workstream differs from the outer one.
describe("readSessionRoles (recorded actor_role, mu 6)", () => {
  it("maps sessions to mu's recorded roles and orchestrated workstreams, by recorded role only", async () => {
    ensureWorkstream(db, "v");
    // Recorded orchestrator on a non-orchestration intent: inference would have missed it.
    withOpContext(
      db,
      { actor: "me", actorSession: "pi:orch", actorRole: "orchestrator", workstream: "v" },
      () => addTask(db, { localId: "x", workstream: "v", title: "X" }),
    );
    add("a");
    withOpContext(
      db,
      { actor: "me", actorSession: "pi:orch", actorRole: "orchestrator", workstream: "w" },
      () => addNote(db, "a", "steer", { workstream: "w" }),
    );
    // A recorded worker issuing task.add is not an orchestrator: inference would have said so.
    withOpContext(
      db,
      { actor: "worker-1", actorSession: "pi:work", actorRole: "worker", workstream: "w" },
      () => addTask(db, { localId: "y", workstream: "w", title: "Y" }),
    );
    const a = createMuAdapter({ dbPath: path });
    const r = await a.readSessionRoles?.();
    expect(r?.data?.["pi:orch"]).toEqual({
      orchestrates: ["v", "w"],
      recorded: ["orchestrator"],
      unrecorded: false,
    });
    expect(r?.data?.["pi:work"]).toEqual({
      orchestrates: [],
      recorded: ["worker"],
      unrecorded: false,
    });
    // Incremental: a later read picks up only new ops and keeps earlier ones.
    ensureWorkstream(db, "u");
    withOpContext(
      db,
      { actor: "me", actorSession: "pi:orch", actorRole: "orchestrator", workstream: "u" },
      () => addTask(db, { localId: "z", workstream: "u", title: "Z" }),
    );
    expect((await a.readSessionRoles?.())?.data?.["pi:orch"]?.orchestrates).toEqual([
      "u",
      "v",
      "w",
    ]);
    a.close();
  });

  it("keeps a session whose ops carry no actor_role apart: mu recorded no role, not standalone", async () => {
    add("a");
    // A plain note from another session: mu resolves no role (as for every pre-rev-8 op).
    withOpContext(db, { actor: "old", actorSession: "pi:old" }, () =>
      addNote(db, "a", "pre-role note", { workstream: "w" }),
    );
    const a = createMuAdapter({ dbPath: path });
    const r = await a.readSessionRoles?.();
    expect(r?.data?.["pi:old"]).toEqual({ orchestrates: [], recorded: [], unrecorded: true });
    // A session with no mu ops at all is absent.
    expect(r?.data?.["pi:never"]).toBeUndefined();
    // A later recorded role joins the untagged history.
    withOpContext(
      db,
      { actor: "old", actorSession: "pi:old", actorRole: "orchestrator", workstream: "w" },
      () => addNote(db, "a", "steer", { workstream: "w" }),
    );
    expect((await a.readSessionRoles?.())?.data?.["pi:old"]).toEqual({
      orchestrates: ["w"],
      recorded: ["orchestrator"],
      unrecorded: true,
    });
    a.close();
  });

  it("reads tagged and untagged ops via listSessionRoles, incrementally across workstreams", async () => {
    ensureWorkstream(db, "v");
    add("a");
    withOpContext(
      db,
      { actor: "me", actorSession: "pi:mix", actorRole: "orchestrator", workstream: "w" },
      () => addNote(db, "a", "tagged", { workstream: "w" }),
    );
    withOpContext(db, { actor: "w1", actorSession: "pi:plain" }, () =>
      addNote(db, "a", "untagged", { workstream: "w" }),
    );
    const a = createMuAdapter({ dbPath: path });
    const first = (await a.readSessionRoles?.())?.data;
    expect(first?.["pi:mix"]).toEqual({
      orchestrates: ["w"],
      recorded: ["orchestrator"],
      unrecorded: false,
    });
    expect(first?.["pi:plain"]).toEqual({ orchestrates: [], recorded: [], unrecorded: true });
    // New ops only: an untagged op from the tagged session (other workstream), a tagged worker op
    // from the untagged session, and a brand-new session.
    addTask(db, { localId: "b", workstream: "v", title: "B" });
    withOpContext(db, { actor: "me", actorSession: "pi:mix" }, () =>
      addNote(db, "b", "untagged", { workstream: "v" }),
    );
    withOpContext(
      db,
      { actor: "w1", actorSession: "pi:plain", actorRole: "worker", workstream: "v" },
      () => addNote(db, "b", "tagged", { workstream: "v" }),
    );
    withOpContext(
      db,
      { actor: "o2", actorSession: "pi:new", actorRole: "orchestrator", workstream: "v" },
      () => addNote(db, "b", "steer", { workstream: "v" }),
    );
    const second = (await a.readSessionRoles?.())?.data;
    expect(second?.["pi:mix"]).toEqual({
      orchestrates: ["w"],
      recorded: ["orchestrator"],
      unrecorded: true,
    });
    expect(second?.["pi:plain"]).toEqual({
      orchestrates: [],
      recorded: ["worker"],
      unrecorded: true,
    });
    expect(second?.["pi:new"]).toEqual({
      orchestrates: ["v"],
      recorded: ["orchestrator"],
      unrecorded: false,
    });
    // A read with no new ops changes nothing.
    expect((await a.readSessionRoles?.())?.data).toEqual(second);
    a.close();
  });
});

describe("readProvenance", () => {
  it("exposes exact session/turn of ops, skipping ops without a session", async () => {
    add("a");
    withOpContext(db, { actor: "worker-1", actorSession: "pi:abc", actorAnchor: "e1:call_9" }, () =>
      addNote(db, "a", "hello", { workstream: "w" }),
    );
    withOpContext(db, { actor: "w2", actorSession: "pi:abc", actorAnchor: "e2" }, () =>
      addNote(db, "a", "again", { workstream: "w" }),
    );
    const a = createMuAdapter({ dbPath: path });
    const r = await a.readProvenance("w");
    a.close();
    // task.add inherits ambient provenance of whoever runs the test; look at the notes only
    const rows = (r.data ?? []).filter((x) => x.verb === "task.note");
    expect(rows.length).toBe(2);
    expect(rows[0]).toMatchObject({
      sessionKey: "pi:abc",
      turnId: "e1:call_9",
      taskKey: "w/a",
      receipt: { source: "mu:ops", precision: "tool_call", durability: "durable" },
    });
    expect(rows[1]).toMatchObject({ turnId: "e2", receipt: { precision: "entry" } });
    expect(rows[0]?.role).toBeUndefined();
    expect(rows.every((x) => x.verb.length > 0 && x.at.length > 0)).toBe(true);
  });
  it("carries mu's recorded actor_role per op", async () => {
    add("a");
    withOpContext(
      db,
      { actor: "me", actorSession: "pi:lead", actorRole: "orchestrator", workstream: "w" },
      () => addNote(db, "a", "steer", { workstream: "w" }),
    );
    const a = createMuAdapter({ dbPath: path });
    const rows = ((await a.readProvenance("w")).data ?? []).filter((x) => x.verb === "task.note");
    a.close();
    expect(rows).toMatchObject([{ sessionKey: "pi:lead", role: "orchestrator" }]);
  });
  it("unhealthy DB -> null data", async () => {
    const a = createMuAdapter({ dbPath: join(dir, "nope.db") });
    expect((await a.readProvenance("w")).data).toBeNull();
    a.close();
  });
});
