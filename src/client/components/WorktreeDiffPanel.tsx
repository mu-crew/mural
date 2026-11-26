import { useEffect, useRef, useState } from "react";
import type {
  CommentAnchor,
  InlineComment,
  WorktreeDiff,
  WorktreeFileDiff,
} from "../../shared/types";
import { useJson } from "../lib/useJson";
import { CommentBox } from "./Composer";
import { DiffViewer } from "./DiffViewer";

export interface WorktreePillData {
  files: number;
  additions: number;
  deletions: number;
}

export const worktreeUrl = (ws: string, agent: string, query = "") =>
  `/api/worktrees/${encodeURIComponent(ws)}/${encodeURIComponent(agent)}/diff${query}`;

export function summarizeDiff(d: Pick<WorktreeDiff, "files">): WorktreePillData {
  return {
    files: d.files.length,
    additions: d.files.reduce((n, f) => n + f.additions, 0),
    deletions: d.files.reduce((n, f) => n + f.deletions, 0),
  };
}

/** Cheap numstat summary for the `± N files` pill. Failure (not a worktree) -> null = pill hidden. */
export function useWorktreeSummary(
  target: { workstream: string; agent: string } | undefined,
  refreshKey: unknown,
  debounceMs = 2000,
): WorktreePillData | null {
  const [data, setData] = useState<WorktreePillData | null>(null);
  const first = useRef(true);
  const ws = target?.workstream;
  const agent = target?.agent;
  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey re-triggers the fetch
  useEffect(() => {
    if (!ws || !agent) return setData(null);
    let live = true;
    const run = () =>
      fetch(worktreeUrl(ws, agent, "?summary=1"))
        .then((r) => (r.ok ? (r.json() as Promise<WorktreeDiff>) : Promise.reject(new Error())))
        .then((d) => live && setData(summarizeDiff(d)))
        .catch(() => live && setData(null));
    const t = setTimeout(run, first.current ? 0 : debounceMs);
    first.current = false;
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ws, agent, refreshKey, debounceMs]);
  return data;
}

const GLYPH: Record<WorktreeFileDiff["status"], string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
};

/** Presentational: file list + selected-file DiffViewer with debrief-style inline commenting. */
export function WorktreeDiffBody({
  diff,
  workstream,
  agent,
  comments = [],
  onAddComment,
  initialPath,
}: {
  diff: WorktreeDiff;
  workstream: string;
  agent: string;
  comments?: InlineComment[];
  onAddComment?: (
    anchor: CommentAnchor,
    quote: string,
    body: string,
    kind: InlineComment["kind"],
  ) => void;
  initialPath?: string;
}) {
  const [selected, setSelected] = useState(initialPath ?? diff.files[0]?.path);
  const [pending, setPending] = useState<{ anchor: CommentAnchor; quote: string } | null>(null);
  const file = diff.files.find((f) => f.path === selected) ?? diff.files[0];
  const countFor = (p: string) =>
    comments.filter((c) => c.anchor.type === "worktree" && c.anchor.path === p).length;
  return (
    <div data-worktree-diff className="flex min-h-0 flex-1 flex-col gap-2 text-xs">
      {diff.truncated && (
        <p
          data-truncated
          role="note"
          className="rounded bg-yellow-500/10 px-2 py-1 text-yellow-300"
        >
          Truncated ({diff.truncated.reason}): showing {diff.truncated.shown} of{" "}
          {diff.truncated.total}
        </p>
      )}
      <ul data-file-list className="max-h-40 shrink-0 space-y-0.5 overflow-y-auto">
        {diff.files.map((f) => (
          <li key={f.path}>
            <button
              type="button"
              data-file={f.path}
              aria-current={f.path === file?.path}
              onClick={() => setSelected(f.path)}
              className={`flex w-full gap-2 rounded px-1 py-0.5 text-left hover:bg-zinc-800 ${f.path === file?.path ? "bg-zinc-800" : ""}`}
            >
              <span className="text-zinc-500">{GLYPH[f.status]}</span>
              <span className="min-w-0 flex-1 truncate">{f.path}</span>
              <span className="text-green-400">+{f.additions}</span>
              <span className="text-red-400">−{f.deletions}</span>
              {countFor(f.path) > 0 && <span className="text-blue-300">● {countFor(f.path)}</span>}
            </button>
          </li>
        ))}
      </ul>
      {diff.untracked.length > 0 && (
        <p data-untracked className="text-zinc-500">
          untracked (not in diff): {diff.untracked.join(", ")}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {file?.binary ? (
          <p className="text-zinc-500">binary file</p>
        ) : file ? (
          <DiffViewer
            key={file.path}
            path={file.path}
            hunks={file.hunks}
            onComment={(r) =>
              setPending({
                anchor: {
                  type: "worktree",
                  workstream,
                  agent,
                  path: r.path,
                  side: r.side,
                  lines: r.lines,
                  ...(r.hunk ? { hunk: r.hunk } : {}),
                  base: diff.base,
                  diffGeneratedAt: diff.generatedAt,
                },
                quote: r.quote,
              })
            }
          />
        ) : (
          <p className="text-zinc-500">No changes.</p>
        )}
        {pending && (
          <CommentBox
            label={`Comment on ${file?.path} (worktree vs HEAD)`}
            onSave={(body, kind) => {
              onAddComment?.(pending.anchor, pending.quote, body, kind);
              setPending(null);
            }}
            onCancel={() => setPending(null)}
          />
        )}
      </div>
    </div>
  );
}

/** Fetching wrapper: `GET /api/worktrees/:ws/:agent/diff`. */
export function WorktreeDiffPanel(props: {
  workstream: string;
  agent: string;
  comments?: InlineComment[];
  onAddComment?: Parameters<typeof WorktreeDiffBody>[0]["onAddComment"];
}) {
  const [nonce, setNonce] = useState(0);
  const r = useJson<WorktreeDiff>(worktreeUrl(props.workstream, props.agent, `?r=${nonce}`));
  return (
    <div data-worktree-panel className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2 text-xs text-zinc-400">
        <span className="font-medium text-zinc-200">Worktree vs HEAD</span>
        <button
          type="button"
          onClick={() => setNonce((n) => n + 1)}
          className="ml-auto rounded border border-zinc-700 px-1.5 hover:bg-zinc-800"
        >
          Refresh
        </button>
      </div>
      {r.state === "loading" && <p className="text-xs text-zinc-500">Loading diff…</p>}
      {r.state === "error" && (
        <p role="alert" className="text-xs text-red-400">
          Could not load diff: {r.message}
        </p>
      )}
      {r.state === "ok" && <WorktreeDiffBody diff={r.data} {...props} />}
    </div>
  );
}
