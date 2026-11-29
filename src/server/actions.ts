// cli-actions: narrow execFile wrapper for mu/murmur write verbs (Spike 3 matrix).
// Strict argv arrays, no shell, bounded timeouts, structured ActionResult mapping.
import { execFile as nodeExecFile } from "node:child_process";
import { renderFeedback } from "../shared/feedback.js";
import type { ActionCode, ActionResult, ActionTarget, InlineComment } from "../shared/types.js";
import { MURAL_AUTHOR } from "./identity.js";
import { formatLanded, type Landed } from "./landing.js";

export interface ExecOptions {
  timeout: number;
  maxBuffer: number;
  env: NodeJS.ProcessEnv;
  input?: string;
  /** Abort the child (long-running verbs such as `mu delegates run`), with `killSignal`. */
  signal?: AbortSignal;
  killSignal?: NodeJS.Signals;
}
export interface ExecOutcome {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Node error code such as ETIMEDOUT / ENOENT when the process could not complete. */
  errorCode?: string;
}
export type Exec = (file: string, args: string[], opts: ExecOptions) => Promise<ExecOutcome>;

/** Grace period after abort killSignal before escalating to SIGKILL so shutdown never hangs. */
const ABORT_KILL_GRACE_MS = 3_000;

export const defaultExec: Exec = (file, args, opts) =>
  new Promise((resolve) => {
    if (opts.signal?.aborted) {
      resolve({ code: null, stdout: "", stderr: "", errorCode: "ABORT_ERR" });
      return;
    }
    let child: ReturnType<typeof nodeExecFile>;
    let aborted = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      aborted = true;
      try {
        child?.kill(opts.killSignal ?? "SIGTERM");
      } catch {
        // already exited
      }
      killTimer = setTimeout(() => {
        try {
          child?.kill("SIGKILL");
        } catch {
          // already exited
        }
      }, ABORT_KILL_GRACE_MS);
      killTimer.unref?.();
    };
    const cleanup = () => {
      opts.signal?.removeEventListener("abort", onAbort);
      if (killTimer) clearTimeout(killTimer);
    };
    try {
      // Do NOT pass `signal` to nodeExecFile: Node settles its callback with AbortError before
      // the child process actually exits, letting shutdown return while the child is still live.
      child = nodeExecFile(
        file,
        args,
        {
          timeout: opts.timeout,
          maxBuffer: opts.maxBuffer,
          env: opts.env,
          encoding: "utf8",
          ...(opts.killSignal ? { killSignal: opts.killSignal } : {}),
        },
        (err, stdout, stderr) => {
          cleanup();
          if (aborted || opts.signal?.aborted)
            return resolve({ code: null, stdout, stderr, errorCode: "ABORT_ERR" });
          if (!err) return resolve({ code: 0, stdout, stderr });
          const e = err as NodeJS.ErrnoException & { killed?: boolean; code?: string | number };
          if (e.killed || e.code === "ETIMEDOUT")
            return resolve({ code: null, stdout, stderr, errorCode: "ETIMEDOUT" });
          if (typeof e.code === "string")
            return resolve({ code: null, stdout, stderr, errorCode: e.code });
          resolve({ code: typeof e.code === "number" ? e.code : 1, stdout, stderr });
        },
      );
    } catch (err) {
      cleanup();
      // e.g. ERR_INVALID_ARG_VALUE for NUL bytes: report, never throw.
      const code = (err as NodeJS.ErrnoException).code;
      return resolve({ code: null, stdout: "", stderr: String(err), errorCode: code ?? "EINVAL" });
    }
    if (opts.signal) opts.signal.addEventListener("abort", onAbort, { once: true });
    child.stdin?.on("error", () => {});
    child.stdin?.end(opts.input ?? "");
  });

const NAME_RE = /^[a-z0-9_][a-z0-9_-]*$/; // never starts with "-" (would parse as a flag)
const JUMP_RE = /^j1:[A-Za-z0-9_-]+$/;
const CLIENT_RE = /^[A-Za-z0-9_./:@%+=,-]+$/;
const HOOK_HARNESSES = new Set(["claude", "codex", "cursor", "cursor-agent", "muse"]);
const MAX_BUFFER = 1024 * 1024;
const T_SEND = 20_000;
const T_JUMP = 15_000;
const T_FEEDBACK = 10_000;
const ABORT_DEFAULT_S = 30;
// Mural acts as itself: drop every borrowed pi/mu session identity var.
const SCRUB =
  /^(MU_AGENT_NAME|MU_WORKSTREAM|MU_CTL_SOCK|MU_MANAGED_AGENT|MU_AGENT_CLI|MU_PI_.*|MU_ACTOR_.*|PI_SESSION_.*)$/;

/** The one env for every mu/murmur child process mural spawns. */
export function buildEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (!SCRUB.test(k)) env[k] = v;
  env.NO_COLOR = "1";
  return env;
}

const fail = (
  code: ActionCode,
  message: string,
  extra: Partial<ActionResult> = {},
): ActionResult => ({
  ok: false,
  code,
  message,
  ...extra,
});

function parseJson(stdout: string): Record<string, unknown> | null {
  const t = stdout.trim();
  if (!t.startsWith("{")) return null;
  try {
    return JSON.parse(t) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function transportFailure(o: ExecOutcome, bin: string): ActionResult | null {
  if (o.errorCode === "ETIMEDOUT") return fail("timeout", `${bin} timed out`);
  if (o.errorCode === "ENOENT") return fail("binary_missing", `${bin} not found on PATH`);
  if (o.errorCode)
    return fail("failed", `${bin}: ${o.errorCode}`, { data: { stderr: o.stderr.trim() } });
  return null;
}

function messageOf(o: ExecOutcome, json: Record<string, unknown> | null): string {
  if (json && typeof json.message === "string") return json.message;
  return o.stderr.trim() || o.stdout.trim() || `exit ${o.code}`;
}

/**
 * What a failed `mu agent navigate` left behind, when it is not "nothing happened":
 * - `moved`: pi moved the leaf, then its send of the text failed (mu: "moved to entry …, but the
 *   text was not sent");
 * - `unknown`: mu cannot know (its `delivery: "unknown"` / AgentSendIndeterminateError, pi's
 *   "navigate timed out" after which the move and its prompt may still run, a text whose run
 *   did not start in time, or mural's own exec timeout).
 * Undefined: a definite refusal (busy, unknown entry, no ctl): not moved, not sent.
 */
function navigateFailure(o: ExecOutcome, r: ActionResult): "moved" | "unknown" | undefined {
  if (r.code === "timeout") return "unknown";
  const json = parseJson(o.stdout);
  if (json?.delivery === "unknown" || json?.error === "AgentSendIndeterminateError")
    return "unknown";
  const m = r.message ?? "";
  if (/navigate timed out|but the text's run did not start in time/.test(m)) return "unknown";
  if (/moved to entry \S+, (?:but the text was not sent|then:)/.test(m)) return "moved";
  return undefined;
}

/** mu exit-code classes (Spike 3). */
export function mapMu(o: ExecOutcome, verb: "send" | "answer" | "abort" | "write"): ActionResult {
  const tf = transportFailure(o, "mu");
  if (tf) return tf;
  const json = parseJson(o.stdout);
  if (o.code === 0) {
    const data = (json && "data" in json ? json.data : json) as Record<string, unknown> | null;
    return mapSuccess(verb, data);
  }
  const msg = messageOf(o, json);
  const err = json && typeof json.error === "string" ? json.error : "";
  // mu's failure document can carry the evidence the verb produced before it failed (a spawn's
  // agent and pane under a failed --send): kept, so the caller can tell "the pane is up" apart.
  const extra =
    json && typeof json.data === "object" && json.data !== null && !Array.isArray(json.data)
      ? { data: json.data as Record<string, unknown> }
      : {};
  switch (o.code) {
    case 2:
      return fail(
        /Unsupported|NeedsCtl|SteerUnsupported/.test(err) ? "unsupported" : "usage",
        msg,
        extra,
      );
    case 3:
      return fail("not_found", msg, extra);
    case 4:
      return fail("conflict", msg, extra);
    case 5:
      return fail("substrate", msg, extra);
    default:
      return fail("failed", msg, extra);
  }
}

function mapSuccess(
  verb: "send" | "answer" | "abort" | "write",
  data: Record<string, unknown> | null,
): ActionResult {
  if (verb === "send" && data?.delivered === false) {
    const u = data.undelivered as { message?: string } | undefined;
    return fail("undelivered", u?.message ?? "message was not delivered", { data });
  }
  if (verb === "abort" && data?.aborted === false) return { ok: true, code: "already_idle", data };
  if (verb === "answer" && data?.ack !== "confirmed") {
    return { ok: true, code: "unconfirmed", message: "answer sent but not confirmed", data };
  }
  return { ok: true, code: "ok", data };
}

/** murmur exits 1 for everything; classify by message text (Spike 3). */
const REX_APP_RE =
  /Rex\.app.*?(is not connected to this machine's Rex server|does not show that machine's Rex server)/i;

const REX_NO_PEER_RE = /is a Rex pane on .*no peer reaches/i;

function classifyMurmur(text: string): ActionCode {
  if (/not a valid jump target/i.test(text)) return "bad_target";
  if (/no longer here|is gone|no longer exists/i.test(text)) return "pane_gone";
  if (/not initiali[sz]ed|murmur init/i.test(text)) return "not_initialised";
  // A Rex jump focused the block but Rex.app could not show it (session.select exit 3:
  // no app client on this server; exit 1 for a remote pane: the app is not on its host).
  if (REX_APP_RE.test(text)) return "rex_app";
  if (REX_NO_PEER_RE.test(text)) return "rex_no_peer";
  if (/not a terminal|switch-client failed|no current client|no client/i.test(text))
    return "no_client";
  // Remote tmux and Rex panes jump, prompt and stop in murmur 3.x; these are the real
  // remote failures, and murmur's message already says what to do.
  if (/Set its Rex host/i.test(text)) return "rex_host_unset";
  if (/No peer configured|no peer for|cannot reach .* over ssh/i.test(text))
    return "peer_unreachable";
  if (/no tmux server running/i.test(text)) return "no_tmux";
  return "failed";
}

const HINTS: Partial<Record<ActionCode, string>> = {
  no_client: "no terminal client attached; run `tmux attach` in a terminal",
  rex_app:
    "open Rex.app with Remote Control on (set $REX_CLIENT to name it); for a remote pane, connect its host in Rex.app and `murmur peer set <peer> --rex-host <label>`",
  rex_no_peer: "add a peer for that host: `murmur peer add <target>`",
  rex_host_unset: "`murmur peer set <peer> --rex-host <label>`",
};

function mapMurmur(
  o: ExecOutcome,
  verb: "prompt" | "stop" | "jump",
  client?: string,
): ActionResult {
  const tf = transportFailure(o, "murmur");
  if (tf) return tf;
  const json = parseJson(o.stdout);
  if (o.code === 0) {
    const data = (json && "data" in json ? json.data : json) as Record<string, unknown> | null;
    if (verb === "prompt" && data?.delivered === false) {
      return fail("undelivered", messageOf(o, data), { data });
    }
    // murmur >= 61d4824 exits 0 only once it saw the pane leave working (`stopped: true`).
    // An older murmur's exit 0 was a delivered Escape, which pi ignores mid-tool: unconfirmed.
    if (verb === "stop" && data?.stopped !== true)
      return {
        ok: true,
        code: "unconfirmed",
        message: "Escape sent; murmur cannot confirm the agent stopped (check the pane)",
        ...(data ? { data } : {}),
      };
    return { ok: true, code: "ok", ...(client ? { client } : {}), ...(data ? { data } : {}) };
  }
  const msg = messageOf(o, json);
  if (verb === "stop" && json?.reason === "unconfirmed")
    return { ok: true, code: "unconfirmed", message: msg, data: json };
  if (verb === "stop" && json?.reason === "not_stopped") return fail("failed", msg, { data: json });
  const code = classifyMurmur(`${o.stderr}\n${msg}`);
  const out = fail(code, msg);
  const hint = HINTS[code];
  if (hint) out.hint = hint;
  return out;
}

export const EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._/@+-]*$/;
const HOST_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const T_WRITE = 30_000;
const T_SPAWN = 120_000;
/** mu waits up to 30 s for the sent prompt's run to start. */
const T_NAVIGATE = 60_000;
/** A transcript entry id; never starts with "-" (would parse as a flag). */
const ENTRY_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

export interface PromoteSpec {
  workstream: string;
  /** Pinned goal task; the new task blocks it. */
  goal: string;
  id: string;
  title: string;
  note?: string;
  spawn?: {
    agent: string;
    /** 3-axis placement: here, a mule worktree, or a host profile. */
    placement: { kind: "local" } | { kind: "mule" | "host"; host: string };
    model?: string;
    effort?: string;
  };
}
export interface SplitSpec {
  workstream: string;
  /** Umbrella task the new parallel tasks block. */
  parent: string;
  tasks: { id: string; title: string }[];
  /** One shared brief note for every new task (mu applies --note to all). */
  note?: string;
}
export interface AcceptSpec {
  workstream: string;
  goal: string;
  /** What is accepted: a task key, session key or branch name. */
  source: string;
  decision: string;
}

export interface CloseSpec {
  workstream: string;
  task: string;
  /** Closing substate; default done (needs `evidence`), every other needs `why`. */
  as?: string;
  evidence?: string;
  why?: string;
}

export interface CliActionsOptions {
  exec?: Exec;
  env?: NodeJS.ProcessEnv;
  muBin?: string;
  murmurBin?: string;
}

export interface CliActions {
  send(target: ActionTarget, text: string, opts?: { timeoutMs?: number }): Promise<ActionResult>;
  answer(target: ActionTarget, keys: string[]): Promise<ActionResult>;
  abort(target: ActionTarget, opts?: { timeoutS?: number }): Promise<ActionResult>;
  jump(jumpTarget: string, opts?: { client?: string }): Promise<ActionResult>;
  feedback(
    target: ActionTarget,
    comments: InlineComment[],
    opts?: { note?: string; taskKey?: string; turnOrder?: string[] },
  ): Promise<ActionResult>;
  taskNote(
    workstream: string,
    task: string,
    text: string,
    opts?: { review?: boolean },
  ): Promise<ActionResult>;
  /** `mu task close --if-ready`, the evidence / reason on stdin (`--evidence -` / `--why -`).
   *  mu refuses a rejected work blocker (exit 4); open blockers are a no-op, mapped to
   *  `refused` (upstream #10). */
  close(spec: CloseSpec): Promise<ActionResult>;
  /** Write a LANDED [v1] note (spec §4) as mural. */
  landed(workstream: string, task: string, landed: Landed): Promise<ActionResult>;
  /** Switch a running mu pi agent's model (and thinking effort): `mu agent model` over ctl. */
  model(target: ActionTarget, model: string, effort?: string): Promise<ActionResult>;
  /**
   * Move a running mu pi agent's session leaf to `entryId` (pi's /tree, no summary, same file;
   * a user entry lands before that prompt), then send `text` there (stdin, `--send -`):
   * `mu agent navigate <agent> -w <ws> --entry <id> [--send -] --json`. mu refuses while the
   * agent is busy, for an unknown entry, and off the ctl channel. `signal`: mural's shutdown.
   */
  navigate(
    target: ActionTarget,
    entryId: string,
    text?: string,
    opts?: { signal?: AbortSignal },
  ): Promise<ActionResult>;
  promote(spec: PromoteSpec): Promise<ActionResult>;
  split(spec: SplitSpec): Promise<ActionResult>;
  accept(spec: AcceptSpec): Promise<ActionResult>;
}

export function createCliActions(options: CliActionsOptions = {}): CliActions {
  const exec = options.exec ?? defaultExec;
  const mu = options.muBin ?? "mu";
  const murmur = options.murmurBin ?? "murmur";
  const run = (
    bin: string,
    args: string[],
    timeout: number,
    input?: string,
    signal?: AbortSignal,
  ) =>
    exec(bin, args, {
      timeout,
      maxBuffer: MAX_BUFFER,
      env: buildEnv(options.env ?? process.env),
      input,
      ...(signal ? { signal, killSignal: "SIGINT" as const } : {}),
    });

  const badMu = (t: Extract<ActionTarget, { kind: "mu" }>): ActionResult | null =>
    !NAME_RE.test(t.workstream) || !NAME_RE.test(t.agent)
      ? fail("bad_target", "workstream and agent must match ^[a-z0-9_-]+$")
      : null;
  const badJump = (t: string): ActionResult | null =>
    JUMP_RE.test(t) ? null : fail("bad_target", "not a valid jump target.");

  async function send(
    target: ActionTarget,
    text: string,
    o: { timeoutMs?: number } = {},
  ): Promise<ActionResult> {
    if (text.trim() === "") return fail("usage", "text must not be empty");
    const timeout = o.timeoutMs ?? T_SEND;
    if (target.kind === "mu") {
      const bad = badMu(target);
      if (bad) return bad;
      const args = ["agent", "send", "--json", "-w", target.workstream, target.agent, "-"];
      return mapMu(await run(mu, args, timeout, text), "send");
    }
    const bad = badJump(target.jumpTarget);
    if (bad) return bad;
    return mapMurmur(
      await run(murmur, ["prompt", target.jumpTarget, "-", "--json"], timeout, text),
      "prompt",
    );
  }

  const badName = (what: string, v: string): ActionResult | null =>
    NAME_RE.test(v) ? null : fail("bad_target", `${what} must match ^[a-z0-9_-]+$`);
  const blank = (v: string | undefined) => v === undefined || v.trim() === "";

  async function taskNote(
    workstream: string,
    task: string,
    text: string,
    o: { review?: boolean } = {},
  ): Promise<ActionResult> {
    const bad = badName("workstream", workstream) ?? badName("task", task);
    if (bad) return bad;
    if (text.trim() === "") return fail("usage", "text must not be empty");
    const args = ["task", "note", task, "-w", workstream, "--author", MURAL_AUTHOR, "--json"];
    if (o.review) args.push("--review");
    args.push("-");
    return mapMu(await run(mu, args, T_WRITE, text), "write");
  }

  const modelSpec = (model: string, effort?: string): ActionResult | string => {
    if (!MODEL_RE.test(model)) return fail("usage", "invalid model id");
    if (effort === undefined) return model;
    if (!(EFFORTS as readonly string[]).includes(effort))
      return fail("usage", `effort must be one of ${EFFORTS.join(", ")}`);
    return `${model}:${effort}`;
  };

  return {
    send,
    taskNote,
    async close(p) {
      const bad = badName("workstream", p.workstream) ?? badName("task", p.task);
      if (bad) return bad;
      const as = p.as ?? "done";
      if (!/^[a-z]+$/.test(as)) return fail("usage", "invalid closing substate");
      const args = ["task", "close", p.task, "-w", p.workstream, "--if-ready"];
      const prose = as === "done" ? p.evidence : p.why;
      if (blank(prose))
        return fail(
          "usage",
          as === "done" ? "closing as done needs evidence" : `closing as ${as} needs a reason`,
        );
      if (as === "done") args.push("--evidence", "-");
      else args.push("--as", as, "--why", "-");
      args.push("--json");
      const r = mapMu(await run(mu, args, T_WRITE, (prose as string).trim()), "write");
      const d = r.ok ? (r.data as Record<string, unknown> | undefined) : null;
      if (d?.skipped === "not_ready") {
        const list = (k: string) => (Array.isArray(d[k]) ? (d[k] as unknown[]) : []);
        const waits = [
          ...list("blockingIds").map((b) => `blocker ${String(b)}`),
          ...list("pendingChecks").map((c) => {
            const x = c as { task?: unknown; check?: unknown };
            return `check ${String(x.check)} on ${String(x.task)}`;
          }),
        ];
        return fail(
          "refused",
          `mu: ${p.workstream}/${p.task} is not ready; waiting on ${waits.join(", ") || "blockers"}`,
          { data: d },
        );
      }
      return r;
    },
    landed: (ws, task, l) => taskNote(ws, task, formatLanded(l)),
    async model(target, model, effort) {
      if (target.kind !== "mu") return fail("unsupported", "model switch needs a mu agent");
      const bad = badMu(target);
      if (bad) return bad;
      const spec = modelSpec(model, effort);
      if (typeof spec !== "string") return spec;
      const args = ["agent", "model", "--json", "-w", target.workstream, target.agent, model];
      if (effort !== undefined) args.push("--effort", effort);
      return mapMu(await run(mu, args, T_WRITE), "write");
    },
    async navigate(target, entryId, text, o = {}) {
      if (target.kind !== "mu" || target.harness !== "pi")
        return fail("unsupported", "navigate needs a mu pi agent (pi's /tree over its ctl socket)");
      const bad = badMu(target);
      if (bad) return bad;
      if (!ENTRY_RE.test(entryId)) return fail("usage", "entryId must be a transcript entry id");
      if (text !== undefined && text.trim() === "") return fail("usage", "text must not be empty");
      const args = ["agent", "navigate", target.agent, "-w", target.workstream, "--entry", entryId];
      if (text !== undefined) args.push("--send", "-");
      args.push("--json");
      const out = await run(mu, args, T_NAVIGATE, text, o.signal);
      // SIGINTed mid-call: mu may already have written the op to the agent's ctl socket.
      if (out.errorCode === "ABORT_ERR")
        return fail(
          "refused",
          "mural is shutting down: the pending navigate was aborted (it may still have landed)",
          { data: { navigate: "unknown" } },
        );
      const r = mapMu(out, "write");
      const after = r.ok ? undefined : navigateFailure(out, r);
      return after ? { ...r, data: { ...(r.data ?? {}), navigate: after } } : r;
    },
    async promote(p) {
      const bad =
        badName("workstream", p.workstream) ?? badName("goal", p.goal) ?? badName("id", p.id);
      if (bad) return bad;
      if (blank(p.title) || /[\r\n]/.test(p.title)) return fail("usage", "title must be one line");
      let spawnArgs: string[] | null = null;
      if (p.spawn) {
        const s = p.spawn;
        const sbad = badName("agent", s.agent);
        if (sbad) return sbad;
        if (s.placement.kind !== "local" && !HOST_RE.test(s.placement.host))
          return fail("bad_target", "invalid host");
        const m = s.model === undefined ? undefined : modelSpec(s.model, s.effort);
        if (m !== undefined && typeof m !== "string") return m;
        if (m === undefined && s.effort !== undefined) return fail("usage", "effort needs a model");
        spawnArgs = ["agent", "spawn", s.agent, "-w", p.workstream, "--task", p.id, "--json"];
        if (s.placement.kind === "mule") spawnArgs.push("--mule", s.placement.host);
        else if (s.placement.kind === "host") spawnArgs.push("--host", s.placement.host);
        if (m) spawnArgs.push("--model", m);
      }
      const add = [
        "task",
        "add",
        p.id,
        `--title=${p.title}`,
        "-w",
        p.workstream,
        "--blocks",
        p.goal,
      ];
      if (!blank(p.note)) add.push("--note", "-", "--note-author", "mural");
      add.push("--json");
      const added = mapMu(await run(mu, add, T_WRITE, p.note), "write");
      if (!added.ok || !spawnArgs) return added;
      const spawned = mapMu(await run(mu, spawnArgs, T_SPAWN), "write");
      const taskKey = `${p.workstream}/${p.id}`;
      return spawned.ok
        ? { ...spawned, data: { taskKey, spawn: spawned.data } }
        : { ...spawned, data: { taskKey, taskCreated: true, spawn: spawned.data } };
    },
    async split(p) {
      const bad = badName("workstream", p.workstream) ?? badName("parent", p.parent);
      if (bad) return bad;
      if (p.tasks.length < 2) return fail("usage", "split needs at least two tasks");
      for (const t of p.tasks) {
        const b = badName("id", t.id);
        if (b) return b;
        if (blank(t.title) || /[\r\n]/.test(t.title))
          return fail("usage", "titles must be one line");
      }
      if (new Set(p.tasks.map((t) => t.id)).size !== p.tasks.length)
        return fail("usage", "duplicate task ids");
      const args = ["task", "add", ...p.tasks.map((t) => t.id)];
      for (const t of p.tasks) args.push(`--title=${t.title}`);
      args.push("-w", p.workstream, "--blocks", p.parent);
      if (!blank(p.note)) args.push("--note", "-", "--note-author", "mural");
      args.push("--json");
      return mapMu(await run(mu, args, T_WRITE, p.note), "write");
    },
    async accept(p) {
      if (blank(p.source) || /[\r\n]/.test(p.source))
        return fail("usage", "source must be one line");
      if (blank(p.decision)) return fail("usage", "decision must not be empty");
      return taskNote(p.workstream, p.goal, `ACCEPT: ${p.source.trim()} — ${p.decision.trim()}`);
    },
    async answer(target, keys) {
      if (target.kind !== "mu")
        return fail("unsupported", "answer is only available for mu agents");
      const bad = badMu(target);
      if (bad) return bad;
      if (!HOOK_HARNESSES.has(target.harness)) {
        return fail(
          "unsupported",
          `${target.harness} agents cannot be answered; use send or answer in the pane`,
        );
      }
      if (keys.length === 0 || keys.some((k) => k === "" || /[\r\n\0]/.test(k))) {
        return fail("usage", "give one or more non-empty single-line keys");
      }
      const args = [
        "agent",
        "answer",
        "--json",
        "-w",
        target.workstream,
        target.agent,
        "--",
        ...keys,
      ];
      return mapMu(await run(mu, args, T_SEND), "answer");
    },
    async abort(target, o = {}) {
      if (target.kind === "mu") {
        const bad = badMu(target);
        if (bad) return bad;
        const args = ["agent", "abort", "--json", "-w", target.workstream, target.agent];
        if (o.timeoutS !== undefined) {
          if (!Number.isFinite(o.timeoutS) || o.timeoutS <= 0)
            return fail("usage", "timeout must be a positive number");
          args.push("--timeout", String(o.timeoutS));
        }
        const timeout = (o.timeoutS ?? ABORT_DEFAULT_S) * 1000 + 10_000;
        return mapMu(await run(mu, args, timeout), "abort");
      }
      const bad = badJump(target.jumpTarget);
      if (bad) return bad;
      return mapMurmur(await run(murmur, ["stop", target.jumpTarget, "--json"], T_SEND), "stop");
    },
    async jump(jumpTarget, o = {}) {
      const bad = badJump(jumpTarget);
      if (bad) return bad;
      const args = ["jump", jumpTarget];
      if (o.client !== undefined) {
        if (!CLIENT_RE.test(o.client) || o.client.startsWith("-"))
          return fail("usage", "invalid client name");
        args.push("--client", o.client);
      }
      args.push("--json");
      return mapMurmur(await run(murmur, args, T_JUMP), "jump", o.client);
    },
    async feedback(target, comments, o = {}) {
      const md = renderFeedback(comments, {
        note: o.note,
        taskKey: o.taskKey,
        turnOrder: o.turnOrder,
      });
      if (md === "") return fail("usage", "no comments to send");
      return send(target, md, { timeoutMs: T_FEEDBACK });
    },
  };
}
