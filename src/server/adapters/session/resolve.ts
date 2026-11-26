import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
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
}

const SAFE_ID = /^[A-Za-z0-9._-]+$/;

const dirs = (p: string): string[] => {
  try {
    return readdirSync(p);
  } catch {
    return [];
  }
};

const mtime = (p: string): number => {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
};

function piDirName(cwd: string): string {
  return `--${cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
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
      if (f) return join(root, d, f);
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
  for (const { f } of files) {
    let found: string | undefined;
    try {
      for (const line of readFileSync(f, "utf8").split("\n")) {
        if (!line.includes('"session_info"')) continue;
        try {
          const o = JSON.parse(line) as { type?: string; name?: string };
          if (o.type === "session_info" && typeof o.name === "string") found = o.name.trim();
        } catch {}
      }
    } catch {}
    if (found === name) return f;
  }
  return undefined;
}

function resolveClaude(i: ResolveInput, env: NodeJS.ProcessEnv): string | undefined {
  const id = (i.sessionId ?? "").trim();
  if (!id || !SAFE_ID.test(id)) return undefined;
  const projects = join(env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
  const hits = dirs(projects)
    .map((d) => join(projects, d, `${id}.jsonl`))
    .filter((f) => existsSync(f));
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
        const f = dirs(dir).find((x) => x.startsWith("rollout-") && x.endsWith(`-${id}.jsonl`));
        if (f) return join(dir, f);
      }
    }
  }
  return undefined;
}

export interface ParsedResume {
  sessionFile?: string;
  sessionId?: string;
}

const tokens = (cmd: string): string[] =>
  (cmd.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((t) => t.replace(/^(["'])(.*)\1$/, "$2"));

/**
 * Parses an OSC 7577 resume command: pi `--session <path|uuid>`, claude/cursor
 * `--resume <uuid>`, codex `resume <uuid>`. Also accepts `--flag=value`.
 */
export function parseResumeCommand(
  harness: string,
  cmd: string | null | undefined,
): ParsedResume | undefined {
  if (!cmd) return undefined;
  const t = tokens(cmd.trim());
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
    const k = t.indexOf("resume");
    v = k >= 0 ? t[k + 1] : undefined;
  } else return undefined;
  if (!v || v.startsWith("-")) return undefined;
  if (harness === "pi" && (v.includes("/") || v.endsWith(".jsonl"))) return { sessionFile: v };
  return SAFE_ID.test(v) ? { sessionId: v } : undefined;
}

const newestJsonl = (dir: string): string | undefined =>
  dirs(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => join(dir, f))
    .sort((a, b) => mtime(b) - mtime(a))[0];

function codexFileCwd(f: string): string | undefined {
  try {
    const first = readFileSync(f, "utf8").split("\n", 1)[0] ?? "";
    const o = JSON.parse(first) as { payload?: { cwd?: string }; cwd?: string };
    return o.payload?.cwd ?? o.cwd;
  } catch {
    return undefined;
  }
}

/** Fallback (c): newest transcript for `cwd` in the harness's own session tree. */
export function resolveByCwd(
  harness: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  switch (harness) {
    case "pi": {
      const root =
        env.PI_SESSIONS_DIR ??
        join(env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "sessions");
      return newestJsonl(join(root, piDirName(cwd)));
    }
    case "claude": {
      const root = join(env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
      return newestJsonl(join(root, cwd.replace(/[^A-Za-z0-9]/g, "-")));
    }
    case "codex": {
      const root = join(env.CODEX_HOME ?? join(homedir(), ".codex"), "sessions");
      const desc = (p: string) => dirs(p).sort().reverse();
      let scanned = 0;
      for (const y of desc(root))
        for (const m of desc(join(root, y)))
          for (const d of desc(join(root, y, m))) {
            const dir = join(root, y, m, d);
            const files = dirs(dir)
              .filter((f) => f.endsWith(".jsonl"))
              .map((f) => join(dir, f))
              .sort((a, b) => mtime(b) - mtime(a));
            for (const f of files) if (codexFileCwd(f) === cwd) return f;
            if (++scanned >= 7) return undefined;
          }
      return undefined;
    }
    default:
      return undefined;
  }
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
  if (r.sessionFile && existsSync(r.sessionFile)) return r.sessionFile;
  if (r.sessionId)
    return resolveById({ ...input, sessionId: r.sessionId }, input.env ?? process.env);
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
