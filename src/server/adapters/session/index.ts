import { existsSync } from "node:fs";
import type { ConversationTree, SessionBinding } from "../../../shared/types.js";
import { GlanceFallbackReader } from "./glance.js";
import { PiJsonlReader } from "./pi-jsonl.js";

export { GlanceFallbackReader, stripAnsi } from "./glance.js";
export { PiJsonlReader } from "./pi-jsonl.js";

/** Binding plus the facts the projector resolved for it. */
export type SessionSource = SessionBinding & { sessionFile?: string; glance?: string };

export interface SessionTreeReader {
  readSession(source: SessionSource): ConversationTree;
}

export function createSessionAdapter(): SessionTreeReader {
  const pi = new PiJsonlReader();
  const glance = new GlanceFallbackReader();
  return {
    readSession(source) {
      if (source.harness === "pi" && source.resolution !== "remote" && source.sessionFile) {
        if (!existsSync(source.sessionFile)) {
          return glance.read(source, source.glance, ["session_file_missing"]);
        }
        try {
          return pi.read(source, source.sessionFile);
        } catch (err) {
          return glance.read(source, source.glance, [`read_failed: ${(err as Error).message}`]);
        }
      }
      return glance.read(source, source.glance);
    },
  };
}
