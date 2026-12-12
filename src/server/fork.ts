// `f` fork (spec docs/design/fork-split-join-spec.md §2.3, §3, §4, §8 Slices 1b and 3;
// smoke gate: `mu task notes smoke_1b -w mural-v05`). Per arm: pre-mint a pi session uuid;
// when the thread is pinned to a Goal, write ONE `LAUNCH [v1]` note on it before anything
// launches (slots `thread:pi:<uuid>`, confirmed later by header lineage in goals.ts); then
//   mu agent spawn fork -w <ws> --next-free --cli pi
//     --command "pi --fork '<src file>' --session-id <uuid>"
//     (--cwd <source cwd> | --worktree --root <repo> --from <sha>) --json
// mu's help says --cwd conflicts with --worktree, so a worktree arm names only --root/--from.
// An unpinned fork writes nothing to mu.
// Every arm spawns WITHOUT --send (s3fix): `pi --fork` copies the source file as it is when
// that arm starts, so a live source that appended between arms (or since the dialog's read)
// would put a `--send` prompt after the new leaf. pi's own navigateTree over mu's ctl socket
// moves each arm to the selected entry first, the prompt following on stdin:
//   mu agent navigate <arm> -w <ws> --entry <id> --send - --json
// A navigate that fails (or is skipped at shutdown) after the spawn leaves a spawned arm,
// never a failed one: a Retry must not spawn a second pane for it. Its message says what is
// known: not moved and not sent, moved but not sent, or unconfirmed (mu cannot tell).
// Idempotent per `requestId` (in-process): a retry of the same request reuses its set id,
// pre-minted uuids and checkout, writes the LAUNCH only if it was not written, and re-spawns
// only the arms that failed. Never a second LAUNCH for one request, never a second pane for an
// arm: a nonzero spawn whose failure document names the spawned agent is a spawned arm,
// and a re-spawn first looks for the arm's session id in mu's agents and pi's transcripts. A
// pinned fork re-reads the Goal (closed: nothing launches) inside the Close fence (spec
// Amendments, w2fix3). Once mural's shutdown begins (the fence's signal; `signal` for an
// unpinned fork) no further arm spawns and a pending one is SIGINTed. mu's `delivery: "unknown"`
// is reported as unconfirmed (w2fix4).
// Tagged writes (slice 4 §5, S4b): the LAUNCH note and every arm's spawn carry mu action flags
// (`--action-id`, `--initiator mural:<id>`, `--action-origin thread:pi:<uuid>@<entryId>`), one
// action id each, minted once per request and reused by every retry of it. A retry never mints
// a fresh id: a proved failure (`failed`) is re-run under the same id, a busy or pending one is
// re-run under the same id (mu's lock and journal decide), a frozen `unknown` is never re-run,
// and mu's receipt (when readable) settles what the earlier attempt did. Progress lives in this
// process only: an explicit Retry (`retry: true`) of a request id this server does not know
// (mural restarted, or forgot it) refuses; it never mints a new set or relaunches arms.
import { randomUUID } from "node:crypto";
import type { ActionContext, ActionReceiptState, TaggedActionReceipt } from "@mu-crew/mu";
import type { Hono } from "hono";
import { formatLaunch, isRef, parseLaunch } from "../shared/conventions.js";
import {
  type ForkArmResult,
  type ForkContext,
  type ForkRequest,
  type ForkResultData,
  forkPosition,
  goalSessions,
  landsBefore,
  MAX_ARMS,
  MAX_WORKTREE_ARMS,
  navigateEntry,
} from "../shared/fork.js";
import type { ActionResult, TurnNode } from "../shared/types.js";
import {
  buildEnv,
  createCliActions,
  defaultExec,
  type Exec,
  type ExecOutcome,
  formatActionFlags,
  mapTyped,
} from "./actions.js";
import type { MuAdapter } from "./adapters/mu.js";
import { muralCaller } from "./identity.js";
import { defaultGit, type Git } from "./landing.js";
import type { Projector } from "./projector.js";

const NAME_RE = /^[a-z0-9_][a-z0-9_-]*$/;
const PI_KEY = /^pi:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const ENTRY_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;
const T_SPAWN = 120_000;
const REQ_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** Requests remembered for retry (oldest forgotten first). */
const MAX_REQUESTS = 200;
export const FORK_AGENT = "fork";

export interface ForkSource {
  sessionKey: string;
  uuid: string;
  file: string;
  cwd: string;
  activeLeafId: string | null;
  /** The source's turns, read now: the selected entry must be one of them. */
  nodes: Readonly<Record<string, Pick<TurnNode, "role" | "parentId" | "lastEntryId">>>;
}

export interface SpawnArm {
  workstream: string;
  file: string;
  uuid: string;
  checkout: { kind: "cwd"; cwd: string } | { kind: "worktree"; root: string; base: string };
  /** The arm's declared action (its own id, reused by every retry of the request). */
  action: ActionContext;
}

/** Step 2 of every fork arm: move the spawned arm to the entry, then send its prompt. */
export interface NavigateArm {
  workstream: string;
  agent: string;
  /** Raw entry id for `mu agent navigate --entry` (navigateEntry of the selected turn). */
  entryId: string;
  prompt: string;
}

/** What one request has done so far: the retry's starting point. */
export interface ForkProgress {
  /** The request, minus its id: a retry must ask for exactly the same fork. */
  fingerprint: string;
  set: string;
  uuids: string[];
  checkout?: SpawnArm["checkout"];
  launched: boolean;
  arms: (ForkArmResult | undefined)[];
  /** mu action ids, minted once: the LAUNCH note's and one per arm. Retries reuse them. */
  actions: { note: string; arms: string[] };
  /** A LAUNCH note write was attempted (a retry asks mu's journal what it did). */
  noteTried?: boolean;
  /** The receipt state mu last answered for each arm's spawn (a failure document's). */
  journal: (ActionReceiptState | undefined)[];
}

/** mu's action journal for an id, as one launcher reads it before re-running the action. */
export type Journal =
  | { state: ActionReceiptState; receipt: TaggedActionReceipt }
  /** mu holds no receipt under the id: nothing was done under it on this DB. */
  | { state: "none" }
  | { state: "unreadable"; why: string };

export type ReadActionReceipt = NonNullable<MuAdapter["readActionReceipt"]>;

/** What mu's journal says about `actionId` (never a guess: unreadable says why). */
export async function consultJournal(
  read: ReadActionReceipt | undefined,
  actionId: string,
): Promise<Journal> {
  if (!read) return { state: "unreadable", why: "no receipt reader" };
  const r = await read(actionId).catch((e: unknown) => ({
    health: { status: "unreachable" as const, message: String(e) },
    data: null,
  }));
  if (r.health.status !== "ok")
    return { state: "unreadable", why: r.health.message ?? r.health.status };
  return r.data ? { state: r.data.state, receipt: r.data } : { state: "none" };
}

/** The receipt a tagged call's answer carries (`actionReceipt`, success or failure). */
export function receiptOf(r: ActionResult): TaggedActionReceipt | undefined {
  const d = r.data as { actionReceipt?: unknown } | undefined;
  const a = d?.actionReceipt;
  return typeof a === "object" && a !== null && typeof (a as { state?: unknown }).state === "string"
    ? (a as TaggedActionReceipt)
    : undefined;
}

const HELD_ERRORS = new Set([
  "ActionBusyError",
  "ActionPendingError",
  "AgentSendIndeterminateError",
]);

/**
 * mapTyped for a tagged call, marking a call mu never answered (`data.unanswered`: a timeout,
 * a transport error, a kill), whose effect only mu's journal can tell.
 */
export function mapTagged(out: ExecOutcome): ActionResult {
  const r = mapTyped(out);
  if (r.ok || (!out.errorCode && out.code !== null)) return r;
  return {
    ...r,
    data: { ...((r.data as Record<string, unknown> | undefined) ?? {}), unanswered: true },
  };
}

/**
 * A failed tagged call whose effect mu did not settle: mu never answered (mapTagged), or it
 * holds the action (busy, pending, unknown). A tagged failure mu answered without a receipt
 * did nothing under the id (mu attaches the receipt to any failure once one exists).
 */
export function uncertain(r: ActionResult): boolean {
  if (r.ok) return false;
  const state = receiptOf(r)?.state;
  if (state === "pending" || state === "unknown") return true;
  const d = r.data as { error?: unknown; unanswered?: unknown } | undefined;
  if (typeof d?.error === "string" && HELD_ERRORS.has(d.error)) return true;
  return d?.unanswered === true || r.code === "timeout";
}

/** What a launcher lends a fenced fork: mural's shutdown-aware tagged writer and mu's journal. */
export interface LaunchTools {
  /** `mu task note <id> -w <ws> --author mural --json -` with the action flags. */
  note(ws: string, id: string, text: string, ctx: ActionContext): Promise<ActionResult>;
  readActionReceipt?: ReadActionReceipt;
}

/** What mu and pi hold for an arm's pre-minted session id. */
export type ArmCheck =
  | { kind: "found"; agent?: string; what: string }
  | { kind: "none" }
  | { kind: "unknown"; why: string };

/** The fork request as the route takes it: the client's per-submit id makes retries safe. */
export type ForkCall = ForkRequest & { requestId?: string };
export type ForkCallResult = ForkResultData & { requestId?: string };

export interface ForkDeps {
  /** The source session, or why it cannot be forked. */
  source(sessionKey: string): Promise<ForkSource | string>;
  /** `true` when the Goal's LAUNCH resolves the source thread, else why not. */
  goalKnows(ws: string, id: string, sessionKey: string): Promise<true | string>;
  /**
   * Write a tagged note on the Goal as mural (`mu task note … --author mural` with the action
   * flags). Without it, a fenced fork uses the fence's writer; a pinned fork with neither
   * refuses (never an untagged LAUNCH).
   */
  note?(ws: string, id: string, text: string, ctx: ActionContext): Promise<ActionResult>;
  /** mu's action journal (SDK, read-only); without it a retry re-runs the same id. */
  readActionReceipt?: ReadActionReceipt;
  /** The declared initiator of every action: `mural:<installation id>`. */
  initiator: string;
  /** Mints action ids (default: random UUIDs). */
  actionId?: () => string;
  /** `signal`: mural's shutdown (the fence's); an aborted spawn is SIGINTed. */
  spawn(arm: SpawnArm, signal?: AbortSignal): Promise<ActionResult>;
  /** `mu agent navigate` on a just-spawned arm; without it nothing forks. */
  navigate?(arm: NavigateArm, signal?: AbortSignal): Promise<ActionResult>;
  /** mural's shutdown signal for an unpinned fork (a pinned one gets the fence's). */
  signal?: () => AbortSignal | undefined;
  /**
   * Whether an arm's pre-minted session already exists (a mu agent runs `--session-id <uuid>`,
   * or pi wrote its transcript): asked before any re-spawn, so a retry never duplicates an arm.
   * Without it a retry refuses to re-spawn (it cannot check).
   */
  armExists?(uuid: string): Promise<ArmCheck>;
  /** A fresh read of the Goal: `true` while it is open, else why nothing may launch on it. */
  goalOpen?(ws: string, id: string): Promise<true | string>;
  /**
   * The Close fence shared with split launches: `fn` runs as an in-flight launch on `goal`, with
   * mural's shutdown signal (aborted: no further arm spawns).
   */
  fence?(
    goal: string,
    label: string,
    fn: (signal: AbortSignal, tools?: LaunchTools) => Promise<ActionResult>,
  ): Promise<ActionResult>;
  git: Git;
  mux: string;
  uuid?: () => string;
  setId?: () => string;
  /** Progress per requestId; without it every call is a new fork. */
  requests?: Map<string, ForkProgress>;
}

/** Shell-quote for the pane's `--command` string (Rex runs it through its shell wrapper). */
const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** The arm's spawn argv; throws on an action context mu would refuse (formatActionFlags). */
export function spawnArgs(a: SpawnArm): string[] {
  const args = ["agent", "spawn", FORK_AGENT, "-w", a.workstream, "--next-free", "--cli", "pi"];
  args.push("--command", `pi --fork ${sq(a.file)} --session-id ${a.uuid}`);
  if (a.checkout.kind === "cwd") args.push("--cwd", a.checkout.cwd);
  else args.push("--worktree", "--root", a.checkout.root, "--from", a.checkout.base);
  args.push(...formatActionFlags(a.action), "--json");
  return args;
}

/** `mu agent navigate <arm> -w <ws> --entry <id> --send - --json` (CliActions.navigate). */
export function createForkNavigator(
  o: { exec?: Exec; env?: NodeJS.ProcessEnv; muBin?: string } = {},
): (arm: NavigateArm, signal?: AbortSignal) => Promise<ActionResult> {
  const cli = createCliActions({
    ...(o.exec ? { exec: o.exec } : {}),
    env: o.env ?? process.env,
    ...(o.muBin ? { muBin: o.muBin } : {}),
  });
  return (arm, signal) =>
    cli.navigate(
      { kind: "mu", workstream: arm.workstream, agent: arm.agent, harness: "pi" },
      arm.entryId,
      arm.prompt,
      signal ? { signal } : {},
    );
}

export function createForkSpawner(
  o: { exec?: Exec; env?: NodeJS.ProcessEnv; muBin?: string } = {},
): (arm: SpawnArm, signal?: AbortSignal) => Promise<ActionResult> {
  const exec = o.exec ?? defaultExec;
  return async (arm, signal) => {
    if (signal?.aborted) return fail("refused", SHUTDOWN);
    let args: string[];
    try {
      args = spawnArgs(arm);
    } catch (e) {
      return fail("usage", (e as Error).message);
    }
    const out = await exec(o.muBin ?? "mu", args, {
      timeout: T_SPAWN,
      maxBuffer: 1024 * 1024,
      env: buildEnv(o.env ?? process.env),
      ...(signal ? { signal, killSignal: "SIGINT" as const } : {}),
    });
    if (out.errorCode === "ABORT_ERR")
      return fail("refused", "mural is shutting down: the pending spawn was aborted");
    return mapTagged(out);
  };
}

/** A tagged LAUNCH note writer (`mu task note … --author mural --json -` + action flags). */
export function createForkNoter(o: {
  exec?: Exec;
  env: NodeJS.ProcessEnv;
  muBin?: string;
}): NonNullable<ForkDeps["note"]> {
  const cli = createCliActions({
    ...(o.exec ? { exec: o.exec } : {}),
    env: o.env,
    ...(o.muBin ? { muBin: o.muBin } : {}),
  });
  return (ws, id, text, ctx) => cli.taskNote(ws, id, text, { actionContext: ctx });
}

/** The mux mu will spawn on, by mu's own precedence (mu src/mux/detect.ts) over mural's env. */
export function forkMux(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MU_MUX) return `${env.MU_MUX} (MU_MUX)`;
  if (env.TMUX || env.TMUX_PANE) return "tmux";
  if ((env.REX_BLOCK || env.REX_SESSION) && env.TERM_PROGRAM === "rex") return "rex";
  return "tmux or Rex, whichever mu finds available";
}

const SHUTDOWN = "mural is shutting down: not spawned";

const fail = (code: ActionResult["code"], message: string): ActionResult => ({
  ok: false,
  code,
  message,
});

const fingerprint = (r: ForkRequest) =>
  JSON.stringify([
    r.sessionKey.toLowerCase(),
    r.entryId,
    r.workstream,
    r.arms.map((a) => a.prompt),
    r.goal ? [r.goal.workstream, r.goal.id] : null,
    !!r.worktree,
  ]);

export async function forkSession(d: ForkDeps, r: ForkCall): Promise<ActionResult> {
  if (r.requestId !== undefined && !REQ_RE.test(r.requestId))
    return fail("usage", "requestId must match ^[A-Za-z0-9_-]{1,64}$");
  if (r.retry && r.requestId === undefined)
    return fail("usage", "a retry names the requestId it retries");
  if (!NAME_RE.test(r.workstream)) return fail("bad_target", "workstream must match ^[a-z0-9_-]+$");
  if (r.goal && (!NAME_RE.test(r.goal.workstream) || !NAME_RE.test(r.goal.id)))
    return fail("bad_target", "goal must be a mu task (^[a-z0-9_-]+$)");
  if (!ENTRY_RE.test(r.entryId)) return fail("usage", "entryId must be a transcript entry id");
  if (r.arms.length < 1 || r.arms.length > MAX_ARMS)
    return fail("usage", `a fork has 1 to ${MAX_ARMS} arms`);
  if (r.arms.some((a) => a.prompt.trim() === "")) return fail("usage", "every arm needs a prompt");
  if (r.worktree && r.arms.length > MAX_WORKTREE_ARMS)
    return fail(
      "refused",
      `chat-fork worktrees are capped at ${MAX_WORKTREE_ARMS} arms; fork fewer arms or without worktrees`,
    );

  const known = r.requestId !== undefined ? d.requests?.get(r.requestId) : undefined;
  // No restart replay (slice 4 §5): a request's progress lives in this process only. A Retry
  // this server cannot match is never re-driven: no new set, no arm relaunched.
  if (r.retry && !known)
    return fail(
      "refused",
      `request ${r.requestId} is not known to this server (mural restarted, or it was forgotten), so what it launched is not known here; nothing launched. Check the Goal's LAUNCH note and the arms' panes, then fork again if needed`,
    );
  if (known && known.fingerprint !== fingerprint(r))
    return fail(
      "refused",
      `request ${r.requestId} already launched a different fork (set ${known.set}); nothing launched`,
    );
  if (known?.arms.length === r.arms.length && known.arms.every((a) => a?.status === "spawned"))
    return done(d, r, known);

  const src = await d.source(r.sessionKey);
  if (typeof src === "string") return fail("unsupported", src);
  // The selected entry, on the server's fresh read; every arm reaches it with pi's navigateTree
  // after its spawn, the active leaf included (the source may move on before an arm starts).
  if (!forkPosition(src.nodes, src.activeLeafId, r.entryId))
    return fail("refused", `entry ${r.entryId} is not in the source transcript; nothing launched`);
  if (!d.navigate) return fail("unsupported", "a fork needs `mu agent navigate`; nothing launched");

  let checkout: SpawnArm["checkout"] = known?.checkout ?? { kind: "cwd", cwd: src.cwd };
  if (r.worktree && !known?.checkout) {
    const top = await d.git(src.cwd, ["rev-parse", "--show-toplevel"]).catch(() => null);
    const head = await d.git(src.cwd, ["rev-parse", "--verify", "HEAD"]).catch(() => null);
    const root = top?.code === 0 ? top.stdout.trim() : "";
    const base = head?.code === 0 ? head.stdout.trim() : "";
    if (!root.startsWith("/") || /\s/.test(root) || !/^[0-9a-f]{40}$/.test(base))
      return fail(
        "refused",
        `${src.cwd} is not a git checkout with a HEAD; fork without worktrees`,
      );
    checkout = { kind: "worktree", root, base };
  }

  // Pre-mint every arm's session id before any write: the LAUNCH slots name them. A retry
  // keeps the request's ids, so its LAUNCH (written once) still names every arm. The action
  // ids are minted here too, once per request: every retry reuses them.
  const uuid = d.uuid ?? randomUUID;
  const actionId = d.actionId ?? randomUUID;
  const p: ForkProgress = known ?? {
    fingerprint: fingerprint(r),
    uuids: r.arms.map(() => uuid()),
    set: d.setId?.() ?? `fork-${randomUUID().slice(0, 8)}`,
    launched: false,
    arms: [],
    actions: { note: actionId(), arms: r.arms.map(() => actionId()) },
    journal: [],
  };
  p.checkout = checkout;
  if (r.requestId !== undefined && d.requests && !known) {
    d.requests.set(r.requestId, p);
    for (const k of d.requests.keys()) {
      if (d.requests.size <= MAX_REQUESTS) break;
      d.requests.delete(k);
    }
  }
  const tools: LaunchTools | undefined = d.note
    ? {
        note: d.note,
        ...(d.readActionReceipt ? { readActionReceipt: d.readActionReceipt } : {}),
      }
    : undefined;
  if (!r.goal) return launchArms(d, r, p, src, tools, undefined, d.signal?.());
  const goal = r.goal;
  const run = (signal?: AbortSignal, lent?: LaunchTools) =>
    launchArms(d, r, p, src, tools ?? lent, goal, signal);
  // A pinned fork writes on the Goal: fenced against its Close like a split launch.
  return d.fence ? d.fence(`${goal.workstream}/${goal.id}`, p.set, run) : run();
}

/** The fork's declared action `id`: mural's initiator, the selected turn as its origin. */
function forkAction(d: ForkDeps, src: ForkSource, r: ForkCall, id: string): ActionContext {
  return {
    actionId: id,
    initiator: d.initiator as ActionContext["initiator"],
    onBehalfOf: null,
    origin: { kind: "thread", sessionKey: `pi:${src.uuid.toLowerCase()}`, entryId: r.entryId },
  };
}

async function launchArms(
  d: ForkDeps,
  r: ForkCall,
  p: ForkProgress,
  src: ForkSource,
  tools: LaunchTools | undefined,
  goal?: { workstream: string; id: string },
  signal?: AbortSignal,
): Promise<ActionResult> {
  const { uuids, set } = p;
  const checkout = p.checkout as SpawnArm["checkout"];
  const slots = uuids.map((u) => `thread:pi:${u}`);
  const read = tools?.readActionReceipt ?? d.readActionReceipt;
  /** The Goal is still open, read fresh: nothing launches on a closed Goal. */
  const open = async (): Promise<ActionResult | null> => {
    if (!goal || !d.goalOpen) return null;
    const o = await d.goalOpen(goal.workstream, goal.id);
    return o === true ? null : fail("refused", `${o}; nothing launched`);
  };

  if (goal) {
    const closed = await open();
    if (closed) return closed;
  }
  if (goal && !p.launched) {
    if (!tools) return fail("unsupported", "no tagged LAUNCH note writer; nothing launched");
    const known = await d.goalKnows(goal.workstream, goal.id, src.sessionKey);
    if (known !== true) return fail("refused", known);
    const text = formatLaunch({
      set,
      kind: "fork",
      source: `thread:${src.sessionKey}@${r.entryId}`,
      checkout:
        checkout.kind === "cwd"
          ? { kind: "none" }
          : { kind: "worktree", root: checkout.root, base: checkout.base },
      slots,
    });
    if (!parseLaunch({ author: "mural", text }, isRef))
      return fail("failed", "LAUNCH note did not round-trip; nothing launched");
    // An earlier attempt whose answer was lost may have written it: mu's receipt says so. Else
    // the same action id again (mu replays a note it already has, never a second LAUNCH).
    const j = p.noteTried ? await consultJournal(read, p.actions.note) : null;
    p.noteTried = true;
    if (j?.state !== "done") {
      const w = await tools.note(
        goal.workstream,
        goal.id,
        text,
        forkAction(d, src, r, p.actions.note),
      );
      // A well-formed fork result (no arms, the request named): the dialog renders it and its
      // Retry re-asks this note under the same action id (p.noteTried consults mu's journal).
      if (!w.ok) {
        const data: ForkCallResult = {
          ...(w.data as object | undefined),
          set,
          launch: false,
          arms: [],
          mux: d.mux,
          ...(r.requestId !== undefined ? { requestId: r.requestId } : {}),
        };
        return {
          ...w,
          message: `LAUNCH [v1] not written, nothing launched: ${w.message ?? w.code}`,
          data,
        };
      }
    }
    p.launched = true;
  }

  for (const [index, a] of r.arms.entries()) {
    const prev = p.arms[index];
    if (prev?.status === "spawned") continue;
    const u = uuids[index] as string;
    const action = forkAction(d, src, r, p.actions.arms[index] as string);
    const base = { index, uuid: u, slot: `thread:pi:${u}` };
    // Shutdown began: no arm (first attempt or retry) spawns or sends a prompt from here.
    if (signal?.aborted) {
      p.arms[index] = { ...base, status: "failed", message: SHUTDOWN };
      continue;
    }
    // A retry: the earlier attempt may have started the arm (a timeout, a lost answer). mu's
    // journal for the arm's action id settles it; without one, its pre-minted session id
    // (mu's agents, pi's transcripts) tells. Never a fresh action id, never a blind re-spawn.
    if (prev) {
      const v = await reconcileArm(d, read, p, index, action.actionId);
      if (v.kind === "spawned") {
        p.arms[index] = await moveArm(d, r, a.prompt, src, base, v.agent, signal);
        continue;
      }
      if (v.kind === "hold") {
        p.arms[index] = { ...base, status: "failed", message: v.message };
        continue;
      }
      if (v.kind === "found") {
        p.arms[index] = {
          ...base,
          status: "spawned",
          ...(v.agent ? { agent: v.agent } : {}),
          message: v.message,
        };
        continue;
      }
    }
    const closed = await open();
    if (closed) return closed;
    const res = await d.spawn(
      { workstream: r.workstream, file: src.file, uuid: u, checkout, action },
      signal,
    );
    p.journal[index] = receiptOf(res)?.state;
    const agent = spawnedAgent(res);
    // A nonzero exit whose failure document names the spawned agent: the pane is up.
    if (!res.ok && !agent) {
      p.arms[index] = {
        ...base,
        status: "failed",
        message: `${res.message ?? res.code}${heldNote(res, action.actionId)}`,
      };
      continue;
    }
    // mu replayed a spawn an earlier attempt did: navigate only the arm that runs this session.
    if ((res.data as { replayed?: unknown } | undefined)?.replayed === true) {
      const v = await replayedArm(d, u, agent, action.actionId);
      p.arms[index] =
        v.kind === "spawned"
          ? await moveArm(d, r, a.prompt, src, base, v.agent, signal)
          : { ...base, status: "spawned", ...(agent ? { agent } : {}), message: v.message };
      continue;
    }
    p.arms[index] = await moveArm(d, r, a.prompt, src, base, agent, signal);
  }
  return done(d, r, p);
}

/** The agent a spawn's answer names: its JSON `agent.name`, else the receipt's result. */
function spawnedAgent(res: ActionResult): string | undefined {
  const data = (res.data ?? {}) as { agent?: { name?: unknown } };
  if (typeof data.agent?.name === "string") return data.agent.name;
  const result = receiptOf(res)?.result;
  return result?.kind === "spawn" && (res.ok || receiptOf(res)?.state === "done")
    ? result.agent.split("/")[1]
    : undefined;
}

/** A failed arm's note on what mu journals for it (a retry re-reads it). */
function heldNote(res: ActionResult, id: string): string {
  const s = receiptOf(res)?.state;
  if (s === "unknown")
    return ` (action ${id}: mu journals the spawn as unknown; it is never re-spawned)`;
  if (s === "pending" || uncertain(res))
    return ` (action ${id}: outcome not settled; a Retry asks mu's journal under the same id)`;
  return "";
}

type ArmVerdict =
  /** mu's receipt says this action spawned `agent`, which runs this arm's session: navigate. */
  | { kind: "spawned"; agent: string }
  /** pi/mu evidence of the arm's session (no receipt): up, not moved, not sent again. */
  | { kind: "found"; agent?: string; message: string }
  /** Not re-run: mu holds it (unknown), or nothing can be checked. */
  | { kind: "hold"; message: string }
  /** Re-run the spawn under the same action id. */
  | { kind: "spawn" };

/** What a retry does with a failed arm, from mu's journal first, else the arm's evidence. */
async function reconcileArm(
  d: ForkDeps,
  read: ReadActionReceipt | undefined,
  p: ForkProgress,
  index: number,
  id: string,
): Promise<ArmVerdict> {
  const j = await consultJournal(read, id);
  const state = j.state === "unreadable" ? p.journal[index] : j.state;
  if (state === "done" && j.state === "done") {
    const res = j.receipt.result;
    const agent = res?.kind === "spawn" ? res.agent.split("/")[1] : undefined;
    return replayedArm(d, p.uuids[index] as string, agent, id);
  }
  if (state === "unknown")
    return {
      kind: "hold",
      message: `mu journals this arm's spawn as unknown (action ${id}): it is never re-spawned; check for its pane`,
    };
  // Proved unsent and rolled back, or held by mu (its lock and journal decide): the same id.
  if (state === "failed" || state === "pending") return { kind: "spawn" };
  const c = d.armExists
    ? await d.armExists(p.uuids[index] as string)
    : ({ kind: "unknown", why: "no check available" } as const);
  if (c.kind === "found")
    return {
      kind: "found",
      ...(c.agent ? { agent: c.agent } : {}),
      message: `${c.what}: the earlier attempt started this arm; not spawned again`,
    };
  if (c.kind === "unknown")
    return {
      kind: "hold",
      message: `cannot check whether the earlier attempt started this arm (${c.why}); not spawned again`,
    };
  return { kind: "spawn" };
}

/**
 * An arm an earlier attempt spawned (mu's receipt or replay names `agent`): navigated only when
 * mu's agents show that agent running exactly this arm's session (a namesake is not the arm).
 */
async function replayedArm(
  d: ForkDeps,
  uuid: string,
  agent: string | undefined,
  id: string,
): Promise<Extract<ArmVerdict, { kind: "spawned" | "found" }>> {
  const c = d.armExists ? await d.armExists(uuid) : null;
  if (agent && c?.kind === "found" && c.agent === agent) return { kind: "spawned", agent };
  return {
    kind: "found",
    message: `mu's receipt says the earlier attempt spawned this arm${agent ? ` as ${agent}` : ""} (action ${id}), but no agent running its session confirms it; not spawned again and its prompt was not sent (check its pane)`,
  };
}

/**
 * Step 2 of every fork arm, on an arm whose pane is up: `mu agent navigate` to the entry with
 * the prompt. Every outcome is a spawned arm (a Retry never spawns it again), saying what is
 * known: not moved and not sent, moved but not sent, or unconfirmed.
 */
async function moveArm(
  d: ForkDeps,
  r: ForkCall,
  prompt: string,
  src: ForkSource,
  base: Pick<ForkArmResult, "index" | "uuid" | "slot">,
  agent: string | undefined,
  signal?: AbortSignal,
): Promise<ForkArmResult> {
  const notSent = (why: string): ForkArmResult => ({
    ...base,
    status: "spawned",
    ...(agent ? { agent } : {}),
    delivered: false,
    message: `spawned at the source's leaf, but not moved to entry ${r.entryId}: ${why}; the prompt was not sent (move it with /tree in its pane, or close it)`,
  });
  if (!agent) return notSent("mu's spawn reply has no agent name to navigate");
  if (signal?.aborted) return notSent("mural is shutting down");
  const nav = d.navigate as NonNullable<ForkDeps["navigate"]>;
  const res = await nav(
    { workstream: r.workstream, agent, entryId: navigateEntry(src.nodes, r.entryId), prompt },
    signal,
  );
  if (res.ok) return { ...base, status: "spawned", agent, delivered: true };
  const why = res.message ?? res.code;
  const after = (res.data as { navigate?: unknown } | undefined)?.navigate;
  if (after === "unknown")
    return {
      ...base,
      status: "spawned",
      agent,
      delivered: "unknown",
      message: `branch move / prompt delivery unconfirmed — check the pane before re-sending (mu: ${why})`,
    };
  if (after === "moved")
    return {
      ...base,
      status: "spawned",
      agent,
      delivered: false,
      message: `moved ${landsBefore(src.nodes[r.entryId] ?? { role: "assistant" }) ? "to just before" : "to"} entry ${r.entryId}, but the prompt was not sent (mu: ${why}); send it in its pane, or close it`,
    };
  return notSent(why);
}

function done(d: ForkDeps, r: ForkCall, p: ForkProgress): ActionResult {
  const arms = p.arms.filter((a): a is ForkArmResult => !!a);
  const failed = arms.filter((a) => a.status === "failed").length;
  const data: ForkCallResult = {
    set: p.set,
    ...(r.goal ? { launch: { workstream: r.goal.workstream, id: r.goal.id } } : {}),
    arms,
    mux: d.mux,
    ...(r.requestId !== undefined ? { requestId: r.requestId } : {}),
  };
  return failed === 0
    ? { ok: true, code: "ok", data }
    : { ok: false, code: "failed", message: `${failed} of ${arms.length} arms failed`, data };
}

// ---- projector-backed deps and routes ----------------------------------------

async function projectorSource(p: Projector, key: string): Promise<ForkSource | string> {
  const live = await p.liveSession(key, { refresh: true });
  if (!live.ok) return `cannot read session ${key}: ${live.message}`;
  const t = live.data.tree;
  const m = PI_KEY.exec(t.sessionKey);
  if (t.harness !== "pi" || !m) return `only pi sessions can be forked (this is ${t.harness})`;
  const file = live.data.sessionFile ?? t.sourceFile;
  if (!file?.startsWith("/")) return "the session file is not readable here";
  const cwd = t.cwd ?? (await p.sessionCwd(key));
  if (!cwd?.startsWith("/")) return "the session records no local cwd";
  return {
    sessionKey: t.sessionKey.toLowerCase(),
    uuid: m[1] as string,
    file,
    cwd,
    activeLeafId: t.activeLeafId,
    nodes: t.nodes,
  };
}

async function projectorGoalKnows(
  p: Projector,
  ws: string,
  id: string,
  key: string,
): Promise<true | string> {
  const g = await p.goal(ws, id);
  if (!g.ok) return `goal ${ws}/${id} is unreadable: ${g.message}`;
  return goalSessions(g.data).has(key.toLowerCase())
    ? true
    : `this thread has no recorded link to goal ${ws}/${id}, so its LAUNCH note would not resolve; unpin the goal to fork without a record`;
}

export interface ForkRouteOptions {
  projector: Projector;
  spawn?: ForkDeps["spawn"];
  navigate?: ForkDeps["navigate"];
  /** The tagged LAUNCH note writer; default: the Close fence's (the split launcher's). */
  note?: ForkDeps["note"];
  /** mu's action journal; default: the Close fence's, else none (a retry re-runs the same id). */
  readActionReceipt?: ReadActionReceipt;
  /** `mural:<installation id>`; default muralCaller(env), read at the first fork. */
  initiator?: string;
  git?: Git;
  env?: NodeJS.ProcessEnv;
  /** The Close fence a pinned fork launches inside (the split launcher's). */
  fence?: ForkDeps["fence"];
  /** mural's shutdown signal for unpinned forks (the split launcher's). */
  signal?: ForkDeps["signal"];
}

/** mu's agents and pi's transcripts for an arm's pre-minted session id. */
async function projectorArm(p: Projector, uuid: string): Promise<ArmCheck> {
  const s = await p.piSession(uuid);
  if (!s) return { kind: "unknown", why: "mu's agents are unreadable" };
  const [a] = s.agents;
  if (a)
    return { kind: "found", agent: a.name, what: `already in mu as ${a.workstream}/${a.name}` };
  if (s.transcript)
    return { kind: "found", what: `pi already wrote its transcript (${s.transcript})` };
  return { kind: "none" };
}

async function projectorGoalOpen(p: Projector, ws: string, id: string): Promise<true | string> {
  const t = await p.task(ws, id);
  if (!t.ok) return `goal ${ws}/${id} is unreadable: ${t.message}`;
  return t.data.status === "CLOSED" ? `goal ${ws}/${id} is closed` : true;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";

/** Where the dialog's entry (else the active leaf) forks from, or why it cannot. */
function contextPosition(src: ForkSource, entry: string | undefined): Partial<ForkContext> {
  const id = entry ?? src.activeLeafId;
  if (!id) return {};
  const position = forkPosition(src.nodes, src.activeLeafId, id);
  if (!position) return { entryUnknown: `entry ${id} is not in the source transcript` };
  if (position !== "before") return { position };
  const n = src.nodes[id];
  return {
    position,
    beforeRole: n?.role === "system" ? "system" : "user",
    ...(n?.parentId === null ? { fromRoot: true } : {}),
  };
}

/** `GET /api/fork/context` (dialog facts) and `POST /api/actions/fork`. */
export function registerForkRoutes(app: Hono, o: ForkRouteOptions): void {
  const { projector } = o;
  const env = o.env ?? process.env;
  const mux = forkMux(env);
  const spawn = o.spawn ?? createForkSpawner({ env });
  const navigate = o.navigate ?? createForkNavigator({ env });
  const requests = new Map<string, ForkProgress>();
  let initiator = o.initiator;
  // One request id runs one attempt at a time: a double-submitted retry waits, then no-ops.
  const inFlight = new Map<string, Promise<unknown>>();
  const serial = <T>(id: string | undefined, f: () => Promise<T>): Promise<T> => {
    if (id === undefined) return f();
    const run = (inFlight.get(id) ?? Promise.resolve()).then(f, f);
    const tail = run.catch(() => {});
    inFlight.set(id, tail);
    void tail.then(() => inFlight.get(id) === tail && inFlight.delete(id));
    return run;
  };
  app.get("/api/fork/context", async (c) => {
    const key = c.req.query("session") ?? "";
    const entry = c.req.query("entry");
    const gws = c.req.query("goalWs");
    const gid = c.req.query("goalId");
    const src = await projectorSource(projector, key);
    const live = typeof src === "string" ? await projector.session(key) : null;
    const ctx: ForkContext = {
      sessionKey: key,
      activeLeafId:
        typeof src === "string" ? (live?.ok ? live.data.activeLeafId : null) : src.activeLeafId,
      ...(typeof src === "string" ? { unforkable: src } : { cwd: src.cwd }),
      ...(typeof src === "string" ? {} : contextPosition(src, entry)),
      mux,
      pinned: false,
      maxArms: MAX_ARMS,
      maxWorktreeArms: MAX_WORKTREE_ARMS,
    };
    if (gws && gid && typeof src !== "string") {
      const k = await projectorGoalKnows(projector, gws, gid, src.sessionKey);
      if (k === true) ctx.pinned = true;
      else ctx.pinReason = k;
    }
    return c.json(ctx);
  });
  app.post("/api/actions/fork", async (c) => {
    let b: unknown;
    try {
      b = await c.req.json();
    } catch {
      b = null;
    }
    const goal = isObj(b) ? b.goal : undefined;
    const okGoal = goal === undefined || (isObj(goal) && isStr(goal.workstream) && isStr(goal.id));
    if (
      !isObj(b) ||
      !isStr(b.sessionKey) ||
      !isStr(b.entryId) ||
      !isStr(b.workstream) ||
      !Array.isArray(b.arms) ||
      !b.arms.every((a) => isObj(a) && isStr(a.prompt)) ||
      !okGoal ||
      !(b.worktree === undefined || typeof b.worktree === "boolean") ||
      !(b.requestId === undefined || isStr(b.requestId)) ||
      !(b.retry === undefined || typeof b.retry === "boolean")
    )
      return c.json(
        {
          ok: false,
          code: "usage",
          message:
            "need { sessionKey, entryId, workstream, arms: {prompt}[], goal?, worktree?, requestId?, retry? }",
        },
        400,
      );
    const g = goal as { workstream: string; id: string } | undefined;
    const requestId = b.requestId as string | undefined;
    const req: ForkCall = {
      sessionKey: b.sessionKey,
      entryId: b.entryId,
      workstream: b.workstream,
      arms: (b.arms as { prompt: string }[]).map((a) => ({ prompt: a.prompt })),
      ...(g ? { goal: { workstream: g.workstream, id: g.id } } : {}),
      ...(b.worktree ? { worktree: true } : {}),
      ...(requestId !== undefined ? { requestId } : {}),
      ...(b.retry ? { retry: true } : {}),
    };
    if (initiator === undefined) initiator = muralCaller(env);
    const who = initiator;
    return c.json(
      await serial(requestId, () =>
        forkSession(
          {
            source: (k) => projectorSource(projector, k),
            goalKnows: (ws, id, k) => projectorGoalKnows(projector, ws, id, k),
            // Tagged LAUNCH: the seam's writer, else the Close fence lends the split launcher's.
            ...(o.note ? { note: o.note } : {}),
            ...(o.readActionReceipt ? { readActionReceipt: o.readActionReceipt } : {}),
            initiator: who,
            spawn,
            navigate,
            armExists: (u) => projectorArm(projector, u),
            goalOpen: (ws, id) => projectorGoalOpen(projector, ws, id),
            ...(o.fence ? { fence: o.fence } : {}),
            ...(o.signal ? { signal: o.signal } : {}),
            git: o.git ?? defaultGit,
            mux,
            requests,
          },
          req,
        ),
      ),
    );
  });
}
