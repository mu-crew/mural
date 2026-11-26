import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve as pathResolve, sep } from "node:path";
import { DELEGATE_SESSIONS_DEFAULT, findDelegateSessionFile } from "./identity.js";

export interface ResolveInput {
  harness: string;
  /** Exact file (e.g. mu `DashboardAgent.sessionFile`); wins when it exists. */
  sessionFile?: string | null;
  /** OSC 7577 `resume_command` (e.g. `pi --session <path>`); second in precedence. */
  resumeCommand?: string | null;
  /** Harness session id (pi: session uuid); used by by-uuid lookups. */
  sessionId?: string | null;
  /** Pane cwd; enables the newest-`.jsonl` fallback when nothing exact is known. */
  cwd?: string | null;
  /** pi session name (`pi_session`); last-resort title match. */
  piSession?: string | null;
  env?: NodeJS.ProcessEnv;
  /** Delegate sessions dir; a pi `--session` path may live here too. */
  delegateSessionsDir?: string;
}

const HEAD_BYTES = 4096;

/** Reads at most `n` bytes from the start of a file (never the whole transcript). */
function readHead(f: string, n = HEAD_BYTES): string {
  let fd: number | undefined;
  try {
    if (!statSync(f).isFile()) return ""; // never open a FIFO/socket: openSync would block
    fd = openSync(f, "r");
    const buf = Buffer.alloc(n);
    const got = readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, got).toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Recorded cwd from the head of a transcript (pi header, claude entries, codex meta). */
function headCwd(f: string): string | undefined {
  const lines = readHead(f).split("\n");
  lines.pop(); // last line may be truncated by the byte bound
  for (const line of lines) {
    if (!line.includes('"cwd"')) continue;
    try {
      const o = JSON.parse(line) as { payload?: { cwd?: unknown }; cwd?: unknown };
      const c = o.payload?.cwd ?? o.cwd;
      if (typeof c === "string") return c;
    } catch {}
  }
  return undefined;
}

const SAFE_ID = /^[A-Za-z0-9._-]+$/;
/** `rollout-<timestamp>-<id>.jsonl`; the id must match exactly, not as a suffix. */
const CODEX_FILE = /^rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-(.+)\.jsonl$/;

const dirs = (p: string): string[] => {
  try {
    return readdirSync(p);
  } catch {
    return [];
  }
};

const isFile = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

const mtime = (p: string): number => {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
};

const inside = (root: string, f: string): boolean => f === root || f.startsWith(root + sep);

/** `f` if, after symlink resolution, it is a regular `.jsonl` file under `root`. */
function contained(f: string, root: string): string | undefined {
  try {
    const real = realpathSync(f);
    if (!real.endsWith(".jsonl") || !inside(realpathSync(root), real)) return undefined;
    return statSync(real).isFile() ? f : undefined;
  } catch {
    return undefined;
  }
}

function piDirName(cwd: string): string {
  return `--${cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}

/** Last `session_info` name in a pi transcript. */
function piTitle(f: string): string | undefined {
  let found: string | undefined;
  try {
    if (!statSync(f).isFile()) return undefined;
    for (const line of readFileSync(f, "utf8").split("\n")) {
      if (!line.includes('"session_info"')) continue;
      try {
        const o = JSON.parse(line) as { type?: string; name?: string };
        if (o.type === "session_info" && typeof o.name === "string") found = o.name.trim();
      } catch {}
    }
  } catch {}
  return found;
}

function resolvePi(i: ResolveInput, env: NodeJS.ProcessEnv): string | undefined {
  const root = join(
    env.PI_SESSIONS_DIR ??
      join(env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "sessions"),
  );
  const key = (i.sessionId ?? "").trim();
  const preferred = i.cwd ? piDirName(i.cwd) : undefined;
  const subdirs = dirs(root).sort((a, b) => (a === preferred ? -1 : b === preferred ? 1 : 0));
  if (key && SAFE_ID.test(key)) {
    for (const d of subdirs) {
      const f = dirs(join(root, d)).find((x) => x.endsWith(`_${key}.jsonl`));
      const hit = f && contained(join(root, d, f), root);
      if (hit) return hit;
    }
  }
  const name = (i.piSession ?? "").trim();
  if (!name) return undefined;
  // Name only: newest files in the cwd dir (or all dirs) whose last session_info matches.
  const files = subdirs
    .filter((d) => !preferred || d === preferred)
    .flatMap((d) =>
      dirs(join(root, d))
        .filter((f) => f.endsWith(".jsonl"))
        .map((f) => join(root, d, f)),
    )
    .map((f) => ({ f, m: mtime(f) }))
    .sort((a, b) => b.m - a.m)
    .slice(0, 80);
  for (const { f } of files) if (piTitle(f) === name) return f;
  return undefined;
}

function resolveClaude(i: ResolveInput, env: NodeJS.ProcessEnv): string | undefined {
  const id = (i.sessionId ?? "").trim();
  if (!id || !SAFE_ID.test(id)) return undefined;
  const projects = join(env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
  const hits = dirs(projects)
    .map((d) => join(projects, d, `${id}.jsonl`))
    .filter((f) => contained(f, projects));
  return hits.sort((a, b) => mtime(b) - mtime(a))[0];
}

function resolveCodex(i: ResolveInput, env: NodeJS.ProcessEnv): string | undefined {
  const id = (i.sessionId ?? "").trim();
  if (!id || !SAFE_ID.test(id)) return undefined;
  const root = join(env.CODEX_HOME ?? join(homedir(), ".codex"), "sessions");
  const desc = (p: string) => dirs(p).sort().reverse(); // YYYY / MM / DD sort lexically
  for (const y of desc(root)) {
    for (const m of desc(join(root, y))) {
      for (const d of desc(join(root, y, m))) {
        const dir = join(root, y, m, d);
        const f = dirs(dir).find((x) => CODEX_FILE.exec(x)?.[1] === id);
        const hit = f && contained(join(dir, f), root);
        if (hit) return hit;
      }
    }
  }
  return undefined;
}

export interface ParsedResume {
  sessionFile?: string;
  sessionId?: string;
}

/** POSIX word splitting: single/double quotes, backslash escapes, concatenated segments. */
export function shellSplit(cmd: string): string[] | undefined {
  const out: string[] = [];
  let cur = "";
  let has = false;
  for (let k = 0; k < cmd.length; k++) {
    const c = cmd[k] as string;
    if (c === "'") {
      const e = cmd.indexOf("'", k + 1);
      if (e < 0) return undefined;
      cur += cmd.slice(k + 1, e);
      has = true;
      k = e;
    } else if (c === '"') {
      has = true;
      let closed = false;
      for (k++; k < cmd.length; k++) {
        const d = cmd[k] as string;
        if (d === '"') {
          closed = true;
          break;
        }
        if (d === "\\" && k + 1 < cmd.length && '"\\$`\n'.includes(cmd[k + 1] as string)) {
          cur += cmd[++k];
        } else cur += d;
      }
      if (!closed) return undefined;
    } else if (c === "\\") {
      if (k + 1 < cmd.length) {
        cur += cmd[++k];
        has = true;
      }
    } else if (/\s/.test(c)) {
      if (has) out.push(cur);
      cur = "";
      has = false;
    } else {
      cur += c;
      has = true;
    }
  }
  if (has) out.push(cur);
  return out;
}

const EXECUTABLES: Record<string, string[]> = {
  pi: ["pi"],
  claude: ["claude"],
  cursor: ["cursor-agent", "cursor"],
  codex: ["codex"],
};

/**
 * Parses an OSC 7577 resume command: pi `--session <path|uuid>`, claude/cursor
 * `--resume <uuid>`, codex `resume <uuid>`. Also accepts `--flag=value`. Leading
 * `KEY=VALUE` assignments are skipped; flags are only read after the executable.
 */
export function parseResumeCommand(
  harness: string,
  cmd: string | null | undefined,
): ParsedResume | undefined {
  if (!cmd) return undefined;
  const all = shellSplit(cmd.trim());
  if (!all) return undefined;
  let e = 0;
  while (e < all.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(all[e] as string)) e++;
  const exe = all[e];
  if (!exe || !EXECUTABLES[harness]?.includes(basename(exe))) return undefined;
  const t = all.slice(e + 1);
  const flag = (names: string[]): string | undefined => {
    for (let k = 0; k < t.length; k++) {
      const tok = t[k] as string;
      for (const n of names) {
        if (tok === n) return t[k + 1];
        if (tok.startsWith(`${n}=`)) return tok.slice(n.length + 1);
      }
    }
    return undefined;
  };
  let v: string | undefined;
  if (harness === "pi") v = flag(["--session"]);
  else if (harness === "claude" || harness === "cursor") v = flag(["--resume", "-r"]);
  else if (harness === "codex") {
    // `resume` must be the subcommand: the first non-option token after `codex`.
    // Known value-taking options (space form) also consume their value.
    const withValue = new Set([
      "-m",
      "--model",
      "-c",
      "--config",
      "-C",
      "--cd",
      "-p",
      "--profile",
      "-s",
      "--sandbox",
      "-a",
      "--ask-for-approval",
      "-i",
      "--image",
      "--add-dir",
    ]);
    let k = 0;
    while (k < t.length && (t[k] as string).startsWith("-"))
      k += withValue.has(t[k] as string) ? 2 : 1;
    v = t[k] === "resume" ? t[k + 1] : undefined;
  } else return undefined;
  if (!v || v.startsWith("-")) return undefined;
  if (harness === "pi" && (v.includes("/") || v.endsWith(".jsonl"))) return { sessionFile: v };
  return SAFE_ID.test(v) ? { sessionId: v } : undefined;
}

/**
 * Accepts a pi `--session` path only if it is a `.jsonl` file that, after symlink and `..`
 * resolution, lives under the pi sessions root or the delegate sessions dir. Relative paths
 * resolve against the pane cwd, never Mural's own.
 */
function safePiSessionPath(
  raw: string,
  i: ResolveInput,
  env: NodeJS.ProcessEnv,
): string | undefined {
  let abs: string;
  if (isAbsolute(raw)) abs = raw;
  else if (i.cwd && isAbsolute(i.cwd)) abs = pathResolve(i.cwd, raw);
  else return undefined;
  const piRoot =
    env.PI_SESSIONS_DIR ??
    join(env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "sessions");
  try {
    const real = realpathSync(abs);
    for (const r of [piRoot, i.delegateSessionsDir ?? DELEGATE_SESSIONS_DEFAULT()]) {
      let rr: string;
      try {
        rr = realpathSync(r);
      } catch {
        continue;
      }
      if (inside(rr, real) && real.endsWith(".jsonl") && statSync(real).isFile()) return real;
    }
  } catch {}
  return undefined;
}

const byMtime = (dir: string): string[] =>
  dirs(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => join(dir, f))
    .filter((f) => isFile(f))
    .sort((a, b) => mtime(b) - mtime(a));

/**
 * Newest candidate whose recorded cwd matches. Encoded dir names collide (`/x/y` vs `/x-y`),
 * so a recorded mismatch is rejected; files with no recorded cwd are used only if nothing verifies.
 */
function newestForCwd(files: string[], cwd: string, title?: string): ByCwd | undefined {
  let unknown: string | undefined;
  let verified: string | undefined;
  for (const f of files.slice(0, 40)) {
    const c = headCwd(f);
    if (c === cwd) {
      if (!title) return { file: f, verified: true };
      if (piTitle(f) === title) return { file: f, verified: true };
      verified ??= f;
    } else if (c === undefined) unknown ??= f;
  }
  if (verified) return { file: verified, verified: true };
  return unknown ? { file: unknown, verified: false } : undefined;
}

export interface ByCwd {
  file: string;
  /** True when the transcript's recorded cwd equals the requested one. */
  verified: boolean;
}

/** Fallback (c): newest transcript for `cwd` in the harness's own session tree. */
export function resolveByCwdDetailed(
  harness: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
  /** pi session name: among verified-cwd transcripts, prefer the one with this title. */
  title?: string,
): ByCwd | undefined {
  switch (harness) {
    case "pi": {
      const root =
        env.PI_SESSIONS_DIR ??
        join(env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "sessions");
      return newestForCwd(byMtime(join(root, piDirName(cwd))), cwd, title?.trim() || undefined);
    }
    case "claude": {
      const root = join(env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
      return newestForCwd(byMtime(join(root, cwd.replace(/[^A-Za-z0-9]/g, "-"))), cwd);
    }
    case "codex": {
      const root = join(env.CODEX_HOME ?? join(homedir(), ".codex"), "sessions");
      const desc = (p: string) => dirs(p).sort().reverse();
      const files: string[] = [];
      let days = 0;
      outer: for (const y of desc(root))
        for (const m of desc(join(root, y)))
          for (const d of desc(join(root, y, m))) {
            files.push(...byMtime(join(root, y, m, d)));
            if (++days >= 7) break outer;
          }
      // mtime across the recent days, not calendar-dir order.
      files.sort((a, b) => mtime(b) - mtime(a));
      for (const f of files.slice(0, 200))
        if (headCwd(f) === cwd) return { file: f, verified: true };
      return undefined;
    }
    default:
      return undefined;
  }
}

export function resolveByCwd(
  harness: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return resolveByCwdDetailed(harness, cwd, env)?.file;
}

function resolveById(i: ResolveInput, env: NodeJS.ProcessEnv): string | undefined {
  switch (i.harness) {
    case "pi":
      return resolvePi(i, env);
    case "claude":
      return resolveClaude(i, env);
    case "codex":
      return resolveCodex(i, env);
    default:
      return undefined;
  }
}

/** (a) exact file, then (b) OSC 7577 resume_command. */
export function resolveExact(input: ResolveInput): string | undefined {
  if (input.sessionFile && existsSync(input.sessionFile)) return input.sessionFile;
  const r = parseResumeCommand(input.harness, input.resumeCommand);
  if (!r) return undefined;
  const env = input.env ?? process.env;
  if (r.sessionFile) return safePiSessionPath(r.sessionFile, input, env);
  if (r.sessionId) return resolveById({ ...input, sessionId: r.sessionId }, env);
  return undefined;
}

/**
 * Locates the transcript file for a pane's session: (a) exact sessionFile, (b) OSC 7577
 * resume_command, (c) cwd + newest .jsonl. Undefined when unknown or gone.
 */
export function resolveHarnessSessionFile(input: ResolveInput): string | undefined {
  const env = input.env ?? process.env;
  return (
    resolveExact(input) ??
    resolveById(input, env) ??
    (input.cwd ? resolveByCwd(input.harness, input.cwd, env) : undefined)
  );
}

export interface ResolvedByUuid {
  file: string;
  /** `ws/task` when the file is a mu delegate session. */
  delegateTask?: string;
}

/**
 * Locates a closed or delegate session transcript by `<harness>:<uuid>`. Directory
 * listings only; callers cache and call it on demand, never per poll tick.
 */
export function resolveSessionByUuid(
  harness: string,
  uuid: string,
  opts: { env?: NodeJS.ProcessEnv; delegateSessionsDir?: string } = {},
): ResolvedByUuid | undefined {
  const env = opts.env ?? process.env;
  const file = resolveHarnessSessionFile({ harness, sessionId: uuid, env });
  if (file) return { file };
  if (harness !== "pi") return undefined;
  const root = opts.delegateSessionsDir ?? DELEGATE_SESSIONS_DEFAULT();
  const hit = findDelegateSessionFile(root, uuid);
  return hit ? { file: hit.file, delegateTask: `${hit.workstream}/${hit.task}` } : undefined;
}
