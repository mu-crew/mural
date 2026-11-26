import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DELEGATE_SESSIONS_DEFAULT, findDelegateSessionFile } from "./identity.js";

export interface ResolveInput {
  harness: string;
  /** Exact file (e.g. mu `DashboardAgent.sessionFile`); wins when it exists. */
  sessionFile?: string | null;
  /** Harness session id (murmur `HarnessState.session_id`; pi: session uuid). */
  sessionId?: string | null;
  cwd?: string | null;
  /** pi session name (murmur `pi_session`); last-resort title match. */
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

/** Locates the transcript file for a pane's session; undefined when unknown or gone. */
export function resolveHarnessSessionFile(input: ResolveInput): string | undefined {
  if (input.sessionFile && existsSync(input.sessionFile)) return input.sessionFile;
  const env = input.env ?? process.env;
  switch (input.harness) {
    case "pi":
      return resolvePi(input, env);
    case "claude":
      return resolveClaude(input, env);
    case "codex":
      return resolveCodex(input, env);
    default:
      return undefined;
  }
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
