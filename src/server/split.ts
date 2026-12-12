// The Goal's `s` gesture (spec docs/design/fork-split-join-spec.md §3, §8 Slice 1b): Split ->
// wave and Split -> subtasks, plus the bounded runners that drain what they queue.
//
// Both write a LAUNCH [v1] note on the Goal BEFORE launching (D7), then act only through the mu
// CLI (argv, prose on stdin, mural's scrubbed env). The runners keep no queue of their own: a
// wave's queue is mural's `queued` delegate rows in mu, a subtask split's queue is its LAUNCH
// note plus the tasks' states. A restart carries on mu's queued wave rows; a subtask set is
// driven only by the process that launched it (slice 4 §5: no automatic re-drive of lost
// launches after a restart). Memory holds the children this process runs, the subtask sets it
// watches with their attempts, and the errors it saw.
//
// Tagged writes (slice 4 §5, S4b): the LAUNCH note, every registration and every subtask spawn
// carry mu action flags (`--initiator` = the caller, `--action-origin task:<ws>/<goal>`), each
// its own action id. A write whose answer is uncertain consults mu's journal (readActionReceipt)
// and is re-run only under the same id. Each subtask's spawn action id is kept for the runner's
// life: a pending one is reconciled even though its own provisional claim made the task
// ineligible for fresh dispatch (at most once per hold), a frozen `unknown` is never re-run nor
// replaced by a fresh dispatch, and a done or proved-failed one re-arms (when the task moves in
// mu) under the same id, so mu replays a done spawn rather than starting a second worker. An
// unsettled action outlives its task closing or reopening. None of this survives a restart:
// mural keeps no durable launch queue.

import { randomUUID } from "node:crypto";
import type { ActionContext } from "@mu-crew/mu";

import { formatLaunch, isReservedNote, type Launch, parseLaunch } from "../shared/conventions.js";
import type { ActionResult, TaskDetail, WorkGraph } from "../shared/types.js";
import { buildEnv, defaultExec, type Exec, formatActionFlags, mapMu } from "./actions.js";
import type { MuAdapter } from "./adapters/mu.js";
import {
  consultJournal,
  type Journal,
  type LaunchTools,
  mapTagged,
  receiptOf,
  uncertain,
} from "./fork.js";
import { dependencyCone } from "./goals.js";
import { checkoutRoot, defaultGit, type Git, revParse } from "./landing.js";

export const SPLIT_CAP_DEFAULT = 2;
const NAME_RE = /^[a-z0-9_][a-z0-9_-]*$/;
const SHA_RE = /^[0-9a-f]{7,40}$/i;
const MAX_PARTS = 50;
const T_WRITE = 30_000;
const T_SPAWN = 120_000;
/** `mu delegates run` waits for the answer in the foreground; mu's own --timeout bounds it. */
const T_RUN = 6 * 60 * 60_000;
const RUN_BUFFER = 16 * 1024 * 1024;
const MAX_BUFFER = 1024 * 1024;
const IN_FLIGHT = new Set(["starting", "running", "recording"]);
/** A pending subtask spawn is re-asked (same action id) at most this often. */
const HOLD_MS = 30_000;

export interface SplitPart {
  id: string;
  text: string;
  /** Subtasks only: ids of other parts this one waits for. */
  after?: string[];
}
export interface SplitLaunchSpec {
  mode: "wave" | "subtasks";
  workstream: string;
  goal: string;
  /** The set id; for a wave also its `--wave` label. */
  label: string;
  /** Absolute path in a git checkout: the delegates' --cwd, the workers' --root. */
  repo: string;
  /** Prepended to every part's prompt / brief. */
  brief?: string;
  /** Subtasks: the worktrees' base commit (default: the repo's HEAD). */
  base?: string;
  parts: SplitPart[];
}

export interface SplitRunnerStatus {
  cap: number;
  waves: { running: string[]; errors: Record<string, string> };
  subtasks: { spawning: string[]; errors: Record<string, string>; watched: string[] };
}

export interface SplitLauncherOptions {
  mu: Pick<
    MuAdapter,
    "readOverview" | "readWorkstreamGraph" | "readTaskDetail" | "readActionReceipt"
  >;
  /** `mural:<installation-id>`: the --caller of every wave mural registers, and the declared
   *  --initiator of every tagged write. */
  caller: string;
  exec?: Exec;
  env?: NodeJS.ProcessEnv;
  muBin?: string;
  git?: Git;
  /** At most this many `delegates run` children, and as many live subtask workers. */
  cap?: number;
  /** Runner poll interval; 0 = no timer (tests pump by hand). */
  pollMs?: number;
  /** Mints action ids (default: random UUIDs). */
  actionId?: () => string;
  /** How long a pending subtask spawn is held before its same-id re-ask (default 30 s). */
  holdMs?: number;
  now?: () => number;
}

export interface SplitLauncher {
  /** Validate and launch a `/api/actions/split` body with `mode: wave | subtasks`. */
  launch(body: unknown): Promise<ActionResult>;
  /** One runner pass: start queued wave calls and ready subtask workers up to the cap. */
  pump(): Promise<void>;
  /** Find mural's subtask splits in mu, pump once, then poll. */
  start(): Promise<void>;
  /** The runner's state; with `goal` (`ws/id`), only what belongs to that Goal (same shape). */
  status(goal?: string): SplitRunnerStatus;
  /** Labels of the split launches this server has in flight (queued included) on a Goal. */
  inFlight(goal: string): string[];
  /**
   * Run a Close of `goal` fenced against split launches in this server: refused while one is
   * in flight, and no launch on the Goal starts while `fn` runs.
   */
  fenceClose(goal: string, fn: () => Promise<ActionResult>): Promise<ActionResult>;
  /**
   * Run another launcher's writes on `goal` (a pinned fork) inside the same fence: refused while
   * its Close runs (or mural is stopping); while `fn` runs, `label` is in flight on the Goal.
   * `fn` gets the shutdown signal (aborted by stop(), after which it must start nothing new) and
   * this launcher's tagged note writer and mu's action journal.
   */
  fenceLaunch(
    goal: string,
    label: string,
    fn: (signal: AbortSignal, tools: LaunchTools) => Promise<ActionResult>,
  ): Promise<ActionResult>;
  /** mural's shutdown signal (aborted by stop()): an unpinned fork's launches stop on it too. */
  readonly signal: AbortSignal;
  /** Fence new writes, abort pending CLI calls (SIGINT children), await in-flight launches. */
  stop(): Promise<void>;
}

type Parsed = { ok: true; spec: SplitLaunchSpec } | { ok: false; message: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export function parseSplitLaunch(b: unknown): Parsed {
  const no = (message: string): Parsed => ({ ok: false, message });
  if (!isObj(b) || (b.mode !== "wave" && b.mode !== "subtasks"))
    return no("need { mode: wave | subtasks, workstream, goal, label, repo, parts }");
  for (const k of ["workstream", "goal", "label"] as const)
    if (!str(b[k]) || !NAME_RE.test(b[k] as string)) return no(`${k} must match ^[a-z0-9_-]+$`);
  if (!str(b.repo) || !b.repo.startsWith("/")) return no("repo must be an absolute path");
  if (b.brief !== undefined && typeof b.brief !== "string") return no("brief must be text");
  // A part's prompt / brief becomes a mural-authored note: never a convention sentinel.
  const reserved = (t: unknown) => typeof t === "string" && isReservedNote(t.trim());
  if (reserved(b.brief))
    return no("line 1 is a reserved mural convention (LAUNCH/JOIN/LANDED [v1])");
  if (b.base !== undefined && (!str(b.base) || !SHA_RE.test(b.base)))
    return no("base must be a hex sha");
  if (!Array.isArray(b.parts) || b.parts.length < 2 || b.parts.length > MAX_PARTS)
    return no(`a split needs 2..${MAX_PARTS} parts`);
  const parts: SplitPart[] = [];
  for (const p of b.parts) {
    if (!isObj(p) || !str(p.id) || !NAME_RE.test(p.id) || !str(p.text))
      return no("each part needs { id (^[a-z0-9_-]+$), text }");
    if (reserved(p.text))
      return no(`part ${p.id}: line 1 is a reserved mural convention (LAUNCH/JOIN/LANDED [v1])`);
    const after = p.after === undefined ? [] : p.after;
    if (!Array.isArray(after) || !after.every((x) => str(x) && NAME_RE.test(x)))
      return no(`part ${p.id}: after must be part ids`);
    if (b.mode === "wave" && after.length) return no("wave parts run in parallel: no after");
    if (b.mode === "subtasks" && /[\r\n]/.test(p.text.trim().split("\n")[0] ?? ""))
      return no(`part ${p.id}: bad title`);
    parts.push({ id: p.id, text: p.text, ...(after.length ? { after: after as string[] } : {}) });
  }
  const ids = new Set(parts.map((p) => p.id));
  if (ids.size !== parts.length) return no("duplicate part ids");
  for (const p of parts)
    for (const a of p.after ?? [])
      if (!ids.has(a) || a === p.id) return no(`part ${p.id}: after names unknown part ${a}`);
  return {
    ok: true,
    spec: {
      mode: b.mode,
      workstream: b.workstream as string,
      goal: b.goal as string,
      label: b.label as string,
      repo: b.repo,
      parts,
      ...(str(b.brief) ? { brief: b.brief.trim() } : {}),
      ...(str(b.base) ? { base: b.base } : {}),
    },
  };
}

/** Parts in dependency order (input order among the ready ones); null on a cycle. */
export function topoOrder(parts: readonly SplitPart[]): SplitPart[] | null {
  const out: SplitPart[] = [];
  const placed = new Set<string>();
  while (out.length < parts.length) {
    const next = parts.find(
      (p) => !placed.has(p.id) && (p.after ?? []).every((a) => placed.has(a)),
    );
    if (!next) return null;
    out.push(next);
    placed.add(next.id);
  }
  return out;
}

const fail = (code: ActionResult["code"], message: string, data?: unknown): ActionResult => ({
  ok: false,
  code,
  message,
  ...(data === undefined ? {} : { data }),
});

/** `delegates run` forks a foreground pi; inside an agent sandbox that pi cannot start. */
function runFailure(stdout: string, stderr: string, code: number | null, fallback: string) {
  const text = `${stderr}\n${stdout}`;
  if (code === 71 || /sandbox_apply|sandbox-exec|nested sandbox/i.test(text)) {
    const line =
      text
        .split("\n")
        .find((l) => /sandbox/i.test(l))
        ?.trim() ?? `exit ${code}`;
    return `mu delegates run could not start its foreground pi: mural is running inside a sandbox that refuses a nested sandbox-exec (${line}). Start mural from a normal terminal (or a Rex tab), outside any agent sandbox.`;
  }
  return fallback;
}

const hasSet = (notes: readonly { text: string }[], set: string) =>
  notes.some((n) => n.text.startsWith(`LAUNCH [v1] set=${set} `));

/** What a spawn error waits on: the task's state in mu (status, substate, owner incarnation). */
const taskState = (t: {
  status: string;
  substate: string;
  owner: string | null;
  ownerIncarnation?: number;
}) => JSON.stringify([t.status, t.substate, t.owner, t.ownerIncarnation ?? null]);

const sameLaunch = (a: Launch, b: Launch | null) => JSON.stringify(a) === JSON.stringify(b);

/** mural's subtask LAUNCH sets on a Goal, strictly parsed against its cone (first per id wins). */
function subtaskSets(notes: TaskDetail["notes"], graph: WorkGraph, goalKey: string): Launch[] {
  const cone = dependencyCone(graph.edges, goalKey);
  const resolves = (r: string) => !r.startsWith("task:") || cone.has(r.slice(5));
  const seen = new Set<string>();
  const out: Launch[] = [];
  for (const n of notes) {
    const l = parseLaunch(n, resolves);
    if (!l || seen.has(l.set)) continue;
    seen.add(l.set);
    if (l.kind === "subtasks" && l.checkout.kind === "worktree") out.push(l);
  }
  return out;
}

export function createSplitLauncher(o: SplitLauncherOptions): SplitLauncher {
  const exec = o.exec ?? defaultExec;
  const mu = o.muBin ?? "mu";
  const git = o.git ?? defaultGit;
  const cap = o.cap ?? SPLIT_CAP_DEFAULT;
  const env = () => buildEnv(o.env ?? process.env);
  /** Aborted by stop(): every pending launch write is SIGINTed and no new one starts. */
  const writes = new AbortController();
  const write = async (args: string[], input?: string, typed = false): Promise<ActionResult> => {
    if (stopped) return fail("refused", "mural is shutting down: nothing more written");
    const out = await exec(mu, args, {
      timeout: T_WRITE,
      maxBuffer: MAX_BUFFER,
      env: env(),
      input,
      signal: writes.signal,
      killSignal: "SIGINT",
    });
    if (out.errorCode === "ABORT_ERR")
      return fail("refused", "mural is shutting down: the pending mu call was aborted");
    return typed ? mapTagged(out) : mapMu(out, "write");
  };
  const mint = o.actionId ?? randomUUID;
  const now = o.now ?? Date.now;
  const holdMs = o.holdMs ?? HOLD_MS;
  const journal = (id: string): Promise<Journal> => consultJournal(o.mu.readActionReceipt, id);
  /** mural's declared action on Goal `goal` (`ws/id`): one id per note, registration, spawn. */
  const action = (goal: string): ActionContext => ({
    actionId: mint(),
    initiator: o.caller as ActionContext["initiator"],
    onBehalfOf: null,
    origin: { kind: "task", task: goal as `${string}/${string}` },
  });
  /**
   * A tagged register / note: the call under `ctx`. An uncertain failure consults mu's journal:
   * done is the earlier call's result; no receipt (nothing was done under the id) is re-run once
   * under the same id; anything else is reported, not re-run. Never a fresh id.
   */
  const tagged = async (args: string[], input: string, ctx: ActionContext) => {
    let flags: string[];
    try {
      flags = formatActionFlags(ctx);
    } catch (e) {
      return fail("usage", (e as Error).message);
    }
    const argv = [...args.slice(0, -1), ...flags, ...args.slice(-1)];
    const r = await write(argv, input, true);
    if (r.ok || !uncertain(r) || stopped) return r;
    const j = await journal(ctx.actionId);
    if (j.state === "done")
      return { ok: true, code: "ok", data: { actionReceipt: j.receipt, replayed: true } } as const;
    if (j.state === "none") return write(argv, input, true);
    const why = j.state === "unreadable" ? `journal unreadable: ${j.why}` : j.state;
    return { ...r, message: `${r.message ?? r.code} (action ${ctx.actionId}: ${why}; not re-run)` };
  };

  const runs = new Map<string, AbortController>();
  const runErrors: Record<string, string> = {};
  const spawns = new Map<string, AbortController>();
  const spawnErrors: Record<string, string> = {};
  /** The task's mu state when its spawn error was recorded: re-armed once that state moves. */
  const spawnErrorAt = new Map<string, string>();
  const spawnFailed = (key: string, message: string, at: string) => {
    spawnErrors[key] = message;
    spawnErrorAt.set(key, at);
  };
  /**
   * Each dispatched subtask's spawn action, by task key: the id every re-run reuses.
   * `pending`: re-asked (same id) once `next` passes, whatever the task's state; `unknown`:
   * frozen, never re-run or replaced; `armed`: done (a re-dispatch replays mu's saved result),
   * or a proved failure / nothing done under the id, re-run once the task is dispatchable.
   */
  const spawnActions = new Map<
    string,
    { ctx: ActionContext; state: "pending" | "unknown" | "armed"; next: number }
  >();
  /** Goals (`ws/id`) with a mural subtask split still to drive. Rebuilt from mu by start(). */
  const watched = new Map<string, Set<string>>();
  /** Goals mid-launch: their LAUNCH can name tasks not added yet. */
  const launching = new Set<string>();
  /** Goal -> labels of the launches accepted and not yet settled (waiting ones included). */
  const inFlight = new Map<string, string[]>();
  /** Goals whose Close is running: no launch on them starts. */
  const closing = new Set<string>();
  const launches = new Set<Promise<unknown>>();
  /** Which Goal a runner error / child belongs to (call id or subtask key -> `ws/id`). */
  const goalOf = new Map<string, string>();
  const children = new Set<Promise<unknown>>();
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  // Launches serialise per workstream: a wave's identity is (caller, workstream, label) and the
  // caller is this launcher's, part ids are workstream-scoped, and a label is refused once it is
  // used anywhere in the workstream; so two launches in one workstream never preflight at once.
  const chains = new Map<string, Promise<unknown>>();
  const serial = <T>(k: string, fn: () => Promise<T>): Promise<T> => {
    const prev = chains.get(k) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    chains.set(
      k,
      next.catch(() => {}),
    );
    return next;
  };

  const track = <T>(p: Promise<T>) => {
    children.add(p);
    void p.finally(() => children.delete(p));
    return p;
  };

  function startRun(callId: string) {
    const ac = new AbortController();
    runs.set(callId, ac);
    track(
      exec(mu, ["delegates", "run", callId, "--json"], {
        timeout: T_RUN,
        maxBuffer: RUN_BUFFER,
        env: env(),
        signal: ac.signal,
        killSignal: "SIGINT",
      }).then((out) => {
        runs.delete(callId);
        if (out.errorCode === "ABORT_ERR") return;
        const r = mapMu(out, "write");
        const outcome = (r.data as { outcome?: unknown } | undefined)?.outcome;
        if (!r.ok)
          runErrors[callId] = runFailure(out.stdout, out.stderr, out.code, r.message ?? "failed");
        else if (typeof outcome === "string" && outcome !== "done")
          runErrors[callId] = `run ended: ${outcome}`;
        if (!stopped) void pump();
      }),
    );
  }

  function startSpawn(
    ws: string,
    id: string,
    root: string,
    base: string,
    at: string,
    ctx: ActionContext,
  ) {
    const key = `${ws}/${id}`;
    const args = ["agent", "spawn", id, "-w", ws, "--next-free", "--task", id];
    args.push("--worktree", "--root", root, "--from", base);
    try {
      args.push(...formatActionFlags(ctx), "--json");
    } catch (e) {
      spawnActions.set(key, { ctx, state: "armed", next: 0 });
      return spawnFailed(key, (e as Error).message, at);
    }
    const ac = new AbortController();
    spawns.set(key, ac);
    track(
      exec(mu, args, {
        timeout: T_SPAWN,
        maxBuffer: MAX_BUFFER,
        env: env(),
        signal: ac.signal,
        killSignal: "SIGINT",
      })
        .then(async (out) => {
          // Aborted at shutdown: mu's journal holds whatever the call did; nothing re-runs here.
          if (out.errorCode === "ABORT_ERR") return;
          const r = mapTagged(out);
          const state = receiptOf(r)?.state;
          const t = (await o.mu.readTaskDetail(ws, id)).data;
          if (!r.ok && state !== "done") return spawnUnsettled(key, ctx, r, t ? taskState(t) : at);
          // Done: mu settled this action (a replay answers with the earlier run's result). The
          // id stays the task's: a later dispatch replays it (mu's saved result), never a second
          // worker for a task this runner already started one for.
          spawnActions.set(key, { ctx, state: "armed", next: 0 });
          delete spawnErrors[key];
          spawnErrorAt.delete(key);
          // A task still unowned after a done spawn is not ours to re-spawn: its worker runs
          // elsewhere (or released it). Recorded once, not spawned again until the task moves.
          if (t && t.status === "OPEN" && !t.owner) {
            const replayed = (r.data as { replayed?: unknown } | undefined)?.replayed === true;
            spawnFailed(
              key,
              `already ran: mu agent spawn ${replayed ? "replayed" : "finished"} action ${ctx.actionId} but ${key} is open, unowned (its worker released it, or runs elsewhere); not spawned again until the task changes in mu`,
              taskState(t),
            );
          }
        })
        .finally(() => {
          spawns.delete(key);
          if (!stopped) void pump();
        }),
    );
  }

  /** A subtask spawn mu did not settle as done: keep its id, and say what mu holds. */
  function spawnUnsettled(key: string, ctx: ActionContext, r: ActionResult, at: string) {
    const state = receiptOf(r)?.state;
    const id = ctx.actionId;
    const why = r.message ?? r.code;
    if (state === "unknown") {
      spawnActions.set(key, { ctx, state: "unknown", next: Number.POSITIVE_INFINITY });
      spawnErrors[key] =
        `${why} (action ${id}: mu journals the spawn as unknown; it is never re-run, and the task is not dispatched again by this server: check the worker's pane)`;
      spawnErrorAt.delete(key);
      return;
    }
    if (state === "pending" || (state !== "failed" && uncertain(r))) {
      spawnActions.set(key, { ctx, state: "pending", next: now() + holdMs });
      spawnErrors[key] = `${why} (action ${id}: not settled; re-asked under the same id)`;
      spawnErrorAt.delete(key);
      return;
    }
    // Proved unsent and rolled back (`failed`), or refused with nothing done under the id.
    spawnActions.set(key, { ctx, state: "armed", next: 0 });
    spawnFailed(key, why, at);
  }

  /** Re-ask mu about a pending subtask spawn: its journal first, then the same id again. */
  async function reconcile(r: { ws: string; id: string; root: string; base: string; at: string }) {
    const key = `${r.ws}/${r.id}`;
    const a = spawnActions.get(key);
    if (a?.state !== "pending") return;
    a.next = now() + holdMs;
    const j = await journal(a.ctx.actionId);
    if (stopped || spawns.has(key)) return;
    if (j.state === "done") {
      a.state = "armed";
      delete spawnErrors[key];
      return;
    }
    if (j.state === "unknown")
      return spawnUnsettled(
        key,
        a.ctx,
        {
          ok: false,
          code: "failed",
          message: "delivery unknown",
          data: { actionReceipt: j.receipt },
        },
        r.at,
      );
    if (j.state === "failed" || j.state === "none") {
      // Rolled back (or never started): re-armed like any spawn error, same id.
      a.state = "armed";
      return spawnFailed(
        key,
        `action ${a.ctx.actionId}: ${j.state === "failed" ? "mu proved the spawn unsent and rolled it back" : "mu holds no receipt (nothing was done)"}; re-run under the same id once the task moves in mu`,
        r.at,
      );
    }
    // pending, or the journal is unreadable: the same id again; mu's lock and journal decide.
    startSpawn(r.ws, r.id, r.root, r.base, r.at, a.ctx);
  }

  async function pumpWaves() {
    const ov = (await o.mu.readOverview()).data;
    if (!ov) return;
    const mine = ov.delegates.filter((r) => r.caller === o.caller);
    // A call running in another process (a previous mural) holds its slot until mu settles it.
    const elsewhere = mine.filter((r) => IN_FLIGHT.has(r.state) && !runs.has(r.callId)).length;
    let free = cap - runs.size - elsewhere;
    for (const r of mine) {
      if (free <= 0 || stopped) break;
      if (r.state !== "queued" || runs.has(r.callId) || r.callId in runErrors) continue;
      if (r.record) goalOf.set(r.callId, `${r.record.workstream}/${r.record.task}`);
      startRun(r.callId);
      free--;
    }
  }

  async function pumpSubtasks() {
    let busy = spawns.size;
    type Ready = { ws: string; id: string; root: string; base: string; goal: string; at: string };
    const ready: Ready[] = [];
    const pending: Ready[] = [];
    for (const [goalKey, setIds] of [...watched]) {
      if (launching.has(goalKey)) continue;
      const [ws = "", id = ""] = goalKey.split("/");
      const [d, g] = await Promise.all([o.mu.readTaskDetail(ws, id), o.mu.readWorkstreamGraph(ws)]);
      if (!d.data || !g.data) continue;
      // A closed Goal gets no new workers (S3): its split is over, whatever is left open.
      if (d.data.status === "CLOSED") {
        watched.delete(goalKey);
        continue;
      }
      const graph = g.data;
      const byKey = new Map(graph.nodes.map((n) => [n.key, n]));
      const sets = subtaskSets(d.data.notes, graph, goalKey).filter((l) => setIds.has(l.set));
      let open = 0;
      let unsettled = 0;
      for (const l of sets) {
        if (l.checkout.kind !== "worktree") continue;
        const { root, base } = l.checkout;
        for (const slot of l.slots) {
          const key = slot.slice("task:".length);
          const n = byKey.get(key);
          if (!n || n.status === "CLOSED") {
            // A settled action (done, or proved unsent) is retired with its task. An unsettled
            // one (`unknown`, `pending`) is kept: a task closing or reopening is no proof the
            // send failed, so a reopen never mints a fresh id for it.
            const act = spawnActions.get(key);
            if (n && act?.state === "armed") spawnActions.delete(key);
            else if (act && act.state !== "armed") unsettled++;
            continue;
          }
          open++;
          if (spawns.has(key)) continue;
          const act = spawnActions.get(key);
          // An unsettled spawn of ours holds its slot whatever the task looks like now (its own
          // provisional claim may own it): reconciled (pending), or frozen (unknown).
          if (act && act.state !== "armed") {
            unsettled++;
            busy++;
            if (act.state === "pending" && now() >= act.next && !pending.some((p) => p.id === n.id))
              pending.push({ ws, id: n.id, root, base, goal: goalKey, at: taskState(n) });
            continue;
          }
          // A spawn error holds until the task moves in mu (any status, substate or owner).
          if (key in spawnErrors && spawnErrorAt.get(key) !== taskState(n)) {
            delete spawnErrors[key];
            spawnErrorAt.delete(key);
          }
          if (n.owner || n.status === "IN_PROGRESS") {
            busy++;
            continue;
          }
          const waiting = graph.edges.some(
            (e) => e.kind === "blocks" && e.to === key && byKey.get(e.from)?.status !== "CLOSED",
          );
          // mu's `ready` view: OPEN/todo (not parked, not triage) with no open blocker. Any
          // other or unknown substate is not dispatched.
          if (n.status !== "OPEN" || n.substate !== "todo" || waiting || key in spawnErrors)
            continue;
          if (!ready.some((r) => `${r.ws}/${r.id}` === key))
            ready.push({ ws, id: n.id, root, base, goal: goalKey, at: taskState(n) });
        }
      }
      if (sets.length > 0 && open === 0 && unsettled === 0) watched.delete(goalKey);
    }
    for (const r of pending) {
      if (stopped) break;
      goalOf.set(`${r.ws}/${r.id}`, r.goal);
      await reconcile(r);
    }
    for (const r of ready) {
      if (busy >= cap || stopped) break;
      const key = `${r.ws}/${r.id}`;
      goalOf.set(key, r.goal);
      // A re-armed spawn re-runs its own action id; a first dispatch mints one.
      const ctx = spawnActions.get(key)?.ctx ?? action(r.goal);
      spawnActions.set(key, { ctx, state: "armed", next: 0 });
      startSpawn(r.ws, r.id, r.root, r.base, r.at, ctx);
      busy++;
    }
  }

  let pumping: Promise<void> | null = null;
  let again = false;
  function pump(): Promise<void> {
    if (stopped || cap <= 0) return Promise.resolve();
    if (pumping) {
      again = true;
      return pumping;
    }
    // `pumping` clears in the same tick the loop decides to end: a pump() asked for after
    // that starts a new pass instead of setting `again` on a pass that is already over.
    pumping = (async () => {
      try {
        do {
          again = false;
          await pumpWaves().catch(() => {});
          await pumpSubtasks().catch(() => {});
        } while (again && !stopped);
      } finally {
        pumping = null;
      }
    })();
    return pumping;
  }

  /** The Goal as mu has it now: open, or why the launch must not write (S3). */
  async function goalOpen(s: SplitLaunchSpec): Promise<ActionResult | TaskDetail> {
    const goal = (await o.mu.readTaskDetail(s.workstream, s.goal)).data;
    if (!goal) return fail("not_found", `cannot read goal ${s.workstream}/${s.goal}`);
    if (goal.status === "CLOSED")
      return fail("refused", `goal ${s.workstream}/${s.goal} is closed: nothing launched on it`);
    return goal;
  }
  const isResult = (x: ActionResult | TaskDetail): x is ActionResult => "ok" in x;

  /**
   * Everything a launch needs, checked before it writes anything (S7): the Goal open, the label
   * unused in the workstream (a LAUNCH note on any task, a wave of that name), the ids it will
   * mint free in mu (closed and hidden tasks, delegate calls), and a LAUNCH note that parses
   * back to itself. Returns the LAUNCH note's text.
   */
  async function preflight(
    s: SplitLaunchSpec,
  ): Promise<{ ok: false; r: ActionResult } | { ok: true; text: string; launch: Launch }> {
    const no = (r: ActionResult) => ({ ok: false as const, r });
    const goal = await goalOpen(s);
    if (isResult(goal)) return no(goal);
    if (hasSet(goal.notes, s.label))
      return no(fail("conflict", `set ${s.label} already has a LAUNCH note on this goal`));
    const [g, ov] = await Promise.all([
      o.mu.readWorkstreamGraph(s.workstream, { closed: true }),
      o.mu.readOverview(),
    ]);
    if (!g.data) return no(fail("substrate", `cannot read workstream ${s.workstream}`));
    if (!ov.data) return no(fail("substrate", "cannot read mu's delegate calls"));
    const graph = g.data;
    if (ov.data.delegates.some((r) => r.workstream === s.workstream && r.wave === s.label))
      return no(fail("conflict", `wave ${s.label} already has calls in ${s.workstream}`));
    for (const n of graph.nodes) {
      if (n.kind !== "task" || n.id === s.goal) continue;
      const d = (await o.mu.readTaskDetail(s.workstream, n.id)).data;
      if (!d) return no(fail("substrate", `cannot read ${n.key}: is label ${s.label} in use?`));
      if (hasSet(d.notes, s.label))
        return no(fail("conflict", `label ${s.label} is already used by a LAUNCH on ${n.key}`));
    }
    const root = await checkoutRoot(git, s.repo);
    if (!root) return no(fail("usage", `${s.repo} is not a git checkout`));
    let launch: Launch;
    if (s.mode === "wave") {
      const ids = s.parts.map((p) => `${s.workstream}-${s.label}-${p.id}`);
      const taken = ids.filter((id) => ov.data?.delegates.some((r) => r.callId === id));
      if (taken.length) return no(fail("conflict", `call ids already in mu: ${taken.join(", ")}`));
      // mural mints every call id before LAUNCH: one exact `delegate:` slot per part (spec §4),
      // so each part is kept, dropped, deferred and relayed on its own.
      launch = {
        set: s.label,
        kind: "wave",
        source: `task:${s.workstream}/${s.goal}`,
        checkout: { kind: "none" },
        slots: ids.map((id) => `delegate:${id}`),
      };
    } else {
      if (!topoOrder(s.parts)) return no(fail("usage", "the parts' after edges form a cycle"));
      const ids = new Set(graph.nodes.map((n) => n.id));
      const taken: string[] = [];
      for (const p of s.parts)
        if (ids.has(p.id) || (await o.mu.readTaskDetail(s.workstream, p.id)).data) taken.push(p.id);
      if (taken.length)
        return no(fail("conflict", `task ids already in ${s.workstream}: ${taken.join(", ")}`));
      const base = await revParse(git, root, s.base ?? "HEAD");
      if (!base) return no(fail("usage", `${s.base ?? "HEAD"} is not a commit in ${root}`));
      launch = {
        set: s.label,
        kind: "subtasks",
        source: `task:${s.workstream}/${s.goal}`,
        checkout: { kind: "worktree", root, base },
        slots: s.parts.map((p) => `task:${s.workstream}/${p.id}`),
      };
    }
    // The checkout root is one \S+ token in LAUNCH [v1]: a path it cannot carry refuses.
    let text: string;
    try {
      text = formatLaunch(launch);
    } catch (e) {
      return no(fail("usage", `cannot write the LAUNCH note: ${(e as Error).message}`));
    }
    if (
      !sameLaunch(
        launch,
        parseLaunch({ author: "mural", text }, () => true),
      )
    )
      return no(
        fail(
          "usage",
          `checkout ${root} cannot be written in a LAUNCH [v1] note (no whitespace in the path)`,
        ),
      );
    return { ok: true, text, launch };
  }

  const noteArgs = (ws: string, id: string) => [
    "task",
    "note",
    id,
    "-w",
    ws,
    "--author",
    "mural",
    "--json",
    "-",
  ];
  const noteLaunch = (s: SplitLaunchSpec, text: string) =>
    tagged(noteArgs(s.workstream, s.goal), text, action(`${s.workstream}/${s.goal}`));

  async function launchWave(
    s: SplitLaunchSpec,
    text: string,
    slots: readonly string[],
  ): Promise<ActionResult> {
    const noted = await noteLaunch(s, text);
    if (!noted.ok)
      return { ...noted, message: `LAUNCH not written: ${noted.message ?? noted.code}` };
    const registered: string[] = [];
    const partial = (r: ActionResult, callId: string) => ({
      ...r,
      message: `registered ${registered.length}/${s.parts.length}; ${callId}: ${r.message ?? r.code}`,
      data: { set: s.label, slots, registered },
    });
    for (const p of s.parts) {
      const callId = `${s.workstream}-${s.label}-${p.id}`;
      const goal = await goalOpen(s);
      if (isResult(goal)) return partial(goal, callId);
      const r = await tagged(
        [
          "delegates",
          "register",
          callId,
          "-w",
          s.workstream,
          "--caller",
          o.caller,
          "--wave",
          s.label,
          "--record",
          `${s.workstream}/${s.goal}`,
          "--cwd",
          s.repo,
          "--label",
          p.id,
          "--text",
          "-",
          "--json",
        ],
        s.brief ? `${s.brief}\n\n${p.text}` : p.text,
        action(`${s.workstream}/${s.goal}`),
      );
      if (!r.ok) return partial(r, callId);
      registered.push(callId);
    }
    void pump();
    return { ok: true, code: "ok", data: { set: s.label, slots, registered, cap } };
  }

  async function launchSubtasks(
    s: SplitLaunchSpec,
    text: string,
    l: Launch,
  ): Promise<ActionResult> {
    const order = topoOrder(s.parts) ?? [];
    const goalKey = `${s.workstream}/${s.goal}`;
    launching.add(goalKey);
    try {
      const noted = await noteLaunch(s, text);
      if (!noted.ok)
        return { ...noted, message: `LAUNCH not written: ${noted.message ?? noted.code}` };
      const added: string[] = [];
      const partial = (r: ActionResult, id: string) => ({
        ...r,
        message: `added ${added.length}/${s.parts.length}; ${id}: ${r.message ?? r.code}`,
        data: { set: s.label, added },
      });
      for (const p of order) {
        const goal = await goalOpen(s);
        if (isResult(goal)) return partial(goal, p.id);
        const title = (p.text.trim().split("\n")[0] ?? p.id).trim();
        const args = [
          "task",
          "add",
          p.id,
          `--title=${title}`,
          "-w",
          s.workstream,
          "--blocks",
          s.goal,
        ];
        // The diamond is wired at add time (atomic with the task; rolls back on a cycle), in
        // dependency order, so a dependent part never exists without its edges.
        if (p.after?.length) args.push("--blocked-by", p.after.join(","));
        args.push("--note", "-", "--note-author", "mural", "--json");
        const r = await write(args, s.brief ? `${p.text.trim()}\n\n${s.brief}` : p.text.trim());
        if (!r.ok) return partial(r, p.id);
        added.push(p.id);
      }
      let setIds = watched.get(goalKey);
      if (!setIds) {
        setIds = new Set();
        watched.set(goalKey, setIds);
      }
      setIds.add(s.label);
      const co = l.checkout.kind === "worktree" ? l.checkout : null;
      return {
        ok: true,
        code: "ok",
        data: { set: s.label, added, root: co?.root, base: co?.base, cap },
      };
    } finally {
      launching.delete(goalKey);
      if (!stopped) void pump();
    }
  }

  const goalOfKey = (k: string) => goalOf.get(k);
  const pick = <T>(rec: Record<string, T>, goal?: string) =>
    goal === undefined
      ? { ...rec }
      : Object.fromEntries(Object.entries(rec).filter(([k]) => goalOfKey(k) === goal));
  const keep = (keys: Iterable<string>, goal?: string) =>
    [...keys].filter((k) => goal === undefined || goalOfKey(k) === goal);

  return {
    launch(body) {
      const p = parseSplitLaunch(body);
      if (!p.ok) return Promise.resolve(fail("usage", p.message));
      const s = p.spec;
      if (stopped) return Promise.resolve(fail("refused", "mural is shutting down"));
      const goalKey = `${s.workstream}/${s.goal}`;
      if (closing.has(goalKey))
        return Promise.resolve(fail("refused", `goal ${goalKey} is being closed`));
      // Marked synchronously: from here a Close of this Goal refuses until the launch settles.
      inFlight.set(goalKey, [...(inFlight.get(goalKey) ?? []), s.label]);
      const run = serial(s.workstream, async () => {
        if (stopped) return fail("refused", "mural is shutting down");
        const pre = await preflight(s);
        if (!pre.ok) return pre.r;
        return s.mode === "wave"
          ? launchWave(s, pre.text, pre.launch.slots)
          : launchSubtasks(s, pre.text, pre.launch);
      }).finally(() => {
        const left = inFlight.get(goalKey) ?? [];
        left.splice(left.indexOf(s.label), 1);
        if (left.length) inFlight.set(goalKey, left);
        else inFlight.delete(goalKey);
      });
      launches.add(run);
      void run.finally(() => launches.delete(run));
      return run;
    },
    pump,
    async start() {
      // No restart replay (slice 4 §5): an earlier process's subtask sets are not rediscovered
      // and re-driven; only sets launched by this process are watched.
      await pump();
      if (o.pollMs !== 0 && !stopped) {
        timer = setInterval(() => void pump(), o.pollMs ?? 5_000);
        timer.unref?.();
      }
    },
    status: (goal) => ({
      cap,
      waves: { running: keep(runs.keys(), goal), errors: pick(runErrors, goal) },
      subtasks: {
        spawning: keep(spawns.keys(), goal),
        errors: pick(spawnErrors, goal),
        watched: [...watched.keys()].filter((g) => goal === undefined || g === goal),
      },
    }),
    inFlight: (goal) => [...(inFlight.get(goal) ?? [])],
    async fenceClose(goal, fn) {
      const labels = inFlight.get(goal);
      if (labels?.length)
        return fail(
          "refused",
          `mural guard: split ${labels.join(", ")} is still launching on ${goal}; close after it settles`,
        );
      if (closing.has(goal)) return fail("refused", `goal ${goal} is already being closed`);
      closing.add(goal);
      try {
        return await fn();
      } finally {
        closing.delete(goal);
      }
    },
    get signal() {
      return writes.signal;
    },
    async fenceLaunch(goal, label, fn) {
      if (stopped) return fail("refused", "mural is shutting down: nothing launched");
      if (closing.has(goal))
        return fail("refused", `goal ${goal} is being closed: nothing launched`);
      inFlight.set(goal, [...(inFlight.get(goal) ?? []), label]);
      const tools: LaunchTools = {
        note: (ws, id, text, ctx) => tagged(noteArgs(ws, id), text, ctx),
        ...(o.mu.readActionReceipt ? { readActionReceipt: o.mu.readActionReceipt } : {}),
      };
      const run = fn(writes.signal, tools);
      launches.add(run);
      try {
        return await run;
      } finally {
        launches.delete(run);
        const left = inFlight.get(goal) ?? [];
        left.splice(left.indexOf(label), 1);
        if (left.length) inFlight.set(goal, left);
        else inFlight.delete(goal);
      }
    },
    async stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      writes.abort();
      for (const ac of [...runs.values(), ...spawns.values()]) ac.abort();
      await Promise.allSettled([...launches]);
      await Promise.allSettled([...children]);
      await pumping?.catch(() => {});
    },
  };
}
