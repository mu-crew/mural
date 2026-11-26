// Read-only worktree diff: `git diff HEAD` + untracked names, via execFile (no shell).
// Spec: docs/specs/2026-11-26-mural-0.2.0.md §2; spike 0.2-A §5.2.
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import type { WorktreeDiff, WorktreeFileDiff } from "../shared/types.js";

export const MAX_DIFF_BYTES = 2 * 1024 * 1024;
export const MAX_DIFF_FILES = 200;

export type WorktreeDiffResult =
  | { ok: true; data: WorktreeDiff }
  | { ok: false; status: 404 | 503; message: string };

interface Run {
  code: number;
  stdout: string;
  overflow: boolean;
}

function git(cwd: string, args: string[], maxBuffer: number): Promise<Run> {
  return new Promise((res) => {
    execFile(
      "git",
      ["-c", "core.quotepath=off", "-C", cwd, ...args],
      {
        maxBuffer,
        timeout: 15_000,
        encoding: "utf8",
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      },
      (err, stdout) => {
        if (!err) return res({ code: 0, stdout, overflow: false });
        const e = err as NodeJS.ErrnoException & { code?: string | number };
        res({
          code: typeof e.code === "number" ? e.code : 1,
          stdout: typeof stdout === "string" ? stdout : "",
          overflow: e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
        });
      },
    );
  });
}

const STATUS = { A: "added", D: "deleted", R: "renamed" } as const;

/** True when `cwd` is a *linked* worktree (git-dir differs from the common dir). */
async function isLinkedWorktree(cwd: string): Promise<boolean | null> {
  const r = await git(cwd, ["rev-parse", "--git-dir", "--git-common-dir"], 64 * 1024);
  if (r.code !== 0) return null;
  const [dir, common] = r.stdout.trim().split("\n");
  if (!dir || !common) return null;
  return resolve(cwd, dir) !== resolve(cwd, common);
}

export async function readWorktreeDiff(
  cwd: string,
  opts: { summary?: boolean; now?: () => number; maxBytes?: number; maxFiles?: number } = {},
): Promise<WorktreeDiffResult> {
  const maxBytes = opts.maxBytes ?? MAX_DIFF_BYTES;
  const maxFiles = opts.maxFiles ?? MAX_DIFF_FILES;
  const linked = await isLinkedWorktree(cwd);
  if (linked === null) return { ok: false, status: 404, message: "not a git checkout" };
  if (!linked) return { ok: false, status: 404, message: "not a mu worktree" };

  const base = ["diff", "HEAD", "-M", "--no-color", "--no-ext-diff"];
  const [meta, patch, others] = await Promise.all([
    git(cwd, [...base, "--raw", "--numstat"], 16 * 1024 * 1024),
    opts.summary ? Promise.resolve(null) : git(cwd, base, maxBytes + 64 * 1024),
    git(cwd, ["ls-files", "--others", "--exclude-standard"], 4 * 1024 * 1024),
  ]);
  if (meta.code !== 0 || (patch && patch.code !== 0 && !patch.overflow))
    return { ok: false, status: 503, message: "git diff failed" };

  // `--raw` and `--numstat` list files in the same order.
  const raws: { status: string; oldPath?: string; path: string }[] = [];
  const nums: { a: number; d: number; binary: boolean }[] = [];
  for (const line of meta.stdout.split("\n")) {
    if (line.startsWith(":")) {
      const [info = "", p1 = "", p2] = line.split("\t");
      const letter = info.split(" ").at(-1)?.[0] ?? "M";
      raws.push(p2 ? { status: letter, oldPath: p1, path: p2 } : { status: letter, path: p1 });
    } else if (line) {
      const [a = "0", d = "0"] = line.split("\t");
      nums.push({ a: Number(a) || 0, d: Number(d) || 0, binary: a === "-" });
    }
  }
  const total = raws.length;
  let chunks: string[] = [];
  if (patch) {
    chunks = patch.stdout.split(/^(?=diff --git )/m).filter((c) => c.startsWith("diff --git "));
    // A buffer overflow cut the last chunk mid-file; drop it.
    if (patch.overflow) chunks.pop();
  }

  const files: WorktreeFileDiff[] = [];
  let bytes = 0;
  let reason: "bytes" | "files" | undefined;
  for (let i = 0; i < raws.length; i++) {
    if (files.length >= maxFiles) {
      reason = "files";
      break;
    }
    const r = raws[i] as (typeof raws)[number];
    const n = nums[i] ?? { a: 0, d: 0, binary: false };
    let hunks = "";
    if (patch) {
      const chunk = chunks[i];
      if (chunk === undefined || bytes + chunk.length > maxBytes) {
        reason = "bytes";
        break;
      }
      bytes += chunk.length;
      const at = chunk.search(/^@@ /m);
      hunks = at >= 0 ? chunk.slice(at) : "";
    }
    files.push({
      path: r.path,
      ...(r.oldPath ? { oldPath: r.oldPath } : {}),
      status: STATUS[r.status as keyof typeof STATUS] ?? "modified",
      ...(n.binary ? { binary: true } : {}),
      additions: n.a,
      deletions: n.d,
      hunks,
    });
  }
  const untracked = others.stdout.split("\n").filter(Boolean);
  return {
    ok: true,
    data: {
      base: "HEAD",
      files,
      untracked: untracked.slice(0, maxFiles),
      ...(reason ? { truncated: { reason, shown: files.length, total } } : {}),
      generatedAt: new Date((opts.now ?? Date.now)()).toISOString(),
    },
  };
}
