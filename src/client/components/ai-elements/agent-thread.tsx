import { Component, type ReactNode, useContext } from "react";
import type {
  CommentAnchor,
  ConversationTree,
  RunningTool,
  ToolCall,
  ToolCallDiff,
  TurnNode,
} from "../../../shared/types";
import { toolPath } from "../../lib/artifacts";
import type { FileRef } from "../../lib/links";
import { imageSrc } from "../../lib/thread";
import {
  bucketOf,
  diffStats,
  forkPointOf,
  hoistedDiffs,
  type Prominence,
  rowDuration,
  type ThreadAnchor,
  type ThreadItem,
  toolTarget,
  toolVerb,
  type WorkRun,
} from "../../lib/work-runs";
import { AnsiText } from "../AnsiText";
import { DiffViewer } from "../DiffViewer";
import { HtmlArtifactFrame } from "../HtmlArtifactFrame";
import { FileLinkButton, FileLinksContext, MarkdownBody } from "../Markdown";
import { RelayMark } from "../ReviewGestures";
import { Message } from "../ui/message";
import { MessageScroller, MessageScrollerItem } from "../ui/message-scroller";
import { WorkRunCard } from "../WorkRunCard";
import { Checkpoint } from "./checkpoint";
import { Reasoning } from "./reasoning";
import { looksLikeStackTrace, StackTrace } from "./stack-trace";
import { Subagent } from "./subagent";
import { Terminal } from "./terminal";
import { Tool, toolStatus } from "./tool";

export interface PendingComment {
  anchor: CommentAnchor;
  quote: string;
  label: string;
}

export interface ReasoningInfo {
  text: string;
  streaming?: boolean;
  durationMs?: number | undefined;
}

const LIVE_TAIL_TURNS = 3;

function TurnImages({ node, tree }: { node: TurnNode; tree: ConversationTree }) {
  const imgs = (node.images ?? []).map((img, i) => ({
    img,
    key: `${node.id}:img${i}`,
    src: imageSrc(img, tree.sessionKey, node.id, i),
  }));
  return (
    <>
      {imgs.map(({ img, key, src }) =>
        src ? (
          <img
            key={key}
            data-turn-image
            src={src}
            alt={img.alt ?? ""}
            loading="lazy"
            className="my-3 max-h-96 rounded-md ring-1 ring-zinc-800"
          />
        ) : null,
      )}
    </>
  );
}

function TurnHtml({ node, onComment }: { node: TurnNode; onComment: (p: PendingComment) => void }) {
  const files = useContext(FileLinksContext);
  const blocks = (node.htmlArtifacts ?? []).map((a, i) => ({ a, i, key: `${node.id}:html${i}` }));
  return (
    <>
      {blocks.map(({ a, i, key }) => (
        <div className="my-3" key={key}>
          <HtmlArtifactFrame
            html={a.html}
            title={a.title}
            onOpenFull={files ? () => files.openHtml(a.html, a.title) : undefined}
            onComment={() =>
              onComment({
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
    </>
  );
}

function changedDiffLines(hunks: string): number {
  let n = 0;
  for (const l of hunks.split("\n")) {
    if ((l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---")))
      n++;
  }
  return n;
}

/** One tool-call diff; comment anchors always use the in-situ `{turnId, toolCallIndex}`. */
function ToolDiff({
  turnId,
  toolCallIndex,
  diff,
  defaultCollapsed = false,
  badge,
  onComment,
}: {
  turnId: string;
  toolCallIndex: number;
  diff: ToolCallDiff;
  defaultCollapsed?: boolean;
  badge?: string | undefined;
  onComment: (p: PendingComment) => void;
}) {
  return (
    <DiffViewer
      path={diff.path}
      hunks={diff.hunks}
      language={diff.language}
      defaultCollapsed={defaultCollapsed}
      badge={badge}
      onComment={(r) =>
        onComment({
          anchor: {
            type: "diff",
            turnId,
            toolCallIndex,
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
  );
}

/** One bad block must never blank the thread: falls back to the raw text. */
class TurnBoundary extends Component<{ text: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <pre data-turn-fallback className="whitespace-pre-wrap text-sm text-zinc-300">
        {this.props.text}
      </pre>
    ) : (
      this.props.children
    );
  }
}

const CLUSTER =
  "mb-1 flex items-center justify-end gap-2 text-[11px] text-zinc-500 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100";

function shortTime(ts: string): string {
  const m = /T(\d{2}:\d{2}:\d{2})/.exec(ts);
  return m?.[1] ?? ts;
}

/** A tool call that edited files: the diff-first row with inline, commentable diffs. */
function DiffToolRow({
  tc,
  ti,
  node,
  onComment,
  children,
}: {
  tc: ToolCall;
  ti: number;
  node: TurnNode;
  onComment: (p: PendingComment) => void;
  /** The call's shell / error / plain output, rendered under the diffs. */
  children?: ReactNode;
}) {
  const files = useContext(FileLinksContext);
  const tp = files ? toolPath(tc) : null;
  const stats = diffStats(tc.diffs);
  const diffs = (tc.diffs ?? []).map((d, di) => ({ d, key: `${d.path}:${di}` }));
  return (
    <details data-tool-call={tc.name} open>
      <summary className="-mx-1 flex h-6 cursor-pointer list-none items-center gap-2 rounded px-1 font-mono text-[12px] text-zinc-400 hover:bg-zinc-900 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className={tc.isError ? "text-red-400" : "text-zinc-500"}>
          ›
        </span>
        <span className={`shrink-0 ${tc.isError ? "text-red-400" : "text-zinc-300"}`}>
          {toolVerb(tc.name)}
        </span>
        <span className="min-w-0 flex-1 truncate">{toolTarget(tc)}</span>
        {tc.isError && (
          <span className="shrink-0 rounded bg-red-500/15 px-1 text-red-300">failed</span>
        )}
        {(stats.add > 0 || stats.del > 0) && (
          <span data-diff-chip className="shrink-0 text-[11px] tabular-nums">
            <span className="text-emerald-400">+{stats.add}</span>{" "}
            <span className="text-red-400">−{stats.del}</span>
          </span>
        )}
        {tc.durationMs !== undefined && (
          <span className="shrink-0 tabular-nums text-zinc-500">{rowDuration(tc.durationMs)}</span>
        )}
      </summary>
      <div className="mt-1 mb-2 ml-5 space-y-2 border-l border-zinc-800 pl-3">
        {tp && files && (
          <div className="text-xs">
            <FileLinkButton fileRef={{ path: tp.path }} files={files} />
          </div>
        )}
        {diffs.map(({ d, key }) => (
          <ToolDiff key={key} turnId={node.id} toolCallIndex={ti} diff={d} onComment={onComment} />
        ))}
        {children}
      </div>
    </details>
  );
}

/**
 * One tool call on the AI Elements: mu_* → Subagent, shell → Terminal, failed with a stack →
 * StackTrace, file edits → diff row, anything else → Tool.
 */
function ToolCallView({
  tc,
  ti,
  node,
  onComment,
  onOpenFile,
}: {
  tc: ToolCall;
  ti: number;
  node: TurnNode;
  onComment: (p: PendingComment) => void;
  onOpenFile?: ((ref: FileRef) => void) | undefined;
}) {
  const files = useContext(FileLinksContext);
  const bucket = bucketOf(tc.name);
  const output = tc.output ?? "";
  const stack = !!tc.isError && looksLikeStackTrace(output);
  const shell = bucket === "bash";
  const delegate = bucket === "delegate";
  const truncatedNote = tc.truncated && !shell && (stack || delegate) && (
    <p data-output-truncated className="text-xs text-zinc-500">
      output truncated
    </p>
  );
  const terminal = shell && (
    <Terminal
      command={tc.summary ?? tc.input}
      output={stack ? "" : output}
      status={toolStatus(tc)}
      truncated={tc.truncated}
    />
  );
  const trace = stack && <StackTrace text={output} onOpenFile={onOpenFile} />;
  if (tc.diffs?.length)
    return (
      <DiffToolRow tc={tc} ti={ti} node={node} onComment={onComment}>
        {delegate ? (
          <Subagent call={tc} markToolCall={false} />
        ) : (
          <>
            {terminal}
            {trace}
            {!shell && !stack && output && (
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-zinc-400">
                {output}
              </pre>
            )}
            {!shell && !stack && tc.truncated && (
              <p data-output-truncated className="text-xs text-zinc-500">
                output truncated
              </p>
            )}
            {truncatedNote}
          </>
        )}
      </DiffToolRow>
    );
  if (delegate) return <Subagent call={tc} />;
  const tp = files ? toolPath(tc) : null;
  return (
    <div data-tool-row={tc.name} data-tool-call={tc.name} className="space-y-1">
      {shell ? terminal : <Tool call={stack ? { ...tc, output: "" } : tc} />}
      {trace}
      {truncatedNote}
      {tp && files && (
        <div className="text-xs">
          <FileLinkButton fileRef={{ path: tp.path }} files={files} />
        </div>
      )}
    </div>
  );
}

interface TurnCardProps {
  node: TurnNode;
  tree: ConversationTree;
  prominence?: Prominence | undefined;
  actions?: ReactNode;
  /** Inside an expanded work run: dim narration text, no header chrome. */
  narration?: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  reasoning?: ReasoningInfo | undefined;
  onComment: (p: PendingComment) => void;
  onOpenFile?: ((ref: FileRef) => void) | undefined;
  onOpenTask?: ((taskKey: string) => void) | undefined;
}

function SettledDelegate({
  node,
  onOpenTask,
  className = "mt-2",
}: {
  node: TurnNode;
  onOpenTask?: ((taskKey: string) => void) | undefined;
  className?: string;
}) {
  const d = node.settledDelegate;
  if (!d) return null;
  return (
    <p
      data-settled-delegate
      className={`${className} border-l border-zinc-700 pl-3 text-xs text-zinc-400`}
    >
      ⑂ delegate {d.verdict ?? "settled"} · {d.summary}
      {d.taskKey && onOpenTask && (
        <button
          type="button"
          data-settled-delegate-open
          onClick={() => d.taskKey && onOpenTask(d.taskKey)}
          className="ml-2 text-blue-300 hover:underline"
        >
          open task
        </button>
      )}
    </p>
  );
}

function TurnCard({
  node,
  tree,
  prominence,
  actions,
  narration = false,
  header,
  footer,
  reasoning,
  onComment,
  onOpenFile,
  onOpenTask,
}: TurnCardProps) {
  const divider = node.kind === "compaction" || node.kind === "branch_summary";
  const dividerTitle =
    node.kind === "compaction"
      ? "Compaction summary"
      : node.kind === "branch_summary"
        ? "Branch summary"
        : node.role === "summary"
          ? "Summary"
          : "System";
  const cluster = narration ? null : (
    <div className={CLUSTER}>
      {node.retracted && <span className="rounded bg-zinc-800 px-1 opacity-100">retracted</span>}
      <time title={node.timestamp} className="font-mono tabular-nums">
        {shortTime(node.timestamp)}
      </time>
      {actions}
    </div>
  );
  const common = {
    "data-turn": node.id,
    "data-role": node.role,
    "data-retracted": node.retracted ? "true" : undefined,
  } as const;
  const retracted = node.retracted ? "opacity-40" : "";

  if (divider || node.role === "system" || node.role === "summary") {
    return (
      <article {...common} className={`group relative mt-4 ${retracted}`}>
        {header}
        <details>
          <summary
            className={`flex cursor-pointer list-none items-center gap-3 text-xs [&::-webkit-details-marker]:hidden ${node.role === "summary" ? "text-purple-300" : "text-zinc-500"}`}
          >
            <span className="h-px flex-1 bg-zinc-800" />
            <span>{dividerTitle}</span>
            <span className="h-px flex-1 bg-zinc-800" />
            <span aria-hidden>▸</span>
          </summary>
          <div className="mt-2 border-l border-purple-400/40 pl-3 text-sm text-zinc-400">
            {node.text && (
              <TurnBoundary text={node.text}>
                <MarkdownBody text={node.text} />
              </TurnBoundary>
            )}
          </div>
        </details>
        {cluster}
        {footer}
      </article>
    );
  }

  if (node.role === "user") {
    return (
      <article {...common} className={`group relative mt-6 mb-3 first:mt-0 ${retracted}`}>
        {header}
        {cluster}
        <Message className="gap-0">
          <div className="whitespace-pre-wrap border-l-2 border-blue-400/60 py-0.5 pl-4 text-[15px] font-medium leading-7 text-zinc-50">
            {node.text && (
              <TurnBoundary text={node.text}>
                <MarkdownBody text={node.text} />
              </TurnBoundary>
            )}
          </div>
          <RelayMark text={node.text} />
          <div className="ml-4 flex flex-wrap gap-2">
            <TurnImages node={node} tree={tree} />
          </div>
        </Message>
        {footer}
      </article>
    );
  }

  const isError = prominence === "error";
  const aborted = node.stopReason === "aborted";
  const frame = isError
    ? aborted
      ? "rounded-md border border-amber-500/40 border-l-4 border-l-amber-500 bg-amber-500/[0.06] px-4 py-3"
      : "rounded-md border border-red-500/40 border-l-4 border-l-red-500 bg-red-500/[0.06] px-4 py-3"
    : "";
  const proseTone = isError
    ? aborted
      ? "text-[14px] leading-6 text-amber-200"
      : "text-[14px] leading-6 text-red-100"
    : narration
      ? "text-[14px] leading-6 text-zinc-400"
      : "text-[15px] leading-7 text-zinc-100";
  return (
    <article
      {...common}
      {...(isError ? { role: "alert" } : {})}
      className={`group relative ${narration ? "mt-1" : "mt-4"} ${frame} ${retracted}`}
    >
      {header}
      {cluster}
      {isError && (
        <div
          className={`mb-1 text-xs font-semibold uppercase tracking-wide ${aborted ? "text-amber-300" : "text-red-300"}`}
        >
          {aborted ? "Aborted" : "Error"}
        </div>
      )}
      <Message className="gap-0">
        {reasoning && (
          <Reasoning
            text={reasoning.text}
            streaming={reasoning.streaming ?? false}
            durationMs={reasoning.durationMs}
          />
        )}
        {node.text && (
          <div className={proseTone}>
            <TurnBoundary text={node.text}>
              <MarkdownBody text={node.text} />
            </TurnBoundary>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <TurnImages node={node} tree={tree} />
        </div>

        <TurnHtml node={node} onComment={onComment} />

        {node.toolCalls.length > 0 && (
          <div className="mt-1 space-y-1">
            {node.toolCalls.map((tc, ti) => (
              <ToolCallView
                key={tc.id ?? `${node.id}:tool${ti}`}
                tc={tc}
                ti={ti}
                node={node}
                onComment={onComment}
                onOpenFile={onOpenFile}
              />
            ))}
          </div>
        )}
      </Message>

      <SettledDelegate node={node} onOpenTask={onOpenTask} />
      {footer}
    </article>
  );
}

export interface AgentThreadProps {
  tree: ConversationTree;
  /** Items to render, already windowed (latest N). */
  items: ThreadItem[];
  /** Items before windowing, for the "showing latest" banner. */
  totalItems: number;
  /** Turns surviving filters; zero shows the empty state. */
  turnCount: number;
  query?: string;
  /** How many older items are paged out; `onLoadOlder(n)` asks for `n` items in total. */
  hiddenCount?: number;
  visibleCount?: number;
  loadStep?: number;
  onLoadOlder?: (nextCount: number) => void;
  retractedCount?: number;
  showRetracted?: boolean;
  onToggleRetracted?: () => void;
  /** Selected item (j/k) and its setter. */
  activeIndex?: number;
  onActivate?: (index: number) => void;
  runningTool?: RunningTool | undefined;
  isExpanded?: (run: WorkRun) => boolean;
  onToggleRun?: (run: WorkRun) => void;
  /** Collapse a live run to its last turns while the user has not toggled it. */
  tailRun?: (run: WorkRun) => boolean;
  onComment?: (p: PendingComment) => void;
  /** Fork at a turn: shows the turn-boundary Checkpoint before each prompt. */
  onFork?: (entryId: string) => void;
  /** View the conversation as of a turn (Checkpoint Restore). */
  onRestore?: (turnId: string) => void;
  onOpenFile?: (ref: FileRef) => void;
  onOpenTask?: (taskKey: string) => void;
  renderTurnHeader?: (node: TurnNode) => ReactNode;
  /** Below a turn: e.g. the comment box. `turnIds` is the turn, or a collapsed run's turns. */
  renderTurnFooter?: (turnIds: readonly string[]) => ReactNode;
  renderTurnActions?: (node: TurnNode, anchor: ThreadAnchor) => ReactNode;
  renderRunActions?: (run: WorkRun) => ReactNode;
  getReasoning?: (node: TurnNode) => ReasoningInfo | undefined;
  /** Ref to the scrolling viewport. */
  viewportRef?: React.Ref<HTMLDivElement>;
  onViewportScroll?: React.UIEventHandler<HTMLDivElement>;
  /**
   * `"host"`: the embedding view owns scrolling (landing, stick-to-bottom, paging anchors);
   * `"auto"` (default): MessageScroller sticks to the bottom and shows its jump pill.
   */
  scrolling?: "auto" | "host";
}

/** The transcript: MessageScroller + turn Messages, tool Traces and turn-boundary Checkpoints. */
export function AgentThread({
  tree,
  items,
  totalItems,
  turnCount,
  query = "",
  hiddenCount = 0,
  visibleCount = items.length,
  loadStep = 20,
  onLoadOlder,
  retractedCount = 0,
  showRetracted = false,
  onToggleRetracted,
  activeIndex = -1,
  onActivate,
  runningTool,
  isExpanded = () => false,
  onToggleRun,
  tailRun,
  onComment = () => {},
  onFork,
  onRestore,
  onOpenFile,
  onOpenTask,
  renderTurnHeader,
  renderTurnFooter,
  renderTurnActions,
  renderRunActions,
  getReasoning,
  viewportRef,
  onViewportScroll,
  scrolling = "auto",
}: AgentThreadProps) {
  const host = scrolling === "host";
  const turnCard = (
    n: TurnNode,
    anchor: ThreadAnchor,
    prominence?: Prominence,
    narration = false,
  ) => (
    <TurnCard
      key={n.id}
      node={n}
      tree={tree}
      prominence={prominence}
      narration={narration}
      header={renderTurnHeader?.(n)}
      footer={renderTurnFooter?.([n.id])}
      actions={renderTurnActions?.(n, { ...anchor, turnId: n.id })}
      reasoning={getReasoning?.(n) ?? (n.thinking ? { text: n.thinking } : undefined)}
      onComment={onComment}
      onOpenFile={onOpenFile}
      onOpenTask={onOpenTask}
    />
  );

  const renderRun = (run: WorkRun, isLatest: boolean) => {
    const expanded = isExpanded(run);
    const shown = tailRun?.(run) ? run.turns.slice(-LIVE_TAIL_TURNS) : run.turns;
    // Deduplicate same-file edits inside one WorkRun: hoist only the latest diff per file.
    const rawHoisted = hoistedDiffs(run);
    const countsByPath = new Map<string, number>();
    const latestByPath = new Map<string, (typeof rawHoisted)[number]>();
    for (const h of rawHoisted) {
      countsByPath.set(h.diff.path, (countsByPath.get(h.diff.path) ?? 0) + 1);
      latestByPath.set(h.diff.path, h);
    }
    const prominent = (
      <>
        {run.turns.map((t) => (
          <div key={t.id}>
            <TurnImages node={t} tree={tree} />
            <TurnHtml node={t} onComment={onComment} />
          </div>
        ))}
        {[...latestByPath.values()].map((h) => {
          const count = countsByPath.get(h.diff.path) ?? 1;
          const lines = changedDiffLines(h.diff.hunks);
          return (
            <ToolDiff
              key={`${h.turnId}-${h.diff.path}`}
              turnId={h.turnId}
              toolCallIndex={h.toolCallIndex}
              diff={h.diff}
              defaultCollapsed={!isLatest || lines > 15}
              badge={count > 1 ? `${count - 1} earlier edit${count === 2 ? "" : "s"}` : undefined}
              onComment={onComment}
            />
          );
        })}
        {!expanded && renderTurnFooter?.(run.turns.map((t) => t.id))}
        {run.turns.map((t) => (
          <SettledDelegate key={`${t.id}-delegate`} node={t} onOpenTask={onOpenTask} className="" />
        ))}
      </>
    );
    return (
      <WorkRunCard
        run={run}
        expanded={expanded}
        runningTool={runningTool}
        hidden={run.turns.length - shown.length}
        onToggle={() => onToggleRun?.(run)}
        actions={renderRunActions?.(run)}
        prominent={prominent}
      >
        {shown.map((t) => turnCard(t, run.anchor, undefined, true))}
      </WorkRunCard>
    );
  };

  const renderItem = (it: ThreadItem, isLatest: boolean) => {
    if (it.kind === "work_run") return renderRun(it, isLatest);
    if (
      it.prominence === "meta" &&
      !it.turn.text.trim() &&
      !it.turn.thinking?.trim() &&
      it.turn.toolCalls.length === 0
    )
      return null;
    return (
      <>
        {it.turn.role === "user" && (
          <Checkpoint turnId={forkPointOf(it)} onFork={onFork} onRestore={onRestore} />
        )}
        {turnCard(it.turn, it.anchor, it.prominence)}
      </>
    );
  };

  return (
    <MessageScroller
      className="h-full"
      viewportClassName="overflow-x-hidden outline-none"
      contentClassName="mx-auto w-full max-w-[46rem] gap-0 px-4 pt-6 pb-24"
      viewportRef={viewportRef}
      viewportProps={{ "data-thread-scroller": "", onScroll: onViewportScroll }}
      autoScroll={!host}
      preserveScrollOnPrepend={!host}
      defaultScrollPosition={host ? false : "end"}
      jump={!host}
    >
      {tree.capability === "pane_only" ? (
        <div className="p-3">
          <AnsiText text={tree.fallbackGlance ?? "No transcript available."} />
        </div>
      ) : (
        <>
          {hiddenCount > 0 && (
            <div
              data-load-earlier
              className="flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-500"
            >
              <span>
                Showing latest {items.length} of {totalItems} items ({hiddenCount} older hidden)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onLoadOlder?.(visibleCount + loadStep)}
                  className="rounded px-1 text-zinc-300 underline hover:text-zinc-100"
                >
                  Load +{Math.min(loadStep, hiddenCount)}
                </button>
                <button
                  type="button"
                  onClick={() => onLoadOlder?.(totalItems)}
                  className="rounded px-1 text-zinc-300 underline hover:text-zinc-100"
                >
                  Show all
                </button>
              </div>
            </div>
          )}
          {retractedCount > 0 && (
            <button
              type="button"
              className="mt-2 self-start text-xs text-zinc-500 underline"
              onClick={onToggleRetracted}
            >
              {showRetracted ? "Hide" : "Show"} {retractedCount} retracted turn
              {retractedCount === 1 ? "" : "s"}
            </button>
          )}
          {items.map((it, idx) => {
            const active = idx === activeIndex;
            return (
              <MessageScrollerItem
                key={it.id}
                messageId={it.id}
                data-item-id={it.id}
                data-active={active ? "true" : undefined}
                onClick={() => onActivate?.(idx)}
                className={
                  active
                    ? "rounded-md px-1 -mx-1 ring-1 ring-blue-400/50 bg-blue-500/[0.04]"
                    : undefined
                }
              >
                {renderItem(it, idx === items.length - 1)}
              </MessageScrollerItem>
            );
          })}
          {turnCount === 0 && (
            <p data-empty className="mt-4 text-sm text-zinc-500">
              {query ? "No turns match." : "No turns yet."}
            </p>
          )}
        </>
      )}
    </MessageScroller>
  );
}
