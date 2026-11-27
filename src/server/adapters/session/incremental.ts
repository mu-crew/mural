import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import type { ConversationTree, SessionBinding } from "../../../shared/types.js";
import { type ReaderState, TOOL_OUTPUT_MAX_BYTES } from "./pi-jsonl.js";

// biome-ignore lint/suspicious/noExplicitAny: vendor JSONL is untyped
export type Json = any;

export function cap(s: string): { text: string; truncated: boolean } {
  if (Buffer.byteLength(s) <= TOOL_OUTPUT_MAX_BYTES) return { text: s, truncated: false };
  return {
    text: Buffer.from(s).subarray(0, TOOL_OUTPUT_MAX_BYTES).toString("utf8"),
    truncated: true,
  };
}

export function langOf(path: string): string | undefined {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext && ext !== path.toLowerCase() ? ext : undefined;
}

/** One hunk of unified diff for a whole-text replacement (line numbers unknown). */
export function replacementHunk(oldText: string, newText: string): string {
  const o = oldText === "" ? [] : oldText.split("\n");
  const n = newText === "" ? [] : newText.split("\n");
  return `@@ -${o.length ? 1 : 0},${o.length} +${n.length ? 1 : 0},${n.length} @@\n${[
    ...o.map((l) => `-${l}`),
    ...n.map((l) => `+${l}`),
  ].join("\n")}\n`;
}

export function headingsOf(text: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("```")) fence = !fence;
    else if (!fence) {
      const m = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
      if (m?.[1]) out.push(m[1]);
    }
  }
  return out;
}

export function base64Bytes(data: string): number {
  const pad = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - pad;
}

interface Cache {
  state: ReaderState;
  entries: Json[];
  malformed: number;
  tree?: ConversationTree;
  ino: number;
}

/**
 * mtime + byte-offset incremental JSONL reader. Re-parses from 0 when the file
 * shrinks (Claude may rewrite); never consumes an unterminated trailing line.
 */
export abstract class IncrementalJsonlReader {
  private cache = new Map<string, Cache>();

  protected abstract build(
    binding: SessionBinding,
    entries: Json[],
    sourceFile: string,
    degraded: string[],
  ): ConversationTree;

  read(binding: SessionBinding, sourceFile: string): ConversationTree {
    const st = statSync(sourceFile);
    let c = this.cache.get(sourceFile);
    if (c?.tree && c.state.size === st.size && c.state.mtimeMs === st.mtimeMs) {
      return {
        ...c.tree,
        sessionKey: binding.sessionKey,
        harness: binding.harness,
        resolution: binding.resolution,
      };
    }
    if (
      !c ||
      st.ino !== c.ino ||
      st.size < c.state.offset ||
      // atomic equal-size rewrite: content changed but nothing was appended
      (st.mtimeMs !== c.state.mtimeMs && st.size === c.state.size)
    ) {
      c = {
        ino: st.ino,
        state: { sourceFile, size: 0, mtimeMs: 0, offset: 0, partialTail: "" },
        entries: [],
        malformed: 0,
      };
      this.cache.set(sourceFile, c);
    }
    this.advance(c, sourceFile);
    c.tree = this.build(binding, c.entries, sourceFile, c.malformed ? ["malformed_lines"] : []);
    return c.tree;
  }

  state(sourceFile: string): ReaderState | undefined {
    return this.cache.get(sourceFile)?.state;
  }

  private advance(c: Cache, file: string) {
    const fd = openSync(file, "r");
    try {
      const st = fstatSync(fd);
      const len = st.size - c.state.offset;
      const buf = Buffer.alloc(Math.max(len, 0));
      const bytesRead = len > 0 ? readSync(fd, buf, 0, len, c.state.offset) : 0;
      const chunk = buf.subarray(0, bytesRead);
      const lastNl = chunk.lastIndexOf(0x0a);
      const complete = lastNl >= 0 ? chunk.subarray(0, lastNl + 1) : Buffer.alloc(0);
      for (const line of complete.toString("utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const o: unknown = JSON.parse(line);
          // Only objects are entries (a valid-JSON null / number / array is a malformed line).
          if (o && typeof o === "object" && !Array.isArray(o)) c.entries.push(o as never);
          else c.malformed++;
        } catch {
          c.malformed++;
        }
      }
      c.state.offset += complete.length;
      c.state.partialTail = chunk.subarray(complete.length).toString("utf8");
      c.state.size = st.size;
      c.state.mtimeMs = st.mtimeMs;
    } finally {
      closeSync(fd);
    }
  }
}
