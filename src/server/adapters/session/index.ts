import { existsSync } from "node:fs";
import type { ConversationTree, SessionBinding } from "../../../shared/types.js";
import { ClaudeJsonlReader } from "./claude-jsonl.js";
import { CodexJsonlReader } from "./codex-jsonl.js";
import { GlanceFallbackReader } from "./glance.js";
import { PiJsonlReader, type SessionLinks } from "./pi-jsonl.js";

export { ClaudeJsonlReader } from "./claude-jsonl.js";
export { CodexJsonlReader } from "./codex-jsonl.js";
export { GlanceFallbackReader, stripAnsi } from "./glance.js";
export {
  type CallLink,
  extractCallLinks,
  forkOriginEntryId,
  PiJsonlReader,
  type SessionLinks,
} from "./pi-jsonl.js";
export { resolveHarnessSessionFile } from "./resolve.js";

/** Binding plus the facts the projector resolved for it. */
export type SessionSource = SessionBinding & { sessionFile?: string; glance?: string };

export interface SessionTreeReader {
  readSession(source: SessionSource): ConversationTree;
  /** `mu_delegate` call links from the transcript (pi only); undefined when unreadable. */
  readLinks?(source: SessionSource): SessionLinks | undefined;
}

export function createSessionAdapter(): SessionTreeReader {
  const readers: Record<string, { read(b: SessionBinding, file: string): ConversationTree }> = {
    pi: new PiJsonlReader(),
    claude: new ClaudeJsonlReader(),
    codex: new CodexJsonlReader(),
  };
  const glance = new GlanceFallbackReader();
  const pi = readers.pi as PiJsonlReader;
  return {
    readLinks(source) {
      if (source.harness !== "pi" || !source.sessionFile || !existsSync(source.sessionFile))
        return undefined;
      try {
        return pi.links(source, source.sessionFile);
      } catch {
        return undefined;
      }
    },
    readSession(source) {
      const reader = readers[source.harness];
      if (reader && source.resolution !== "remote" && source.sessionFile) {
        if (!existsSync(source.sessionFile)) {
          return glance.read(source, source.glance, ["session_file_missing"]);
        }
        try {
          return reader.read(source, source.sessionFile);
        } catch (err) {
          return glance.read(source, source.glance, [`read_failed: ${(err as Error).message}`]);
        }
      }
      return glance.read(source, source.glance);
    },
  };
}
