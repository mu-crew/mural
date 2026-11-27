// Session identity. A local session with a known UUID is keyed `<harness>:<uuid>`: renames,
// `--fresh` sends and pane close never change or invalidate it. `pane:<host>:<server>:<pane>`
// is reserved for pane_only / remote / unresolved-UUID panes. The pre-0.3 base64url key is
// still decoded so existing links keep working.

import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";

/** Harnesses whose transcripts are read from disk by UUID. */
export const UUID_HARNESSES = ["pi", "claude", "codex"] as const;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const UUID_END = new RegExp(`(${UUID_RE.source})$`, "i");
const UUID_FULL = new RegExp(`^${UUID_RE.source}$`, "i");

export const isUuid = (s: string | null | undefined): s is string => !!s && UUID_FULL.test(s);

export const uuidSessionKey = (harness: string, uuid: string): string =>
  `${harness}:${uuid.toLowerCase()}`;

export const paneSessionKey = (hostId: string, server: string, paneId: string): string =>
  `pane:${hostId}:${server}:${paneId}`;

/** The pre-0.3 pane+title key, kept only to resolve existing links. */
export const legacySessionKey = (parts: [string, string, string, string]): string =>
  Buffer.from(JSON.stringify(parts), "utf8").toString("base64url");

export type ParsedSessionKey =
  | { kind: "uuid"; harness: string; id: string }
  | { kind: "pane"; hostId: string; server: string; paneId: string }
  | { kind: "legacy"; parts: [string, string, string, string] }
  | { kind: "unknown" };

export function parseSessionKey(key: string): ParsedSessionKey {
  const m = /^(pi|claude|codex):(.+)$/.exec(key);
  if (m && isUuid(m[2]))
    return { kind: "uuid", harness: m[1] as string, id: (m[2] as string).toLowerCase() };
  if (key.startsWith("pane:")) {
    const rest = key.slice(5);
    const first = rest.indexOf(":");
    // A Rex pane id has a colon of its own (`block:<uuid>`), but its server is always the
    // bare `rex`; any other server (`default`, `label:x`, `path:/p`) precedes a tmux `%N`.
    const rex = first > 0 && rest.startsWith("rex:", first + 1);
    const last = rex ? first + 4 : rest.lastIndexOf(":");
    if (first > 0 && last > first)
      return {
        kind: "pane",
        hostId: rest.slice(0, first),
        server: rest.slice(first + 1, last),
        paneId: rest.slice(last + 1),
      };
    return { kind: "unknown" };
  }
  try {
    const v = JSON.parse(Buffer.from(key, "base64url").toString("utf8")) as unknown;
    if (Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === "string"))
      return { kind: "legacy", parts: v as [string, string, string, string] };
  } catch {
    // not a legacy key
  }
  return { kind: "unknown" };
}

/** The session UUID a transcript file name carries (`<ts>_<uuid>.jsonl`, `<uuid>.jsonl`, `rollout-<ts>-<uuid>.jsonl`). */
export function uuidFromSessionFile(file: string | null | undefined): string | undefined {
  if (!file) return undefined;
  const name = basename(file).replace(/\.jsonl$/, "");
  return UUID_END.exec(name)?.[1]?.toLowerCase();
}

export const DELEGATE_SESSIONS_DEFAULT = (): string =>
  join(homedir(), ".local", "state", "mu5", "delegate-sessions");

const ls = (p: string): string[] => {
  try {
    return readdirSync(p);
  } catch {
    return [];
  }
};

/**
 * Finds `<root>/<ws>/<task>/*<uuid>.jsonl`. Reads directory listings only (never file
 * contents); called on demand per UUID, never from the poll tick.
 */
export function findDelegateSessionFile(
  root: string,
  uuid: string,
): { file: string; workstream: string; task: string } | undefined {
  const id = uuid.toLowerCase();
  for (const ws of ls(root)) {
    for (const task of ls(join(root, ws))) {
      const dir = join(root, ws, task);
      const f = ls(dir).find(
        (x) => x.endsWith(".jsonl") && x.toLowerCase().endsWith(`${id}.jsonl`),
      );
      if (f) return { file: join(dir, f), workstream: ws, task };
    }
  }
  return undefined;
}

/** `<root>/<ws>/<task>/<file>` -> `ws/task`, when `file` lives under `root`. */
export function delegateTaskOfFile(root: string, file: string): string | undefined {
  const prefix = root.endsWith(sep) ? root : root + sep;
  if (!file.startsWith(prefix)) return undefined;
  const [ws, task] = file.slice(prefix.length).split(sep);
  return ws && task && existsSync(join(root, ws)) ? `${ws}/${task}` : undefined;
}
