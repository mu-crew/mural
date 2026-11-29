// `f` fork (spec docs/design/fork-split-join-spec.md §2.3, §3, §4, §8 Slices 1b and 3;
// smoke gate: `mu task notes smoke_1b -w mural-v05`). Per arm: pre-mint a pi session uuid;
// when the thread is pinned to a Goal, write ONE `LAUNCH [v1]` note on it before anything
// launches (slots `thread:pi:<uuid>`, confirmed later by header lineage in goals.ts); then
//   mu agent spawn fork -w <ws> --next-free --cli pi
//     --command "pi --fork '<src file>' --session-id <uuid>"
//     (--cwd <source cwd> | --worktree --root <repo> --from <sha>) --send - --json
// with the arm's prompt on stdin. mu's help says --cwd conflicts with --worktree, so a
// worktree arm names only --root/--from. An unpinned fork writes nothing to mu.
// Entry-level fork (Slice 3, no pi change): `pi --fork` copies the whole source tree, so an arm
// forked at any entry other than the active leaf, or before a user prompt, spawns WITHOUT
// --send and is then moved by pi's own navigateTree over mu's ctl socket:
//   mu agent navigate <arm> -w <ws> --entry <id> --send - --json   (prompt on stdin)
// A navigate that fails (or is skipped at shutdown) after the spawn leaves a spawned arm
// (prompt not sent), never a failed one: a Retry must not spawn a second pane for it.
// Idempotent per `requestId` (in-process): a retry of the same request reuses its set id,
// pre-minted uuids and checkout, writes the LAUNCH only if it was not written, and re-spawns
// only the arms that failed. Never a second LAUNCH for one request, never a second pane for an
// arm: a nonzero --send that names the spawned agent is a spawned arm (prompt not delivered),
// and a re-spawn first looks for the arm's session id in mu's agents and pi's transcripts. A
// pinned fork re-reads the Goal (closed: nothing launches) inside the Close fence (spec
// Amendments, w2fix3), and once mural's shutdown begins (the fence's signal) spawns no further
// arm and SIGINTs a pending one. mu's `delivery: "unknown"` is reported as unconfirmed (w2fix4).
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { formatLaunch, isRef, parseLaunch } from "../shared/conventions.js";
import {
  type ForkArmResult,
  type ForkContext,
  type ForkRequest,
  type ForkResultData,
  forkPosition,
  goalSessions,
  MAX_ARMS,
  MAX_WORKTREE_ARMS,
  navigateEntry,
} from "../shared/fork.js";
import type { ActionResult, TurnNode } from "../shared/types.js";
import { buildEnv, createCliActions, defaultExec, type Exec, mapMu } from "./actions.js";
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
  /** Sent with `--send -`; absent: spawned bare, the prompt goes with `navigate`. */
  prompt?: string;
  checkout: { kind: "cwd"; cwd: string } | { kind: "worktree"; root: string; base: string };
}

/** Step 2 of an entry-level fork: move the spawned arm to the entry, then send its prompt. */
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
  /** Write a note on the Goal as mural (`mu task note … --author mural -`). */
  note(ws: string, id: string, text: string): Promise<ActionResult>;
  /** `signal`: mural's shutdown (the fence's); an aborted spawn is SIGINTed. */
  spawn(arm: SpawnArm, signal?: AbortSignal): Promise<ActionResult>;
  /** `mu agent navigate` on a just-spawned arm; without it only leaf forks launch. */
  navigate?(arm: NavigateArm, signal?: AbortSignal): Promise<ActionResult>;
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
    fn: (signal: AbortSignal) => Promise<ActionResult>,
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

export function spawnArgs(a: SpawnArm): string[] {
  const args = ["agent", "spawn", FORK_AGENT, "-w", a.workstream, "--next-free", "--cli", "pi"];
  args.push("--command", `pi --fork ${sq(a.file)} --session-id ${a.uuid}`);
  if (a.checkout.kind === "cwd") args.push("--cwd", a.checkout.cwd);
  else args.push("--worktree", "--root", a.checkout.root, "--from", a.checkout.base);
  if (a.prompt !== undefined) args.push("--send", "-");
  args.push("--json");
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
    const out = await exec(o.muBin ?? "mu", spawnArgs(arm), {
      timeout: T_SPAWN,
      maxBuffer: 1024 * 1024,
      env: buildEnv(o.env ?? process.env),
      ...(arm.prompt !== undefined ? { input: arm.prompt } : {}),
      ...(signal ? { signal, killSignal: "SIGINT" as const } : {}),
    });
    if (out.errorCode === "ABORT_ERR")
      return fail("refused", "mural is shutting down: the pending spawn was aborted");
    return mapMu(out, "write");
  };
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
  if (known && known.fingerprint !== fingerprint(r))
    return fail(
      "refused",
      `request ${r.requestId} already launched a different fork (set ${known.set}); nothing launched`,
    );
  if (known?.arms.length === r.arms.length && known.arms.every((a) => a?.status === "spawned"))
    return done(d, r, known);

  const src = await d.source(r.sessionKey);
  if (typeof src === "string") return fail("unsupported", src);
  // The selected entry, on the server's fresh read: the active leaf forks in one spawn; any
  // other entry (or a user prompt) is reached with pi's navigateTree after the spawn.
  const position = forkPosition(src.nodes, src.activeLeafId, r.entryId);
  if (!position)
    return fail("refused", `entry ${r.entryId} is not in the source transcript; nothing launched`);
  if (position !== "leaf" && !d.navigate)
    return fail("unsupported", "an entry-level fork needs `mu agent navigate`; nothing launched");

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
  // keeps the request's ids, so its LAUNCH (written once) still names every arm.
  const uuid = d.uuid ?? randomUUID;
  const p: ForkProgress = known ?? {
    fingerprint: fingerprint(r),
    uuids: r.arms.map(() => uuid()),
    set: d.setId?.() ?? `fork-${randomUUID().slice(0, 8)}`,
    launched: false,
    arms: [],
  };
  p.checkout = checkout;
  if (r.requestId !== undefined && d.requests && !known) {
    d.requests.set(r.requestId, p);
    for (const k of d.requests.keys()) {
      if (d.requests.size <= MAX_REQUESTS) break;
      d.requests.delete(k);
    }
  }
  if (!r.goal) return launchArms(d, r, p, src);
  const goal = r.goal;
  const run = (signal?: AbortSignal) => launchArms(d, r, p, src, goal, signal);
  // A pinned fork writes on the Goal: fenced against its Close like a split launch.
  return d.fence ? d.fence(`${goal.workstream}/${goal.id}`, p.set, run) : run();
}

async function launchArms(
  d: ForkDeps,
  r: ForkCall,
  p: ForkProgress,
  src: ForkSource,
  goal?: { workstream: string; id: string },
  signal?: AbortSignal,
): Promise<ActionResult> {
  const { uuids, set } = p;
  const checkout = p.checkout as SpawnArm["checkout"];
  const slots = uuids.map((u) => `thread:pi:${u}`);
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
    const w = await d.note(goal.workstream, goal.id, text);
    if (!w.ok)
      return { ...w, message: `LAUNCH [v1] not written, nothing launched: ${w.message ?? w.code}` };
    p.launched = true;
  }

  for (const [index, a] of r.arms.entries()) {
    const prev = p.arms[index];
    if (prev?.status === "spawned") continue;
    const u = uuids[index] as string;
    const base = { index, uuid: u, slot: `thread:pi:${u}` };
    // Shutdown began: no arm (first attempt or retry) spawns or sends a prompt from here.
    if (signal?.aborted) {
      p.arms[index] = { ...base, status: "failed", message: SHUTDOWN };
      continue;
    }
    // A retry: the earlier attempt may have started the arm (a timeout, a lost answer). Its
    // session id is pre-minted, so mu's agents and pi's transcripts tell; unknown never spawns.
    if (prev) {
      const c = d.armExists
        ? await d.armExists(u)
        : ({ kind: "unknown", why: "no check available" } as const);
      if (c.kind === "found") {
        p.arms[index] = {
          ...base,
          status: "spawned",
          ...(c.agent ? { agent: c.agent } : {}),
          message: `${c.what}: the earlier attempt started this arm; not spawned again`,
        };
        continue;
      }
      if (c.kind === "unknown") {
        p.arms[index] = {
          ...base,
          status: "failed",
          message: `cannot check whether the earlier attempt started this arm (${c.why}); not spawned again`,
        };
        continue;
      }
    }
    const closed = await open();
    if (closed) return closed;
    const leaf = forkPosition(src.nodes, src.activeLeafId, r.entryId) === "leaf";
    const res = await d.spawn(
      {
        workstream: r.workstream,
        file: src.file,
        uuid: u,
        ...(leaf ? { prompt: a.prompt } : {}),
        checkout,
      },
      signal,
    );
    const data = (res.data ?? {}) as {
      agent?: { name?: unknown };
      send?: { delivered?: unknown; delivery?: unknown; error?: unknown; message?: unknown };
    };
    const agent = typeof data.agent?.name === "string" ? data.agent.name : undefined;
    if (!res.ok && !agent) {
      p.arms[index] = { ...base, status: "failed", message: res.message ?? res.code };
      continue;
    }
    if (!leaf) {
      p.arms[index] = await moveArm(d, r, a.prompt, src, base, agent, signal);
      continue;
    }
    // A nonzero exit whose failure document names the spawned agent (mu: a failed --send keeps
    // the spawn evidence in `data`): the pane is up, only the prompt did not land, unless mu
    // says `delivery: "unknown"` (written, no reply): then it may have landed.
    const delivered: boolean | "unknown" | undefined =
      data.send?.delivery === "unknown"
        ? "unknown"
        : !res.ok
          ? false
          : typeof data.send?.delivered === "boolean"
            ? data.send.delivered
            : undefined;
    const err = !res.ok
      ? (res.message ?? res.code)
      : typeof data.send?.error === "string"
        ? data.send.error
        : undefined;
    p.arms[index] = {
      ...base,
      status: "spawned",
      ...(agent ? { agent } : {}),
      ...(delivered !== undefined ? { delivered } : {}),
      ...(delivered === false
        ? { message: res.ok ? (err ?? "prompt not delivered") : `prompt not delivered: ${err}` }
        : delivered === "unknown"
          ? {
              message: `delivery unconfirmed (check the pane before re-sending)${err ? `: ${err}` : ""}`,
            }
          : {}),
    };
  }
  return done(d, r, p);
}

/**
 * Step 2 of an entry-level fork, on an arm whose pane is up: `mu agent navigate` to the entry
 * with the prompt. Every outcome is a spawned arm (a Retry never spawns it again); one that did
 * not move says so, with its prompt not sent.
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
  if (!res.ok) return notSent(res.message ?? res.code);
  return { ...base, status: "spawned", agent, delivered: true };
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
  git?: Git;
  env?: NodeJS.ProcessEnv;
  /** The Close fence a pinned fork launches inside (the split launcher's). */
  fence?: ForkDeps["fence"];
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
  const root = position === "before" && src.nodes[id]?.parentId === null;
  return { position, ...(root ? { fromRoot: true } : {}) };
}

/** `GET /api/fork/context` (dialog facts) and `POST /api/actions/fork`. */
export function registerForkRoutes(app: Hono, o: ForkRouteOptions): void {
  const { projector } = o;
  const env = o.env ?? process.env;
  const mux = forkMux(env);
  const spawn = o.spawn ?? createForkSpawner({ env });
  const navigate = o.navigate ?? createForkNavigator({ env });
  const requests = new Map<string, ForkProgress>();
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
      !(b.requestId === undefined || isStr(b.requestId))
    )
      return c.json(
        {
          ok: false,
          code: "usage",
          message:
            "need { sessionKey, entryId, workstream, arms: {prompt}[], goal?, worktree?, requestId? }",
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
    };
    return c.json(
      await serial(requestId, () =>
        forkSession(
          {
            source: (k) => projectorSource(projector, k),
            goalKnows: (ws, id, k) => projectorGoalKnows(projector, ws, id, k),
            // Serialised with every other write on the Goal task.
            note: (ws, id, text) => projector.taskNote(ws, id, text),
            spawn,
            navigate,
            armExists: (u) => projectorArm(projector, u),
            goalOpen: (ws, id) => projectorGoalOpen(projector, ws, id),
            ...(o.fence ? { fence: o.fence } : {}),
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
