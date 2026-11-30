// projector: merges mu + murmur state into MuralSnapshot, owns the poll loop, and fronts
// the on-demand reads and steering actions the HTTP layer exposes.
// Spec: docs/specs/2026-11-26-mural.md §4.5, §5 (dedupe + urgency rules).

import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, isAbsolute, join, sep } from "node:path";
import { type PaneView, renderState, type TmuxServer } from "@mu-crew/murmur";
import { canonicalNote, canonicalRef, formatJoin, parseJoin } from "../shared/conventions.js";
import { landsBefore } from "../shared/fork.js";
import { latestAnswerNode } from "../shared/relay.js";
import type {
  ActionResult,
  ActionTarget,
  AdapterHealth,
  AgentPlacement,
  AgentSummary,
  AgentTelemetry,
  ConversationTree,
  DecisionSubmission,
  GoalData,
  GoalFork,
  InlineComment,
  MuralSnapshot,
  NextItem,
  NextKind,
  RunningTool,
  SessionBinding,
  TaskDetail,
  WorkGraph,
} from "../shared/types.js";
import type { AcceptSpec, CliActions, CloseSpec, PromoteSpec, SplitSpec } from "./actions.js";
import type { MuAdapter, MuOverview } from "./adapters/mu.js";
import type { MurmurAdapter } from "./adapters/murmur.js";
import {
  DELEGATE_SESSIONS_DEFAULT,
  delegateTaskOfFile,
  isUuid,
  legacySessionKey,
  paneSessionKey,
  parseSessionKey,
  UUID_HARNESSES,
  uuidFromSessionFile,
  uuidSessionKey,
} from "./adapters/session/identity.js";
import type { SessionSource, SessionTreeReader } from "./adapters/session/index.js";
import {
  resolveByCwdDetailed,
  resolveExact,
  resolveSessionByUuid,
} from "./adapters/session/resolve.js";
import { denied, isTooBroadRoot } from "./files.js";
import {
  applyTypedDecision,
  applyUnavailableDecision,
  buildGoal,
  currentDecision,
  type GoalCandidate,
  legacyJoinNotes,
  rankGoals,
} from "./goals.js";
import { MURAL_AUTHOR } from "./identity.js";
import {
  type CloseRecord,
  type Landed,
  type LandingDeps,
  type LandingSpec,
  NO_TYPED,
  type RecordWriteMode,
  type WorktreeFact,
} from "./landing.js";
import { classifyRole } from "./roles.js";

// ---- Public types --------------------------------------------------------

export interface LaunchContext {
  insideTmux: boolean;
  tmuxSocket: string | null;
  rexSession: string | null;
}

export interface HealthResponse {
  mu: AdapterHealth;
  murmur: AdapterHealth;
  launch: LaunchContext;
}

export interface SearchHit {
  kind: "workstream" | "agent" | "task" | "next" | "turn";
  id: string;
  title: string;
  snippet?: string;
  workstream?: string;
  taskKey?: string;
  sessionKey?: string;
  nodeId?: string;
}

export interface SearchResponse {
  query: string;
  scope: string;
  results: SearchHit[];
}

export type Outcome<T> = { ok: true; data: T } | { ok: false; status: 404 | 503; message: string };

export interface ProjectorOptions {
  mu: MuAdapter;
  murmur: MurmurAdapter;
  session: SessionTreeReader;
  actions: CliActions;
  pollMs?: number;
  now?: () => number;
  env?: NodeJS.ProcessEnv;
  /** Extra directories `/api/assets` may serve images from (agent cwds are always allowed). */
  assetRoots?: string[];
  /** Locate a pi session file by session id; default scans the pi sessions dir. */
  resolveSessionFile?: (sessionId: string) => string | undefined;
  /** Root of mu delegate session files; default `~/.local/state/mu5/delegate-sessions`. */
  delegateSessionsDir?: string;
  /** Attached tmux clients (name + activity) for jump; default `tmux list-clients`. */
  listClients?: () => Promise<{ name: string; activity: number }[]>;
}

export interface Projector {
  /** Returns the latest snapshot, computing one first if none is cached. */
  snapshot(): Promise<MuralSnapshot>;
  tick(): Promise<MuralSnapshot>;
  /** Polling starts at the first subscriber and stops at zero. Emits only on change. */
  subscribe(listener: (s: MuralSnapshot) => void): () => void;
  clientCount(): number;
  health(): Promise<HealthResponse>;
  graph(ws: string, opts?: { closed?: boolean }): Promise<Outcome<WorkGraph>>;
  task(ws: string, id: string): Promise<Outcome<TaskDetail>>;
  session(key: string): Promise<Outcome<ConversationTree>>;
  /** Dependency cone, delegate waves, return ports and forks of a pinned task. */
  goal(ws: string, id: string): Promise<Outcome<GoalData>>;
  /** Goal picker candidates: tasks with blockers first, parked/triage excluded. */
  goals(opts?: { limit?: number }): Promise<Outcome<GoalCandidate[]>>;
  /**
   * Fresh read for live streaming: re-ticks mu/murmur, then returns the tree, the session's
   * running tool (elapsedMs filled) and the local JSONL path to watch, if any.
   */
  liveSession(
    key: string,
    opts?: { refresh?: boolean },
  ): Promise<Outcome<{ tree: ConversationTree; runningTool?: RunningTool; sessionFile?: string }>>;
  /** Re-ticks, then returns the session's running tool (elapsedMs filled), if any. */
  getRunningTool(key: string): Promise<RunningTool | undefined>;
  /** Verified cwd of a mu agent (`<ws>`, `<agent>`); null when unknown. */
  agentCwd(ws: string, agent: string): Promise<string | null>;
  /** mu's worktree row (path, root, base) of an exact agent incarnation's own checkout;
   *  null when none, unreadable, or the incarnation is unknown. */
  agentWorktree(ws: string, agent: string, incarnation?: number): Promise<WorktreeFact | null>;
  /** The `agent.close` landing record of a task's last owner (mu 6); null when none. */
  closeRecord(ws: string, id: string): Promise<CloseRecord | null>;
  /** closeRecord for several tasks of one workstream, in one mu read. */
  closeRecords(ws: string, ids: readonly string[]): Promise<Record<string, CloseRecord | null>>;
  /** Verified local cwd of a session; null when unknown or remote. */
  sessionCwd(key: string): Promise<string | null>;
  /**
   * What exists for pi session `uuid` right now: mu agents whose pane runs it and its transcript
   * (a fresh probe, past the negative-lookup cache). null when mu could not be read.
   */
  piSession(uuid: string): Promise<{
    agents: { name: string; workstream: string }[];
    transcript: string | null;
  } | null>;
  blob(key: string, nodeId: string, n: number): Promise<Outcome<{ mime: string; data: Buffer }>>;
  asset(path: string): Promise<Outcome<{ mime: string; data: Buffer }>>;
  search(q: string, scope?: string, target?: string): Promise<SearchResponse>;
  send(target: ActionTarget, text: string): Promise<ActionResult>;
  answer(target: ActionTarget, keys: string[]): Promise<ActionResult>;
  abort(target: ActionTarget): Promise<ActionResult>;
  jump(jumpTarget: string, client?: string): Promise<ActionResult>;
  feedback(target: ActionTarget, comments: InlineComment[], note?: string): Promise<ActionResult>;
  taskNote(ws: string, id: string, text: string, review?: boolean): Promise<ActionResult>;
  closeTask(spec: CloseSpec): Promise<ActionResult>;
  /**
   * Record a set's decision as mural, all inside the Goal's serialisation, in the write mode
   * mu's CLI and SDK agree on (CliActions.decisionCapabilities):
   * - `typed`: a structured decision (`DecisionSubmission`) over the set's canonical LAUNCH
   *   roster, recorded with `mu decision record` (mu checks the heads CAS and replays);
   * - `legacy` (a positively identified pre-typed pair): a JOIN [v1] review note, from JOIN
   *   text or a structured decision whose parent is the `note:<seq>` it supersedes;
   * - `refused`: nothing is written (never a downgrade, never both).
   * Either way the decision is complete, every candidate worktree mu records is clean
   * (`checkout` reads one), and the LAUNCH roster / decision heads are re-read after that
   * (slow) probe, right before the write.
   */
  join(
    ws: string,
    id: string,
    req: string | DecisionSubmission,
    checkout: (path: string) => Promise<"clean" | "dirty" | "unknown">,
  ): Promise<ActionResult>;
  landed(ws: string, id: string, landed: Landed): Promise<ActionResult>;
  /** Typed landing receipts (slice 4 §5): the DB's capability, a unit's receipts for its
   *  current completion and that completion, all read through the SDK. */
  landingCapabilities: NonNullable<LandingDeps["landingCapabilities"]>;
  landingReceipts: NonNullable<LandingDeps["landingReceipts"]>;
  landingCompletion: NonNullable<LandingDeps["landingCompletion"]>;
  /** Whether `L` records a typed receipt, a legacy LANDED note, or nothing (CLI + SDK agree,
   *  CliActions.decisionCapabilities). */
  landingWriteMode(): Promise<RecordWriteMode>;
  /** `mu landing record`, serialised on the unit. */
  recordLanding(spec: LandingSpec): Promise<ActionResult>;
  /** mu's action receipt journal (SDK `readActionReceipt`), read at call time; unreadable when
   *  the mu adapter has no reader. An unpinned fork's Retry consults it (slice 4 §5). */
  readActionReceipt?: NonNullable<MuAdapter["readActionReceipt"]>;
  model(target: ActionTarget, model: string, effort?: string): Promise<ActionResult>;
  /** Move a live pi agent to an entry (pi /tree), then send `text` there: `mu agent navigate`. */
  navigate(target: ActionTarget, entryId: string, text?: string): Promise<ActionResult>;
  promote(spec: PromoteSpec): Promise<ActionResult>;
  split(spec: SplitSpec): Promise<ActionResult>;
  accept(spec: AcceptSpec): Promise<ActionResult>;
  close(): void;
}

// ---- Urgency -------------------------------------------------------------

/** Tier values, highest first (spec §5). */
export const URGENCY: Record<NextKind, number> = {
  permission: 100,
  input: 100,
  blocked: 100,
  human_needed: 80,
  crashed: 60,
  error: 60,
  dead: 60,
  stalled: 40,
  refused_delegate: 40,
  done: 20,
};

export function sortNext(items: NextItem[]): NextItem[] {
  return [...items].sort(
    (a, b) =>
      b.urgency - a.urgency || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
  );
}

// ---- Merge helpers -------------------------------------------------------

/**
 * The pane's murmur jump token. `murmur status --json` publishes it per pane
 * (`jump_target`), so that one is used as is. UPSTREAM GAP (murmur): neither
 * `jumpTarget()` nor `StatusJsonPane` is exported from the SDK, so for a pane without
 * one the token (`j1:` + base64url JSON `[host_id, server, pane]`,
 * murmur/src/jump-target.ts) is re-derived here. A Rex server stays a bare
 * `{ kind: "rex" }` on the wire (one Rex server per host), so a local and a remote Rex
 * block differ by `host_id` alone, as murmur's own tokens do.
 */
export function jumpTargetOf(
  p: Pick<PaneView, "host_id" | "server" | "pane"> & { jump_target?: unknown },
): string {
  if (typeof p.jump_target === "string" && p.jump_target.startsWith("j1:")) return p.jump_target;
  const body = JSON.stringify([p.host_id, p.server, p.pane]);
  return `j1:${Buffer.from(body, "utf8").toString("base64url")}`;
}

/**
 * The `mux_server` part of a pane session key. Every Rex pane is `rex`: the wire has no
 * Rex server name, and the key's host id already tells a local Rex from a peer's.
 */
const serverName = (s: TmuxServer | string | null | undefined): string =>
  !s
    ? "default"
    : typeof s === "string"
      ? s
      : s.kind === "default"
        ? "default"
        : s.kind === "rex"
          ? "rex"
          : `${s.kind}:${s.value}`;

type MuPane = MuOverview["panes"][string];

/**
 * Does this mu agent live in this murmur pane? Spec key is (host, mux_server, pane_id).
 * UPSTREAM GAP (mu/murmur): mu records the tmux server as `<pid>|<start>` while murmur uses
 * `{kind,value}`; they are not comparable. We match host + pane id, and where both sides
 * name the agent/workstream require them to agree (pane ids are unique only per server, so
 * a disagreement means another server's `%N`).
 */
export function samePane(
  agent: { name: string; workstream?: string },
  mu: MuPane | undefined,
  pane: PaneView,
): boolean {
  if (!mu || mu.paneId !== pane.pane) return false;
  // A mu remote worker's pane is local and holds the ssh session (runs_on); a peer's
  // own pane is non-local and carries the host name.
  const hostOk =
    mu.host === null ? pane.local : pane.local ? pane.runs_on === mu.host : pane.host === mu.host;
  if (!hostOk) return false;
  if (pane.agent_name && pane.agent_name !== agent.name) return false;
  if (pane.workstream && agent.workstream && pane.workstream !== agent.workstream) return false;
  return true;
}

function placementOf(pane: PaneView | undefined, muHost: string | null): AgentPlacement {
  const remoteHost = pane?.runs_on ?? (pane && !pane.local ? pane.host : null) ?? muHost;
  if (remoteHost)
    return {
      placement: "remote_workspace",
      transport: "session",
      hostKind: "your_host",
      hostName: remoteHost,
    };
  return { placement: "local", transport: "none", hostKind: "local" };
}

/** Optional telemetry a pane may carry; murmur 3.0's typed `PaneView` does not declare it. */
type PaneTelemetryExt = {
  model?: string | null;
  provider?: string | null;
  effort?: string | null;
  context_pct?: number | null;
  context_tokens?: number | null;
  context_window?: number | null;
  usage?: {
    cache_read?: number;
    cache_write?: number;
    cost_total?: number;
  } | null;
};

const paneTitleOf = (p: PaneView | undefined): string | null => p?.pane_title ?? null;

/** Telemetry straight from a murmur pane (no extra reads); undefined when nothing is known. */
export function telemetryOf(
  pane: PaneView | undefined,
  cwd: string | null | undefined,
): AgentTelemetry | undefined {
  const t: AgentTelemetry = {};
  const ext = pane as (PaneView & PaneTelemetryExt) | undefined;
  const c = cwd ?? pane?.cwd ?? pane?.resume_cwd;
  if (c) t.cwd = c;
  if (ext) {
    if (ext.model) t.model = ext.model;
    if (ext.provider) t.provider = ext.provider;
    if (ext.effort) t.effort = ext.effort;
    if (ext.context_pct != null) t.contextPct = ext.context_pct;
    if (ext.context_tokens != null) t.contextTokens = ext.context_tokens;
    if (ext.context_window != null) t.contextWindow = ext.context_window;
    if (ext.usage) {
      if (ext.usage.cache_read != null) t.cacheRead = ext.usage.cache_read;
      if (ext.usage.cache_write != null) t.cacheWrite = ext.usage.cache_write;
      if (ext.usage.cost_total != null) t.costTotal = ext.usage.cost_total;
    }
  }
  return Object.keys(t).length ? t : undefined;
}

const iso = (ms: number | null | undefined, fallback: string): string =>
  ms === null || ms === undefined ? fallback : new Date(ms).toISOString();

const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};
const ASSET_MAX_BYTES = 20 * 1024 * 1024;

function defaultResolveSessionFile(env: NodeJS.ProcessEnv): (id: string) => string | undefined {
  const cache = new Map<string, string>();
  let titleIndexAt = 0;
  const titleIndex = new Map<string, { file: string; mtimeMs: number }>();

  const refreshTitleIndex = (root: string) => {
    const t = Date.now();
    if (t - titleIndexAt < 5000 && titleIndex.size > 0) return;
    titleIndexAt = t;
    const candidates: { file: string; mtimeMs: number }[] = [];
    try {
      for (const dir of readdirSync(root)) {
        const dirPath = join(root, dir);
        let files: string[];
        try {
          files = readdirSync(dirPath);
        } catch {
          continue;
        }
        for (const f of files) {
          if (!f.endsWith(".jsonl")) continue;
          const full = join(dirPath, f);
          try {
            const st = statSync(full);
            if (st.isFile()) candidates.push({ file: full, mtimeMs: st.mtimeMs });
          } catch {
            // skip
          }
        }
      }
    } catch {
      return;
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const c of candidates.slice(0, 80)) {
      try {
        const raw = readFileSync(c.file, "utf8");
        let name: string | undefined;
        for (const line of raw.split("\n")) {
          if (!line.includes('"session_info"')) continue;
          try {
            const obj = JSON.parse(line) as { type?: string; name?: string };
            if (obj.type === "session_info" && typeof obj.name === "string" && obj.name.trim()) {
              name = obj.name.trim();
            }
          } catch {
            // skip malformed line
          }
        }
        if (name) {
          const prev = titleIndex.get(name);
          if (!prev || c.mtimeMs >= prev.mtimeMs) {
            titleIndex.set(name, c);
          }
        }
      } catch {
        // skip unreadable file
      }
    }
  };

  return (id) => {
    const key = id.trim();
    if (!key) return undefined;
    const hit = cache.get(key);
    if (hit && existsSync(hit)) return hit;
    const root =
      env.PI_SESSIONS_DIR ??
      join(env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "sessions");
    if (/^[A-Za-z0-9-]+$/.test(key)) {
      try {
        for (const dir of readdirSync(root)) {
          let files: string[];
          try {
            files = readdirSync(join(root, dir));
          } catch {
            continue;
          }
          const f = files.find((x) => x.endsWith(`_${key}.jsonl`));
          if (f) {
            const full = join(root, dir, f);
            cache.set(key, full);
            return full;
          }
        }
      } catch {
        // no sessions dir
      }
    }
    refreshTitleIndex(root);
    const byTitle = titleIndex.get(key);
    if (byTitle && existsSync(byTitle.file)) {
      cache.set(key, byTitle.file);
      return byTitle.file;
    }
    return undefined;
  };
}

function defaultListClients(): Promise<{ name: string; activity: number }[]> {
  return new Promise((resolve) => {
    execFile(
      "tmux",
      ["list-clients", "-F", "#{client_name}\t#{client_activity}"],
      { timeout: 3000, encoding: "utf8" },
      (err, stdout) => {
        if (err) return resolve([]);
        resolve(
          stdout
            .split("\n")
            .filter(Boolean)
            .map((l) => {
              const [name = "", act = "0"] = l.split("\t");
              return { name, activity: Number(act) || 0 };
            })
            .filter((c) => c.name),
        );
      },
    );
  });
}

interface BlobBlock {
  type?: string;
  data?: string;
  mimeType?: string;
  image_url?: string;
  source?: { data?: string; media_type?: string };
  id?: string;
  content?: BlobBlock[];
  tool_use_id?: string;
}
interface BlobEntry {
  type?: string;
  id?: string;
  uuid?: string;
  ordinal?: number;
  message?: { id?: string; role?: string; toolCallId?: string; content?: BlobBlock[] };
  payload?: { id?: string; type?: string; content?: BlobBlock[] };
}

// ---- Projector -----------------------------------------------------------

interface Computed {
  snapshot: MuralSnapshot;
  hash: string;
  sources: Map<string, SessionSource>;
  roots: string[];
  bindings: SessionBinding[];
  cwds: Map<string, string>;
  sessionCwds: Map<string, string>;
  /** Pre-0.3 base64url key -> current key, for live panes. */
  legacyKeys: Map<string, string>;
  /** Jump tokens of live Rex panes (from the structured `pane.server.kind`; tokens stay opaque). */
  rexJumpTargets: Set<string>;
}

const isString = (v: unknown): v is string => typeof v === "string";
const refuse = (message: string): ActionResult => ({ ok: false, code: "refused", message });

export function createProjector(o: ProjectorOptions): Projector {
  const now = o.now ?? Date.now;
  const env = o.env ?? process.env;
  const pollMs = o.pollMs ?? 1000;
  const resolveFile = o.resolveSessionFile ?? defaultResolveSessionFile(env);
  const listClients = o.listClients ?? defaultListClients;
  const delegateRoot = o.delegateSessionsDir ?? DELEGATE_SESSIONS_DEFAULT();
  const launch: LaunchContext = {
    insideTmux: Boolean(env.TMUX),
    tmuxSocket: env.TMUX?.split(",")[0] || null,
    rexSession:
      env.REX_BLOCK ?? env.REX_SESSION ?? env.REX_SESSION_ID ?? env.REX_SESSION_NAME ?? null,
  };

  let current: Computed | null = null;
  let inflight: Promise<Computed> | null = null;
  const listeners = new Set<(s: MuralSnapshot) => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  // First-seen time for items mu/murmur give no timestamp for; keeps the snapshot hash stable.
  const firstSeen = new Map<string, string>();
  const stamp = (id: string, at: string): string => {
    const v = firstSeen.get(id);
    if (v) return v;
    firstSeen.set(id, at);
    return at;
  };

  async function compute(): Promise<Computed> {
    const muRes = await o.mu.readOverview();
    const sessionRoles = (await o.mu.readSessionRoles?.())?.data ?? {};
    const mm = await o.murmur.readStatus();
    const ov = muRes.data;
    const panes = mm.status?.panes ?? [];
    const generatedAt = new Date(now()).toISOString();
    const sources = new Map<string, SessionSource>();
    const sessionCwds = new Map<string, string>();
    const bindings: SessionBinding[] = [];
    const legacyKeys = new Map<string, string>();
    const sessionOfAgent = new Map<string, string>();
    const usedPanes = new Set<PaneView>();
    const agents: AgentSummary[] = [];
    const agentById = new Map<string, AgentSummary>();
    const paneOfAgent = new Map<string, PaneView>();
    const next = new Map<string, NextItem>();
    const addNext = (n: NextItem) => {
      const prev = next.get(n.id);
      if (!prev || prev.updatedAt < n.updatedAt) next.set(n.id, n);
    };

    const bind = (
      agentId: string,
      pane: PaneView | undefined,
      mu: MuPane | undefined,
      harness: string,
      taskKey: string | null,
      role: SessionBinding["role"],
      active: boolean,
    ) => {
      const paneId = pane?.pane ?? mu?.paneId;
      if (!paneId) return;
      const server = pane ? serverName(pane.server) : (mu?.paneIdentity ?? "default");
      const sessionId = paneTitleOf(pane) ?? "";
      const hostId = pane?.host_id ?? "local";
      const remote = Boolean((pane && !pane.local) || mu?.host || pane?.runs_on);
      const resumeCommand = pane?.resume_command ?? null;
      const cwd = mu?.cwd ?? pane?.cwd ?? null;
      // Precedence: ctl sessionFile -> 7577 resume_command -> verified cwd -> pane title
      // -> unverified cwd. `how` records the stage that actually produced the file.
      let file: string | undefined;
      let how: SessionBinding["resolution"] = "heuristic";
      if (!remote) {
        const ctl = mu?.sessionFile
          ? resolveExact({
              harness,
              sessionFile: mu.sessionFile,
              env,
              delegateSessionsDir: delegateRoot,
              cwd,
            })
          : undefined;
        const viaResume =
          ctl ??
          (resumeCommand
            ? resolveExact({ harness, resumeCommand, env, delegateSessionsDir: delegateRoot, cwd })
            : undefined);
        if (ctl) [file, how] = [ctl, "ctl"];
        else if (viaResume) [file, how] = [viaResume, "resume_command"];
        else {
          const byCwd = cwd
            ? resolveByCwdDetailed(harness, cwd, env, harness === "pi" ? sessionId : undefined)
            : undefined;
          if (byCwd?.verified) [file, how] = [byCwd.file, "cwd"];
          else {
            const byName = harness === "pi" && sessionId ? resolveFile(sessionId) : undefined;
            if (byName) file = byName;
            else if (byCwd) [file, how] = [byCwd.file, "cwd"];
          }
        }
      }
      // Stable identity: `<harness>:<uuid>` for local sessions with a known UUID; the pane
      // key only for remote / pane_only / unresolved-UUID panes.
      const uuid =
        !remote && (UUID_HARNESSES as readonly string[]).includes(harness)
          ? uuidFromSessionFile(file)
          : undefined;
      const sessionKey = uuid
        ? uuidSessionKey(harness, uuid)
        : paneSessionKey(hostId, server, paneId);
      legacyKeys.set(legacySessionKey([hostId, server, paneId, sessionId]), sessionKey);
      const b: SessionBinding = {
        sessionKey,
        harness,
        host: pane?.host ?? "local",
        placement: placementOf(pane, mu?.host ?? null),
        resolution: remote ? "remote" : how,
        paneId,
        taskKey,
        role,
        active,
      };
      bindings.push(b);
      const src: SessionSource = { ...b, ...(file ? { sessionFile: file } : {}) };
      if (pane) {
        // Lazy: glance only fires when GlanceFallbackReader runs (e.g. remote, pane_only, or pruned sessionFile).
        Object.defineProperty(src, "glance", {
          enumerable: false,
          get: () => o.murmur.readGlance(pane) ?? undefined,
        });
      }
      sources.set(sessionKey, src);
      const localCwd = mu?.cwd ?? pane?.cwd;
      if (!remote && localCwd) sessionCwds.set(sessionKey, localCwd);
      sessionOfAgent.set(agentId, sessionKey);
    };

    // mu agents, enriched by a matching murmur pane.
    for (const a of ov?.agents ?? []) {
      const mp = ov?.panes[a.id];
      const pane = panes.find((p) => !usedPanes.has(p) && samePane(a, mp, p));
      if (pane) usedPanes.add(pane);
      const merged: AgentSummary = {
        ...a,
        source: pane ? "both" : "mu",
        placement: placementOf(pane, mp?.host ?? null),
        ...(pane ? { jumpTarget: jumpTargetOf(pane) } : {}),
        ...(telemetryOf(pane, mp?.cwd) ? { telemetry: telemetryOf(pane, mp?.cwd) } : {}),
      };
      agents.push(merged);
      agentById.set(a.id, merged);
      if (pane) paneOfAgent.set(a.id, pane);
      bind(a.id, pane, mp, a.harness, a.taskKey ?? null, "worker", a.state !== "dead");
      const sk = sessionOfAgent.get(a.id);
      if (sk) merged.sessionKey = sk;
    }
    // murmur-only panes.
    for (const p of panes) {
      if (usedPanes.has(p)) continue;
      usedPanes.add(p);
      const jt = jumpTargetOf(p);
      const harness = p.harness ?? p.cli ?? "unknown";
      const rs = renderState(p);
      const tel = telemetryOf(p, null);
      const a: AgentSummary = {
        id: `murmur:${jt}`,
        name: p.agent_name ?? paneTitleOf(p) ?? p.window_name ?? p.pane,
        source: "murmur",
        harness,
        state: rs === "running" ? "working" : rs,
        host: p.host,
        ...(p.workstream ? { workstream: p.workstream } : {}),
        jumpTarget: jt,
        placement: placementOf(p, null),
        target: { kind: "murmur", jumpTarget: jt },
        ...(tel ? { telemetry: tel } : {}),
        updatedAt: iso(p.updated_at, stamp(`agent:${jt}`, generatedAt)),
      };
      agents.push(a);
      agentById.set(a.id, a);
      paneOfAgent.set(a.id, p);
      bind(a.id, p, undefined, harness, null, "standalone", p.activity === "running");
      const sk = sessionOfAgent.get(a.id);
      if (sk) a.sessionKey = sk;
    }

    // ---- Roles ----
    for (const a of agents) {
      const file = a.sessionKey ? sources.get(a.sessionKey)?.sessionFile : undefined;
      a.role = classifyRole({
        muAgent: a.source !== "murmur",
        paneRole: paneOfAgent.get(a.id)?.role,
        delegateTask: file ? delegateTaskOfFile(delegateRoot, file) : undefined,
        ops: a.sessionKey ? sessionRoles[a.sessionKey] : undefined,
      });
    }

    // ---- Next ----
    // mu attention first, so a matching murmur "blocked" on the same agent is not doubled.
    const muBlocked = new Set<string>();
    const kindOf: Partial<Record<string, NextKind>> = {
      dead: "dead",
      permission: "permission",
      input: "input",
      stalled: "stalled",
      delegate: "refused_delegate",
      human: "human_needed",
    };
    for (const at of ov?.attention ?? []) {
      const kind = kindOf[at.kind];
      if (!kind) continue;
      const agentKind =
        kind === "dead" || kind === "permission" || kind === "input" || kind === "stalled";
      const agentId = agentKind && at.target ? `mu:${at.target}` : "";
      const ag = agentById.get(agentId);
      const taskKey = agentKind ? ag?.taskKey : (at.target ?? undefined);
      const workstream = at.workstream ?? ag?.workstream;
      if (kind === "permission" || kind === "input") muBlocked.add(agentId);
      const actions: NextItem["actions"] = [];
      if (ag?.target?.kind === "mu") {
        actions.push("reply");
        if (kind === "permission" || kind === "input") actions.push("answer");
        actions.push("abort");
      }
      if (ag?.jumpTarget) actions.push("jump");
      if (taskKey) actions.push("open_task");
      const sessionKey = sessionOfAgent.get(agentId);
      addNext({
        id:
          agentKind || !taskKey
            ? `next:mu:${at.key}`
            : `next:mu:${kind === "human_needed" ? "human" : "refused"}:${taskKey}`,
        source: ag?.source === "both" ? "both" : "mu",
        kind,
        urgency: URGENCY[kind],
        title: at.text,
        summary: at.text,
        ...(ag?.host ? { host: ag.host } : {}),
        ...(workstream ? { workstream } : {}),
        ...(taskKey ? { taskKey } : {}),
        ...(sessionKey ? { sessionKey } : {}),
        ...(ag?.jumpTarget ? { jumpTarget: ag.jumpTarget } : {}),
        ...(ag?.placement ? { placement: ag.placement } : {}),
        actions,
        updatedAt: ag?.updatedAt ?? stamp(`mu:${at.key}`, generatedAt),
      });
    }
    for (const h of ov?.humanNeeds ?? []) {
      addNext({
        id: `next:mu:human:${h.key}`,
        source: "mu",
        kind: "human_needed",
        urgency: URGENCY.human_needed,
        title: h.reason,
        summary: h.reason,
        workstream: h.workstream,
        taskKey: h.key,
        actions: ["open_task"],
        updatedAt: stamp(`human:${h.key}`, generatedAt),
      });
    }
    // Refused delegates straight from the call rows (whoever made them).
    for (const c of ov?.delegates ?? []) {
      if (c.state !== "refused") continue;
      const taskKey = `${c.workstream}/${c.task}`;
      addNext({
        id: `next:mu:refused:${taskKey}`,
        source: "mu",
        kind: "refused_delegate",
        urgency: URGENCY.refused_delegate,
        title: `delegate ${c.task} refused`,
        summary: c.error ?? `delegate ${c.task} was refused`,
        workstream: c.workstream,
        taskKey,
        actions: ["open_task"],
        updatedAt: c.updatedAt,
      });
    }
    // murmur attention.
    for (const p of panes) {
      if (p.attention.length === 0) continue;
      const jt = jumpTargetOf(p);
      const agent = agents.find((a) => a.jumpTarget === jt);
      const id = agent?.id ?? `murmur:${jt}`;
      for (const at of p.attention) {
        const kind: NextKind = at.kind;
        if (kind === "blocked" && muBlocked.has(id)) continue;
        const actions: NextItem["actions"] = [];
        if (agent?.target) actions.push("reply", "abort");
        actions.push("jump");
        if (agent?.taskKey) actions.push("open_task");
        const workstream = agent?.workstream ?? p.workstream;
        const sessionKey = sessionOfAgent.get(id);
        addNext({
          id: `next:murmur:${jt}:${kind}`,
          source: agent?.source === "both" ? "both" : "murmur",
          kind,
          urgency: URGENCY[kind],
          title: agent?.name ?? p.agent_name ?? p.pane,
          summary: at.message || kind,
          host: p.host,
          ...(workstream ? { workstream } : {}),
          ...(agent?.taskKey ? { taskKey: agent.taskKey } : {}),
          ...(sessionKey ? { sessionKey } : {}),
          jumpTarget: jt,
          placement: placementOf(p, null),
          actions,
          updatedAt: iso(at.requested_at, stamp(`murmur:${jt}:${kind}`, generatedAt)),
        });
      }
    }

    // Next cards carry the agent's role so they share the Agents list colour scheme.
    const roleBySession = new Map(
      agents.flatMap((a) => (a.sessionKey && a.role ? [[a.sessionKey, a.role] as const] : [])),
    );
    for (const n of next.values()) {
      const r = n.sessionKey ? roleBySession.get(n.sessionKey) : undefined;
      if (r) n.role = r;
    }

    const snapshot: MuralSnapshot = {
      generatedAt,
      health: { mu: muRes.health, murmur: mm.health },
      next: sortNext([...next.values()]),
      agents,
      workstreams: ov?.workstreams ?? [],
    };
    const { generatedAt: _ignored, ...stable } = snapshot;
    const roots = [
      ...(o.assetRoots ?? []),
      ...Object.values(ov?.panes ?? {})
        .filter((p) => p.host === null)
        .map((p) => p.cwd)
        .filter((c): c is string => Boolean(c)),
    ];
    const cwds = new Map<string, string>();
    for (const [id, p] of Object.entries(ov?.panes ?? {}))
      if (p.cwd && p.host === null) cwds.set(id, p.cwd);
    return {
      snapshot,
      hash: JSON.stringify(stable),
      sources,
      roots,
      bindings,
      cwds,
      sessionCwds,
      legacyKeys,
      rexJumpTargets: new Set(panes.filter((p) => p.server?.kind === "rex").map(jumpTargetOf)),
    };
  }

  async function tick(): Promise<MuralSnapshot> {
    // Coalesce overlapping ticks.
    if (!inflight) {
      inflight = compute().finally(() => {
        inflight = null;
      });
    }
    const c = await inflight;
    const changed = !current || current.hash !== c.hash;
    current = c;
    if (changed) for (const l of [...listeners]) l(c.snapshot);
    return c.snapshot;
  }

  async function ensure(): Promise<Computed> {
    if (!current) await tick();
    return current as Computed;
  }

  // Closed local sessions and delegate sessions, resolved by UUID on demand (directory
  // listings only, never on the poll tick). Misses are remembered briefly.
  const NEG_TTL_MS = 5000;
  const closedSources = new Map<string, SessionSource>();
  const closedMisses = new Map<string, number>();
  function closedSource(key: string): SessionSource | undefined {
    const hit = closedSources.get(key);
    if (hit?.sessionFile && existsSync(hit.sessionFile)) return hit;
    closedSources.delete(key);
    const p = parseSessionKey(key);
    if (p.kind !== "uuid") return undefined;
    const missAt = closedMisses.get(key);
    if (missAt !== undefined && now() - missAt < NEG_TTL_MS) return undefined;
    const found =
      (p.harness === "pi" && o.resolveSessionFile ? o.resolveSessionFile(p.id) : undefined) ??
      resolveSessionByUuid(p.harness, p.id, { env, delegateSessionsDir: delegateRoot })?.file;
    if (!found) {
      closedMisses.set(key, now());
      return undefined;
    }
    closedMisses.delete(key);
    const delegateTask = delegateTaskOfFile(delegateRoot, found);
    const src: SessionSource = {
      sessionKey: key,
      harness: p.harness,
      host: "local",
      placement: { placement: "local", transport: "none", hostKind: "local" },
      resolution: "route_facts",
      taskKey: delegateTask ?? null,
      role: delegateTask ? "delegate" : "standalone",
      active: false,
      sessionFile: found,
    };
    closedSources.set(key, src);
    return src;
  }
  /** Live pane source, a legacy pane link, or a closed/delegate session by UUID. */
  function lookup(c: Computed, key: string): SessionSource | undefined {
    const live = c.sources.get(key) ?? c.sources.get(c.legacyKeys.get(key) ?? "");
    if (live) return live;
    return closedSource(key);
  }
  /** The fork parent a session's transcript records, with the exact origin entry when derivable. */
  function forkOf(c: Computed, key: string): GoalFork | undefined {
    const src = lookup(c, key);
    if (!src) return undefined;
    let tree: ConversationTree;
    try {
      tree = o.session.readSession(src);
    } catch {
      return undefined;
    }
    const ff = tree.forkedFrom;
    if (!ff) return undefined;
    const parentKey =
      ff.sessionKey ??
      (isUuid(ff.sessionRef) ? uuidSessionKey(src.harness, ff.sessionRef) : undefined);
    if (!parentKey) return undefined;
    let displayPromptId: string | undefined;
    if (ff.nodeId) {
      const ps = lookup(c, parentKey);
      try {
        const nodes = ps ? o.session.readSession(ps).nodes : {};
        let cur = nodes[ff.nodeId];
        while (cur && cur.role !== "user") cur = cur.parentId ? nodes[cur.parentId] : undefined;
        if (cur) displayPromptId = cur.id;
      } catch {
        // parent unreadable: no display prompt
      }
    }
    return {
      parentSessionKey: parentKey,
      childSessionKey: key,
      ...(ff.nodeId ? { originEntryId: ff.nodeId } : {}),
      ...(ff.atRoot ? { originRoot: true } : {}),
      ...(displayPromptId ? { displayPromptId } : {}),
      receipt: {
        source: `${src.harness}-jsonl:fork`,
        precision: ff.nodeId || ff.atRoot ? "entry" : "entity",
        durability: "durable",
      },
    };
  }
  /**
   * Decision precedence for the Goal's LAUNCH sets (slice 4 §5), read through the SDK only:
   * a typed DB reads mu's decision set for each canonical LAUNCH roster (typed wins, legacy
   * JOIN notes only where no typed record applies); a pre-typed (v14) DB keeps buildGoal's
   * legacy reading; anything else (unreadable, unknown stamp, a failed read) is unavailable.
   */
  async function resolveDecisions(
    data: GoalData,
    notes: readonly { seq: number; author: string; kind?: string; text: string }[],
  ): Promise<void> {
    const sets = data.sets ?? [];
    if (!sets.length) return;
    const caps = await o.mu.readRecordCapabilities?.();
    const why = !caps
      ? "mu's typed-record capability is unknown"
      : caps.health.status !== "ok" || !caps.data
        ? `mu's typed-record capability is unreadable (${caps.health.message ?? caps.health.status})`
        : null;
    if (why || !caps?.data) {
      for (const set of sets) applyUnavailableDecision(set, why ?? "unknown");
      return;
    }
    if (!caps.data.typedRecords) {
      if (caps.data.schema !== null && caps.data.schema <= 14) return; // legacy installation
      for (const set of sets)
        applyUnavailableDecision(
          set,
          `mu's DB is schema ${caps.data.schema ?? "unknown"} without typed records`,
        );
      return;
    }
    const refs = new Map<number, readonly string[] | undefined>();
    const goalKey = data.goalKey as `${string}/${string}`;
    for (const set of sets) {
      const r = await o.mu.readDecisionSet?.(goalKey, set.id, {
        expectedCandidates: set.slots.map((s) => s.ref),
      });
      if (r?.health.status !== "ok" || !r.data) {
        applyUnavailableDecision(
          set,
          r?.health.status === "ok"
            ? `${data.goalKey} is not live in mu`
            : `mu's decisions are unreadable (${r?.health.message ?? r?.health.status ?? "no reader"})`,
        );
        continue;
      }
      if (r.data.revisions.length)
        for (const n of legacyJoinNotes(notes, set.id)) {
          if (refs.has(n.seq)) continue;
          const x = await o.mu.readNoteOpRefs?.(goalKey, n.seq);
          refs.set(n.seq, x?.health.status === "ok" && x.data ? x.data : undefined);
        }
      applyTypedDecision(set, notes, r.data, (seq) => refs.get(seq));
    }
  }

  /** A structured decision as legacy JOIN [v1] text: its one parent is `note:<seq>`. */
  function legacyJoinText(req: DecisionSubmission): string | ActionResult {
    if (!isString(req.rationale) || !req.rationale.trim())
      return refuse("a decision needs a rationale");
    const [parent, ...more] = req.parents;
    const sup = parent === undefined ? undefined : /^note:(\d+)$/.exec(parent)?.[1];
    if (more.length || (parent !== undefined && sup === undefined))
      return refuse("the decision's parents are not this set's current JOIN note: reload");
    try {
      return formatJoin({
        set: req.setId,
        ...(sup !== undefined ? { supersedes: Number(sup) } : {}),
        entries: req.dispositions,
        evidence: req.evidence,
        rationale: req.rationale,
      });
    } catch (err) {
      return refuse(`not a valid decision: ${(err as Error).message}`);
    }
  }

  /** Legacy: write a JOIN [v1] review note (canonical `text`) after the checks. */
  async function legacyJoin(
    ws: string,
    id: string,
    text: string,
    checkout: (path: string) => Promise<"clean" | "dirty" | "unknown">,
  ): Promise<ActionResult> {
    const g = await api.goal(ws, id);
    if (!g.ok) return refuse(`cannot read goal ${ws}/${id}: ${g.message}`);
    if (g.data.setsUnreadable)
      return refuse(`cannot read the notes of ${ws}/${id}: its sets are unknown`);
    const set = g.data.sets?.find((s) => s.id === /^JOIN \[v1\] set=(\S+)/.exec(text)?.[1]);
    const refs = new Set(set?.slots.map((s) => s.ref));
    const j = parseJoin({ author: MURAL_AUTHOR, text }, (r) => refs.has(r));
    // Completeness: kept ∪ dropped ∪ deferred must equal the set's candidates.
    if (!set || !j || j.set !== set.id || j.entries.length !== refs.size)
      return refuse("not a complete JOIN [v1] for a set on this goal");
    // The dedupe read must succeed: an unread note list cannot prove this is no retry.
    // The current decision and supersedes are validated on this same (latest) read, so a
    // JOIN appended by anyone since the Goal read is seen: no duplicate, no stale
    // predecessor. It runs again after the (slow) checkout probe, right before the write.
    const recheck = async (): Promise<ActionResult | null> => {
      const nd = (await o.mu.readTaskDetail(ws, id)).data;
      if (!nd) return refuse(`cannot read the notes of ${ws}/${id}; not writing`);
      const cur = currentDecision(nd.notes, set);
      if (cur && nd.notes.find((n) => n.seq === cur.seq)?.text === text)
        return { ok: true, code: "ok", message: "already recorded" };
      if (j.supersedes !== cur?.seq)
        return refuse(
          cur
            ? `supersedes must name the current decision (note #${cur.seq})`
            : "no earlier decision on this set: supersedes must be omitted",
        );
      return null;
    };
    const before = await recheck();
    if (before) return before;
    const dirty = await candidateCheckouts(g.data, set, checkout);
    if (dirty) return refuse(dirty);
    const after = await recheck();
    if (after) return after;
    return o.actions.taskNote(ws, id, text, { review: true });
  }

  /** What is wrong with a structured decision over `roster` (null: a complete partition). */
  function partitionProblem(req: DecisionSubmission, roster: readonly string[]): string | null {
    if (!isString(req.rationale) || !req.rationale.trim()) return "a decision needs a rationale";
    if (!Array.isArray(req.dispositions) || !Array.isArray(req.evidence))
      return "dispositions and evidence must be lists";
    if (!Array.isArray(req.parents) || !req.parents.every(isString))
      return "parents must be a list of decision ids";
    const want = new Set(roster.map(canonicalRef));
    const seen = new Set<string>();
    for (const d of req.dispositions) {
      if (!d || !isString(d.ref) || !isString(d.reason))
        return "a disposition needs ref and reason";
      if (d.verdict !== "keep" && d.verdict !== "drop" && d.verdict !== "defer")
        return `${d.ref}: verdict must be keep, drop or defer`;
      const k = canonicalRef(d.ref);
      if (!want.has(k)) return `${d.ref} is not a candidate of this set`;
      if (seen.has(k)) return `${d.ref} is decided twice`;
      seen.add(k);
    }
    if (seen.size !== want.size)
      return `incomplete: ${want.size - seen.size} candidate(s) undecided (keep, drop or defer each)`;
    const ev = new Set<string>();
    for (const e of req.evidence) {
      if (!e || !isString(e.ref) || !isString(e.sha256) || !/^[0-9a-f]{64}$/.test(e.sha256))
        return "evidence needs a ref and a sha256";
      const k = canonicalRef(e.ref);
      if (!want.has(k)) return `evidence for ${e.ref}, not a candidate of this set`;
      if (ev.has(k)) return `two evidence digests for ${e.ref}`;
      ev.add(k);
    }
    return null;
  }

  /** Typed: `mu decision record` over the set's canonical LAUNCH roster, after the checks. */
  async function typedJoin(
    ws: string,
    id: string,
    req: DecisionSubmission,
    checkout: (path: string) => Promise<"clean" | "dirty" | "unknown">,
    /** The canonical DB the typed capability probe verified: the CLI writes exactly it. */
    dbPath: string,
  ): Promise<ActionResult> {
    const read = async (): Promise<
      { set: NonNullable<GoalData["sets"]>[number]; goal: GoalData } | ActionResult
    > => {
      const g = await api.goal(ws, id);
      if (!g.ok) return refuse(`cannot read goal ${ws}/${id}: ${g.message}`);
      if (g.data.setsUnreadable)
        return refuse(`cannot read the notes of ${ws}/${id}: its sets are unknown`);
      const set = g.data.sets?.find((s) => s.id === req.setId);
      if (!set) return refuse(`no LAUNCH set ${req.setId} on ${ws}/${id}`);
      if (set.decisionState === "unavailable")
        return refuse(
          `set ${set.id}: its decision history is unavailable (${set.decisionProblem ?? "unknown"}); not writing`,
        );
      return { set, goal: g.data };
    };
    const first = await read();
    if ("ok" in first) return first;
    const roster = first.set.slots.map((s) => s.ref);
    const bad = partitionProblem(req, roster);
    if (bad) return refuse(bad);
    const dirty = await candidateCheckouts(first.goal, first.set, checkout);
    if (dirty) return refuse(dirty);
    // The probe was slow: re-read LAUNCH and the typed heads before the write. A changed roster
    // is another decision's subject; mu's heads CAS (and its replay check) guards the rest.
    const again = await read();
    if ("ok" in again) return again;
    const now = again.set.slots.map((s) => s.ref);
    if (JSON.stringify(now) !== JSON.stringify(roster))
      return refuse(`set ${req.setId}: its LAUNCH roster changed while checking; reload`);
    const r = await o.actions.recordDecision(
      ws,
      id,
      {
        setId: req.setId,
        parents: [...new Set(req.parents)].sort(),
        candidates: roster,
        dispositions: req.dispositions.map((d) => ({
          ref: d.ref,
          verdict: d.verdict,
          reason: d.reason,
        })),
        evidence: req.evidence.map((e) => ({ ref: e.ref, sha256: e.sha256 })),
        rationale: req.rationale,
        legacyNote: null,
      },
      dbPath,
    );
    if (r.ok && (r.data as { replayed?: unknown } | undefined)?.replayed === true)
      return { ...r, message: "already recorded" };
    if (!r.ok && r.code === "conflict")
      return {
        ...r,
        message: `${r.message ?? "stale"}: the set's decision heads moved since this review was read; reload and reconcile`,
      };
    return r;
  }

  /**
   * The candidates' checkouts, resolved from mu's own registry by exact identity: a delegate
   * call's agent and its task (a mux-free delegate's checkout is keyed by its task), in the
   * call's workstream; a task slot's owner by its incarnation's workstream; live agents bound
   * to the slot's task or session. Each checkout is probed once. "No worktree" passes; one
   * that could not be checked, an owner of unknown identity, or a dirty one is the refusal.
   */
  async function candidateCheckouts(
    goal: GoalData,
    set: NonNullable<GoalData["sets"]>[number],
    checkout: (path: string) => Promise<"clean" | "dirty" | "unknown">,
  ): Promise<string | null> {
    // A slot whose calls could not be read has unknown members: nothing to probe is not clean.
    for (const s of set.slots)
      if (s.unknown) return `could not check the candidates' worktrees: ${s.ref}: ${s.unknown}`;
    // A fresh read of mu's agent inventory: unreadable means "could not check", never
    // "no agents, so no worktree".
    const snap = await tick();
    if (snap.health.mu.status !== "ok")
      return "could not check the candidates' worktrees: mu's agent inventory is unreadable";
    const owners = new Map<string, string>(); // "ws/agent" -> slot ref
    const own = (ws: string, agent: string, ref: string) => {
      if (!owners.has(`${ws}/${agent}`)) owners.set(`${ws}/${agent}`, ref);
    };
    const split = (taskKey: string) => {
      const i = taskKey.indexOf("/");
      return i > 0 ? { ws: taskKey.slice(0, i), task: taskKey.slice(i + 1) } : null;
    };
    // Every identity of a slot: its own, and each member call of a `wave:` slot.
    const identities = set.slots.flatMap((s) => [
      {
        ref: s.ref,
        taskKey: s.taskKey ?? (s.ref.startsWith("task:") ? s.ref.slice(5) : undefined),
        agent: s.agent,
        sessionKey:
          s.sessionKey ?? /^thread:(pi:[^@]+)/.exec(s.ref)?.[1]?.toLowerCase() ?? undefined,
      },
      ...(s.members ?? []).map((m) => ({
        ref: s.ref,
        taskKey: m.taskKey,
        agent: m.agent,
        sessionKey: m.sessionKey?.toLowerCase(),
      })),
    ]);
    for (const { ref, taskKey, agent, sessionKey } of identities) {
      const t = taskKey ? split(taskKey) : null;
      if (t) {
        own(t.ws, t.task, ref); // a mux-free delegate's checkout is registered under its task
        if (agent) own(t.ws, agent, ref); // a delegate call's agent lives in its workstream
        const node = goal.nodes.find((n) => n.key === taskKey);
        if (node?.owner) {
          if (!node.ownerWorkstream)
            return `could not check the worktree of ${taskKey}'s owner ${node.owner} (${ref}): its exact identity is unknown`;
          own(node.ownerWorkstream, node.owner, ref);
        }
      }
      for (const a of snap.agents)
        if (
          a.workstream &&
          a.source !== "murmur" &&
          ((taskKey && a.taskKey === taskKey) ||
            (sessionKey && a.sessionKey?.toLowerCase() === sessionKey))
        )
          own(a.workstream, a.name, ref);
    }
    const paths = new Map<string, string>(); // checkout path -> slot ref
    // By path too, so a checkout whose agent row is gone (ghost-reaped) or whose task lost
    // its owner (`mu task release`) is still probed: a task's claimants' worktrees, and the
    // registered worktree at a session's cwd (a fork arm's).
    const seenTasks = new Set<string>();
    const seenSessions = new Set<string>();
    for (const { ref, taskKey, sessionKey } of identities) {
      const t = taskKey ? split(taskKey) : null;
      if (t && taskKey && !seenTasks.has(taskKey)) {
        seenTasks.add(taskKey);
        const r = await o.mu.readClaimWorktrees?.(t.ws, t.task);
        if (r && r.health.status !== "ok")
          return `could not check the worktrees of ${taskKey}'s claimants (${ref}): mu's records are unreadable`;
        for (const w of r?.data ?? []) if (!paths.has(w.path)) paths.set(w.path, ref);
      }
      if (sessionKey && !seenSessions.has(sessionKey)) {
        seenSessions.add(sessionKey);
        const cwd = await api.sessionCwd(sessionKey);
        const r = cwd ? await o.mu.readWorktreeAt?.(cwd) : undefined;
        if (r && r.health.status !== "ok")
          return `could not check the worktree at ${cwd} (${ref}): mu's worktree record is unreadable`;
        if (r?.data && !paths.has(r.data.path)) paths.set(r.data.path, ref);
      }
    }
    for (const [key, ref] of owners) {
      const [aws, agent] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)];
      const r = await o.mu.readWorktree?.(aws, agent);
      if (r?.health.status !== "ok")
        return `could not check the worktree of ${key} (${ref}): mu's worktree record is unreadable`;
      if (r.data && !paths.has(r.data.path)) paths.set(r.data.path, ref);
    }
    for (const [path, ref] of paths) {
      const st = await checkout(path);
      if (st === "unknown") return `could not check worktree ${path} (${ref})`;
      if (st === "dirty") return `dirty worktree: ${path} (${ref})`;
    }
    return null;
  }
  const delegateSessionKeyOf = (taskKey: string): string | undefined => {
    const [ws, task] = [
      taskKey.slice(0, taskKey.indexOf("/")),
      taskKey.slice(taskKey.indexOf("/") + 1),
    ];
    try {
      const f = readdirSync(join(delegateRoot, ws, task)).find((x) => x.endsWith(".jsonl"));
      const uuid = uuidFromSessionFile(f);
      return uuid ? uuidSessionKey("pi", uuid) : undefined;
    } catch {
      return undefined;
    }
  };

  // Actions are serialised per agent, and each triggers an immediate tick.
  const chains = new Map<string, Promise<unknown>>();
  const targetKey = (t: ActionTarget) =>
    t.kind === "mu" ? `mu:${t.workstream}/${t.agent}` : `murmur:${t.jumpTarget}`;
  async function serial(key: string, fn: () => Promise<ActionResult>): Promise<ActionResult> {
    const prev = chains.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    chains.set(key, tail);
    try {
      return await run;
    } finally {
      if (chains.get(key) === tail) chains.delete(key);
      await tick().catch(() => {}); // failures surface via health, not the action result
    }
  }

  const unavailable = (what: string): Outcome<never> => ({
    ok: false,
    status: 503,
    message: `${what} unavailable`,
  });

  const api: Projector = {
    snapshot: async () => (await ensure()).snapshot,
    tick,
    subscribe(listener) {
      listeners.add(listener);
      if (!timer) {
        void tick().catch(() => {});
        timer = setInterval(() => {
          void tick().catch(() => {});
          void o.murmur.maybeCollect(true).catch(() => {});
        }, pollMs);
      } else if (current) listener(current.snapshot);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    clientCount: () => listeners.size,
    async health() {
      const s = await ensure();
      return { ...s.snapshot.health, launch };
    },

    async graph(ws, opts) {
      const r = await o.mu.readWorkstreamGraph(ws, opts);
      if (!r.data)
        return r.health.status === "ok"
          ? { ok: false, status: 404, message: `no such workstream: ${ws}` }
          : unavailable("mu");
      const c = await ensure();
      return {
        ok: true,
        data: {
          ...r.data,
          nodes: r.data.nodes.map((n) => {
            const sessionBindings = c.bindings.filter((b) => b.taskKey === n.key);
            let branchCount = 0;
            for (const b of sessionBindings) {
              const src = b.active ? c.sources.get(b.sessionKey) : undefined;
              if (!src) continue;
              try {
                const bps = o.session.readSession(src).branchPoints;
                if (bps.length > 0) {
                  const leaves = new Set<string>();
                  for (const bp of bps) {
                    for (const leaf of bp.leafIds) leaves.add(leaf);
                  }
                  branchCount += leaves.size;
                }
              } catch {
                // unreadable session: no branches to count
              }
            }
            const tool = c.snapshot.agents.find(
              (a) => a.taskKey === n.key && a.runningTool,
            )?.runningTool;
            return {
              ...n,
              sessionBindings,
              branchCount,
              ...(tool
                ? { runningTool: { ...tool, elapsedMs: Math.max(0, now() - tool.since) } }
                : {}),
            };
          }),
        },
      };
    },

    async task(ws, id) {
      const r = await o.mu.readTaskDetail(ws, id);
      if (!r.data)
        return r.health.status === "ok"
          ? { ok: false, status: 404, message: `no such task: ${ws}/${id}` }
          : unavailable("mu");
      return { ok: true, data: r.data };
    },

    async session(key) {
      const src = lookup(await ensure(), key);
      if (!src) return { ok: false, status: 404, message: "unknown session" };
      return { ok: true, data: o.session.readSession(src) };
    },

    async goal(ws, id) {
      const gr = await api.graph(ws, { closed: true });
      if (!gr.ok) return gr;
      const c = await ensure();
      const ov = (await o.mu.readOverview()).data;
      const provenance = (await o.mu.readProvenance(ws)).data ?? [];
      const reports =
        (
          await o.mu.readReportLengths?.(
            (ov?.delegates ?? [])
              .filter((c) => c.record?.workstream === ws)
              .map((c) => `${c.workstream}/${c.task}`),
          )
        )?.data ?? {};
      const nr = await o.mu.readTaskDetail(ws, id);
      const notes = nr.health.status === "ok" ? nr.data?.notes : undefined;
      const data = buildGoal({
        provenance,
        ...(notes ? { notes } : {}),
        reportLengthOf: (k) => reports[k],
        graph: gr.data,
        id,
        delegates: ov?.delegates ?? [],
        agents: c.snapshot.agents,
        linksOf: (key) => {
          const src = lookup(c, key);
          return src ? o.session.readLinks?.(src) : undefined;
        },
        forkOf: (key) => forkOf(c, key),
        hasEntry: (key, entry) => {
          const src = lookup(c, key);
          try {
            return !!src && !!o.session.readSession(src).nodes[entry];
          } catch {
            return false;
          }
        },
        branchPointOf: (key, entry) => {
          const src = lookup(c, key);
          try {
            const nodes = src ? o.session.readSession(src).nodes : {};
            const n = Object.hasOwn(nodes, entry) ? nodes[entry] : undefined;
            return n ? (landsBefore(n) ? n.parentId : n.id) : undefined;
          } catch {
            return undefined;
          }
        },
        answerOf: (key) => {
          const src = lookup(c, key);
          try {
            const a = src ? latestAnswerNode(o.session.readSession(src)) : null;
            return a ? { entryId: a.id, length: a.text.length } : undefined;
          } catch {
            return undefined;
          }
        },
        delegateSessionKey: delegateSessionKeyOf,
      });
      // No note list: which LAUNCH sets exist (and what they name) is unknown, never "none".
      if (data && !notes) data.setsUnreadable = true;
      if (data && notes) await resolveDecisions(data, notes);
      if (data && !ov) {
        data.wavesUnreadable = true;
        // No call rows: what a wave:/delegate: slot names (its state, members) is unknown.
        for (const set of data.sets ?? [])
          for (const s of set.slots)
            if (s.ref.startsWith("wave:") || s.ref.startsWith("delegate:"))
              s.unknown = "mu's delegate calls are unreadable";
      }
      return data
        ? { ok: true, data }
        : { ok: false, status: 404, message: `no such task: ${ws}/${id}` };
    },

    async goals(opts) {
      const c = await ensure();
      const graphs = [];
      for (const w of c.snapshot.workstreams) {
        const g = await o.mu.readWorkstreamGraph(w.name, { closed: true });
        if (g.data) graphs.push(g.data);
        else if (g.health.status !== "ok") return unavailable("mu");
      }
      return { ok: true, data: rankGoals(graphs).slice(0, Math.max(1, opts?.limit ?? 200)) };
    },

    async liveSession(key, opts) {
      if (opts?.refresh) await tick();
      const c = await ensure();
      const src = lookup(c, key);
      if (!src) return { ok: false, status: 404, message: "unknown session" };
      const tool = c.snapshot.agents.find((a) => a.sessionKey === src.sessionKey)?.runningTool;
      return {
        ok: true,
        data: {
          tree: o.session.readSession(src),
          ...(tool ? { runningTool: { ...tool, elapsedMs: Math.max(0, now() - tool.since) } } : {}),
          ...(src.sessionFile ? { sessionFile: src.sessionFile } : {}),
        },
      };
    },

    async getRunningTool(key) {
      await tick();
      const canonical = current ? (lookup(current, key)?.sessionKey ?? key) : key;
      const tool = current?.snapshot.agents.find((a) => a.sessionKey === canonical)?.runningTool;
      return tool ? { ...tool, elapsedMs: Math.max(0, now() - tool.since) } : undefined;
    },

    async agentWorktree(ws, agent, incarnation) {
      if (incarnation === undefined) return null;
      return (await o.mu.readWorktree?.(ws, agent, incarnation))?.data ?? null;
    },

    async closeRecord(ws, id) {
      return (await o.mu.readCloseRecord?.(ws, id))?.data ?? null;
    },

    async closeRecords(ws, ids) {
      if (o.mu.readCloseRecords) return (await o.mu.readCloseRecords(ws, ids)).data ?? {};
      const out: Record<string, CloseRecord | null> = {};
      for (const id of ids) out[id] = (await o.mu.readCloseRecord?.(ws, id))?.data ?? null;
      return out;
    },

    async agentCwd(ws, agent) {
      return (await ensure()).cwds.get(`mu:${ws}/${agent}`) ?? null;
    },

    async piSession(uuid) {
      const r = await o.mu.readSessionAgents?.(uuid);
      if (!r?.data) return null;
      const key = `pi:${uuid.toLowerCase()}`;
      await tick();
      closedMisses.delete(key);
      const src = lookup(await ensure(), key);
      return {
        agents: r.data,
        transcript: src ? (src.sessionFile ?? key) : null,
      };
    },

    async sessionCwd(key) {
      const snap = await ensure();
      const src = lookup(snap, key);
      const canonical = src?.sessionKey ?? key;
      const known = snap.sessionCwds.get(canonical);
      if (known) return known;
      // Standalone / closed local session: fall back to the cwd recorded in the transcript header.
      if (!src?.sessionFile) return null;
      try {
        const cwd = o.session.readSession(src).cwd;
        if (cwd && isAbsolute(cwd)) {
          snap.sessionCwds.set(canonical, cwd);
          return cwd;
        }
      } catch {
        // unreadable transcript
      }
      return null;
    },

    async blob(key, nodeId, n) {
      const src = lookup(await ensure(), key);
      const file = src?.sessionFile;
      if (!file || !Number.isInteger(n) || n < 0)
        return { ok: false, status: 404, message: "no blob" };
      try {
        const lines = readFileSync(file, "utf8").split("\n");
        let codexId: string | undefined;
        const owned = new Map<string, { mime?: string; data?: string }[]>();
        const callNode = new Map<string, string>(); // tool call id -> owning turn node id
        const claudeMsg = new Map<string, string>(); // claude message.id -> first uuid
        let idx = -1; // parsed-entry index, matches the codex reader's synthesized ids
        for (const line of lines) {
          if (!line.trim()) continue;
          let e: BlobEntry;
          try {
            e = JSON.parse(line);
          } catch {
            continue;
          }
          idx++;
          if (!e || typeof e !== "object") continue;
          if (e.type === "session_meta") codexId ??= e.payload?.id;
          if (e.type === "response_item" && e.payload?.type === "message") {
            if (`${codexId ?? "codex"}:${e.ordinal ?? idx}` !== nodeId) continue;
            const m = e.payload.content
              ?.filter((b) => b?.type === "input_image" && typeof b.image_url === "string")
              .map((b) => /^data:([^;,]+);base64,(.*)$/s.exec(b.image_url as string))
              .at(n);
            if (m?.[2])
              return {
                ok: true,
                data: {
                  mime: m[1] ?? "application/octet-stream",
                  data: Buffer.from(m[2], "base64"),
                },
              };
            continue;
          }
          const content = e.message?.content;
          if (!Array.isArray(content)) continue;
          // Images land on the turn node the reader folds them into: the entry itself, or the
          // assistant turn owning the tool call a pi `toolResult` / claude `tool_result` answers.
          const add = (owner: string | undefined, blocks: BlobBlock[]) => {
            if (!owner) return;
            const list = owned.get(owner) ?? [];
            for (const x of blocks) {
              if (x?.type !== "image") continue;
              if (typeof x.source?.data === "string")
                list.push({ mime: x.source.media_type, data: x.source.data });
              else if (typeof x.data === "string") list.push({ mime: x.mimeType, data: x.data });
            }
            owned.set(owner, list);
          };
          if (e.message?.role === "toolResult") {
            add(callNode.get(e.message.toolCallId ?? ""), content);
          } else if (e.id && e.message?.role === "assistant") {
            for (const x of content) if (x?.type === "toolCall" && x.id) callNode.set(x.id, e.id);
          } else if (e.uuid && e.type === "assistant") {
            const mid = e.message?.id;
            const node = (mid ? claudeMsg.get(mid) : undefined) ?? e.uuid;
            if (mid) claudeMsg.set(mid, node);
            for (const x of content) if (x?.type === "tool_use" && x.id) callNode.set(x.id, node);
          } else if (e.uuid) {
            add(e.uuid, content);
            for (const r of content) {
              if (r?.type !== "tool_result" || !Array.isArray(r.content)) continue;
              add(callNode.get(r.tool_use_id ?? ""), r.content);
            }
          } else if (e.id) add(e.id, content);
        }
        const img = owned.get(nodeId)?.[n];
        if (img?.data)
          return {
            ok: true,
            data: {
              mime: img.mime ?? "application/octet-stream",
              data: Buffer.from(img.data, "base64"),
            },
          };
      } catch {
        // fall through
      }
      return { ok: false, status: 404, message: "no blob" };
    },

    async asset(path) {
      const c = await ensure();
      try {
        const real = realpathSync(path);
        const mime = IMAGE_MIME[extname(real).toLowerCase()];
        if (!mime) return { ok: false, status: 404, message: "not an image" };
        const roots = c.roots.flatMap((r) => {
          try {
            const rr = realpathSync(r);
            return isTooBroadRoot(rr) ? [] : [rr];
          } catch {
            return [];
          }
        });
        if (denied(real)) return { ok: false, status: 404, message: "denied" };
        if (!roots.some((r) => real === r || real.startsWith(r.endsWith(sep) ? r : r + sep)))
          return { ok: false, status: 404, message: "outside known roots" };
        const st = statSync(real);
        if (!st.isFile()) return { ok: false, status: 404, message: "not a file" };
        if (st.size > ASSET_MAX_BYTES) return { ok: false, status: 404, message: "too large" };
        return { ok: true, data: { mime, data: readFileSync(real) } };
      } catch {
        return { ok: false, status: 404, message: "not found" };
      }
    },

    async search(q, scope = "all", target) {
      const needle = q.trim().toLowerCase();
      const results: SearchHit[] = [];
      const has = (...s: (string | undefined)[]) =>
        s.some((x) => x?.toLowerCase().includes(needle));
      if (!needle) return { query: q, scope, results };
      const c = await ensure();
      if (scope === "session" && target) {
        const src = lookup(c, target);
        if (src) {
          for (const n of Object.values(o.session.readSession(src).nodes)) {
            if (!has(n.text)) continue;
            const i = n.text.toLowerCase().indexOf(needle);
            results.push({
              kind: "turn",
              id: n.id,
              title: `${n.role} turn`,
              snippet: n.text.slice(Math.max(0, i - 40), i + 80),
              sessionKey: target,
              nodeId: n.id,
            });
          }
        }
        return { query: q, scope, results: results.slice(0, 100) };
      }
      const s = c.snapshot;
      for (const w of s.workstreams)
        if (has(w.name))
          results.push({ kind: "workstream", id: w.name, title: w.name, workstream: w.name });
      for (const a of s.agents)
        if (has(a.name, a.workstream, a.taskKey, a.harness))
          results.push({
            kind: "agent",
            id: a.id,
            title: a.name,
            snippet: `${a.harness} · ${a.state}`,
            ...(a.workstream ? { workstream: a.workstream } : {}),
            ...(a.taskKey ? { taskKey: a.taskKey } : {}),
          });
      for (const n of s.next)
        if (has(n.title, n.summary))
          results.push({
            kind: "next",
            id: n.id,
            title: n.title,
            snippet: n.summary,
            ...(n.workstream ? { workstream: n.workstream } : {}),
            ...(n.taskKey ? { taskKey: n.taskKey } : {}),
          });
      for (const w of s.workstreams) {
        const g = await o.mu.readWorkstreamGraph(w.name, { closed: true });
        for (const n of g.data?.nodes ?? [])
          if (has(n.id, n.title))
            results.push({
              kind: "task",
              id: n.key,
              title: n.title,
              snippet: `${n.id} · ${n.status}`,
              workstream: w.name,
              taskKey: n.key,
            });
      }
      return { query: q, scope, results: results.slice(0, 100) };
    },

    send: (t, text) => serial(targetKey(t), () => o.actions.send(t, text)),
    answer: (t, keys) => serial(targetKey(t), () => o.actions.answer(t, keys)),
    abort: (t) => serial(targetKey(t), () => o.actions.abort(t)),
    feedback: (t, comments, note) =>
      serial(targetKey(t), () => o.actions.feedback(t, comments, { note })),
    taskNote: (ws, id, text, review) =>
      serial(`task:${ws}/${id}`, () => o.actions.taskNote(ws, id, text, { review })),
    closeTask: (spec) =>
      serial(`task:${spec.workstream}/${spec.task}`, () => o.actions.close(spec)),
    join: (ws, id, req, checkout) =>
      serial(`task:${ws}/${id}`, async (): Promise<ActionResult> => {
        const caps = await o.mu.readRecordCapabilities?.();
        if (!caps) return refuse("mu's typed-record capability is unknown; not writing");
        const mode = await o.actions.decisionCapabilities(caps);
        if (mode.mode === "refused")
          return refuse(`cannot record a decision: ${mode.reason}; not writing`);
        if (mode.mode === "legacy") {
          const text = typeof req === "string" ? canonicalNote(req) : legacyJoinText(req);
          return typeof text === "string" ? legacyJoin(ws, id, text, checkout) : text;
        }
        if (typeof req === "string")
          return refuse(
            "mu records typed decisions here: send { setId, parents, dispositions, evidence, rationale }, not JOIN text",
          );
        return typedJoin(ws, id, req, checkout, mode.dbPath);
      }),
    landed: (ws, id, l) => serial(`task:${ws}/${id}`, () => o.actions.landed(ws, id, l)),
    landingCapabilities: () => o.mu.readRecordCapabilities?.() ?? Promise.resolve(NO_TYPED),
    landingReceipts: (unit) => o.mu.readLandingReceipts?.(unit) ?? Promise.resolve(NO_TYPED),
    landingCompletion: (unit) => o.mu.readLandingCompletion?.(unit) ?? Promise.resolve(NO_TYPED),
    landingWriteMode: async () =>
      o.actions.decisionCapabilities(await (o.mu.readRecordCapabilities?.() ?? NO_TYPED)),
    recordLanding: (spec) =>
      serial(`task:${spec.workstream}/${spec.unit}`, () => o.actions.recordLanding(spec)),
    readActionReceipt: (actionId) =>
      o.mu.readActionReceipt?.(actionId) ??
      Promise.resolve({
        health: { status: "version_mismatch", message: "this mu adapter has no receipt reader" },
        data: null,
      }),
    model: (t, model, effort) => serial(targetKey(t), () => o.actions.model(t, model, effort)),
    navigate: (t, entryId, text) =>
      serial(targetKey(t), () => o.actions.navigate(t, entryId, text)),
    promote: (spec) =>
      serial(`task:${spec.workstream}/${spec.goal}`, () => o.actions.promote(spec)),
    split: (spec) => serial(`task:${spec.workstream}/${spec.parent}`, () => o.actions.split(spec)),
    accept: (spec) => serial(`task:${spec.workstream}/${spec.goal}`, () => o.actions.accept(spec)),
    jump: (jumpTarget, client) =>
      serial(`jump:${jumpTarget}`, async () => {
        // A Rex pane, local or remote, is jumped to through Rex.app (`session.select`
        // on $REX_CLIENT), never a tmux client: murmur ignores --client for it, so
        // none is picked or echoed.
        if ((await ensure()).rexJumpTargets.has(jumpTarget)) return o.actions.jump(jumpTarget);
        if (client !== undefined) return o.actions.jump(jumpTarget, { client });
        // Launched inside Rex: no tmux client to move; let the CLI resolve the target.
        if (launch.rexSession) return o.actions.jump(jumpTarget);
        const [best] = (await listClients()).sort((a, b) => b.activity - a.activity);
        if (!best)
          return {
            ok: false,
            code: "no_client",
            message: "no terminal client attached",
            hint: "run `tmux attach` in a terminal",
          };
        return o.actions.jump(jumpTarget, { client: best.name });
      }),

    close() {
      if (timer) clearInterval(timer);
      timer = null;
      listeners.clear();
      o.mu.close();
      o.murmur.close();
    },
  };
  return api;
}
