// Goal read model (spec docs/design/graph-spec.md Q2/Q3): a pinned mu task plus its
// transitive `blocks` dependency cone, the cross-workstream delegate waves judging it,
// exact return ports and forks. Pure: the projector injects transcript/session lookups.

import type { DelegateRow } from "@mu-crew/mu";
import type {
  AgentSummary,
  GoalData,
  GoalFork,
  GoalWave,
  Provenance,
  Receipt,
  ReturnPort,
  WorkEdge,
  WorkGraph,
  WorkNode,
} from "../shared/types.js";
import type { CallLink, SessionLinks } from "./adapters/session/pi-jsonl.js";

export interface GoalCandidate {
  key: string;
  workstream: string;
  id: string;
  title: string;
  status: string;
  substate: string;
  /** Transitive `blocks` prerequisites (the size of the cone below the task). */
  blockers: number;
  openBlockers: number;
  /** Open downstream tasks. */
  dependants: number;
}

export interface GoalInputs {
  graph: WorkGraph;
  id: string;
  delegates: readonly DelegateRow[];
  agents: readonly AgentSummary[];
  /** Transcript links of a caller session (`pi:<uuid>`), when its file is readable. */
  linksOf(sessionKey: string): SessionLinks | undefined;
  /** Fork parent of a session, when it records one. */
  forkOf(sessionKey: string): GoalFork | undefined;
  /** Session key of a delegate task (`ws/task`), when its transcript is on disk. */
  delegateSessionKey?(taskKey: string): string | undefined;
  /** Length of the `report` note of delegate tasks (`ws/task` keys), when readable. */
  reportLengthOf?(taskKey: string): number | undefined;
  /** mu ops with exact session provenance for this workstream. */
  provenance?: readonly Provenance[];
}

const PI_SESSION = /^pi:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reverse adjacency over `blocks` edges: node -> its direct blockers. */
function blockersOf(edges: readonly WorkEdge[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind !== "blocks") continue;
    const l = m.get(e.to);
    if (l) l.push(e.from);
    else m.set(e.to, [e.from]);
  }
  return m;
}

/** `key` plus every transitive blocker (cycle-safe). */
export function dependencyCone(edges: readonly WorkEdge[], key: string): Set<string> {
  const rev = blockersOf(edges);
  const seen = new Set([key]);
  const stack = [key];
  while (stack.length) {
    for (const b of rev.get(stack.pop() as string) ?? [])
      if (!seen.has(b)) {
        seen.add(b);
        stack.push(b);
      }
  }
  return seen;
}

export function rankGoals(graphs: readonly WorkGraph[]): GoalCandidate[] {
  const out: GoalCandidate[] = [];
  for (const g of graphs) {
    const byKey = new Map(g.nodes.map((n) => [n.key, n]));
    for (const n of g.nodes) {
      if (n.kind !== "task" || n.status === "CLOSED") continue;
      if (n.substate === "parked" || n.substate === "triage") continue;
      const cone = dependencyCone(g.edges, n.key);
      cone.delete(n.key);
      let open = 0;
      for (const k of cone) if (byKey.get(k)?.status !== "CLOSED") open++;
      out.push({
        key: n.key,
        workstream: g.workstream,
        id: n.id,
        title: n.title,
        status: n.status,
        substate: n.substate,
        blockers: cone.size,
        openBlockers: open,
        dependants: n.unblocksCount,
      });
    }
  }
  return out.sort(
    (a, b) =>
      Number(b.blockers > 0) - Number(a.blockers > 0) ||
      b.blockers - a.blockers ||
      b.dependants - a.dependants ||
      a.key.localeCompare(b.key),
  );
}

const RET_RECEIPT: Record<NonNullable<CallLink["returnKind"]>, Receipt> = {
  delegate_settle: {
    source: "pi-jsonl:custom_message/mu-delegate",
    precision: "entry",
    durability: "durable",
  },
  branch_summary: { source: "pi-jsonl:branch_summary", precision: "entry", durability: "durable" },
};

const emptyTally = (): GoalWave["tally"] => ({
  confirmed: 0,
  refuted: 0,
  pending: 0,
  refused: 0,
  pruned: 0,
});

export function buildGoal(i: GoalInputs): GoalData | null {
  const { graph, id } = i;
  const ws = graph.workstream;
  const goalKey = `${ws}/${id}`;
  const goal = graph.nodes.find((n) => n.key === goalKey);
  if (!goal) return null;

  const cone = dependencyCone(graph.edges, goalKey);
  // Delegate checks that judge a cone task ride along (they are not `blocks` edges).
  const judges = graph.edges.filter((e) => e.kind === "judges" && cone.has(e.to));
  const keep = new Set([...cone, ...judges.map((e) => e.from)]);
  const nodes: WorkNode[] = graph.nodes.filter((n) => keep.has(n.key));
  const edges = graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  const blocksDownstream: Record<string, number> = {};
  for (const n of nodes) if (n.kind === "task") blocksDownstream[n.key] = n.unblocksCount;

  // ---- waves: DB rows targeting the cone, plus pruned calls the caller transcript still names.
  const inCone = (r: { workstream: string; task: string } | null | undefined) =>
    !!r && r.workstream === ws && cone.has(`${ws}/${r.task}`);
  const rows = i.delegates.filter((c) => inCone(c.record));
  const callers = new Set<string>(rows.map((c) => c.caller));
  for (const c of i.delegates) if (c.record?.workstream === ws) callers.add(c.caller);
  for (const n of nodes)
    for (const b of n.sessionBindings) if (PI_SESSION.test(b.sessionKey)) callers.add(b.sessionKey);
  for (const a of i.agents)
    if (a.taskKey && cone.has(a.taskKey) && a.sessionKey && PI_SESSION.test(a.sessionKey))
      callers.add(a.sessionKey);

  const waves = new Map<string, GoalWave>();
  const wave = (caller: string, workstream: string, label: string): GoalWave => {
    const wid = `${caller}|${workstream}|${label}`;
    let w = waves.get(wid);
    if (!w) {
      w = {
        id: wid,
        workstream,
        wave: label,
        ...(PI_SESSION.test(caller) ? { callerSessionKey: caller } : {}),
        calls: [],
        tally: emptyTally(),
        receipt: { source: "mu:delegate_calls", precision: "entity", durability: "live_only" },
      };
      waves.set(wid, w);
    }
    return w;
  };
  const linkCache = new Map<string, Map<string, CallLink>>();
  const linksFor = (caller: string): Map<string, CallLink> => {
    let m = linkCache.get(caller);
    if (!m) {
      m = new Map(
        (PI_SESSION.test(caller) ? i.linksOf(caller)?.calls : undefined)?.map((l) => [l.callId, l]),
      );
      linkCache.set(caller, m);
    }
    return m;
  };

  const known = new Set<string>();
  for (const c of rows) {
    known.add(c.callId);
    const w = wave(c.caller, c.workstream, c.wave ?? "");
    const taskKey = `${c.workstream}/${c.task}`;
    const sessionKey = i.delegateSessionKey?.(taskKey);
    const reportLength = c.state === "done" ? i.reportLengthOf?.(taskKey) : undefined;
    w.calls.push({
      callId: c.callId,
      taskKey,
      ...(c.record ? { targetTaskKey: `${c.record.workstream}/${c.record.task}` } : {}),
      state: c.state,
      ...(c.verdict ? { verdict: c.verdict } : {}),
      ...(c.request.label ? { label: c.request.label } : {}),
      ...(reportLength !== undefined ? { reportLength } : {}),
      ...(sessionKey ? { sessionKey } : {}),
      ...(c.request.model ? { model: c.request.model } : {}),
    });
    if (c.state === "refused") w.tally.refused++;
    else if (c.state === "failed" || c.state === "cancelled") continue;
    else if (c.state === "done" && c.verdict === "CONFIRMED") w.tally.confirmed++;
    else if (c.state === "done" && c.verdict === "REFUTED") w.tally.refuted++;
    else if (c.state !== "done") w.tally.pending++; // done + UNVERIFIED/none: verdict kept, not pending
  }
  for (const caller of callers) {
    for (const l of linksFor(caller).values()) {
      if (known.has(l.callId) || !l.workstream || !inCone(l.record)) continue;
      known.add(l.callId);
      const w = wave(caller, l.workstream, l.wave ?? "");
      w.calls.push({
        callId: l.callId,
        taskKey: l.delegateTask ?? l.callId,
        ...(l.record ? { targetTaskKey: `${l.record.workstream}/${l.record.task}` } : {}),
        state: "pruned",
        ...(l.verdict ? { verdict: l.verdict } : {}),
        pruned: true,
      });
      w.tally.pruned++;
    }
  }

  // ---- exact turn anchors and return ports, from the caller transcripts.
  const returns: ReturnPort[] = [];
  for (const w of waves.values()) {
    const links = w.callerSessionKey ? linksFor(w.callerSessionKey) : undefined;
    for (const call of w.calls) {
      const l = links?.get(call.callId);
      if (!l) continue;
      if (l.offBranchEntryId && !l.returnEntryId) call.offBranchDelivery = true;
      if (l.callerTurnId && !w.callerTurnId) {
        w.callerTurnId = l.callerTurnId;
        w.receipt = {
          source: "pi-jsonl:mu_delegate",
          precision: "tool_call",
          durability: "durable",
        };
      }
      if (l.returnEntryId && l.returnKind && w.callerSessionKey) {
        const verdict = call.verdict ?? l.verdict;
        returns.push({
          callId: call.callId,
          sourceTaskKey: call.taskKey,
          ...(call.sessionKey ? { sourceSessionKey: call.sessionKey } : {}),
          targetSessionKey: w.callerSessionKey,
          targetEntryId: l.returnTurnId ?? l.returnEntryId,
          kind: l.returnKind,
          ...(verdict ? { verdict } : {}),
          summary: l.summary ?? "",
          receipt: RET_RECEIPT[l.returnKind],
        });
      }
    }
  }

  // ---- forks among the sessions that touch the goal.
  const forks: GoalFork[] = [];
  const sessions = new Set<string>(rows.map((c) => c.caller));
  for (const w of waves.values()) if (w.callerSessionKey) sessions.add(w.callerSessionKey);
  for (const n of nodes) for (const b of n.sessionBindings) sessions.add(b.sessionKey);
  for (const a of i.agents)
    if (a.taskKey && cone.has(a.taskKey) && a.sessionKey) sessions.add(a.sessionKey);
  for (const s of [...sessions].sort()) {
    const f = i.forkOf(s);
    if (f) forks.push(f);
  }

  // ---- live-only owners (ephemeral: deleted when the agent closes).
  const liveOwners: GoalData["liveOwners"] = {};
  for (const a of i.agents) {
    if (!a.taskKey || !cone.has(a.taskKey) || liveOwners[a.taskKey]) continue;
    liveOwners[a.taskKey] = {
      agent: a.name,
      ...(a.sessionKey ? { sessionKey: a.sessionKey } : {}),
      receipt: { source: "mu:agents", precision: "entity", durability: "live_only" },
    };
  }

  return {
    goalKey,
    workstream: ws,
    id,
    title: goal.title,
    status: goal.status,
    nodes,
    edges,
    blocksDownstream,
    waves: [...waves.values()].sort((a, b) => a.id.localeCompare(b.id)),
    returns,
    forks,
    provenance: (i.provenance ?? []).filter((p) => cone.has(p.taskKey)),
    liveOwners,
  };
}
