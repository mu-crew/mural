import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ActionTarget,
  CommentAnchor,
  ConversationTree,
  SessionBinding,
  TurnNode,
} from "../../shared/types";
import { AnsiText } from "../components/AnsiText";
import { BranchSwitcher } from "../components/BranchSwitcher";
import { BreadcrumbBar, type Crumbs } from "../components/Breadcrumb";
import { CommentBox, Composer } from "../components/Composer";
import { DiffViewer } from "../components/DiffViewer";
import { HtmlArtifactFrame } from "../components/HtmlArtifactFrame";
import { CodeBlock, MarkdownBody } from "../components/Markdown";
import { useComments } from "../lib/comments";
import { isTypingTarget } from "../lib/nav";
import { defaultLeaf, imageSrc, pathTo, turnMatches } from "../lib/thread";
import { useJson } from "../lib/useJson";

interface PendingComment {
  anchor: CommentAnchor;
  quote: string;
  label: string;
}

export interface ThreadViewProps {
  sessionKey: string;
  /** Preloaded tree (otherwise fetched from GET /api/sessions/:key). */
  tree?: ConversationTree;
  binding?: SessionBinding | undefined;
  target?: ActionTarget | undefined;
  jumpTarget?: string | undefined;
  /** Agent is waiting on a permission/input prompt. */
  blocked?: boolean;
  crumbs?: Crumbs | undefined;
  onOpenTask?: (taskKey: string) => void;
  onOpenGraph?: (workstream: string) => void;
  onOpenSession?: (sessionKey: string) => void;
  onBack?: () => void;
  initialQuery?: string;
  initialLeafId?: string;
  initialBranchOpen?: boolean;
}

const ROLE_TONE: Record<TurnNode["role"], string> = {
  user: "border-blue-400/40",
  assistant: "border-zinc-700",
  system: "border-zinc-600 text-zinc-400",
  summary: "border-purple-400/40 bg-purple-500/5",
};

function TurnCard({
  node,
  tree,
  pending,
  startComment,
  saveComment,
  cancelComment,
}: {
  node: TurnNode;
  tree: ConversationTree;
  pending: PendingComment | null;
  startComment: (p: PendingComment) => void;
  saveComment: (body: string, kind: Parameters<ReturnType<typeof useComments>["add"]>[3]) => void;
  cancelComment: () => void;
}) {
  const turnAnchor: PendingComment = {
    anchor: { type: "turn", turnId: node.id },
    quote: node.text.split("\n").slice(0, 20).join("\n"),
    label: `Comment on ${node.role} turn`,
  };
  const mine = pending?.anchor.turnId === node.id ? pending : null;
  const title =
    node.kind === "compaction"
      ? "Compaction summary"
      : node.kind === "branch_summary"
        ? "Branch summary"
        : node.role;
  return (
    <article
      data-turn={node.id}
      data-role={node.role}
      data-retracted={node.retracted ? "true" : undefined}
      className={`rounded border p-3 ${ROLE_TONE[node.role]} ${node.retracted ? "opacity-40" : ""}`}
    >
      <header className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-wide text-zinc-500">
        <span>{title}</span>
        {node.retracted && <span>retracted</span>}
        <time className="normal-case">{node.timestamp}</time>
        <button
          type="button"
          data-action="comment-turn"
          onClick={() => startComment(turnAnchor)}
          className="ml-auto normal-case text-blue-300 hover:underline"
        >
          Comment
        </button>
      </header>
      {node.text && <MarkdownBody text={node.text} />}

      {node.images?.map((img, i) => {
        const src = imageSrc(img, tree.sessionKey, node.id, i);
        return src ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
          <img
            // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
            key={i}
            data-turn-image
            src={src}
            alt={img.alt ?? ""}
            loading="lazy"
            className="my-2 max-h-96 rounded border border-zinc-700"
          />
        ) : null;
      })}

      {node.htmlArtifacts?.map((a, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
        <div className="my-2" key={`${a.title ?? ""}-${i}`}>
          <HtmlArtifactFrame
            html={a.html}
            title={a.title}
            onComment={() =>
              startComment({
                anchor: {
                  type: "artifact",
                  turnId: node.id,
                  kind: "html",
                  index: i,
                  ...(a.title ? { title: a.title } : {}),
                },
                quote: `${a.title ?? "HTML artifact"}\n${a.html.split("\n").slice(0, 20).join("\n")}`,
                label: "Comment on HTML artifact",
              })
            }
          />
        </div>
      ))}

      {node.toolCalls.map((tc, ti) => (
        <details
          key={tc.id ?? ti}
          data-tool-call={tc.name}
          open={!!tc.diffs?.length}
          className="my-2 rounded border border-zinc-700"
        >
          <summary
            className={`cursor-pointer px-2 py-1 text-xs ${tc.isError ? "text-red-400" : "text-zinc-300"}`}
          >
            {tc.name}
            {tc.summary ? ` — ${tc.summary}` : ""}
            {tc.durationMs !== undefined ? ` (${tc.durationMs} ms)` : ""}
          </summary>
          <div className="space-y-2 p-2">
            {tc.diffs?.map((d, di) => (
              <DiffViewer
                // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
                key={`${d.path}-${di}`}
                path={d.path}
                hunks={d.hunks}
                language={d.language}
                onComment={(r) =>
                  startComment({
                    anchor: {
                      type: "diff",
                      turnId: node.id,
                      toolCallIndex: ti,
                      path: r.path,
                      side: r.side,
                      lines: r.lines,
                      ...(r.hunk ? { hunk: r.hunk } : {}),
                    },
                    quote: r.quote,
                    label: `Comment on ${r.path}:${r.lines.start}`,
                  })
                }
              />
            ))}
            {tc.input && !tc.diffs?.length && <CodeBlock code={tc.input} lang="json" />}
            {tc.output && <CodeBlock code={tc.output} />}
            {tc.truncated && <p className="text-xs text-zinc-500">output truncated</p>}
          </div>
        </details>
      ))}

      {node.settledDelegate && (
        <p
          data-settled-delegate
          className="mt-2 rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-300"
        >
          delegate {node.settledDelegate.verdict ?? "settled"}: {node.settledDelegate.summary}
        </p>
      )}
      {mine && <CommentBox label={mine.label} onSave={saveComment} onCancel={cancelComment} />}
    </article>
  );
}

/** Pure presentational body, usable with a preloaded tree. */
export function ThreadView(props: ThreadViewProps) {
  const fetched = useJson<ConversationTree>(
    props.tree ? null : `/api/sessions/${encodeURIComponent(props.sessionKey)}`,
  );
  if (props.tree) return <ThreadBody {...props} tree={props.tree} />;
  if (fetched.state === "loading")
    return <p className="p-4 text-sm text-zinc-500">Loading thread…</p>;
  if (fetched.state === "error")
    return (
      <p role="alert" className="p-4 text-sm text-red-400">
        Could not load thread: {fetched.message}
      </p>
    );
  return <ThreadBody {...props} tree={fetched.data} />;
}

function ThreadBody({
  tree,
  sessionKey,
  binding,
  target,
  jumpTarget,
  blocked,
  crumbs,
  onOpenTask,
  onOpenGraph,
  onOpenSession,
  onBack,
  initialQuery = "",
  initialLeafId,
  initialBranchOpen,
}: ThreadViewProps & { tree: ConversationTree }) {
  const [viewLeaf, setViewLeaf] = useState<string | null>(initialLeafId ?? defaultLeaf(tree));
  const [query, setQuery] = useState(initialQuery);
  const [pending, setPending] = useState<PendingComment | null>(null);
  const [showRetracted, setShowRetracted] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const { comments, add, remove, markSent } = useComments(sessionKey, viewLeaf ?? undefined);

  useEffect(() => setViewLeaf(initialLeafId ?? defaultLeaf(tree)), [tree, initialLeafId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !isTypingTarget(e.target) && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const historical = viewLeaf !== defaultLeaf(tree) && viewLeaf !== null;
  const path = useMemo(() => pathTo(tree, viewLeaf), [tree, viewLeaf]);
  const visible = path.filter((n) => (showRetracted || !n.retracted) && turnMatches(n, query));
  const retractedCount = path.filter((n) => n.retracted).length;
  const taskKey = binding?.taskKey ?? undefined;

  return (
    <section
      data-thread-view
      className="flex h-full min-h-0 w-full flex-col bg-zinc-950 text-zinc-200"
    >
      <BreadcrumbBar
        crumbs={crumbs}
        placement={binding?.placement}
        onOpenTask={onOpenTask}
        onOpenGraph={onOpenGraph}
      >
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            ← Back
          </button>
        )}
        <BranchSwitcher
          tree={tree}
          viewLeafId={viewLeaf}
          onSelect={setViewLeaf}
          {...(initialBranchOpen ? { defaultOpen: true } : {})}
        />
        <label className="flex items-center gap-1">
          <span className="sr-only">Search thread</span>
          <input
            ref={search}
            type="search"
            aria-label="Search thread"
            placeholder="/ search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.currentTarget.blur();
              }
            }}
            className="w-40 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs"
          />
        </label>
        {query && (
          <span data-search-count>
            {visible.length}/{path.length}
          </span>
        )}
      </BreadcrumbBar>

      {tree.degraded?.map((d) => (
        <div
          key={d}
          role="note"
          data-banner="degraded"
          className="border-b border-yellow-500/30 bg-yellow-500/10 px-3 py-1 text-xs text-yellow-300"
        >
          {d}
        </div>
      ))}
      {tree.forkedFrom && (
        <div data-forked-from className="border-b border-zinc-700 px-3 py-1 text-xs text-zinc-400">
          Forked from{" "}
          {tree.forkedFrom.sessionKey ? (
            <button
              type="button"
              className="text-blue-300 underline"
              onClick={() => onOpenSession?.(tree.forkedFrom?.sessionKey as string)}
            >
              {tree.forkedFrom.sessionKey}
            </button>
          ) : (
            tree.forkedFrom.sessionRef
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-3">
        {tree.capability === "pane_only" ? (
          <AnsiText text={tree.fallbackGlance ?? "No transcript available."} />
        ) : (
          <>
            {retractedCount > 0 && (
              <button
                type="button"
                className="text-xs text-zinc-500 underline"
                onClick={() => setShowRetracted((s) => !s)}
              >
                {showRetracted ? "Hide" : "Show"} {retractedCount} retracted turn
                {retractedCount === 1 ? "" : "s"}
              </button>
            )}
            {visible.map((n) => (
              <TurnCard
                key={n.id}
                node={n}
                tree={tree}
                pending={pending}
                startComment={setPending}
                cancelComment={() => setPending(null)}
                saveComment={(body, kind) => {
                  if (pending) add(pending.anchor, pending.quote, body, kind);
                  setPending(null);
                }}
              />
            ))}
            {visible.length === 0 && (
              <p data-empty className="text-sm text-zinc-500">
                {query ? "No turns match." : "No turns yet."}
              </p>
            )}
          </>
        )}
      </div>

      <Composer
        target={target}
        jumpTarget={jumpTarget}
        blocked={blocked ?? false}
        historical={historical}
        comments={comments}
        turnOrder={path.map((n) => n.id)}
        onRemoveComment={remove}
        onMarkSent={markSent}
      />
      {taskKey && <span hidden data-task-key={taskKey} />}
    </section>
  );
}
