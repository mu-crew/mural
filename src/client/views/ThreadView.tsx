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

const DEFAULT_VISIBLE_TURNS = 12;
const LOAD_MORE_STEP = 20;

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
  const [visibleCount, setVisibleCount] = useState(DEFAULT_VISIBLE_TURNS);
  const [atBottom, setAtBottom] = useState(true);
  const search = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const { comments, add, remove, markSent } = useComments(sessionKey, viewLeaf ?? undefined);

  useEffect(() => {
    setViewLeaf(initialLeafId ?? defaultLeaf(tree));
    setVisibleCount(DEFAULT_VISIBLE_TURNS);
  }, [tree, initialLeafId]);

  const scrollToBottom = (behavior: ScrollBehavior = "auto") => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setAtBottom(true);
  };

  // Land at the latest turn when opening a session or switching branch.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on session/branch change
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setAtBottom(true);
  }, [sessionKey, viewLeaf, tree.capability]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === "G") {
        e.preventDefault();
        const el = scroller.current;
        if (el) {
          el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
          setAtBottom(true);
        }
      } else if (e.key === "g") {
        e.preventDefault();
        scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const historical = viewLeaf !== defaultLeaf(tree) && viewLeaf !== null;
  const path = useMemo(() => pathTo(tree, viewLeaf), [tree, viewLeaf]);
  const visible = path.filter((n) => (showRetracted || !n.retracted) && turnMatches(n, query));
  const hiddenCount = query.trim() ? 0 : Math.max(0, visible.length - visibleCount);
  const rendered = hiddenCount > 0 ? visible.slice(-visibleCount) : visible;
  const retractedCount = path.filter((n) => n.retracted).length;
  const taskKey = binding?.taskKey ?? undefined;

  const loadOlder = (nextCount: number) => {
    const el = scroller.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    setVisibleCount(nextCount);
    requestAnimationFrame(() => {
      if (!el) return;
      el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
    });
  };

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

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 64);
          }}
          className="h-full space-y-3 overflow-y-auto overflow-x-hidden p-3"
        >
          {tree.capability === "pane_only" ? (
            <AnsiText text={tree.fallbackGlance ?? "No transcript available."} />
          ) : (
            <>
              {hiddenCount > 0 && (
                <div
                  data-load-earlier
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs text-zinc-400"
                >
                  <span>
                    Showing latest {rendered.length} of {visible.length} turns ({hiddenCount} older
                    hidden)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => loadOlder(visibleCount + LOAD_MORE_STEP)}
                      className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                    >
                      Load +{Math.min(LOAD_MORE_STEP, hiddenCount)}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadOlder(visible.length)}
                      className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-300 hover:bg-zinc-800"
                    >
                      Show all
                    </button>
                  </div>
                </div>
              )}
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
              {rendered.map((n) => (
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
        {!atBottom && (
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            className="absolute right-5 bottom-3 rounded-full border border-zinc-700 bg-zinc-900/95 px-3 py-1 text-xs text-zinc-200 shadow-lg hover:bg-zinc-800"
          >
            ↓ Latest (G)
          </button>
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
