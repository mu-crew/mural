// Shared API / domain types. Source of truth: docs/specs/2026-11-26-mural.md §5.

export type Resolution =
  | "ctl"
  | "hook_session_id"
  | "route_facts"
  | "resume_command"
  | "cwd"
  | "heuristic"
  | "remote";

// ---- Actions -------------------------------------------------------------

export type ActionTarget =
  | { kind: "mu"; workstream: string; agent: string; harness: string }
  | { kind: "murmur"; jumpTarget: string };

export type ActionCode =
  | "ok"
  | "undelivered"
  | "already_idle"
  | "unconfirmed"
  | "usage"
  | "unsupported"
  | "not_found"
  | "conflict"
  | "refused"
  | "substrate"
  | "failed"
  | "timeout"
  | "binary_missing"
  | "no_client"
  | "rex_app"
  | "rex_no_peer"
  | "pane_gone"
  | "not_initialised"
  | "bad_target"
  | "peer_unreachable"
  | "no_tmux"
  | "rex_host_unset";

export interface ActionResult {
  ok: boolean;
  code: ActionCode;
  message?: string;
  hint?: string;
  client?: string;
  data?: unknown;
}

// ---- Snapshot ------------------------------------------------------------

export interface AdapterHealth {
  status: "ok" | "not_initialized" | "version_mismatch" | "io_error";
  message?: string;
}

export interface AgentPlacement {
  placement: "local" | "remote_workspace" | "remote_loop";
  transport?: "none" | "mule" | "session" | "lease" | "plugin_job";
  hostKind?: "local" | "your_host" | "provisioned_host";
  hostName?: string;
}

export interface SessionBinding {
  sessionKey: string;
  harness: string;
  host: string;
  placement?: AgentPlacement;
  resolution: Resolution;
  paneId?: string;
  taskKey: string | null;
  role: "worker" | "delegate" | "standalone";
  branchHeadId?: string;
  active: boolean;
}

export type NextKind =
  | "blocked"
  | "done"
  | "error"
  | "crashed"
  | "stalled"
  | "dead"
  | "permission"
  | "input"
  | "human_needed"
  | "refused_delegate";

export interface NextItem {
  id: string;
  source: "murmur" | "mu" | "both";
  kind: NextKind;
  urgency: number;
  title: string;
  summary: string;
  host?: string;
  workstream?: string;
  taskKey?: string;
  sessionKey?: string;
  jumpTarget?: string;
  placement?: AgentPlacement;
  actions: ("reply" | "answer" | "abort" | "jump" | "open_task")[];
  /** Role of the agent behind this item (same scheme as the Agents list). */
  role?: AgentRoleInfo;
  updatedAt: string;
}

/** A tool pi is executing right now (mu `DashboardAgent.tool`). `since` is epoch ms. */
export interface RunningTool {
  name: string;
  since: number;
  /** Computed at read time; absent from the global snapshot (it would churn the hash). */
  elapsedMs?: number;
}

export interface AgentTelemetry {
  cwd?: string;
  model?: string;
  provider?: string;
  effort?: string;
  contextPct?: number;
  contextTokens?: number;
  contextWindow?: number;
  cacheRead?: number;
  cacheWrite?: number;
  costTotal?: number;
}

/**
 * What kind of agent this is. Orchestrators first, workers last in agent lists. "unrecorded":
 * the session has mu ops but mu recorded no role on them; "standalone": no mu ops at all.
 */
export type AgentRole = "orchestrator" | "worker" | "delegate" | "standalone" | "unrecorded";

export interface AgentRoleInfo {
  role: AgentRole;
  /** Where the role came from: recorded by mu / murmur, or mu's ops (`actor_role`). */
  source: "mu:agents" | "murmur:@mu_role" | "mu:ops" | "delegate-sessions" | "none";
  /** Orchestrator: workstreams of the ops mu recorded it as orchestrator on. */
  orchestrates?: string[];
}

export interface AgentSummary {
  id: string;
  sessionKey?: string;
  name: string;
  source: "murmur" | "mu" | "both";
  harness: string;
  state: string;
  host?: string;
  workstream?: string;
  taskKey?: string;
  jumpTarget?: string;
  placement?: AgentPlacement;
  target?: ActionTarget;
  runningTool?: RunningTool;
  telemetry?: AgentTelemetry;
  /** Role (orchestrator / worker / delegate / standalone) with its receipt. */
  role?: AgentRoleInfo;
  updatedAt: string;
}

export interface WorkstreamSummary {
  name: string;
  latestSeq: number;
  openTasks: number;
  closedTasks: number;
}

export interface MuralSnapshot {
  generatedAt: string;
  health: { mu: AdapterHealth; murmur: AdapterHealth };
  next: NextItem[];
  agents: AgentSummary[];
  workstreams: WorkstreamSummary[];
}

// ---- Graph ---------------------------------------------------------------

export interface WorkNode {
  key: string;
  id: string;
  title: string;
  kind: "task" | "delegate";
  status: string;
  substate: string;
  owner: string | null;
  /** The owner's own workstream, from its exact incarnation (`tasks.owner_id`); null when
   *  mu's agent rows cannot name it (an owner of unknown identity). */
  ownerWorkstream?: string | null;
  /** That exact incarnation (`tasks.owner_id`), set with ownerWorkstream: its checkout is
   *  the one its own agent row names, never an older namesake's. */
  ownerIncarnation?: number;
  model: string | null;
  unblocksCount: number;
  checksTally?: { confirmed: number; refuted: number; pending: number; refused: number };
  sessionBindings: SessionBinding[];
  branchCount: number;
  runningTool?: RunningTool;
}

export interface WorkEdge {
  from: string;
  to: string;
  kind: "blocks" | "judges" | "spawned";
}

export interface WorkGraph {
  workstream: string;
  latestSeq: number;
  nodes: WorkNode[];
  edges: WorkEdge[];
  collapsedClosed?: number;
}

export interface TaskDetail {
  key: string;
  workstream: string;
  id: string;
  title: string;
  status: string;
  substate: string;
  owner: string | null;
  /** See WorkNode.ownerWorkstream / ownerIncarnation. */
  ownerWorkstream?: string | null;
  ownerIncarnation?: number;
  /** `current`: written during the task's current claim/completion (see the mu adapter);
   *  a LANDED receipt counts only when it is. */
  notes: {
    seq: number;
    author: string;
    at: string;
    kind: string;
    text: string;
    current?: boolean;
  }[];
  verdicts: { delegate: string; verdict: string; summary: string }[];
  delegates: { callId: string; agent?: string; status: string }[];
  hints: string[];
}

// ---- Conversation --------------------------------------------------------

export interface BranchPoint {
  nodeId: string;
  label?: string;
  leafIds: string[];
}

export interface ToolCallDiff {
  path: string;
  language?: string;
  format: "unified";
  hunks: string;
}

export interface ToolCall {
  id?: string;
  name: string;
  status?: string;
  isError?: boolean;
  durationMs?: number;
  summary?: string;
  input?: string;
  output?: string;
  truncated?: boolean;
  diffs?: ToolCallDiff[];
}

export interface TurnNode {
  id: string;
  parentId: string | null;
  role: "user" | "assistant" | "system" | "summary";
  kind?:
    | "compaction"
    | "branch_summary"
    | "retracted"
    | "mu-delegate"
    | "mu-keep-driving"
    | "mu-return";
  retracted?: boolean;
  text: string;
  /** Assistant thinking text, when the adapter captured it. */
  thinking?: string;
  images?: { src?: string; blobId?: string; bytes?: number; mimeType?: string; alt?: string }[];
  htmlArtifacts?: { title?: string; html: string }[];
  headings: string[];
  toolCalls: ToolCall[];
  settledDelegate?: { callId: string; taskKey?: string; verdict?: string; summary: string };
  /** Why an assistant turn ended; lets the UI keep `error`/`aborted` prominent. */
  stopReason?: "stop" | "toolUse" | "error" | "aborted" | "length";
  timestamp: string;
  /**
   * pi: raw id of the last transcript entry folded into this turn (an assistant turn's final
   * tool result), when it is not the turn's own entry. pi's /tree lands "at" this turn there.
   */
  lastEntryId?: string;
}

export interface ConversationTree {
  sessionKey: string;
  sessionId?: string;
  /** Working directory recorded in the transcript header, when present. */
  cwd?: string;
  /** Telemetry extracted from the transcript (model, provider, effort, usage, cost). */
  telemetry?: AgentTelemetry;
  sourceFile?: string;
  harness: string;
  capability: "tree" | "linear" | "pane_only";
  resolution: Resolution;
  degraded?: string[];
  /**
   * The fork parent. `nodeId`: the turn the child's own branch hangs off (pi: the parent of the
   * first new entry on the child's active branch). `atRoot`: that branch starts at the root
   * (a fork before prompt 1); nothing on it is inherited.
   */
  forkedFrom?: { sessionKey?: string; sessionRef: string; nodeId?: string; atRoot?: boolean };
  rootIds: string[];
  activeLeafId: string | null;
  nodes: Record<string, TurnNode>;
  branchPoints: BranchPoint[];
  fallbackGlance?: string;
}

// ---- Inline review (Milestone 2) ----------------------------------------

export type CommentAnchor =
  | {
      type: "prose";
      turnId: string;
      blockIndex: number;
      range?: { startLine: number; endLine: number };
    }
  | {
      type: "code";
      turnId: string;
      blockIndex: number;
      lang?: string;
      range?: { startLine: number; endLine: number };
    }
  | {
      type: "diff";
      turnId: string;
      toolCallIndex?: number;
      path: string;
      side: "old" | "new";
      lines: { start: number; end: number };
      hunk?: { header: string };
    }
  | {
      type: "artifact";
      turnId: string;
      kind: "image" | "html" | "markdown";
      index: number;
      title?: string;
      src?: string;
    }
  | { type: "turn"; turnId: string }
  | {
      type: "worktree";
      workstream: string;
      agent: string;
      path: string;
      side: "old" | "new";
      lines: { start: number; end: number };
      hunk?: { header: string };
      base: "HEAD";
      diffGeneratedAt: string;
    };

export interface InlineComment {
  id: string;
  sessionKey: string;
  branchHeadId?: string;
  anchor: CommentAnchor;
  quote: string;
  body: string;
  kind: "issue" | "suggestion" | "question" | "nit" | null;
  createdAt: string;
  state: "draft" | "sent";
  sentAt?: string;
}

export interface WorktreeFileDiff {
  path: string;
  oldPath?: string;
  status: "added" | "modified" | "deleted" | "renamed";
  binary?: boolean;
  additions: number;
  deletions: number;
  /** Unified diff text from the first `@@` on (empty in summary mode). */
  hunks: string;
}

/** `GET /api/worktrees/:ws/:agent/diff` (read-only `git diff HEAD` in the agent's worktree). */
export interface WorktreeDiff {
  base: "HEAD";
  files: WorktreeFileDiff[];
  /** Names only, no content. */
  untracked: string[];
  truncated?: { reason: "bytes" | "files"; shown: number; total: number };
  generatedAt: string;
}

/** `GET /api/files` — a previewable file under an allowed root. */
export interface FileInfo {
  /** Resolved absolute path. */
  path: string;
  kind: "markdown" | "html" | "code" | "image" | "binary";
  lang?: string;
  size: number;
  mime: string;
  /** Present for markdown/html/code, up to 1 MB. */
  text?: string;
  truncated: boolean;
  /** `/artifact/<rootId>/<relpath>`: raw bytes under CSP `sandbox allow-scripts`. */
  rawUrl: string;
}

export interface ArtifactRef {
  path: string;
  kind: FileInfo["kind"];
  source: "write" | "edit" | "read" | "link" | "html_block";
  turnId: string;
}

/** Payload of the per-session SSE `event: session`. */
export interface SessionStreamEvent {
  tree: ConversationTree;
  runningTool?: RunningTool;
}

// ---- v0.3.0 Goal, Provenance Receipts & Visual Vocabulary ----------------

export type ActorKind = "os_user" | "agent" | "session" | "daemon" | "literal_user" | "unknown";

export interface ActorBadgeInfo {
  kind: ActorKind;
  label: string;
  harness?: string;
}

export interface Receipt {
  source: string;
  precision: "entity" | "entry" | "tool_call";
  durability: "durable" | "live_only";
}

export interface ReturnPort {
  callId?: string;
  sourceTaskKey?: string;
  sourceSessionKey?: string;
  targetSessionKey: string;
  targetEntryId: string;
  kind: "delegate_settle" | "branch_summary";
  verdict?: string;
  summary: string;
  receipt: Receipt;
}

export interface GoalWave {
  id: string;
  workstream: string;
  wave: string;
  callerSessionKey?: string;
  callerTurnId?: string;
  calls: {
    callId: string;
    taskKey: string;
    targetTaskKey?: string;
    state: string;
    verdict?: string;
    /** Delegate label (`request.label`). */
    label?: string;
    /** Length of the delegate's `report` note, when one exists. */
    reportLength?: number;
    /** A delivery of this answer sits on an abandoned branch only (never `⇠ returned`). */
    offBranchDelivery?: boolean;
    sessionKey?: string;
    model?: string;
    pruned?: boolean;
  }[];
  tally: {
    confirmed: number;
    refuted: number;
    pending: number;
    refused: number;
    pruned: number;
  };
  receipt: Receipt;
}

export interface GoalFork {
  parentSessionKey: string;
  childSessionKey: string;
  originEntryId?: string;
  /** The child's own branch starts at the root (a fork before prompt 1). */
  originRoot?: boolean;
  displayPromptId?: string;
  receipt: Receipt;
}

/** How a launch slot was observed (spec §2 item 3): never inferred from the LAUNCH note alone. */
export type SlotVia = "parentSession" | "spawn" | "delegate" | "task";

export interface SetSlot {
  /** Typed ref as written in the LAUNCH note (the candidate id in a JOIN). */
  ref: string;
  /** False until observed: drawn dashed as "launch requested". */
  observed: boolean;
  via?: SlotVia;
  label?: string;
  /** Delegate call state / task status, when observed. */
  state?: string;
  verdict?: string;
  reportLength?: number;
  callId?: string;
  taskKey?: string;
  sessionKey?: string;
  /** A delegate call's agent (mu `delegate_calls.agent`, in the call's workstream). */
  agent?: string;
  returned?: boolean;
  offBranchDelivery?: boolean;
  /** A `wave:` slot's calls (every call of the wave in mu): identities the JOIN checks, and
   *  each call's state / verdict / report length (evidence that moves when one finishes). */
  members?: {
    callId: string;
    taskKey: string;
    agent?: string;
    sessionKey?: string;
    state?: string;
    verdict?: string;
    reportLength?: number;
  }[];
  /** A fork arm's own answer once it exists: the latest assistant entry after the fork point
   *  on the arm's active branch (inherited history is never the arm's answer). */
  answer?: { entryId: string; length: number };
  /** Why the slot's calls could not be read (unreadable mu, ambiguous identity): C and JOIN refuse. */
  unknown?: string;
}

/**
 * A set's decision. `typed`: a mu typed decision revision (solid: mu validated the complete
 * partition and its ancestry). `legacy`: a `JOIN [v1]` review note (dashed: a convention in
 * prose, shown only when no applicable typed record exists).
 */
export interface GoalDecision {
  /** Identity: the typed revision's content id, or `note:<seq>` for a legacy JOIN note. */
  id: string;
  kind: "typed" | "legacy";
  /** Legacy: seq of the JOIN note (a display label only, never an identity across peers). */
  seq?: number;
  /** Typed: the revision's first live put HLC. */
  hlc?: string;
  /** Typed: the JOIN note put this revision was imported from, if any. */
  legacyNote?: string;
  /** Typed: who mu recorded as the revision's author. */
  author?: string;
  entries: { verdict: "keep" | "drop" | "defer"; ref: string; reason: string }[];
  rationale: string;
  /** `mu:decision_sets` (solid) or `mural-convention:review-note` (dashed). */
  receipt: "mu:decision_sets" | "mural-convention:review-note";
}

/**
 * Where a set's decision stands. `undecided`: no decision. `decided`: one current decision.
 * `conflict`: several typed heads, an unanchored head, or a late legacy JOIN newer than the
 * typed head (migration divergence): an explicit reconciliation over all `decisionHeads`
 * settles it. `unavailable`: the decision history could not be read (or mu's capability
 * reading is not a typed DB nor a known legacy one): nothing may be recorded.
 */
export type DecisionState = "undecided" | "decided" | "conflict" | "unavailable";

/** `POST /api/actions/join` (structured): one decision over a LAUNCH set's complete roster.
 *  `parents` are every head the reviewer saw (`GoalSet.decisionHeads`). */
export interface DecisionSubmission {
  setId: string;
  parents: string[];
  dispositions: { ref: string; verdict: "keep" | "drop" | "defer"; reason: string }[];
  evidence: { ref: string; sha256: string }[];
  rationale: string;
}

/** A candidate set read from a strict `LAUNCH [v1]` note on the Goal. */
export interface GoalSet {
  id: string;
  kind: "fork" | "wave" | "subtasks";
  source: string;
  noteSeq: number;
  /** When mu recorded the LAUNCH note (its `created_at`); the Close guard's launch window. */
  launchedAt?: string;
  receipt: "mural-convention:launch-note";
  slots: SetSlot[];
  /** The current decision, only when `decisionState` is `decided`. */
  decision?: GoalDecision;
  /** Absent on a set read before slice 4: `decision` present means decided. */
  decisionState?: DecisionState;
  /** What a new decision must name as `parents`: every typed head (sorted), or the legacy
   *  JOIN note it supersedes (`note:<seq>`) on a legacy installation. */
  decisionHeads?: string[];
  /** Which history the heads belong to: mu typed records, or legacy JOIN notes. */
  decisionSource?: "typed" | "legacy";
  /** In `conflict`: the competing typed head revisions. */
  decisionConflict?: GoalDecision[];
  /** JOIN [v1] notes not linked to any typed revision and newer than the typed head: dashed
   *  history (and divergence) that is never read as the decision. */
  lateLegacy?: { seq: number; hlc?: string }[];
  /** Live typed revisions of this set under another roster: an audit diagnostic only. */
  foreignRevisions?: number;
  /** Why the decision is unavailable (or what is odd about it). */
  decisionProblem?: string;
}

/** One mu op attributed to an exact harness session (and turn) by upstream provenance. */
export interface Provenance {
  sessionKey: string;
  /** Assistant turn (`<entry id>[:<toolCallId>]`) that ran the verb. */
  turnId?: string;
  taskKey: string;
  verb: string;
  at: string;
  /** mu's recorded `actor_role` for the op; absent when mu recorded none. */
  role?: "orchestrator" | "worker" | "delegate";
  receipt: Receipt;
  /** The op's declared action context (mu sync v3): who said they asked for it, and from
   *  where. Declared attribution, not proof; separate from the session/role above. Absent
   *  when the op carries none. */
  actionContext?: ActionContextView;
  /** The op's HLC (its cross-machine identity, with `machineId`). */
  hlc?: string;
  /** The peer that wrote the op. */
  machineId?: string;
}

/** mu's `ActionContext` (slice 4 §1), structurally: a declared action, never authentication. */
export interface ActionContextView {
  actionId: string;
  initiator: string;
  onBehalfOf: string | null;
  origin:
    | { kind: "thread"; sessionKey: string; entryId: string }
    | { kind: "task"; task: string }
    | null;
}

export interface ModelInfo {
  provider: string;
  model: string;
  /** `provider/model`, as accepted by `--model` and `/model`. */
  id: string;
  thinking: boolean;
}

/** `GET /api/models`. */
export interface ModelsResponse {
  models: ModelInfo[];
  efforts: string[];
}

/** `GET /api/goals/:ws/:id` — exact read-only Goal dependency cone & provenance. */
export interface GoalData {
  goalKey: string;
  workstream: string;
  id: string;
  title: string;
  status: string;
  nodes: WorkNode[];
  edges: WorkEdge[];
  /** Count of downstream open tasks blocked by each node key. */
  blocksDownstream: Record<string, number>;
  waves: GoalWave[];
  /** mu's overview could not be read: `waves` being empty proves nothing. */
  wavesUnreadable?: boolean;
  /** The Goal's notes could not be read: its LAUNCH sets are unknown (C and JOIN refuse). */
  setsUnreadable?: boolean;
  returns: ReturnPort[];
  forks: GoalFork[];
  /** Candidate sets from `LAUNCH [v1]` notes (spec §4). */
  sets?: GoalSet[];
  /** Prose `ACCEPT:` notes: shown as "untyped acceptance", never upgraded. */
  acceptances?: { seq: number; author: string; text: string }[];
  /** Exact session/turn attribution of mu ops on the cone's tasks, oldest first. */
  provenance: Provenance[];
  /** Live-only owner bindings (explicitly marked durability: "live_only"). */
  liveOwners: Record<string, { agent: string; sessionKey?: string; receipt: Receipt }>;
}
