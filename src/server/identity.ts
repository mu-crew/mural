// Mural's own identity: a stable per-installation id, so every mu/murmur call is made
// by mural itself and never as a borrowed pi session (spec §2 item 4).
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ActionContext } from "@mu-crew/mu";

import { MURAL_AUTHOR } from "../shared/conventions.js";

export { MURAL_AUTHOR };

export function installationIdPath(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.HOME || homedir();
  return join(env.XDG_STATE_HOME || join(home, ".local", "state"), "mural", "installation-id");
}

/** Read the persisted id, creating it (0600) on first use. */
export function installationId(env: NodeJS.ProcessEnv = process.env): string {
  const file = installationIdPath(env);
  try {
    const id = readFileSync(file, "utf8").trim();
    if (id) return id;
  } catch {}
  const id = randomUUID();
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(file, `${id}\n`, { mode: 0o600, flag: "wx" });
    return id;
  } catch {
    // Lost a creation race (or unwritable): prefer whatever is on disk.
    try {
      const won = readFileSync(file, "utf8").trim();
      if (won) return won;
    } catch {}
    return id;
  }
}

export function muralCaller(env: NodeJS.ProcessEnv = process.env): string {
  return `mural:${installationId(env)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_RE = /^[a-z0-9_][a-z0-9_-]*$/;
/** An opaque identity id: no whitespace or control bytes, at most 128 bytes. */
const opaque = (v: string) => v.length > 0 && Buffer.byteLength(v) <= 128 && !/[\s\p{Cc}]/u.test(v);

export interface MuralActionOptions {
  env?: NodeJS.ProcessEnv;
  /** Reuse an action id (a retry of the same request); default: a fresh UUID. */
  actionId?: string;
  /** The local operator alias the action is done for (`user:<alias>`): an opaque id, never a
   *  path or an email address. */
  operator?: string | null;
  /** The exact selected turn (a bare session, without `entryId`, is not a turn: null), or the
   *  Goal/task the action came from. */
  origin?:
    | { kind: "thread"; sessionKey: string; entryId: string | null | undefined }
    | { kind: "task"; task: string }
    | null;
}

/**
 * mural's declared action context for a tagged mu write (slice 4 §1): initiator
 * `mural:<installation id>`, optional `onBehalfOf: user:<operator>`, and the exact origin, else
 * null. Declared attribution, not authentication; mural's caller/author labels are unchanged.
 * Throws on an input mu would refuse.
 */
function bad(what: string): never {
  throw new Error(`invalid action context: ${what}`);
}

export function muralActionContext(o: MuralActionOptions = {}): ActionContext {
  const actionId = (o.actionId ?? randomUUID()).toLowerCase();
  if (!UUID_RE.test(actionId)) bad("actionId must be a UUID");
  let onBehalfOf: `user:${string}` | null = null;
  if (o.operator !== undefined && o.operator !== null) {
    if (!opaque(o.operator) || /[@/\\]/.test(o.operator))
      bad("operator must be an opaque alias (no path or email)");
    onBehalfOf = `user:${o.operator}`;
  }
  let origin: ActionContext["origin"] = null;
  const from = o.origin;
  if (from?.kind === "thread") {
    const uuid = /^pi:(.+)$/.exec(from.sessionKey)?.[1] ?? "";
    if (!UUID_RE.test(uuid)) bad("a thread origin is a pi:<uuid> session");
    const entryId = from.entryId;
    if (entryId !== null && entryId !== undefined) {
      if (!opaque(entryId) || entryId.includes("@")) bad("entryId must be an opaque id");
      // Only the session's UUID folds case; the entry id keeps its own.
      origin = { kind: "thread", sessionKey: `pi:${uuid.toLowerCase()}`, entryId };
    }
  } else if (from?.kind === "task") {
    const [ws, id, ...rest] = from.task.split("/");
    if (rest.length > 0 || !NAME_RE.test(ws ?? "") || !NAME_RE.test(id ?? ""))
      bad("a task origin is <workstream>/<id>");
    origin = { kind: "task", task: `${ws}/${id}` };
  }
  return { actionId, initiator: `mural:${installationId(o.env)}`, onBehalfOf, origin };
}
