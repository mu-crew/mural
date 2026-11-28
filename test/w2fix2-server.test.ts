// w2fix2, server side on a REAL disposable mu DB (writes through the real `mu` CLI or, for
// what an agent does itself, the real SDK), the real adapter, projector and Hono app:
//   4  the Close guard's launch window over unobserved LAUNCH slots (GET /landing and Close)
//   5  one close-record read per landing request, not one per unit
//   3  an incomplete wave's evidence moves when one of its calls finishes
import {
  claimTask,
  closeTask,
  deleteAgent,
  emitEvent,
  finishDelegate,
  getTask,
  insertAgent,
  markDelegate,
  registerDelegateCall,
} from "@mu-crew/mu";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { evidenceOf } from "../src/client/lib/set-cards.js";
import { createCliActions } from "../src/server/actions.js";
import type { MuAdapter } from "../src/server/adapters/mu.js";
import { createApp } from "../src/server/http.js";
import { closeGuard, LAUNCH_WINDOW_MS } from "../src/server/landing.js";
import { createProjector } from "../src/server/projector.js";
import { formatLaunch } from "../src/shared/conventions.js";
import type { GoalData } from "../src/shared/types.js";
import { fakes } from "./fakes.js";
import { muWorld } from "./real-mu.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const c of closers.splice(0).reverse()) await c();
});

function app(m: ReturnType<typeof muWorld>, mu: MuAdapter = m.mu) {
  const f = fakes();
  const projector = createProjector({
    mu,
    murmur: f.murmur,
    session: f.session,
    actions: createCliActions({ env: m.env }),
    env: m.env,
    delegateSessionsDir: mkTmp("mural-w2fix2-ds-"),
  });
  closers.push(() => projector.close());
  const a = createApp({ projector });
  const get = async <T>(url: string) =>
    (await (await a.request(url, { headers: { host: "127.0.0.1" } })).json()) as T;
  const post = async (url: string, body: unknown) =>
    (await (
      await a.request(url, {
        method: "POST",
        headers: { host: "127.0.0.1", "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).json()) as { ok: boolean; message?: string };
  return { projector, get, post };
}
type Landing = { guard: { ok: boolean; reasons?: string[] } };

describe("4: the launch window", () => {
  it("an unobserved LAUNCH slot refuses C (GET /landing and Close) inside the window, not after", async () => {
    const m = muWorld(closers);
    // A wave launch whose first register never happened (failed, or mural restarted).
    const launch = formatLaunch({
      set: "w1",
      kind: "wave",
      source: "task:w/g",
      checkout: { kind: "none" },
      slots: ["delegate:w-w1-a", "delegate:w-w1-b"],
    });
    expect(
      (await m.cli(["task", "note", "g", "-w", "w", "--author", "mural", "--json", "-"], launch))
        .code,
    ).toBe(0);
    const a = app(m);
    const g = await a.get<GoalData>("/api/goals/w/g");
    expect(g.sets?.[0]?.slots.map((s) => s.observed)).toEqual([false, false]);
    const at = Date.parse(g.sets?.[0]?.launchedAt ?? "");
    expect(Number.isFinite(at)).toBe(true);

    const inside = await a.get<Landing>("/api/goals/w/g/landing");
    expect(inside.guard.ok).toBe(false);
    expect(inside.guard.reasons?.[0]).toMatch(
      /^set w1: 2 slot\(s\) launched \d+s ago, not observed yet \(launch window 10 min\)$/,
    );
    const refused = await a.post("/api/actions/close", {
      workstream: "w",
      task: "g",
      evidence: "x",
    });
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(/not observed yet/);
    expect(getTask(m.db, "g", "w")?.status).not.toBe("CLOSED");

    // Past the window, the launch never happened: it no longer holds the Goal open.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at + LAUNCH_WINDOW_MS + 1000);
    expect((await a.get<Landing>("/api/goals/w/g/landing")).guard).toEqual({ ok: true });
    const closed = await a.post("/api/actions/close", {
      workstream: "w",
      task: "g",
      evidence: "x",
    });
    expect(closed.ok).toBe(true);
    expect(getTask(m.db, "g", "w")?.status).toBe("CLOSED");
  });

  it("a LAUNCH with unobserved slots and no readable time refuses (unknown is not old)", () => {
    const goal = {
      goalKey: "w/g",
      nodes: [],
      edges: [],
      waves: [],
      sets: [
        {
          id: "f1",
          kind: "fork",
          source: "thread:pi:x@e1",
          noteSeq: 1,
          receipt: "mural-convention:launch-note",
          slots: [{ ref: "thread:pi:y", observed: false }],
        },
      ],
    } as unknown as GoalData;
    expect(closeGuard(goal)).toEqual({
      ok: false,
      reasons: ["set f1: 1 slot(s) not observed, LAUNCH time unknown"],
    });
    // Observed slots never hold C on this rule.
    const seen = structuredClone(goal);
    (seen.sets?.[0]?.slots[0] as { observed: boolean }).observed = true;
    expect(closeGuard(seen)).toEqual({ ok: true });
  });
});

describe("5: one close-record read per landing request", () => {
  it("a Goal with two closed units asks mu once, for both, with the same answers as per unit", async () => {
    const m = muWorld(closers);
    const landing = {
      repo_root: "/tmp/w2fix2-repo",
      target_ref: "refs/heads/main",
      base_sha: "a".repeat(40),
      head_sha: "b".repeat(40),
      preserved_ref: null,
    };
    for (const [unit, agent] of [
      ["merge_x", "merger_1"],
      ["merge_y", "merger_2"],
    ] as const) {
      m.blocker(unit);
      insertAgent(m.db, { name: agent, workstream: "w", paneId: `%${agent}` });
      emitEvent(m.db, "w", "agent.spawn", `agent spawn ${agent} (cli=pi, pane=%1)`, "op");
      await claimTask(m.db, unit, { workstream: "w", agentName: agent });
      closeTask(m.db, unit, { workstream: "w", evidence: "merged" });
      deleteAgent(m.db, agent, "w");
      emitEvent(
        m.db,
        "w",
        "agent.close",
        JSON.stringify({ text: "x", name: agent, landing }),
        "system",
      );
    }
    const one: string[] = [];
    const many: string[][] = [];
    const counted: MuAdapter = {
      ...m.mu,
      readCloseRecord: (ws, id) => {
        one.push(id);
        return m.mu.readCloseRecord?.(ws, id) as never;
      },
      readCloseRecords: (ws, ids) => {
        many.push([...ids]);
        return m.mu.readCloseRecords?.(ws, ids) as never;
      },
    };
    const a = app(m, counted);
    await a.get("/api/goals/w/g/landing");
    expect(many).toEqual([["merge_x", "merge_y"]]);
    expect(one).toEqual([]);
    const batch = (await m.mu.readCloseRecords?.("w", ["merge_x", "merge_y"]))?.data;
    for (const id of ["merge_x", "merge_y"]) {
      expect(batch?.[id]).toEqual((await m.mu.readCloseRecord?.("w", id))?.data);
      expect(batch?.[id]?.landing).toMatchObject({ repoRoot: "/tmp/w2fix2-repo" });
    }
  });
});

describe("3: an incomplete wave's evidence includes each call", () => {
  it("one call finishing while another still runs moves the set's evidence (same aggregate state)", async () => {
    const m = muWorld(closers);
    const CALLER = "pi:00000000-0000-4000-8000-0000000000c1";
    for (const id of ["c1", "c2", "c3"]) {
      registerDelegateCall(m.db, {
        callId: id,
        caller: CALLER,
        workstream: "w",
        wave: "w1",
        request: { text: `check ${id}` },
        record: { workstream: "w", task: "g" },
      });
      markDelegate(m.db, id, "starting");
      markDelegate(m.db, id, "running", { agent: `d-${id}` });
    }
    finishDelegate(m.db, "c1", { outcome: "failed", text: "crashed", author: "d-c1" });
    const ref = `wave:${CALLER}/w/w1`;
    expect(
      (
        await m.cli(
          ["task", "note", "g", "-w", "w", "--author", "mural", "--json", "-"],
          formatLaunch({
            set: "w1",
            kind: "wave",
            source: "task:w/g",
            checkout: { kind: "none" },
            slots: [ref],
          }),
        )
      ).code,
    ).toBe(0);
    const a = app(m);
    const read = async () => {
      const g = await a.projector.goal("w", "g");
      if (!g.ok) throw new Error(g.message);
      return g.data.sets?.[0];
    };
    const before = await read();
    expect(before?.slots[0]?.state).toBe("running");
    finishDelegate(m.db, "c2", { outcome: "done", text: "VERDICT: REFUTED\nno", author: "d-c2" });
    const after = await read();
    expect(after?.slots[0]?.state).toBe("running");
    expect(after?.slots[0]?.members?.find((x) => x.callId === "c2")).toMatchObject({
      state: "done",
      verdict: "REFUTED",
    });
    expect(evidenceOf(after as never)).not.toBe(evidenceOf(before as never));
  });
});
