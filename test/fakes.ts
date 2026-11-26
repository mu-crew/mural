import type { CliActions } from "../src/server/actions.js";
import type { MuAdapter, MuOverview } from "../src/server/adapters/mu.js";
import type { MurmurAdapter } from "../src/server/adapters/murmur.js";
import type { SessionTreeReader } from "../src/server/adapters/session/index.js";
import type { ActionResult, WorkGraph } from "../src/shared/types.js";

export const OK = { status: "ok" } as const;

export function pane(o: Record<string, unknown> = {}) {
  return {
    host_id: "h1",
    host: "laptop",
    local: true,
    server: { kind: "default" },
    pane: "%1",
    session: "$1",
    window: "@1",
    session_name: null,
    window_name: null,
    activity: "running",
    attention: [],
    freshness: "live",
    agent_id: null,
    agent_name: null,
    pi_session: null,
    workstream: null,
    role: null,
    cli: null,
    harness: null,
    pending: null,
    driver: "human",
    updated_at: 1_000,
    runs_on: null,
    ...o,
  } as never;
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

export function fakes(init: { ov?: MuOverview | null; panes?: unknown[] } = {}) {
  const state = { ov: init.ov === undefined ? muOverview() : init.ov, panes: init.panes ?? [] };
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
              notes: [],
              verdicts: [],
              delegates: [],
              hints: [],
            }
          : null,
    }),
    close: () => {},
  };
  const murmur: MurmurAdapter = {
    readStatus: () => ({ health: OK, status: { panes: state.panes, peers: [] } as never }),
    readGlance: () => "glance text",
    readHarnessStates: () => [],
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
    send: async (t, text) => (calls.push(`send:${JSON.stringify(t)}:${text}`), res("ok")),
    answer: async (_t, keys) => (calls.push(`answer:${keys.join(",")}`), res("ok")),
    abort: async () => (calls.push("abort"), res("ok")),
    jump: async (j, o) => (calls.push(`jump:${j}:${o?.client}`), res("ok")),
    feedback: async () => (calls.push("feedback"), res("ok")),
  };
  return { state, calls, mu, murmur, session, actions };
}
