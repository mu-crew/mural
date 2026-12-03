import {
  Component,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { navigateEntry } from "../../shared/fork";
import type {
  ActionTarget,
  AgentRoleInfo,
  AgentTelemetry,
  CommentAnchor,
  ConversationTree,
  RunningTool,
  SessionBinding,
  ToolCall,
  ToolCallDiff,
  TurnNode,
  WorkGraph,
} from "../../shared/types";
import { AnsiText } from "../components/AnsiText";
import { ArtifactPreview } from "../components/ArtifactPreview";
import { BranchSwitcher } from "../components/BranchSwitcher";
import { BreadcrumbBar, type Crumbs, DagContextStrip } from "../components/Breadcrumb";
import { CommentBox, Composer } from "../components/Composer";
import { DiffViewer } from "../components/DiffViewer";
import { ForkDialog, ForkShelf } from "../components/ForkDialog";
import { HtmlArtifactFrame } from "../components/HtmlArtifactFrame";
import {
  CodeBlock,
  FileLinkButton,
  type FileLinks,
  FileLinksContext,
  MarkdownBody,
  type TaskLinks,
  TaskLinksContext,
} from "../components/Markdown";
import { PromptRail } from "../components/PromptRail";
import { RelayMark, ThreadReviewBar } from "../components/ReviewGestures";
import { TelemetryStrip } from "../components/TelemetryStrip";
import {
  type ActiveTab,
  type DrawerTab,
  loadDrawerTab,
  saveDrawerTab,
  ThreadActionsMenu,
  ThreadDrawer,
} from "../components/ThreadDrawer";
import { RoleBadge } from "../components/Vocab";
import { RunningToolPill, WorkRunCard } from "../components/WorkRunCard";
import { useWorktreeSummary, WorktreeDiffPanel } from "../components/WorktreeDiffPanel";
import { useLiveSession } from "../hooks/useLiveSession";
import {
  type ArtifactRef,
  collectArtifacts,
  type PreviewTarget,
  resolveHtmlBlock,
  toolPath,
} from "../lib/artifacts";
import { formatTurnForCopy } from "../lib/clipboard";
import { useComments } from "../lib/comments";
import { buildDagContext, buildTaskRefMap, splitKey } from "../lib/dag-context";
import { modalOpen } from "../lib/keys";
import { isInteractiveTarget, isTypingTarget } from "../lib/nav";
import { type OutboxItem, sendNow, sendNowNotice } from "../lib/outbox";
import {
  defaultLeaf,
  entryIdOf,
  escapeOverlay,
  focusSearchOnSlash,
  imageSrc,
  leafForTurn,
  pathTo,
  turnMatches,
} from "../lib/thread";
import type { ThreadActionContext } from "../lib/thread-actions";
import { escapeLayerOpen } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";
import { loadViewState, saveViewState } from "../lib/view-state";
import {
  buildOutline,
  diffStats,
  forkPointOf,
  groupTurns,
  hoistedDiffs,
  type OutlineEntry,
  type Prominence,
  rowDuration,
  type ThreadAnchor,
  type ThreadItem,
  toolTarget,
  toolVerb,
  type WorkRun,
} from "../lib/work-runs";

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
  onOpenGraph?: (workstream: string, focus?: string) => void;
  onOpenSession?: (sessionKey: string, binding?: SessionBinding) => void;
  onBack?: () => void;
  initialQuery?: string;
  initialLeafId?: string;
  initialBranchOpen?: boolean;
  /** `?turn=` — prompt/turn to scroll to (restored from history, Prompt Rail, Goal links). */
  turn?: string | undefined;
  onTurnChange?: (turnId: string) => void;
  /** Embedded (e.g. Goal peek): open artifacts in the parent's panel instead of a nested one. */
  onOpenPreview?: ((t: PreviewTarget) => void) | undefined;
  /** Live agent telemetry (model/context/cache/cost); `tree.cwd` fills the cwd. */
  telemetry?: AgentTelemetry | undefined;
  /** Live agent state (`busy` / `working` / `running` / `starting`) for the thinking spinner. */
  agentState?: string | undefined;
  /** Role of the agent behind this thread (orchestrator / worker / delegate). */
  agentRole?: AgentRoleInfo | undefined;
  /** The pinned Goal: `p` promotes this arm to a task blocking it. */
  goal?: { workstream: string; id: string } | undefined;
  /** The app's refresh key (mu moved anywhere): the Context shelf re-reads on it. */
  refreshKey?: string | number | undefined;
}

type StartComment = (p: PendingComment) => void;

function TurnImages({ node, tree }: { node: TurnNode; tree: ConversationTree }) {
  return (
    <>
      {node.images?.map((img, i) => {
        const src = imageSrc(img, tree.sessionKey, node.id, i);
        return src ? (
          <img
            // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
            key={i}
            data-turn-image
            src={src}
            alt={img.alt ?? ""}
            loading="lazy"
            className="my-3 max-h-96 rounded-md ring-1 ring-zinc-800"
          />
        ) : null;
      })}
    </>
  );
}

function TurnHtml({ node, startComment }: { node: TurnNode; startComment: StartComment }) {
  const files = useContext(FileLinksContext);
  return (
    <>
      {node.htmlArtifacts?.map((a, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
        <div className="my-3" key={`${a.title ?? ""}-${i}`}>
          <HtmlArtifactFrame
            html={a.html}
            title={a.title}
            onOpenFull={files ? () => files.openHtml(a.html, a.title) : undefined}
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
    </>
  );
}

/** One tool-call diff; comment anchors always use the in-situ `{turnId, toolCallIndex}`. */
function changedDiffLines(hunks: string): number {
  let n = 0;
  for (const l of hunks.split("\n")) {
    if ((l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---")))
      n++;
  }
  return n;
}

function ToolDiff({
  turnId,
  toolCallIndex,
  diff,
  defaultCollapsed = false,
  badge,
  startComment,
}: {
  turnId: string;
  toolCallIndex: number;
  diff: ToolCallDiff;
  defaultCollapsed?: boolean;
  badge?: string | undefined;
  startComment: StartComment;
}) {
  return (
    <DiffViewer
      path={diff.path}
      hunks={diff.hunks}
      language={diff.language}
      defaultCollapsed={defaultCollapsed}
      badge={badge}
      onComment={(r) =>
        startComment({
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

function ToolRow({
  tc,
  ti,
  node,
  last,
  solo,
  startComment,
}: {
  tc: ToolCall;
  ti: number;
  node: TurnNode;
  last: boolean;
  solo: boolean;
  startComment: StartComment;
}) {
  const files = useContext(FileLinksContext);
  const tp = files ? toolPath(tc) : null;
  const stats = diffStats(tc.diffs);
  const hasDiff = !!tc.diffs?.length;
  const open = hasDiff || (!!tc.isError && (last || solo));
  const tone = tc.isError ? "text-red-400" : "text-zinc-300";
  return (
    <details data-tool-call={tc.name} open={open}>
      <summary className="-mx-1 flex h-6 cursor-pointer list-none items-center gap-2 rounded px-1 font-mono text-[12px] text-zinc-400 hover:bg-zinc-900 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className={tc.isError ? "text-red-400" : "text-zinc-500"}>
          ›
        </span>
        <span className={`shrink-0 ${tone}`}>{toolVerb(tc.name)}</span>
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
        {tc.diffs?.map((d, di) => (
          <ToolDiff
            // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
            key={`${d.path}-${di}`}
            turnId={node.id}
            toolCallIndex={ti}
            diff={d}
            startComment={startComment}
          />
        ))}
        {tc.input && !hasDiff && (
          <div>
            <span className="text-[11px] text-zinc-500">input</span>
            <CodeBlock code={tc.input} lang="json" />
          </div>
        )}
        {tc.output && (
          <div>
            <span className="text-[11px] text-zinc-500">output</span>
            <div className="max-h-80 overflow-auto">
              <CodeBlock code={tc.output} />
            </div>
          </div>
        )}
        {tc.truncated && <p className="text-xs text-zinc-500">output truncated</p>}
      </div>
    </details>
  );
}

function TurnCard({
  node,
  tree,
  pending,
  startComment,
  saveComment,
  sendComment,
  sendBusy = false,
  cancelComment,
  prominence,
  actions,
  narration = false,
}: {
  node: TurnNode;
  prominence?: Prominence;
  actions?: React.ReactNode;
  /** Inside an expanded work run: dim narration text, no header chrome. */
  narration?: boolean;
  tree: ConversationTree;
  pending: PendingComment | null;
  startComment: (p: PendingComment) => void;
  saveComment: (body: string, kind: Parameters<ReturnType<typeof useComments>["add"]>[3]) => void;
  sendComment?:
    | ((body: string, kind: Parameters<ReturnType<typeof useComments>["add"]>[3]) => void)
    | undefined;
  sendBusy?: boolean;
  cancelComment: () => void;
}) {
  const mine =
    pending && "turnId" in pending.anchor && pending.anchor.turnId === node.id ? pending : null;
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
        {mine && (
          <CommentBox
            label={mine.label}
            onSave={saveComment}
            onSendNow={sendComment}
            busy={sendBusy}
            onCancel={cancelComment}
          />
        )}
      </article>
    );
  }

  const tools = node.toolCalls.map((tc, ti) => (
    <ToolRow
      key={tc.id ?? ti}
      tc={tc}
      ti={ti}
      node={node}
      last={ti === node.toolCalls.length - 1}
      solo={node.toolCalls.length === 1}
      startComment={startComment}
    />
  ));
  const delegate = node.settledDelegate && (
    <p data-settled-delegate className="mt-2 border-l border-zinc-700 pl-3 text-xs text-zinc-400">
      ⑂ delegate {node.settledDelegate.verdict ?? "settled"} · {node.settledDelegate.summary}
    </p>
  );
  const comment = mine && (
    <CommentBox
      label={mine.label}
      onSave={saveComment}
      onSendNow={sendComment}
      busy={sendBusy}
      onCancel={cancelComment}
    />
  );

  if (node.role === "user") {
    return (
      <article {...common} className={`group relative mt-6 mb-3 first:mt-0 ${retracted}`}>
        {cluster}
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
        {comment}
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
      {cluster}
      {isError && (
        <div
          className={`mb-1 text-xs font-semibold uppercase tracking-wide ${aborted ? "text-amber-300" : "text-red-300"}`}
        >
          {aborted ? "Aborted" : "Error"}
        </div>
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

      <TurnHtml node={node} startComment={startComment} />

      {tools.length > 0 && <div className="mt-1">{tools}</div>}

      {delegate}
      {comment}
    </article>
  );
}

/** Live-aware wrapper: preloaded/fetched tree, replaced by `GET /api/sessions/:key/events` updates. */
export function ThreadView(props: ThreadViewProps) {
  const live = useLiveSession(props.sessionKey);
  const fetched = useJson<ConversationTree>(
    props.tree ? null : `/api/sessions/${encodeURIComponent(props.sessionKey)}`,
  );
  const tree = live.tree ?? props.tree ?? (fetched.state === "ok" ? fetched.data : null);
  if (tree)
    return (
      <ThreadBody
        {...props}
        tree={tree}
        runningTool={live.runningTool}
        receivedAt={live.receivedAt}
      />
    );
  if (fetched.state === "error")
    return (
      <p role="alert" className="p-4 text-sm text-red-400">
        Could not load thread: {fetched.message}
      </p>
    );
  return <p className="p-4 text-sm text-zinc-500">Loading thread…</p>;
}

/** One right-panel view, for the sidebar ← back stack. */
interface SideState {
  preview: PreviewTarget | null;
  tab: ActiveTab;
  drawerOpen: boolean;
}
const SIDE_HISTORY = 20;
const DEFAULT_VISIBLE_ITEMS = 12;
const LOAD_MORE_STEP = 20;
const STICK_PX = 64;
const LIVE_TAIL_TURNS = 3;

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function ThreadBody({
  tree,
  sessionKey,
  binding,
  target,
  jumpTarget,
  blocked,
  crumbs,
  runningTool,
  receivedAt = 0,
  onOpenTask,
  onOpenGraph,
  onOpenSession,
  onBack,
  initialQuery = "",
  initialLeafId,
  initialBranchOpen,
  turn,
  onTurnChange,
  onOpenPreview,
  telemetry,
  agentState,
  agentRole,
  goal,
  refreshKey,
}: ThreadViewProps & {
  tree: ConversationTree;
  runningTool?: RunningTool | undefined;
  receivedAt?: number;
}) {
  // `picked` is an explicit branch choice; otherwise the view follows the live head.
  const [picked, setPicked] = useState<string | null>(initialLeafId ?? null);
  const [query, setQuery] = useState(initialQuery);
  // An embedded thread (Goal peek) keeps its own view state, apart from the full page.
  const threadStateKey = `${onOpenPreview ? "peek-thread" : "thread"}:${sessionKey}`;
  const [pending, setPending] = useState<PendingComment | null>(null);
  const [sendNotice, setSendNotice] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!sendNotice?.ok) return;
    const t = setTimeout(() => setSendNotice(null), 3500);
    return () => clearTimeout(t);
  }, [sendNotice]);
  // Active item tracked by id: `rendered` is a sliding window, so an index would drift as
  // live turns arrive and break after paging. Restored from view state on Back.
  const [activeId, setActiveId] = useState<string | null>(
    () => loadViewState(threadStateKey).activeKey ?? null,
  );
  const [showRetracted, setShowRetracted] = useState(false);
  const [visibleCount, setVisibleCount] = useState(DEFAULT_VISIBLE_ITEMS);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [allRuns, setAllRuns] = useState<boolean | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tab, setTab] = useState<ActiveTab>(loadDrawerTab);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  // Sidebar history: every view the right panel showed before the current one (drawer tab or
  // artifact preview), so links inside artifacts / drawer → artifact can go ← back.
  const [sideStack, setSideStack] = useState<SideState[]>([]);
  const side = useRef<SideState>({ preview: null, tab, drawerOpen: false });
  side.current = { preview, tab, drawerOpen };
  const pushSide = useCallback(() => {
    const c = side.current;
    if (c.preview || c.drawerOpen) setSideStack((st) => [...st.slice(-(SIDE_HISTORY - 1)), c]);
  }, []);
  const openPreview = useCallback(
    (t: PreviewTarget) => {
      if (onOpenPreview) return onOpenPreview(t);
      pushSide();
      setPreview(t);
    },
    [pushSide, onOpenPreview],
  );
  const sideBack = () => {
    const prev = sideStack[sideStack.length - 1];
    if (!prev) {
      setPreview(null);
      return;
    }
    setSideStack((st) => st.slice(0, -1));
    setPreview(prev.preview);
    setTab(prev.tab);
    setDrawerOpen(prev.drawerOpen);
  };
  const search = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Read once per thread: re-reading on render would snap back to an older position.
  const [savedScroll] = useState(() => loadViewState(threadStateKey).scrollTop);
  // On mount with a saved position, the land-at-latest effect must not override it.
  const restoring = savedScroll !== undefined;
  // Last (session|branch|capability) we landed for: StrictMode-safe (re-runs see the same key).
  const landedFor = useRef<string | null>(null);
  const stuck = useRef(savedScroll === undefined);
  const prevCount = useRef(0);

  useEffect(() => {
    saveViewState(threadStateKey, { activeKey: activeId ?? undefined });
  }, [activeId, threadStateKey]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: restore once per thread
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    if (typeof savedScroll === "number") {
      el.scrollTop = savedScroll;
      raf = requestAnimationFrame(() => {
        el.scrollTop = savedScroll;
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        setAtBottom(stuck.current);
      });
    }
    const onScroll = () => saveViewState(threadStateKey, { scrollTop: el.scrollTop });
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", onScroll);
    };
  }, [threadStateKey]);

  const viewLeaf = picked ?? defaultLeaf(tree);
  const { comments, add, remove } = useComments(sessionKey, viewLeaf ?? undefined);
  const taskKey = binding?.taskKey ?? null;
  const parsedTask = splitKey(taskKey);
  const workstream = parsedTask?.workstream ?? crumbs?.workstream ?? null;

  const graphRes = useJson<WorkGraph>(
    parsedTask ? `/api/graphs/${encodeURIComponent(parsedTask.workstream)}?closed=1` : null,
  );
  const graph = graphRes.state === "ok" ? graphRes.data : undefined;
  const dag = useMemo(() => buildDagContext(graph, binding), [graph, binding]);
  const taskLinks = useMemo<TaskLinks>(
    () => ({
      refs: buildTaskRefMap(graph),
      onOpen: (key, newPage) => {
        const node = graph?.nodes.find((n) => n.key === key);
        const b = node?.sessionBindings.find((x) => x.active) ?? node?.sessionBindings[0];
        if (b && !newPage) onOpenSession?.(b.sessionKey, b);
        else onOpenTask?.(key);
      },
    }),
    [graph, onOpenSession, onOpenTask],
  );

  const fileLinks = useMemo<FileLinks>(
    () => ({
      openFile: (r) => openPreview({ type: "file", ...r }),
      openHtml: (html, title) => openPreview({ type: "html", html, title }),
    }),
    [openPreview],
  );
  const remote =
    binding?.resolution === "remote" ||
    (binding?.placement && binding.placement.placement !== "local");
  const artifacts = useMemo(() => collectArtifacts(tree), [tree]);
  const openArtifact = (a: ArtifactRef) => {
    const block = resolveHtmlBlock(tree, a.path);
    if (block) fileLinks.openHtml(block.html, block.title);
    else if (a.source !== "html_block") fileLinks.openFile({ path: a.path });
  };

  // New session: reset per-session view state.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the session changes
  useEffect(() => {
    setPicked(initialLeafId ?? null);
    setVisibleCount(DEFAULT_VISIBLE_ITEMS);
    setToggled({});
    setAllRuns(null);
    setUnseen(0);
    setPreview(null);
    setSideStack([]);
    prevCount.current = 0;
  }, [sessionKey]);

  const scrollToBottom = (behavior: ScrollBehavior = "auto") => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    stuck.current = true;
    setAtBottom(true);
    setUnseen(0);
  };

  const historical = viewLeaf !== defaultLeaf(tree) && viewLeaf !== null;
  const leafNode = historical && viewLeaf ? tree.nodes[viewLeaf] : undefined;
  const historicalBefore =
    viewLeaf && (leafNode?.role === "user" || leafNode?.role === "system")
      ? { id: viewLeaf, role: leafNode.role }
      : undefined;
  const path = useMemo(() => pathTo(tree, viewLeaf), [tree, viewLeaf]);
  const visible = useMemo(
    () => path.filter((n) => (showRetracted || !n.retracted) && turnMatches(n, query)),
    [path, showRetracted, query],
  );
  const searching = query.trim() !== "";
  const isLive = !historical && (!!runningTool || binding?.active === true);
  const now = useNow(isLive && !!runningTool);
  const pendingTurn = pending && "turnId" in pending.anchor ? pending.anchor.turnId : null;
  const items = useMemo(
    () =>
      groupTurns(
        visible,
        { sessionKey, branchHeadId: viewLeaf, workstream, taskKey },
        {
          live: isLive,
          nowMs: now,
          ...(pendingTurn ? { pinned: new Set([pendingTurn]) } : {}),
        },
      ),
    [visible, sessionKey, viewLeaf, workstream, taskKey, isLive, now, pendingTurn],
  );
  const outline = useMemo(() => buildOutline(items), [items]);
  const hiddenCount = searching ? 0 : Math.max(0, items.length - visibleCount);
  const rendered = hiddenCount > 0 ? items.slice(-visibleCount) : items;
  const activeItemIdx = activeId ? rendered.findIndex((i) => i.id === activeId) : -1;
  const setActiveItemIdx = (n: number) => setActiveId(n < 0 ? null : (rendered[n]?.id ?? null));
  const retractedCount = path.filter((n) => n.retracted).length;

  const isExpanded = (run: WorkRun) => toggled[run.id] ?? allRuns ?? (searching || run.live);

  // Auto-stick: `stuck` reflects the viewport *before* this update was applied.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run on every tree update
  useLayoutEffect(() => {
    const el = scroller.current;
    const appended = items.length - prevCount.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
    else if (prevCount.current > 0 && appended > 0) setUnseen((u) => u + appended);
    prevCount.current = items.length;
  }, [tree, items.length, runningTool]);

  // Land at the latest turn when opening a session or switching branch.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on session/branch change
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const landKey = `${sessionKey}|${picked ?? ""}|${tree.capability}`;
    const first = landedFor.current === null;
    if (landedFor.current === landKey) return;
    landedFor.current = landKey;
    if (first && restoring) return;
    el.scrollTop = el.scrollHeight;
    stuck.current = true;
    setAtBottom(true);
    setUnseen(0);
  }, [sessionKey, picked, tree.capability]);

  // `?turn=` on another `/tree` branch: switch to a leaf that contains it, then jump.
  const [branchSwitch, setBranchSwitch] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the requested turn changes
  useEffect(() => {
    const leaf = turn ? leafForTurn(tree, turn, viewLeaf) : null;
    if (leaf) {
      setPicked(leaf);
      setBranchSwitch((n) => n + 1);
    }
  }, [sessionKey, turn]);

  // Scroll to `?turn=` (after the land-at-latest effect above, so it wins on mount).
  // biome-ignore lint/correctness/useExhaustiveDependencies: jump when the requested turn changes
  useEffect(() => {
    if (turn) jumpToTurn(turn);
  }, [sessionKey, turn, branchSwitch]);

  const strip = useMemo<AgentTelemetry | undefined>(() => {
    const t = { ...(tree.cwd ? { cwd: tree.cwd } : {}), ...tree.telemetry, ...telemetry };
    return Object.keys(t).length ? t : undefined;
  }, [tree.cwd, tree.telemetry, telemetry]);

  const worktreeTarget = target?.kind === "mu" ? target : undefined;
  const pill = useWorktreeSummary(
    worktreeTarget && { workstream: worktreeTarget.workstream, agent: worktreeTarget.agent },
    `${Object.keys(tree.nodes).length}:${runningTool?.name ?? ""}`,
  );

  const openTab = (t: ActiveTab) => {
    if (preview || (drawerOpen && tab !== t)) pushSide();
    setPreview(null);
    setTab(t);
    setDrawerOpen(true);
    if (t !== "diff") saveDrawerTab(t);
  };
  const closeDrawer = () => {
    setPreview(null);
    setSideStack([]);
    setDrawerOpen(false);
  };
  const toggleTab = (t: DrawerTab) => (drawerOpen && tab === t ? closeDrawer() : openTab(t));
  const toggleDrawer = () =>
    drawerOpen ? closeDrawer() : openTab(tab === "diff" ? loadDrawerTab() : tab);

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

  const jumpTo = (e: OutlineEntry) => {
    const id = e.id.split("#")[0] as string;
    const go = () => {
      const el = scroller.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`);
      el?.scrollIntoView({ block: "start" });
      el?.classList.add("ring-2", "ring-blue-400/60");
      setTimeout(() => el?.classList.remove("ring-2", "ring-blue-400/60"), 1200);
    };
    if (searching || items.slice(-visibleCount).some((i) => i.id === id)) go();
    else {
      setVisibleCount(items.length);
      requestAnimationFrame(go);
    }
  };

  function jumpToTurn(anchor: string) {
    const id = entryIdOf(anchor);
    const find = () =>
      scroller.current?.querySelector<HTMLElement>(`[data-turn="${CSS.escape(id)}"]`) ?? null;
    const reveal = (el: HTMLElement) => {
      stuck.current = false;
      setAtBottom(false);
      el.scrollIntoView({ block: "start" });
      el.classList.add("ring-2", "ring-blue-400/60");
      setTimeout(() => el.classList.remove("ring-2", "ring-blue-400/60"), 1200);
    };
    const el = find();
    if (el) return reveal(el);
    // Hidden by paging or folded into a collapsed work run: open it, then retry.
    const run = items.find(
      (i): i is WorkRun => i.kind === "work_run" && i.turns.some((t) => t.id === id),
    );
    if (run) setToggled((t) => ({ ...t, [run.id]: true }));
    setVisibleCount(items.length);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const late = find();
        if (late) reveal(late);
      }),
    );
  }
  const pickTurn = (id: string) => {
    onTurnChange?.(id);
    if (id === turn || !onTurnChange) jumpToTurn(id);
  };

  const diffAvailable = !!pill && pill.files > 0;
  // `f` forks from the selected turn, deep-linked turn, or viewed head; the
  // Prompt Rail forks from a prompt and a historical branch from its leaf (Slice 3).
  const [forkAt, setForkAt] = useState<{ entry: string | null } | null>(null);
  const forkEntry = (() => {
    const it = activeItemIdx >= 0 ? rendered[activeItemIdx] : undefined;
    if (it) return forkPointOf(it);
    const linkedEntry = turn ? entryIdOf(turn) : null;
    return linkedEntry && path.some((n) => n.id === linkedEntry) ? linkedEntry : viewLeaf;
  })();
  // Re-registered each render so the handler sees current state. Capture phase, so Esc
  // closes only the open overlay before App's (bubble) handler can close the thread.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Behind an open Esc layer (popup, menu, comment box) every view key stands down.
      if (
        isTypingTarget(e.target) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        modalOpen() ||
        escapeLayerOpen()
      )
        return;
      if (e.key === "Escape") {
        // The actions menu closes itself (its own capture listener); never also close the drawer.
        const menuOpen = !!document.querySelector("[data-thread-actions] [role=menu]");
        const which = escapeOverlay({ menuOpen, drawerOpen, tab });
        if (which === "diff") setTab(loadDrawerTab());
        else if (which === "drawer") closeDrawer();
        else if (!which && activeItemIdx >= 0) {
          setActiveItemIdx(-1);
          e.stopImmediatePropagation();
        }
        if (which && which !== "menu") e.stopImmediatePropagation();
      } else if (e.key === "j" || e.key === "k") {
        if (rendered.length === 0) return;
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        const next =
          e.key === "j"
            ? Math.min(rendered.length - 1, activeItemIdx < 0 ? 0 : activeItemIdx + 1)
            : activeItemIdx < 0
              ? rendered.length - 1
              : Math.max(0, activeItemIdx - 1);
        setActiveItemIdx(next);
        const it = rendered[next];
        if (it) {
          stuck.current = false;
          setAtBottom(false);
          scroller.current
            ?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(it.id)}"]`)
            ?.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      } else if ((e.key === "r" || e.key === "c") && activeItemIdx >= 0) {
        const it = rendered[activeItemIdx];
        if (it) {
          e.preventDefault();
          const t = it.kind === "work_run" ? it.turns[it.turns.length - 1] : it.turn;
          if (t) {
            setPending({
              anchor: { type: "turn", turnId: t.id },
              quote: t.text.slice(0, 200) || t.role,
              label: `Comment on ${t.role} turn`,
            });
          }
        }
      } else if (e.key === "Enter" && activeItemIdx >= 0 && !isInteractiveTarget(e.target)) {
        // Only an active work run consumes Enter; focused buttons/links keep theirs.
        const it = rendered[activeItemIdx];
        if (it?.kind === "work_run") {
          e.preventDefault();
          setToggled((t) => ({ ...t, [it.id]: !isExpanded(it) }));
        }
      } else if (e.key === "Backspace" && (preview || (drawerOpen && sideStack.length > 0))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        sideBack();
      } else if (e.key === "/") {
        focusSearchOnSlash(e, search.current);
      } else if (e.key === "G" || e.key === "End") {
        e.preventDefault();
        if (activeItemIdx >= 0 && rendered.length > 0) setActiveItemIdx(rendered.length - 1);
        scrollToBottom("smooth");
      } else if (e.key === "Home" || e.key === "0") {
        e.preventDefault();
        if (activeItemIdx >= 0 && rendered.length > 0) setActiveItemIdx(0);
        scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
      } else if (e.key === "\\") {
        e.preventDefault();
        toggleDrawer();
      } else if (e.key === "1") toggleTab("outline");
      else if (e.key === "2" && taskKey) toggleTab("task");
      else if (e.key === "3" && taskKey) toggleTab("lineage");
      else if (e.key === "4") toggleTab("artifacts");
      else if (e.key === "d" && diffAvailable) openTab("diff");
      else if (e.key === "f") {
        e.preventDefault();
        setForkAt({ entry: forkEntry });
      } else if (e.key === "O") {
        const runs = items.filter((i): i is WorkRun => i.kind === "work_run");
        const anyOpen = runs.some(isExpanded);
        setToggled({});
        setAllRuns(!anyOpen);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const actionContext = (
    a: ThreadAnchor,
    item: ThreadActionContext["item"],
    opts: { onComment?: () => void; copyText?: string; entry?: string } = {},
  ) => {
    const entry = item.kind === "thread" ? forkEntry : (opts.entry ?? a.turnId);
    return (
      <ThreadActionsMenu
        context={{ ...a, item, capability: tree.capability, harness: tree.harness }}
        onComment={opts.onComment}
        onFork={entry ? () => setForkAt({ entry }) : undefined}
        copyText={opts.copyText}
      />
    );
  };
  const threadAnchor: ThreadAnchor = {
    sessionKey,
    turnId: viewLeaf ?? "",
    branchHeadId: viewLeaf,
    workstream,
    taskKey,
  };

  const saveComment = (body: string, kind: Parameters<typeof add>[3]) => {
    if (pending) add(pending.anchor, pending.quote, body, kind);
    setPending(null);
  };
  // ⌘↵: persisted to the outbox before delivery (see sendNow); the box closes once saved.
  const sending = useRef(false);
  const [sendingNow, setSendingNow] = useState(false);
  const sendComment =
    target && !historical
      ? (body: string, kind: Parameters<typeof add>[3]) => {
          if (!pending || sending.current) return;
          const p = pending;
          sending.current = true;
          setSendingNow(true);
          const item: OutboxItem = {
            id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
            sessionKey,
            ...(taskKey ? { taskKey } : {}),
            anchor: p.anchor,
            quote: p.quote,
            body,
            kind,
            createdAt: new Date().toISOString(),
            state: "draft",
          };
          void sendNow(item, { kind: "agent", target })
            .then((o) => {
              if (o.persisted) setPending(null);
              setSendNotice(sendNowNotice(o, "Comment sent"));
            })
            .finally(() => {
              sending.current = false;
              setSendingNow(false);
            });
        }
      : undefined;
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
      pending={pending}
      startComment={setPending}
      cancelComment={() => setPending(null)}
      saveComment={saveComment}
      sendComment={sendComment}
      sendBusy={sendingNow}
      {...(prominence ? { prominence } : {})}
      narration={narration}
      actions={actionContext(
        { ...anchor, turnId: n.id },
        { kind: "turn", id: n.id },
        {
          onComment: () =>
            setPending({
              anchor: { type: "turn", turnId: n.id },
              quote: n.text.slice(0, 200) || n.role,
              label: `Comment on ${n.role} turn`,
            }),
          copyText: formatTurnForCopy(n),
        },
      )}
    />
  );

  const renderRun = (run: WorkRun, isLatest: boolean) => {
    const expanded = isExpanded(run);
    const tail = run.live && toggled[run.id] === undefined && allRuns === null && !searching;
    const shown = tail ? run.turns.slice(-LIVE_TAIL_TURNS) : run.turns;
    const runTurnIds = new Set(run.turns.map((t) => t.id));
    const runPending =
      !expanded && pending && "turnId" in pending.anchor && runTurnIds.has(pending.anchor.turnId)
        ? pending
        : null;
    // Deduplicate same-file edits inside one WorkRun: hoist only the latest diff per file.
    const rawHoisted = hoistedDiffs(run);
    const countsByPath = new Map<string, number>();
    const latestByPath = new Map<string, (typeof rawHoisted)[number]>();
    for (const h of rawHoisted) {
      countsByPath.set(h.diff.path, (countsByPath.get(h.diff.path) ?? 0) + 1);
      latestByPath.set(h.diff.path, h);
    }
    const dedupedHoisted = [...latestByPath.values()];
    const prominent = (
      <>
        {run.turns.map((t) => (
          <div key={t.id}>
            <TurnImages node={t} tree={tree} />
            <TurnHtml node={t} startComment={setPending} />
          </div>
        ))}
        {dedupedHoisted.map((h) => {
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
              startComment={setPending}
            />
          );
        })}
        {runPending && (
          <CommentBox
            label={runPending.label}
            onSave={saveComment}
            onSendNow={sendComment}
            busy={sendingNow}
            onCancel={() => setPending(null)}
          />
        )}
        {run.turns.flatMap((t) =>
          t.settledDelegate
            ? [
                <p
                  key={`${t.id}-delegate`}
                  data-settled-delegate
                  className="border-l border-zinc-700 pl-3 text-xs text-zinc-400"
                >
                  ⑂ delegate {t.settledDelegate.verdict ?? "settled"} · {t.settledDelegate.summary}
                </p>,
              ]
            : [],
        )}
      </>
    );
    return (
      <WorkRunCard
        run={run}
        expanded={expanded}
        runningTool={runningTool}
        hidden={run.turns.length - shown.length}
        onToggle={() => setToggled((m) => ({ ...m, [run.id]: !expanded }))}
        actions={actionContext(
          run.anchor,
          { kind: "work_run", id: run.id },
          {
            entry: forkPointOf(run),
          },
        )}
        prominent={prominent}
      >
        {shown.map((t) => turnCard(t, run.anchor, undefined, true))}
      </WorkRunCard>
    );
  };

  const renderItem = (it: ThreadItem, isLatest: boolean) => {
    if (it.kind === "work_run") return renderRun(it, isLatest);
    if (it.prominence === "meta" && !it.turn.text.trim() && it.turn.toolCalls.length === 0)
      return null;
    return turnCard(it.turn, it.anchor, it.prominence);
  };

  return (
    <TaskLinksContext.Provider value={taskLinks.refs.tokens.size ? taskLinks : null}>
      <FileLinksContext.Provider value={remote ? null : fileLinks}>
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
            <RoleBadge role={agentRole} />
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
              onSelect={(id) => setPicked(id === defaultLeaf(tree) ? null : id)}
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
            <button
              type="button"
              data-action="toggle-drawer"
              aria-label="Toggle drawer"
              aria-pressed={drawerOpen}
              title="Outline / Task / Lineage (\)"
              onClick={toggleDrawer}
              className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              ☰
            </button>
            <button
              type="button"
              data-fork-open
              title="Fork conversation: N arms from the selected turn, else the leaf (f)"
              onClick={() => setForkAt({ entry: forkEntry })}
              className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              ⑂
            </button>
            {actionContext(threadAnchor, { kind: "thread", id: sessionKey })}
          </BreadcrumbBar>
          {forkAt && (
            <ForkDialog
              sessionKey={sessionKey}
              entryId={forkAt.entry}
              workstream={workstream}
              onClose={() => setForkAt(null)}
            />
          )}

          {strip && (
            <div className="border-b border-zinc-800 px-3 py-1">
              <TelemetryStrip telemetry={strip} />
            </div>
          )}

          {taskKey && (
            <DagContextStrip
              ctx={dag}
              onOpenGraph={onOpenGraph}
              onOpenTask={onOpenTask}
              onOpenSession={onOpenSession}
              onOpenTaskDrawer={() => openTab("task")}
            />
          )}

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
            <div
              data-forked-from
              className="border-b border-zinc-700 px-3 py-1 text-xs text-zinc-400"
            >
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
          <ForkShelf
            sessionKey={sessionKey}
            onOpenSession={onOpenSession}
            refreshKey={refreshKey}
          />

          <ThreadReviewBar sessionKey={sessionKey} tree={tree} goal={goal} />

          <div className="flex min-h-0 flex-1">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="relative min-h-0 flex-1">
                <div
                  ref={scroller}
                  data-thread-scroller
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const near = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
                    stuck.current = near;
                    setAtBottom(near);
                    if (near) setUnseen(0);
                  }}
                  className="h-full overflow-y-auto overflow-x-hidden"
                >
                  {tree.capability === "pane_only" ? (
                    <div className="p-3">
                      <AnsiText text={tree.fallbackGlance ?? "No transcript available."} />
                    </div>
                  ) : (
                    <div className="mx-auto w-full max-w-[46rem] px-4 pt-6 pb-24">
                      {hiddenCount > 0 && (
                        <div
                          data-load-earlier
                          className="flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-500"
                        >
                          <span>
                            Showing latest {rendered.length} of {items.length} items ({hiddenCount}{" "}
                            older hidden)
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => loadOlder(visibleCount + LOAD_MORE_STEP)}
                              className="rounded px-1 text-zinc-300 underline hover:text-zinc-100"
                            >
                              Load +{Math.min(LOAD_MORE_STEP, hiddenCount)}
                            </button>
                            <button
                              type="button"
                              onClick={() => loadOlder(items.length)}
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
                          className="mt-2 text-xs text-zinc-500 underline"
                          onClick={() => setShowRetracted((s) => !s)}
                        >
                          {showRetracted ? "Hide" : "Show"} {retractedCount} retracted turn
                          {retractedCount === 1 ? "" : "s"}
                        </button>
                      )}
                      {rendered.map((it, idx) => {
                        const active = idx === activeItemIdx;
                        return (
                          // biome-ignore lint/a11y/noStaticElementInteractions: click selects item for j/k/r keyboard flow
                          // biome-ignore lint/a11y/useKeyWithClickEvents: j/k/r handled at window level
                          <div
                            key={it.id}
                            data-item-id={it.id}
                            data-active={active ? "true" : undefined}
                            onClick={() => setActiveItemIdx(idx)}
                            className={
                              active
                                ? "rounded-md px-1 -mx-1 ring-1 ring-blue-400/50 bg-blue-500/[0.04]"
                                : undefined
                            }
                          >
                            {renderItem(it, idx === rendered.length - 1)}
                          </div>
                        );
                      })}
                      {visible.length === 0 && (
                        <p data-empty className="mt-4 text-sm text-zinc-500">
                          {query ? "No turns match." : "No turns yet."}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                {!atBottom && (
                  <button
                    type="button"
                    data-new-output={unseen}
                    aria-live="polite"
                    onClick={() => scrollToBottom("smooth")}
                    className="absolute right-5 bottom-3 rounded-full border border-zinc-700 bg-zinc-900/95 px-3 py-1 text-xs text-zinc-200 shadow-lg hover:bg-zinc-800"
                  >
                    {unseen > 0 ? `↓ New output · ${unseen} (G)` : "↓ Latest (G)"}
                  </button>
                )}
              </div>

              {sendNotice && (
                <div
                  role="status"
                  data-send-notice={sendNotice.ok ? "ok" : "error"}
                  className={`mx-3 mb-1 flex items-center gap-2 rounded border px-2 py-1 text-xs ${
                    sendNotice.ok
                      ? "border-emerald-500/50 text-emerald-300"
                      : "border-red-500/60 bg-red-500/10 text-red-300"
                  }`}
                >
                  <span className="flex-1">{sendNotice.text}</span>
                  <button
                    type="button"
                    aria-label="Dismiss"
                    onClick={() => setSendNotice(null)}
                    className="text-zinc-400 hover:text-zinc-100"
                  >
                    ×
                  </button>
                </div>
              )}
              <Composer
                target={target}
                jumpTarget={jumpTarget}
                blocked={blocked ?? false}
                agentState={agentState}
                historical={historical}
                historicalEntry={
                  historical && viewLeaf ? navigateEntry(tree.nodes, viewLeaf) : undefined
                }
                onForkHere={
                  historical && tree.harness === "pi"
                    ? () => setForkAt({ entry: viewLeaf })
                    : undefined
                }
                historicalBefore={historicalBefore}
                onContinued={() => setPicked(null)}
                comments={comments}
                turnOrder={path.map((n) => n.id)}
                onRemoveComment={remove}
                diffPill={pill ?? undefined}
                onOpenDiff={() => openTab("diff")}
                telemetry={strip}
                activity={
                  (runningTool ||
                    (agentState && /^(busy|working|running|starting)$/i.test(agentState))) &&
                  !historical ? (
                    <span
                      data-running-bar
                      aria-live="polite"
                      className="inline-flex items-center gap-1.5 text-xs text-sky-300"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400"
                        fill="none"
                      >
                        <circle
                          cx="8"
                          cy="8"
                          r="6"
                          stroke="currentColor"
                          strokeOpacity="0.25"
                          strokeWidth="2"
                        />
                        <path
                          d="M14 8a6 6 0 0 0-6-6"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                      {runningTool ? (
                        <RunningToolPill
                          tool={{
                            ...runningTool,
                            elapsedMs:
                              (runningTool.elapsedMs ?? 0) + Math.max(0, now - (receivedAt || now)),
                          }}
                        />
                      ) : (
                        <span data-thinking-spinner className="font-medium text-sky-200">
                          Working…
                        </span>
                      )}
                    </span>
                  ) : undefined
                }
              />
            </div>
            {tree.capability !== "pane_only" && (
              <PromptRail
                tree={tree}
                viewLeafId={viewLeaf}
                currentTurnId={turn}
                onJump={pickTurn}
                onSelectBranch={(leaf) => setPicked(leaf === defaultLeaf(tree) ? null : leaf)}
                {...(tree.harness === "pi"
                  ? { onFork: (id: string) => setForkAt({ entry: id }) }
                  : {})}
                sessionKey={sessionKey}
                workstream={workstream}
                taskId={taskKey?.split("/").pop() ?? null}
              />
            )}
            {preview && (
              <ArtifactPreview
                target={preview}
                sessionKey={sessionKey}
                onClose={() => {
                  setPreview(null);
                  setSideStack([]);
                }}
                onBack={sideBack}
                onAddComment={add}
              />
            )}
            <ThreadDrawer
              open={drawerOpen && !preview}
              tab={tab}
              onTab={openTab}
              onClose={closeDrawer}
              onBack={sideStack.length > 0 ? sideBack : undefined}
              outline={outline}
              onJump={jumpTo}
              taskKey={taskKey}
              graph={graph}
              branchCount={tree.branchPoints.length}
              onOpenTask={onOpenTask}
              onOpenSession={onOpenSession}
              artifacts={artifacts}
              onOpenArtifact={openArtifact}
              diff={
                worktreeTarget && (
                  <WorktreeDiffPanel
                    workstream={worktreeTarget.workstream}
                    agent={worktreeTarget.agent}
                    comments={comments}
                    onAddComment={add}
                  />
                )
              }
            />
          </div>
        </section>
      </FileLinksContext.Provider>
    </TaskLinksContext.Provider>
  );
}
