import { asPaneId, asSessionId, asWindowId, type PaneView } from "@mu-crew/murmur";
import type { CliActions } from "../src/server/actions.js";
import type { MuAdapter, MuOverview } from "../src/server/adapters/mu.js";
import type { MurmurAdapter } from "../src/server/adapters/murmur.js";
import type { SessionTreeReader } from "../src/server/adapters/session/index.js";
import { formatLanded } from "../src/server/landing.js";
import type { ActionResult, Provenance, WorkGraph } from "../src/shared/types.js";

export const OK = { status: "ok" } as const;

type PaneOverrides = Partial<Omit<PaneView, "pane" | "session" | "window">> & {
  pane?: string;
  session?: string;
  window?: string;
};

export function pane({
  pane: id = "%1",
  session = "$1",
  window = "@1",
  ...o
}: PaneOverrides = {}): PaneView {
  return {
    host_id: "h1",
    host: "laptop",
    local: true,
    server: { kind: "default" },
    pane: asPaneId(id),
    session: asSessionId(session),
    window: asWindowId(window),
    session_name: null,
    window_name: null,
    activity: "running",
    attention: [],
    freshness: "fresh",
    agent_name: null,
    workstream: null,
    role: null,
    cli: null,
    harness: null,
    pane_title: null,
    title: null,
    message: null,
    progress: null,
    blocked_kind: null,
    resume_command: null,
    resume_cwd: null,
    cwd: null,
    snapshot_at: null,
    fetched_at: null,
    attached_pane: null,
    focused: false,
    pending: null,
    driver: "human",
    updated_at: 1_000,
    runs_on: null,
    ...o,
  };
}

export function muOverview(o: Partial<MuOverview> = {}): MuOverview {
  return {
    workstreams: [{ name: "w", latestSeq: 3, openTasks: 2, closedTasks: 1 }],
    agents: [],
    attention: [],
    humanNeeds: [],
    delegates: [],
    panes: {},
    ...o,
  };
}

export const graph: WorkGraph = {
  workstream: "w",
  latestSeq: 3,
  nodes: [
    {
      key: "w/a",
      id: "a",
      title: "Task A",
      kind: "task",
      status: "IN_PROGRESS",
      substate: "",
      owner: "worker-1",
      model: null,
      unblocksCount: 0,
      sessionBindings: [],
      branchCount: 0,
    },
  ],
  edges: [],
};

const NO_TYPED = {
  health: { status: "version_mismatch" as const, message: "no typed records (fake v14 mu)" },
  data: null,
};

export function fakes(init: { ov?: MuOverview | null; panes?: PaneView[] } = {}) {
  const state = {
    ov: init.ov === undefined ? muOverview() : init.ov,
    panes: init.panes ?? [],
    provenance: [] as Provenance[],
  };
  const calls: string[] = [];
  const mu: MuAdapter = {
    readOverview: async () => ({ health: OK, data: state.ov }),
    readWorkstreamGraph: async (ws) => ({ health: OK, data: ws === "w" ? graph : null }),
    readTaskDetail: async (ws, id) => ({
      health: OK,
      data:
        ws === "w" && id === "a"
          ? {
              key: "w/a",
              workstream: "w",
              id: "a",
              title: "Task A",
              status: "IN_PROGRESS",
              substate: "",
              owner: null,
              notes: [{ seq: 1, kind: "brief", author: "lead", at: "2026-01-01", text: "GOAL: a" }],
              verdicts: [],
              delegates: [],
              hints: [],
            }
          : null,
    }),
    readProvenance: async () => ({ health: OK, data: state.provenance }),
    // A pre-typed-records (v14) mu: capabilities say so, and typed readers refuse.
    readRecordCapabilities: async () => ({
      health: OK,
      data: { dbPath: "/fake/mu.db", schema: 14, capture: 9, typedRecords: false },
    }),
    readDecisionSet: async () => NO_TYPED,
    listDecisionSets: async () => NO_TYPED,
    readLandingReceipts: async () => NO_TYPED,
    readLandingCompletion: async () => ({ health: OK, data: null }),
    readGoalNoteSnapshot: async () => ({ health: OK, data: "0".repeat(64) }),
    readNoteOpRefs: async () => ({ health: OK, data: [] }),
    readActionReceipt: async () => NO_TYPED,
    close: () => {},
  };
  const murmur: MurmurAdapter = {
    readStatus: async () => ({ health: OK, status: { panes: state.panes, peers: [] } as never }),
    readGlance: () => "glance text",
    maybeCollect: async () => null,
    health: () => OK,
    close: () => {},
  };
  const session: SessionTreeReader = {
    readSession: (src) => ({
      sessionKey: src.sessionKey,
      harness: src.harness,
      capability: "pane_only",
      resolution: src.resolution,
      rootIds: [],
      activeLeafId: null,
      nodes: {},
      branchPoints: [],
      fallbackGlance: src.glance,
    }),
  };
  const res = (code: string): ActionResult => ({ ok: true, code: code as never });
  const actions: CliActions = {
    send: async (t, text) => {
      calls.push(`send:${JSON.stringify(t)}:${text}`);
      return res("ok");
    },
    answer: async (_t, keys) => {
      calls.push(`answer:${keys.join(",")}`);
      return res("ok");
    },
    abort: async () => {
      calls.push("abort");
      return res("ok");
    },
    jump: async (j, o) => {
      calls.push(`jump:${j}:${o?.client}`);
      return res("ok");
    },
    feedback: async () => {
      calls.push("feedback");
      return res("ok");
    },
    taskNote: async (ws, id, text, o) => {
      calls.push(`taskNote:${ws}/${id}:${o?.review ? "review:" : ""}${text}`);
      return res("ok");
    },
    // Paired with the fake v14 mu above: an old CLI, so the pair is legacy.
    decisionCapabilities: async () => ({ mode: "legacy", reason: "fake legacy mu" }),
    recordDecision: async (ws, goal, input) => {
      calls.push(`recordDecision:${ws}/${goal}:${JSON.stringify(input)}`);
      return res("ok");
    },
    importLegacyDecision: async (ws, goal, plan) => {
      calls.push(`importLegacyDecision:${ws}/${goal}:${JSON.stringify(plan)}`);
      return res("ok");
    },
    recordLanding: async (p) => {
      calls.push(`recordLanding:${JSON.stringify(p)}`);
      return res("ok");
    },
    close: async (p) => {
      calls.push(`close:${JSON.stringify(p)}`);
      return res("ok");
    },
    landed: async (ws, id, l) => {
      calls.push(`landed:${ws}/${id}:${formatLanded(l)}`);
      return res("ok");
    },
    model: async (_t, model, effort) => {
      calls.push(`model:${model}:${effort}`);
      return res("ok");
    },
    navigate: async (_t, entryId, text) => {
      calls.push(`navigate:${entryId}:${text ?? ""}`);
      return res("ok");
    },
    promote: async (p) => {
      calls.push(`promote:${JSON.stringify(p)}`);
      return res("ok");
    },
    split: async (p) => {
      calls.push(`split:${JSON.stringify(p)}`);
      return res("ok");
    },
    accept: async (p) => {
      calls.push(`accept:${JSON.stringify(p)}`);
      return res("ok");
    },
  };
  return { state, calls, mu, murmur, session, actions };
}
