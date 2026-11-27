// Mural's own identity: a stable per-installation id, so every mu/murmur call is made
// by mural itself and never as a borrowed pi session (spec §2 item 4).
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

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
