// mu adapter: read-only projection of @mu-crew/mu (SDK reads only, never raw SQL).
// Spec: docs/specs/2026-11-26-mural.md §4/§5; spike: docs/spikes/spike-1-sdk.md.

import { existsSync, realpathSync } from "node:fs";
import {
  type ActorRole,
  type DashboardAttention,
  type DashboardHumanNeed,
  type Db,
  type DecisionRead,
  type DecisionSetSummary,
  type DelegateRow,
  defaultDbPath,
  getWorktreeAt,
  getWorktreeFor,
  type LandingReceipt,
  listAgents,
  listDecisionSets,
  listDelegates,
  listLogs,
  listNotes,
  listSessionRoles,
  listTasks,
  listWorkstreamEdges,
  listWorktrees,
  loadDashboard,
  localMachineId,
  readCloseRecord as muCloseRecord,
  latestSeq as muLatestSeq,
  type OpHlc,
  openDb,
  type RecordCapabilities,
  readActionReceipt,
  readDecisionSet,
  readGoalNoteSnapshot,
  readLandingCompletion,
  readLandingReceipts,
  readNoteOpRefs,
  readRecordCapabilities,
  SchemaTooNewError,
  SchemaTooOldError,
  type TaggedActionReceipt,
  type TaskKey,
  TaskNoteRangeError,
  TaskNotFoundError,
  type TaskRow,
  TypedRecordsUnavailableError,
  WorkstreamNotFoundError,
} from "@mu-crew/mu";
import type {
  AdapterHealth,
  AgentSummary,
  Provenance,
  TaskDetail,
  WorkEdge,
  WorkGraph,
  WorkNode,
  WorkstreamSummary,
} from "../../shared/types.js";
import type { CloseRecord, WorktreeFact } from "../landing.js";

export interface MuResult<T> {
  health: AdapterHealth;
  /** null when the adapter is unhealthy or the target does not exist. */
  data: T | null;
}

export interface MuOverview {
  workstreams: WorkstreamSummary[];
  agents: AgentSummary[];
  attention: DashboardAttention[];
  humanNeeds: DashboardHumanNeed[];
  delegates: DelegateRow[];
  /**
   * Pane facts per agent (keyed by AgentSummary.id), for the projector's dedupe against
   * murmur. Additive; `paneIdentity` is mu's `<pid>|<start>` tmux-server identity.
   */
  panes: Record<
    string,
    {
      paneId: string;
      paneIdentity?: string;
      host: string | null;
      cwd: string | null;
      /** pi session file from mu's ctl status (`DashboardAgent.sessionFile`). */
      sessionFile?: string;
    }
  >;
}

/** A delegate call state as the task status its card shows. */
const DELEGATE_STATUS: Record<string, string> = {
  queued: "OPEN",
  starting: "IN_PROGRESS",
  running: "IN_PROGRESS",
  recording: "IN_PROGRESS",
  done: "CLOSED",
  failed: "CLOSED",
  refused: "OPEN",
  cancelled: "CLOSED",
};

/** A top-level field of a JSON-object op payload; undefined for prose or other JSON. */
/** Task op intents that end a claim, whatever their payload says (mu src/tasks, agents/reap). */
const OWNER_ENDS = new Set([
  "task.claim",
  "task.release",
  "task.reap",
  "task.open",
  "task.park",
  "task.delete",
  "workstream.teardown",
]);

function jsonObject(payload: string): Record<string, unknown> | undefined {
  if (!payload.startsWith("{")) return undefined;
  try {
    const v: unknown = JSON.parse(payload);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function jsonField(payload: string, k: string): unknown {
  if (!payload.startsWith("{")) return undefined;
  try {
    return (JSON.parse(payload) as Record<string, unknown>)[k];
  } catch {
    return undefined;
  }
}

/** What mu's ops record about one session's capacity (`ops.actor_role`). */
export interface SessionOpsRoles {
  /** Workstreams of ops mu recorded as `orchestrator` (sorted). */
  orchestrates: string[];
  /** Distinct roles mu recorded on the session's ops (sorted). */
  recorded: ActorRole[];
  /** Some op of the session carries no role (pre-rev-8 ops, or one mu did not tag). */
  unrecorded: boolean;
}

/** What the DB the SDK reads supports (mu `readRecordCapabilities`), and which DB that is:
 *  `dbPath` is its canonical (realpath) path, to compare with the CLI's. */
export interface RecordCapabilityReport extends RecordCapabilities {
  dbPath: string;
}

export interface MuAdapterOptions {
  /** Defaults to mu's own resolution (MU_DB_PATH > state dir). */
  dbPath?: string;
  /** Test seam; defaults to the SDK's `openDb`. */
  openDb?: typeof openDb;
}

export interface MuAdapter {
  readOverview(): Promise<MuResult<MuOverview>>;
  readWorkstreamGraph(ws: string, opts?: { closed?: boolean }): Promise<MuResult<WorkGraph>>;
  readTaskDetail(ws: string, id: string): Promise<MuResult<TaskDetail>>;
  /** Ops of a workstream that carry an exact `actorSession` (oldest first). */
  readProvenance(ws: string): Promise<MuResult<Provenance[]>>;
  /** Length of the latest `report` note per delegate task key (`ws/task`); absent when none. */
  readReportLengths?(taskKeys: readonly string[]): Promise<MuResult<Record<string, number>>>;
  /** Every session with mu ops (`actor_session`) -> the roles those ops record. */
  readSessionRoles?(): Promise<MuResult<Record<string, SessionOpsRoles>>>;
  /** mu's worktree registry row for an agent (newest for the name); null data when it has
   *  none. With `incarnation`, only the checkout that live incarnation's own agent row names
   *  (its cwd and base, as `mu agent close` resolves it): an orphan left by an earlier
   *  incarnation of the name, or an agent spawned without `--worktree`, has none. */
  readWorktree?(
    ws: string,
    agent: string,
    incarnation?: number,
  ): Promise<MuResult<{ path: string; root: string; base: string } | null>>;
  /** The `agent.close` record (mu 6 landing) of the task's last owner; null data when none. */
  readCloseRecord?(ws: string, id: string): Promise<MuResult<CloseRecord | null>>;
  /** readCloseRecord for several tasks of one workstream in one read (id -> record). */
  readCloseRecords?(
    ws: string,
    ids: readonly string[],
  ): Promise<MuResult<Record<string, CloseRecord | null>>>;
  /** mu's worktree registry row at `path`: exact (SDK `getWorktreeAt`), else the row whose
   *  realpath is `path`'s realpath (a symlinked MU_STATE_DIR or cwd); null data when none. */
  readWorktreeAt?(path: string): Promise<MuResult<WorktreeFact | null>>;
  /** The checkouts of every agent that claimed the task (its `task.claim` ops), whether or not
   *  the task still names it as owner or mu still has its agent row (see the method). */
  readClaimWorktrees?(ws: string, id: string): Promise<MuResult<WorktreeFact[]>>;
  /** mu's agent rows whose recorded pane command runs pi session `sessionId`
   *  (`--session-id <id>`, as a fork arm's spawn records it). */
  readSessionAgents?(sessionId: string): Promise<MuResult<{ name: string; workstream: string }[]>>;

  // ---- Typed records (mu sync v3 / slice 4). Task keys are `<ws>/<id>`. A DB without typed
  // records answers `version_mismatch`, never an empty history; a goal/unit that is not live
  // (or a note that does not exist) is `ok` with null data. Optional like every later reader:
  // a consumer treats an adapter without one as typed records unavailable.

  /** The DB's typed-record capability (read-only; alone it never enables typed writes: the CLI
   *  must agree, see CliActions.decisionCapabilities). */
  readRecordCapabilities?(): Promise<MuResult<RecordCapabilityReport>>;
  /** One decision set's live state. mural passes the canonical LAUNCH roster as
   *  `expectedCandidates`; without it several roster lanes read as a conflict. */
  readDecisionSet?(
    goal: TaskKey,
    setId: string,
    opts?: { expectedCandidates?: readonly string[] },
  ): Promise<MuResult<DecisionRead>>;
  /** Every set of the goal with a live revision (unfiltered reads). */
  listDecisionSets?(goal: TaskKey): Promise<MuResult<DecisionSetSummary[]>>;
  /** The unit's live receipts for its CURRENT completion (records, not a Git verdict). */
  readLandingReceipts?(unit: TaskKey): Promise<MuResult<LandingReceipt[]>>;
  /** The HLC of the unit's current CLOSED/done completion; null data when it has none. */
  readLandingCompletion?(unit: TaskKey): Promise<MuResult<OpHlc | null>>;
  /** The read-only token over the goal's live note log that `--import-legacy` rechecks. */
  readGoalNoteSnapshot?(goal: TaskKey): Promise<MuResult<string>>;
  /** Every surviving put HLC of live note `n` (1-based) of the task, never a guessed winner. */
  readNoteOpRefs?(task: TaskKey, n: number): Promise<MuResult<OpHlc[]>>;
  /** mu's action receipt for `actionId` on this DB; null data when it has none. */
  readActionReceipt?(actionId: string): Promise<MuResult<TaggedActionReceipt | null>>;
  close(): void;
}

/** The typed-record readers (optional on MuAdapter for fakes). */
type TypedReaders =
  | "readRecordCapabilities"
  | "readDecisionSet"
  | "listDecisionSets"
  | "readLandingReceipts"
  | "readLandingCompletion"
  | "readGoalNoteSnapshot"
  | "readNoteOpRefs"
  | "readActionReceipt";

/** The SDK adapter: every reader present. */
export type SdkMuAdapter = MuAdapter & Required<Pick<MuAdapter, TypedReaders>>;

/**
 * Open downstream tasks transitively reachable via `blocks` edges. Closed tasks are
 * walked through but not counted. `seen` starts with the node itself (cycle guard).
 */
export function computeUnblocksCounts(
  tasks: readonly { id: string; status: string }[],
  edges: readonly { from: string; to: string }[],
): Map<string, number> {
  const status = new Map(tasks.map((t) => [t.id, t.status]));
  const next = new Map<string, string[]>();
  for (const e of edges) {
    const l = next.get(e.from);
    if (l) l.push(e.to);
    else next.set(e.from, [e.to]);
  }
  const out = new Map<string, number>();
  for (const t of tasks) {
    const seen = new Set([t.id]);
    const stack = [...(next.get(t.id) ?? [])];
    let count = 0;
    while (stack.length > 0) {
      const id = stack.pop() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      if (status.get(id) !== "CLOSED") count++;
      stack.push(...(next.get(id) ?? []));
    }
    out.set(t.id, count);
  }
  return out;
}

function classify(err: unknown): AdapterHealth {
  const message = err instanceof Error ? err.message : String(err);
  if (
    err instanceof SchemaTooNewError ||
    err instanceof SchemaTooOldError ||
    err instanceof TypedRecordsUnavailableError
  ) {
    return { status: "version_mismatch", message };
  }
  return { status: "io_error", message };
}

const OK: AdapterHealth = { status: "ok" };

/** The owner fields of a task with an owner: its own workstream and incarnation from its
 *  exact agent row (`tasks.owner_id`); workstream null when mu's rows cannot name it. */
function ownerOf(
  d: Db,
): (t: TaskRow) => { ownerWorkstream: string | null; ownerIncarnation?: number } {
  let rows: Map<number, { name: string; ws: string }> | undefined;
  return (t) => {
    if (t.ownerId == null || !t.ownerName) return { ownerWorkstream: null };
    rows ??= new Map(
      listAgents(d).map((a) => [a.incarnation, { name: a.name, ws: a.workstreamName }]),
    );
    const a = rows.get(t.ownerId);
    return a && a.name === t.ownerName
      ? { ownerWorkstream: a.ws, ownerIncarnation: t.ownerId }
      : { ownerWorkstream: null };
  };
}

/** Which notes belong to the task's current claim/completion: those whose own `task.note`
 *  op (key `ws/task#<task_notes.id>`, a global row id, matched by content and time) is after
 *  the task's last boundary. A boundary is a claim/release/reopen/park/delete/teardown, a new
 *  (non-null) owner, a move out of CLOSED, or an unreadable payload. Clearing the owner while
 *  the task stays CLOSED (`mu agent close` / reap of a finished worker) is cleanup, not a
 *  boundary. A note without such an op is not current. */
function currentNotes(
  d: Db,
  ws: string,
  id: string,
): (n: { n: number; content: string; createdAt: string }) => boolean {
  const key = `${ws}/${id}`;
  const ops = listLogs(d, { workstream: ws }).filter(
    (r) => r.key === key || r.key.startsWith(`${key}#`),
  );
  let since = 0;
  for (const r of ops) {
    if (r.key !== key) continue;
    const p = jsonObject(r.payload);
    const status = p?.status;
    const cleanup =
      p != null &&
      p.owner_id === null &&
      (status === undefined || status === "CLOSED") &&
      (r.intent === "task.reap" || !OWNER_ENDS.has(r.intent ?? ""));
    if (cleanup) continue;
    if (
      OWNER_ENDS.has(r.intent ?? "") ||
      !p ||
      "owner_id" in p ||
      (status !== undefined && status !== "CLOSED")
    )
      since = Math.max(since, r.seq);
  }
  return (n) =>
    ops.some((r) => {
      if (r.seq <= since || !r.key.startsWith(`${key}#`)) return false;
      const p = jsonObject(r.payload);
      return p?.content === n.content && p.created_at === n.createdAt;
    });
}

function parseJudges(judges: string | null | undefined): { ws: string; id: string } | null {
  if (!judges) return null;
  const i = judges.indexOf("/");
  return i < 0 ? null : { ws: judges.slice(0, i), id: judges.slice(i + 1) };
}

function tally(calls: readonly DelegateRow[]): NonNullable<WorkNode["checksTally"]> {
  const t = { confirmed: 0, refuted: 0, pending: 0, refused: 0 };
  for (const c of calls) {
    if (c.state === "refused") t.refused++;
    else if (c.state === "failed" || c.state === "cancelled") continue;
    else if (c.state === "done" && c.verdict === "CONFIRMED") t.confirmed++;
    else if (c.state === "done" && c.verdict === "REFUTED") t.refuted++;
    else if (c.state !== "done") t.pending++;
  }
  return t;
}

/**
 * The `agent.close` records (mu 6 landing) of tasks' last owners, one read of the workstream's
 * ops, mu's agent rows and its `agent.spawn` ops for the whole batch (a landing request asks for
 * every closed unit of a Goal at once).
 */
function closeRecords(
  d: Db,
  ws: string,
  ids: readonly string[],
): Record<string, CloseRecord | null> {
  const wsOps = listLogs(d, { workstream: ws });
  const agents = listAgents(d);
  let homes: Map<string, { ws: string | null; seq: number }[]> | null = null;
  /** agent name -> mu's agent.spawn ops of it, in seq order (read once, when first needed). */
  const spawnsOf = (name: string) => {
    if (!homes) {
      homes = new Map();
      for (const r of listLogs(d, { intent: "agent.spawn" })) {
        const name = r.payload.startsWith("{")
          ? jsonField(r.payload, "name")
          : /^agent spawn (\S+)(?: |$)/.exec(r.payload)?.[1];
        if (typeof name !== "string") continue;
        homes.set(name, [...(homes.get(name) ?? []), { ws: r.workstreamName, seq: r.seq }]);
      }
      for (const l of homes.values()) l.sort((a, b) => a.seq - b.seq);
    }
    return homes.get(name) ?? [];
  };
  const one = (id: string): CloseRecord | null => {
    // Exact or nothing (spec §6). The claimant is the last worker claim before the task's
    // close: its actor (name) and owner_id (incarnation). Its record is the one agent.close
    // after the claim and before the task's next claim/release: the one typed close whose
    // agent_id is the claim's owner_id (mu #17), else (legacy closes, no agent_id) the one
    // close of that name. A still-registered incarnation (not closed), two candidate closes,
    // or a prose (pre-mu-6) close is no record.
    const key = `${ws}/${id}`;
    const ops = wsOps.filter((r) => r.key === key);
    const closed = ops.filter((r) => jsonField(r.payload, "status") === "CLOSED").at(-1);
    if (!closed) return null;
    const claim = ops
      .filter(
        (r) =>
          r.seq < closed.seq &&
          r.intent === "task.claim" &&
          jsonField(r.payload, "owner_id") != null,
      )
      .at(-1);
    if (!claim) return null;
    // The claimant must hold the task until this close: any owner change or clear
    // (release, reap, teardown, another claim), any status other than IN_PROGRESS (a
    // reopen, park, earlier close) or an unreadable op on the task in between ends it.
    const held = ops.every((r) => {
      if (r.seq <= claim.seq || r.seq >= closed.seq) return true;
      if (OWNER_ENDS.has(r.intent ?? "")) return false;
      const p = jsonObject(r.payload);
      if (!p || "owner_id" in p) return false;
      return !("status" in p) || p.status === "IN_PROGRESS";
    });
    if (!held) return null;
    const incarnation = jsonField(claim.payload, "owner_id");
    if (agents.some((a) => a.incarnation === incarnation)) return null;
    const end = ops.find(
      (r) => r.seq > claim.seq && (r.intent === "task.claim" || r.intent === "task.release"),
    );
    // The agent.close ops after the claim and before the task's next claim/release, any
    // workstream, with mu's reading of each (mu #17: typed closes name their incarnation).
    const window = listLogs(d, {
      intent: "agent.close",
      since: claim.seq,
      ...(end ? { upTo: end.seq } : {}),
    }).map((r) => ({ r, rec: muCloseRecord(r) }));
    // Exact incarnation (mu #17): the close whose agent_id is the claimant's owner_id.
    const exact = window.filter((c) => c.rec?.agentId === incarnation);
    const name = claim.source;
    if (exact.length === 1 && exact[0]?.rec) return { agent: name, landing: exact[0].rec.landing };
    if (exact.length > 1) return null;
    // A legacy close op names no workstream or incarnation: it is this claimant's only when
    // mu's ops show the name spawned in exactly one workstream, and the close is in that one. Namesakes in two workstreams, or no recorded spawn, are no record.
    const spawns = spawnsOf(name);
    const spawnedIn = new Set(spawns.map((x) => x.ws));
    const [home] = spawnedIn;
    if (spawnedIn.size !== 1 || !home) return null;
    // A re-spawn of the name (in its one workstream) is a new incarnation: from it on, a close
    // of the name is that worker's, never this claimant's (S6). The claimant's own spawn is the
    // last one at or before its claim; an at-start plugin claims before its spawn op is
    // written, so with none before the claim the first one after it is the claimant's.
    const before = spawns.filter((x) => x.seq <= claim.seq).length;
    const respawn = spawns[before === 0 ? 1 : before];
    const until = Math.min(end?.seq ?? Infinity, respawn?.seq ?? Infinity);
    const prose = `agent close ${name}`;
    // Legacy (pre-#17) closes only: a typed close naming another incarnation is a namesake's.
    const closes = window
      .filter((c) => c.rec?.agentId == null)
      .map((c) => c.r)
      .filter(
        (r) =>
          r.seq < until &&
          r.workstreamName === home &&
          (r.payload.startsWith("{")
            ? jsonField(r.payload, "name") === name
            : r.payload === prose || r.payload.startsWith(`${prose} `)),
      );
    const [only] = closes;
    if (closes.length !== 1 || !only?.payload.startsWith("{")) return null;
    return { agent: name, landing: muCloseRecord(only)?.landing ?? null };
  };
  return Object.fromEntries(ids.map((id) => [id, one(id)]));
}

export function createMuAdapter(options: MuAdapterOptions = {}): SdkMuAdapter {
  let db: Db | null = null;
  /** The canonical path the open handle was opened at: fixed for the handle's life, so a
   *  retargeted symlink never changes which DB the capability report names. */
  let openedDbPath: string | null = null;

  function open(): { db: Db } | { health: AdapterHealth } {
    if (db) return { db };
    const path = options.dbPath ?? defaultDbPath();
    if (!existsSync(path)) {
      return { health: { status: "not_initialized", message: `no mu database at ${path}` } };
    }
    try {
      // Resolve once and open the resolved file itself: the handle and its reported path are
      // the same DB whatever the configured path's symlinks do later.
      const canonical = realpathSync(path);
      // UPSTREAM GAP (mu): `openDb({readonly:true})` skips the schema/capture stamp check,
      // so SchemaTooNewError only surfaces on writable opens. We map it if the SDK throws
      // it, and deliberately do not read the stamp ourselves (no raw SQL).
      db = (options.openDb ?? openDb)({ path: canonical, readonly: true });
      openedDbPath = canonical;
      return { db };
    } catch (err) {
      return { health: classify(err) };
    }
  }

  async function run<T>(fn: (db: Db) => T | Promise<T> | null): Promise<MuResult<T>> {
    const opened = open();
    if (!("db" in opened)) return { health: opened.health, data: null };
    try {
      return { health: OK, data: await fn(opened.db) };
    } catch (err) {
      if (
        err instanceof WorkstreamNotFoundError ||
        err instanceof TaskNotFoundError ||
        err instanceof TaskNoteRangeError
      )
        return { health: OK, data: null };
      // Drop the handle so the next call reopens (DB may have been replaced/migrated).
      try {
        db?.close();
      } catch {
        // ignore
      }
      db = null;
      openedDbPath = null;
      return { health: classify(err), data: null };
    }
  }

  /** Action receipts live in schema 15 (with the typed tables): an older DB has no journal. */
  const requireTyped = (d: Db) => {
    if (!readRecordCapabilities(d).typedRecords)
      throw new TypedRecordsUnavailableError("action_receipts");
  };

  const roles = {
    seq: 0,
    by: new Map<string, { ws: Set<string>; recorded: Set<ActorRole>; unrecorded: boolean }>(),
  };
  return {
    readOverview: () =>
      run(async (d): Promise<MuOverview> => {
        const snap = await loadDashboard(d, { caller: null });
        const workstreams: WorkstreamSummary[] = snap.workstreams.map((w) => ({
          name: w.name,
          latestSeq: w.latest_seq,
          openTasks: snap.tasks.filter((t) => t.workstream === w.name).length,
          closedTasks: listTasks(d, w.name, { status: "CLOSED" }).length,
        }));
        const agents: AgentSummary[] = snap.agents.map((a) => ({
          id: `mu:${a.workstream}/${a.name}`,
          name: a.name,
          source: "mu",
          harness: a.harness ?? a.cli,
          state: a.state ?? "unknown",
          host: a.host ?? undefined,
          workstream: a.workstream,
          taskKey: a.task
            ? a.task.includes("/")
              ? a.task
              : `${a.workstream}/${a.task}`
            : undefined,
          target: {
            kind: "mu",
            workstream: a.workstream,
            agent: a.name,
            harness: a.harness ?? a.cli,
          },
          ...(a.tool ? { runningTool: { name: a.tool.name, since: a.tool.since } } : {}),
          updatedAt: a.updated_at,
        }));
        return {
          workstreams,
          agents,
          attention: snap.attention,
          humanNeeds: snap.human_needs,
          delegates: listDelegates(d),
          panes: Object.fromEntries(
            snap.agents.map((a) => [
              `mu:${a.workstream}/${a.name}`,
              {
                paneId: a.pane_id,
                ...(a.pane_identity !== undefined ? { paneIdentity: a.pane_identity } : {}),
                host: a.host ?? null,
                cwd: a.cwd ?? null,
                ...(a.sessionFile ? { sessionFile: a.sessionFile } : {}),
              },
            ]),
          ),
        };
      }),

    readWorkstreamGraph: (ws, opts = {}) =>
      run((d): WorkGraph => {
        const tasks = listTasks(d, ws);
        const rawEdges = listWorkstreamEdges(d, ws);
        // Delegates judging tasks here usually live in another workstream (scratch):
        // include them, keyed by their own workstream.
        const own = listDelegates(d, undefined, ws);
        const foreign = listDelegates(d).filter(
          (c) => c.workstream !== ws && c.record?.workstream === ws,
        );
        const delegates = [...own, ...foreign];
        const key = (id: string) => `${ws}/${id}`;
        const dkey = (c: DelegateRow) => `${c.workstream}/${c.task}`;
        const unblocks = computeUnblocksCounts(
          tasks.map((t) => ({ id: t.name, status: t.status })),
          rawEdges,
        );
        const byTask = new Map(own.map((c) => [c.task, c]));
        const owner = ownerOf(d);
        const judgedBy = new Map<string, DelegateRow[]>();
        const edges: WorkEdge[] = rawEdges.map((e) => ({
          from: key(e.from),
          to: key(e.to),
          kind: "blocks",
        }));
        for (const c of delegates) {
          const j = parseJudges(c.record ? `${c.record.workstream}/${c.record.task}` : null);
          if (!j || j.ws !== ws) continue;
          const l = judgedBy.get(j.id);
          if (l) l.push(c);
          else judgedBy.set(j.id, [c]);
          edges.push({ from: dkey(c), to: key(j.id), kind: "judges" });
        }

        const toNode = (t: TaskRow): WorkNode => {
          const call = byTask.get(t.name);
          const judging = judgedBy.get(t.name);
          return {
            key: key(t.name),
            id: t.name,
            title: t.title,
            kind: t.kind === "delegate" ? "delegate" : "task",
            status: t.status,
            substate: t.substate,
            owner: t.ownerName,
            ...(t.ownerName ? owner(t) : {}),
            model: call?.request.model ?? null,
            unblocksCount: unblocks.get(t.name) ?? 0,
            ...(judging ? { checksTally: tally(judging) } : {}),
            sessionBindings: [],
            branchCount: 0,
          };
        };

        // Default: open nodes plus 1-hop closed context; closed=true: everything.
        let visible = tasks;
        let collapsed = 0;
        if (opts.closed !== true) {
          const open = new Set(tasks.filter((t) => t.status !== "CLOSED").map((t) => t.name));
          const keep = new Set(open);
          for (const e of rawEdges) {
            if (open.has(e.from)) keep.add(e.to);
            if (open.has(e.to)) keep.add(e.from);
          }
          visible = tasks.filter((t) => keep.has(t.name));
          collapsed = tasks.length - visible.length;
        }
        const ids = new Set(visible.map((t) => key(t.name)));
        const foreignNodes: WorkNode[] = foreign
          .filter((c) => ids.has(`${ws}/${c.record?.task}`))
          .map((c) => {
            ids.add(dkey(c));
            return {
              key: dkey(c),
              id: c.task,
              title: c.request.label ? `delegate: ${c.request.label}` : `delegate: ${c.task}`,
              kind: "delegate",
              status: DELEGATE_STATUS[c.state] ?? "OPEN",
              substate: c.verdict ?? c.state,
              owner: c.agent,
              ...(c.agent ? { ownerWorkstream: c.workstream } : {}),
              model: c.request.model ?? null,
              unblocksCount: 0,
              sessionBindings: [],
              branchCount: 0,
            };
          });
        return {
          workstream: ws,
          latestSeq: muLatestSeq(d, ws),
          nodes: [...visible.map(toNode), ...foreignNodes],
          edges: edges.filter((e) => ids.has(e.from) && ids.has(e.to)),
          ...(opts.closed !== true ? { collapsedClosed: collapsed } : {}),
        };
      }),

    readTaskDetail: (ws, id) =>
      run((d): TaskDetail | null => {
        const t = listTasks(d, ws).find((x) => x.name === id);
        if (!t) return null;
        const calls = listDelegates(d).filter(
          (c) =>
            (c.workstream === ws && c.task === id) ||
            (c.record?.workstream === ws && c.record.task === id),
        );
        const judging = calls.filter(
          (c) =>
            c.record?.workstream === ws &&
            c.record.task === id &&
            !(c.workstream === ws && c.task === id),
        );
        return {
          key: `${ws}/${id}`,
          workstream: ws,
          id,
          title: t.title,
          status: t.status,
          substate: t.substate,
          owner: t.ownerName,
          ...(t.ownerName ? ownerOf(d)(t) : {}),
          notes: (() => {
            const current = currentNotes(d, ws, id);
            return listNotes(d, id, ws).map((n) => ({
              seq: n.n,
              author: n.author ?? "",
              at: n.createdAt,
              kind: n.kind,
              text: n.content,
              current: current(n),
            }));
          })(),
          verdicts: judging
            .filter((c) => c.state === "done" && c.verdict)
            .map((c) => ({
              delegate: c.agent ?? c.callId,
              verdict: c.verdict as string,
              summary: c.request.label ?? "",
            })),
          delegates: calls.map((c) => ({
            callId: c.callId,
            ...(c.agent ? { agent: c.agent } : {}),
            status: c.state,
          })),
          hints: [],
        };
      }),

    readSessionRoles: () =>
      run((d): Record<string, SessionOpsRoles> => {
        // One payload-free aggregate (mu #19): `role: null` rows are sessions whose ops in that
        // workstream recorded no role; later reads see only ops past the last `lastSeq`.
        for (const r of listSessionRoles(d, { since: roles.seq, includeUnrecorded: true })) {
          if (r.lastSeq > roles.seq) roles.seq = r.lastSeq;
          let s = roles.by.get(r.actorSession);
          if (!s) {
            s = { ws: new Set(), recorded: new Set(), unrecorded: false };
            roles.by.set(r.actorSession, s);
          }
          if (!r.role) s.unrecorded = true;
          else s.recorded.add(r.role);
          if (r.role === "orchestrator" && r.workstream) s.ws.add(r.workstream);
        }
        return Object.fromEntries(
          [...roles.by].map(([k, v]) => [
            k,
            {
              orchestrates: [...v.ws].sort(),
              recorded: [...v.recorded].sort(),
              unrecorded: v.unrecorded,
            },
          ]),
        );
      }),

    readProvenance: (ws) =>
      run((d): Provenance[] => {
        const out: Provenance[] = [];
        for (const r of listLogs(d, { workstream: ws })) {
          if (!r.actorSession || !r.key.startsWith(`${ws}/`)) continue;
          const turnId = r.actorAnchor ?? undefined;
          out.push({
            sessionKey: r.actorSession,
            ...(turnId ? { turnId } : {}),
            taskKey: r.key.split("#")[0] as string,
            verb: r.intent ?? r.kind,
            at: r.createdAt,
            ...(r.actorRole ? { role: r.actorRole } : {}),
            receipt: {
              source: "mu:ops",
              precision: turnId?.includes(":") ? "tool_call" : turnId ? "entry" : "entity",
              durability: "durable",
            },
            // Declared attribution rides beside (never replaces) the session/role above.
            ...(r.actionContext ? { actionContext: r.actionContext } : {}),
            hlc: r.hlc,
            machineId: r.machineId,
          });
        }
        return out;
      }),

    readWorktree: (ws, agent, incarnation) =>
      run((d) => {
        let w = incarnation === undefined ? getWorktreeFor(d, ws, agent) : undefined;
        if (incarnation !== undefined) {
          const a = listAgents(d, { workstream: ws }).find(
            (x) => x.incarnation === incarnation && x.name === agent,
          );
          const at = a?.host === null && a.cwd && a.base ? getWorktreeAt(d, a.cwd) : undefined;
          if (at && at.agent === agent && at.workstream === ws && at.base === a?.base) w = at;
        }
        return w ? { path: w.path, root: w.root, base: w.base } : null;
      }),

    readCloseRecord: (ws, id) => run((d) => closeRecords(d, ws, [id])[id] ?? null),

    readCloseRecords: (ws, ids) => run((d) => closeRecords(d, ws, ids)),

    readSessionAgents: (sessionId) =>
      run((d) => {
        if (!/^[0-9A-Za-z-]+$/.test(sessionId)) return null; // not a session id: unknown
        const flag = new RegExp(`(^|\\s)--session-id[= ]${sessionId}(\\s|$)`);
        return listAgents(d)
          .filter((a) => typeof a.command === "string" && flag.test(a.command))
          .map((a) => ({ name: a.name, workstream: a.workstreamName }));
      }),
    readWorktreeAt: (path) =>
      run((d) => {
        // pi records the physical cwd; mu may register the path through a symlinked
        // MU_STATE_DIR (or the other way round): compare realpaths on both sides.
        const real = (p: string) => {
          try {
            return realpathSync(p);
          } catch {
            return p;
          }
        };
        const want = real(path);
        const w = getWorktreeAt(d, path) ?? listWorktrees(d).find((r) => real(r.path) === want);
        return w ? { path: w.path, root: w.root, base: w.base } : null;
      }),

    readClaimWorktrees: (ws, id) =>
      run((d): WorktreeFact[] => {
        // A claim op names the claimant (`source`) and its incarnation (`owner_id`); since mu
        // capture rev 10 (#20) also its workstream (`agent_workstream`). Only THIS machine's
        // claims count: a peer's claimant has no checkout here, and its claim cannot stand in
        // for local evidence. A live incarnation is exact: its own agent row's local cwd and
        // base, checked against that registry row. A reaped one is narrowed to its recorded
        // workstream (older claims: any workstream), every row of the name made at or before
        // the claim (a namesake spawned later is not it). The registry has no incarnation
        // column, so a historical match narrows what to probe, it does not prove the
        // incarnation; over-probing only refuses, it never passes dirty work.
        const me = localMachineId(d);
        const claims = listLogs(d, { workstream: ws }).filter(
          (r) =>
            r.key === `${ws}/${id}` &&
            r.intent === "task.claim" &&
            r.machineId === me &&
            jsonField(r.payload, "owner_id") != null,
        );
        if (claims.length === 0) return [];
        const agents = listAgents(d);
        const out = new Map<string, WorktreeFact>();
        const add = (w: { path: string; root: string; base: string }) =>
          out.set(w.path, { path: w.path, root: w.root, base: w.base });
        for (const c of claims) {
          const live = agents.find((a) => a.incarnation === jsonField(c.payload, "owner_id"));
          if (live) {
            const at =
              live.host === null && live.cwd && live.base ? getWorktreeAt(d, live.cwd) : undefined;
            if (
              at &&
              at.agent === live.name &&
              at.workstream === live.workstreamName &&
              at.base === live.base
            )
              add(at);
            continue;
          }
          const scope = jsonField(c.payload, "agent_workstream");
          const rows = typeof scope === "string" ? listWorktrees(d, scope) : listWorktrees(d);
          for (const w of rows) if (w.agent === c.source && w.createdAt <= c.createdAt) add(w);
        }
        return [...out.values()];
      }),

    readRecordCapabilities: () =>
      run(
        (d): RecordCapabilityReport => ({
          // The path `d` was opened at (run() opened it), never the configured path re-resolved.
          dbPath: openedDbPath as string,
          ...readRecordCapabilities(d),
        }),
      ),

    readDecisionSet: (goal, setId, opts = {}) =>
      run((d) =>
        readDecisionSet(
          d,
          goal,
          setId,
          opts.expectedCandidates !== undefined
            ? { expectedCandidates: opts.expectedCandidates }
            : {},
        ),
      ),

    listDecisionSets: (goal) => run((d) => listDecisionSets(d, goal)),

    readLandingReceipts: (unit) => run((d) => readLandingReceipts(d, unit)),

    readLandingCompletion: (unit) => run((d) => readLandingCompletion(d, unit)),

    readGoalNoteSnapshot: (goal) => run((d) => readGoalNoteSnapshot(d, goal)),

    readNoteOpRefs: (task, n) => run((d) => readNoteOpRefs(d, task, n)),

    readActionReceipt: (actionId) =>
      run((d) => {
        requireTyped(d);
        return readActionReceipt(d, actionId) ?? null;
      }),

    readReportLengths: (taskKeys) =>
      run((d): Record<string, number> => {
        const out: Record<string, number> = {};
        for (const k of taskKeys) {
          const i = k.indexOf("/");
          const report = listNotes(d, k.slice(i + 1), k.slice(0, i))
            .filter((n) => n.kind === "report")
            .at(-1);
          if (report) out[k] = report.content.length;
        }
        return out;
      }),

    close() {
      try {
        db?.close();
      } catch {
        // ignore
      }
      db = null;
      openedDbPath = null;
    },
  };
}
