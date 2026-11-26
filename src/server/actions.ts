// cli-actions: narrow execFile wrapper for mu/murmur write verbs (Spike 3 matrix).
// Strict argv arrays, no shell, bounded timeouts, structured ActionResult mapping.
import { execFile as nodeExecFile } from "node:child_process";
import { renderFeedback } from "../shared/feedback.js";
import type { ActionCode, ActionResult, ActionTarget, InlineComment } from "../shared/types.js";

export interface ExecOptions {
  timeout: number;
  maxBuffer: number;
  env: NodeJS.ProcessEnv;
  input?: string;
}
export interface ExecOutcome {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Node error code such as ETIMEDOUT / ENOENT when the process could not complete. */
  errorCode?: string;
}
export type Exec = (file: string, args: string[], opts: ExecOptions) => Promise<ExecOutcome>;

export const defaultExec: Exec = (file, args, opts) =>
  new Promise((resolve) => {
    let child: ReturnType<typeof nodeExecFile>;
    try {
      child = nodeExecFile(
        file,
        args,
        { timeout: opts.timeout, maxBuffer: opts.maxBuffer, env: opts.env, encoding: "utf8" },
        (err, stdout, stderr) => {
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
      // e.g. ERR_INVALID_ARG_VALUE for NUL bytes: report, never throw.
      const code = (err as NodeJS.ErrnoException).code;
      return resolve({ code: null, stdout: "", stderr: String(err), errorCode: code ?? "EINVAL" });
    }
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
const SCRUB = /^(MU_AGENT_NAME|MU_WORKSTREAM|MU_CTL_SOCK|MU_MANAGED_AGENT|MU_AGENT_CLI|MU_PI_.*)$/;

export function buildEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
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

/** mu exit-code classes (Spike 3). */
function mapMu(o: ExecOutcome, verb: "send" | "answer" | "abort"): ActionResult {
  const tf = transportFailure(o, "mu");
  if (tf) return tf;
  const json = parseJson(o.stdout);
  if (o.code === 0) {
    const data = (json && "data" in json ? json.data : json) as Record<string, unknown> | null;
    return mapSuccess(verb, data);
  }
  const msg = messageOf(o, json);
  const err = json && typeof json.error === "string" ? json.error : "";
  switch (o.code) {
    case 2:
      return fail(/Unsupported|NeedsCtl|SteerUnsupported/.test(err) ? "unsupported" : "usage", msg);
    case 3:
      return fail("not_found", msg);
    case 4:
      return fail("conflict", msg);
    case 5:
      return fail("substrate", msg);
    default:
      return fail("failed", msg);
  }
}

function mapSuccess(
  verb: "send" | "answer" | "abort",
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
function classifyMurmur(msg: string): ActionCode {
  if (/not a valid jump target/i.test(msg)) return "bad_target";
  if (/no longer here|is gone|no longer exists/i.test(msg)) return "pane_gone";
  if (/not initiali[sz]ed|murmur init/i.test(msg)) return "not_initialised";
  if (/not a terminal|switch-client failed|no current client|no client/i.test(msg))
    return "no_client";
  if (/No peer configured|cannot reach .* over ssh|no tmux server running/i.test(msg))
    return "remote_unsupported_v1";
  return "failed";
}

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
    return { ok: true, code: "ok", ...(client ? { client } : {}), ...(data ? { data } : {}) };
  }
  const msg = messageOf(o, json);
  const code = classifyMurmur(`${o.stderr}\n${msg}`);
  const out = fail(code, msg);
  if (code === "no_client")
    out.hint = "no terminal client attached; run `tmux attach` in a terminal";
  return out;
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
}

export function createCliActions(options: CliActionsOptions = {}): CliActions {
  const exec = options.exec ?? defaultExec;
  const mu = options.muBin ?? "mu";
  const murmur = options.murmurBin ?? "murmur";
  const run = (bin: string, args: string[], timeout: number, input?: string) =>
    exec(bin, args, {
      timeout,
      maxBuffer: MAX_BUFFER,
      env: buildEnv(options.env ?? process.env),
      input,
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

  return {
    send,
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
