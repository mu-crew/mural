// Goal read model (spec docs/design/graph-spec.md Q2/Q3): a pinned mu task plus its
// transitive `blocks` dependency cone, the cross-workstream delegate waves judging it,
// exact return ports and forks. Pure: the projector injects transcript/session lookups.

import { compareHlc, type DecisionRead, type DecisionSet, type DelegateRow } from "@mu-crew/mu";
import {
  canonicalRef,
  type Launch,
  MURAL_AUTHOR,
  parseJoin,
  parseLaunch,
} from "../shared/conventions.js";
import type {
  AgentSummary,
  GoalData,
  GoalDecision,
  GoalFork,
  GoalSet,
  GoalWave,
  Provenance,
  Receipt,
  ReturnPort,
  SetSlot,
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
  /** Notes on the Goal task itself, oldest first (LAUNCH / JOIN / ACCEPT live here). */
  notes?: readonly { seq: number; author: string; kind?: string; at?: string; text: string }[];
  /** Whether a session's transcript has entry `entryId` (entry-qualified `thread:` refs). */
  hasEntry?(sessionKey: string, entryId: string): boolean;
  /**
   * Where a fork "from" `entryId` of a session branches, by pi's navigateTree semantics: a user
   * (or custom) message's parent turn (`null`: the root, before prompt 1), any other entry
   * itself. `undefined`: unknown (the transcript or the entry is unreadable).
   */
  branchPointOf?(sessionKey: string, entryId: string): string | null | undefined;
  /** A session's own latest answer (after its fork point), when it has one. */
  answerOf?(sessionKey: string): { entryId: string; length: number } | undefined;
}

const PI_SESSION = /^pi:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `thread:pi:<uuid>[@<entryId>]` -> lower-cased session key and the exact entry, if any. */
function threadRef(ref: string): { key: string; entry?: string } | undefined {
  const m = /^thread:(pi:[^@]+)(?:@(.+))?$/.exec(ref);
  if (!m) return undefined;
  return { key: (m[1] as string).toLowerCase(), ...(m[2] ? { entry: m[2] } : {}) };
}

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

/** Delegate call states that will not change on their own. */
export const SETTLED: ReadonlySet<string> = new Set([
  "done",
  "failed",
  "cancelled",
  "refused",
  "pruned",
]);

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
    const reportLength = i.reportLengthOf?.(taskKey);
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

  // ---- candidate sets: strict LAUNCH [v1] notes; slots confirmed only by observation.
  const notes = i.notes ?? [];
  const knownSessions = new Set<string>([...sessions].map((s) => s.toLowerCase()));
  for (const p of i.provenance ?? []) knownSessions.add(p.sessionKey.toLowerCase());
  // An entry-qualified ref resolves only when that entry exists in that transcript.
  const entryExists = (t: { key: string; entry?: string }) =>
    !t.entry || i.hasEntry?.(t.key, t.entry) === true;
  const resolves = (ref: string): boolean => {
    if (ref.startsWith("task:")) return cone.has(ref.slice(5));
    const t = threadRef(ref);
    return !!t && knownSessions.has(t.key) && entryExists(t);
  };
  const sets: GoalSet[] = [];
  const launches = new Map<string, Launch>();
  for (const n of notes) {
    const l = parseLaunch(n, resolves);
    if (!l || launches.has(l.set)) continue;
    launches.set(l.set, l);
    const slots = l.slots.map((ref) => observeSlot(ref, l));
    sets.push({
      id: l.set,
      kind: l.kind,
      source: l.source,
      noteSeq: n.seq,
      ...(n.at !== undefined ? { launchedAt: n.at } : {}),
      receipt: "mural-convention:launch-note",
      slots,
    });
  }
  function observeSlot(ref: string, l: Launch): SetSlot {
    const requested: SetSlot = { ref, observed: false };
    const thread = threadRef(ref);
    if (thread) {
      const key = thread.key;
      if (!entryExists(thread)) return requested;
      const src = threadRef(l.source);
      const f = i.forkOf(key);
      // Header lineage to the LAUNCH source session (at the exact entry when the source names
      // one). Nothing else, another arm or a live agent included, stands in for it; a fork
      // slot is only ever observed this way.
      // A fork at entry E branches at E, or (E a user prompt, pi's "before") at E's parent turn,
      // or at the root for prompt 1: both are this LAUNCH's arm.
      const parent = f?.parentSessionKey.toLowerCase();
      const at = (entry: string): boolean => {
        if (!f) return false;
        if (f.originEntryId === entry) return true;
        const bp = src ? i.branchPointOf?.(src.key, entry) : undefined;
        return bp === null ? f.originRoot === true : bp !== undefined && f.originEntryId === bp;
      };
      const lineage = !!f && !!src && parent === src.key && (!src.entry || at(src.entry));
      if (f && lineage) {
        if (!forks.some((x) => x.childSessionKey === f.childSessionKey)) forks.push(f);
        const answer = i.answerOf?.(key);
        return {
          ref,
          observed: true,
          via: "parentSession",
          sessionKey: key,
          state: "forked",
          ...(answer ? { answer } : {}),
        };
      }
      if (l.kind === "fork" || src || f) return requested;
      const a = i.agents.find((x) => x.sessionKey?.toLowerCase() === key);
      if (a)
        return {
          ref,
          observed: true,
          via: "spawn",
          sessionKey: key,
          label: a.name,
          state: a.state,
        };
      return requested;
    }
    if (ref.startsWith("task:")) {
      const node = nodes.find((x) => x.key === ref.slice(5));
      return node
        ? {
            ref,
            observed: true,
            via: "task",
            taskKey: node.key,
            label: node.title,
            state: node.status.toLowerCase(),
          }
        : requested;
    }
    // Exact only: a `wave:` slot by wave identity, a `delegate:` slot by durable call id.
    // Labels are never matched to calls (spec §4, amended 2026-11-28).
    const want = ref.slice(ref.indexOf(":") + 1);
    const all = [...waves.values()];
    if (ref.startsWith("wave:")) {
      // The wave identity (caller, workstream, label) spelled as the ref; two identities that
      // spell it the same way are ambiguous. The wave is all of its calls in mu, not only
      // those judging this Goal's cone.
      const ids = new Map<string, DelegateRow[]>();
      for (const c of i.delegates) {
        if (`${c.caller}/${c.workstream}/${c.wave ?? ""}` !== want) continue;
        const id = JSON.stringify([c.caller, c.workstream, c.wave ?? ""]);
        ids.set(id, [...(ids.get(id) ?? []), c]);
      }
      const [calls, ...more] = [...ids.values()];
      if (calls && more.length === 0) return waveSlot(ref, calls);
      // Several identities spell the ref: which calls it names (and their state) is unknown.
      return more.length ? { ...requested, unknown: `${ids.size} waves match ${ref}` } : requested;
    }
    // A call judging the cone carries its transcript facts; any other call is read from mu.
    const rows = i.delegates.filter((c) => c.callId === want);
    if (rows.length > 1)
      return { ...requested, unknown: `call id ${want} names ${rows.length} calls` };
    const [row] = rows;
    const match = all.flatMap((w) => w.calls).find((c) => c.callId === want);
    if (match) return delegateSlot(ref, match, row?.agent);
    if (!row) return requested;
    const taskKey = `${row.workstream}/${row.task}`;
    const sessionKey = i.delegateSessionKey?.(taskKey);
    const reportLength = i.reportLengthOf?.(taskKey);
    return delegateSlot(
      ref,
      {
        callId: row.callId,
        taskKey,
        state: row.state,
        ...(row.verdict ? { verdict: row.verdict } : {}),
        ...(row.request.label ? { label: row.request.label } : {}),
        ...(reportLength !== undefined ? { reportLength } : {}),
        ...(sessionKey ? { sessionKey } : {}),
      },
      row.agent,
    );
  }
  function delegateSlot(ref: string, c: GoalWave["calls"][number], agent?: string | null): SetSlot {
    const ret = returns.find((r) => r.callId === c.callId);
    return {
      ref,
      observed: true,
      via: "delegate",
      callId: c.callId,
      taskKey: c.taskKey,
      state: c.state,
      ...(c.verdict ? { verdict: c.verdict } : {}),
      ...(c.label ? { label: c.label } : {}),
      ...(c.reportLength !== undefined ? { reportLength: c.reportLength } : {}),
      ...(c.sessionKey ? { sessionKey: c.sessionKey } : {}),
      ...(agent ? { agent } : {}),
      ...(ret ? { returned: true } : {}),
      ...(c.offBranchDelivery ? { offBranchDelivery: true } : {}),
    };
  }
  /** A `wave:` slot is the whole wave: done only when every call is done. */
  function waveSlot(ref: string, live: readonly DelegateRow[]): SetSlot {
    const state = live.every((c) => c.state === "done")
      ? "done"
      : live.some((c) => !SETTLED.has(c.state))
        ? "running"
        : "incomplete";
    const returned = live.every((c) => returns.some((r) => r.callId === c.callId));
    const members = live.map((c) => {
      const taskKey = `${c.workstream}/${c.task}`;
      const sessionKey = i.delegateSessionKey?.(taskKey);
      const reportLength = i.reportLengthOf?.(taskKey);
      return {
        callId: c.callId,
        taskKey,
        state: c.state,
        ...(c.verdict ? { verdict: c.verdict } : {}),
        ...(reportLength !== undefined ? { reportLength } : {}),
        ...(c.agent ? { agent: c.agent } : {}),
        ...(sessionKey ? { sessionKey } : {}),
      };
    });
    return {
      ref,
      observed: true,
      via: "delegate",
      label: `${live[0]?.wave || "wave"} · ${live.length} calls`,
      state,
      members,
      ...(returned ? { returned: true } : {}),
    };
  }
  for (const set of sets) applyLegacyDecision(set, notes);
  const acceptances = notes.filter((n) => n.text.startsWith("ACCEPT:"));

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
    sets,
    acceptances: acceptances.map((n) => ({ seq: n.seq, author: n.author, text: n.text })),
    provenance: (i.provenance ?? []).filter((p) => cone.has(p.taskKey)),
    liveOwners,
  };
}

type GoalNote = { seq: number; author: string; kind?: string; text: string };

/** The JOIN [v1] head names this set (whether or not the rest of the note parses). */
const joinSetOf = (text: string) => /^JOIN \[v1\] set=(\S+)/.exec(text)?.[1];

/**
 * The set's current decision from the Goal's notes (oldest first): the latest complete JOIN
 * that is a review-kind mural note naming the decision it supersedes (none for the first).
 * Partial or foreign JOINs stay plain prose. The JOIN route validates on the same read.
 */
export function currentDecision(
  notes: readonly GoalNote[],
  set: Pick<GoalSet, "id" | "slots">,
): GoalDecision | undefined {
  const refs = new Set(set.slots.map((s) => s.ref));
  let cur: GoalDecision | undefined;
  for (const n of notes) {
    if (joinSetOf(n.text) !== set.id) continue;
    if (n.author !== MURAL_AUTHOR || n.kind !== "review") continue;
    const j = parseJoin(n, (r) => refs.has(r));
    if (!j || j.set !== set.id || j.entries.length !== refs.size) continue;
    if (!j.entries.every((e) => refs.has(e.ref))) continue;
    if (j.supersedes !== cur?.seq) continue;
    cur = {
      id: `note:${n.seq}`,
      kind: "legacy",
      seq: n.seq,
      entries: j.entries,
      rationale: j.rationale,
      receipt: "mural-convention:review-note",
    };
  }
  return cur;
}

/** Legacy reading (a pre-typed mu, or a set with no applicable typed record): the JOIN notes. */
export function applyLegacyDecision(set: GoalSet, notes: readonly GoalNote[]): void {
  const d = currentDecision(notes, set);
  if (d) set.decision = d;
  else delete set.decision;
  set.decisionState = d ? "decided" : "undecided";
  set.decisionHeads = d ? [d.id] : [];
  set.decisionSource = "legacy";
}

/** The decision history of a set is unknown: never "undecided", never a legacy stand-in. */
export function applyUnavailableDecision(set: GoalSet, reason: string): void {
  delete set.decision;
  set.decisionState = "unavailable";
  set.decisionHeads = [];
  set.decisionProblem = reason;
}

/** JOIN [v1] notes on the Goal attributable to a set (mural, review kind, the set's head):
 *  malformed ones included, since a late one may still be meant to supersede. */
export function legacyJoinNotes(notes: readonly GoalNote[], setId: string): GoalNote[] {
  return notes.filter(
    (n) => n.author === MURAL_AUTHOR && n.kind === "review" && joinSetOf(n.text) === setId,
  );
}

/** A typed revision as a GoalDecision; its (canonical) refs spelled as the LAUNCH slots. */
const typedDecision = (
  r: DecisionSet,
  hlc: string | undefined,
  slotRef: (ref: string) => string,
): GoalDecision => ({
  id: r.id,
  kind: "typed",
  ...(hlc ? { hlc } : {}),
  ...(r.legacyNote ? { legacyNote: r.legacyNote } : {}),
  author: r.author,
  entries: r.dispositions.map((d) => ({
    verdict: d.verdict,
    ref: slotRef(d.ref),
    reason: d.reason,
  })),
  rationale: r.rationale,
  receipt: "mu:decision_sets",
});

/**
 * Typed precedence (slice 4 §5) for a set whose canonical LAUNCH roster selected `read`'s lane:
 * - a typed record in the lane wins: `decided` (solid) or `conflict` (all heads to reconcile);
 * - no typed record in the lane (none at all, or only foreign-roster ones): the legacy JOIN
 *   notes, dashed;
 * - a JOIN note no typed revision imported (`legacyNote`) that is newer than the effective
 *   typed head (its `legacyNote`, else its put HLC), or whose puts cannot be read, is
 *   migration divergence: the head is withheld as a decision (`conflict`) and the note is
 *   listed as dashed history. A fresh decision over the current heads settles it.
 * `noteHlcs(seq)`: every surviving put HLC of the Goal's note `seq`; undefined if unreadable.
 */
export function applyTypedDecision(
  set: GoalSet,
  notes: readonly GoalNote[],
  read: DecisionRead,
  noteHlcs: (seq: number) => readonly string[] | undefined,
): void {
  set.decisionSource = "typed";
  if (read.foreign.length) set.foreignRevisions = read.foreign.length;
  if (read.state === "pending") {
    applyUnavailableDecision(set, "mu reports the decision ancestry as pending");
    return;
  }
  if (read.revisions.length === 0 || read.state === "none") {
    // No applicable typed record: legacy history (dashed), but heads are typed (a new root).
    applyLegacyDecision(set, notes);
    set.decisionSource = "typed";
    set.decisionHeads = [];
    return;
  }
  const bySlot = new Map(set.slots.map((s) => [canonicalRef(s.ref), s.ref]));
  const slotRef = (ref: string) => bySlot.get(ref) ?? ref;
  const byId = new Map(read.revisions.map((r) => [r.id, r]));
  const heads = read.heads.map((id) => byId.get(id)).filter((r): r is DecisionSet => !!r);
  set.decisionHeads = [...read.heads];
  // The effective head time: the oldest head's (a late note is newer than every head).
  const linked = new Set<string>();
  for (const r of [...read.revisions, ...read.foreign]) if (r.legacyNote) linked.add(r.legacyNote);
  const headTimes = heads.map((r) => r.legacyNote ?? read.hlcById[r.id] ?? "");
  const late: { seq: number; hlc?: string }[] = [];
  for (const n of legacyJoinNotes(notes, set.id)) {
    const hlcs = noteHlcs(n.seq);
    if (hlcs?.some((h) => linked.has(h))) continue;
    const newest = hlcs?.length ? [...hlcs].sort(compareHlc).at(-1) : undefined;
    // Unreadable puts: unprovable, so it could supersede; treat as late.
    if (hlcs === undefined || (newest && headTimes.every((t) => compareHlc(newest, t) > 0)))
      late.push({ seq: n.seq, ...(newest ? { hlc: newest } : {}) });
  }
  if (late.length) set.lateLegacy = late;
  if (read.state === "decided" && read.current && !late.length) {
    set.decision = typedDecision(read.current, read.hlcById[read.current.id], slotRef);
    set.decisionState = "decided";
    return;
  }
  delete set.decision;
  set.decisionState = "conflict";
  set.decisionConflict = heads.map((r) => typedDecision(r, read.hlcById[r.id], slotRef));
  if (late.length && read.state === "decided")
    set.decisionProblem = `JOIN note(s) ${late.map((l) => `#${l.seq}`).join(", ")} on this set are newer than its typed decision and were never imported`;
  else if (read.unanchored.length)
    set.decisionProblem = `${read.unanchored.length} head(s) name parents mu cannot see`;
}
