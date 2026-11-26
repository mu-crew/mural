import {
  Component,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ActionTarget,
  CommentAnchor,
  ConversationTree,
  RunningTool,
  SessionBinding,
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
import {
  type ActiveTab,
  type DrawerTab,
  loadDrawerTab,
  saveDrawerTab,
  ThreadActionsMenu,
  ThreadDrawer,
} from "../components/ThreadDrawer";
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
import { useComments } from "../lib/comments";
import { buildDagContext, buildTaskRefMap, splitKey } from "../lib/dag-context";
import { isTypingTarget } from "../lib/nav";
import {
  defaultLeaf,
  escapeOverlay,
  focusSearchOnSlash,
  imageSrc,
  leafForTurn,
  pathTo,
  turnMatches,
} from "../lib/thread";
import type { ThreadActionContext } from "../lib/thread-actions";
import { useJson } from "../lib/useJson";
import {
  buildOutline,
  groupTurns,
  hoistedDiffs,
  type OutlineEntry,
  type Prominence,
  type ThreadAnchor,
  type ThreadItem,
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
}

const ROLE_TONE: Record<TurnNode["role"], string> = {
  user: "border-blue-400/40",
  assistant: "border-zinc-700",
  system: "border-zinc-600 text-zinc-400",
  summary: "border-purple-400/40 bg-purple-500/5",
};

type StartComment = (p: PendingComment) => void;

function TurnImages({ node, tree }: { node: TurnNode; tree: ConversationTree }) {
  return (
    <>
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
    </>
  );
}

function TurnHtml({ node, startComment }: { node: TurnNode; startComment: StartComment }) {
  const files = useContext(FileLinksContext);
  return (
    <>
      {node.htmlArtifacts?.map((a, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: stable positional index
        <div className="my-2" key={`${a.title ?? ""}-${i}`}>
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
function ToolDiff({
  turnId,
  toolCallIndex,
  diff,
  startComment,
}: {
  turnId: string;
  toolCallIndex: number;
  diff: ToolCallDiff;
  startComment: StartComment;
}) {
  return (
    <DiffViewer
      path={diff.path}
      hunks={diff.hunks}
      language={diff.language}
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

function TurnCard({
  node,
  tree,
  pending,
  startComment,
  saveComment,
  cancelComment,
  prominence,
  actions,
}: {
  node: TurnNode;
  prominence?: Prominence;
  actions?: React.ReactNode;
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
  const mine =
    pending && "turnId" in pending.anchor && pending.anchor.turnId === node.id ? pending : null;
  const files = useContext(FileLinksContext);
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
      className={`rounded border p-3 ${prominence === "error" ? "border-red-500/60 bg-red-500/5" : ROLE_TONE[node.role]} ${node.retracted ? "opacity-40" : ""}`}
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
        {actions}
      </header>
      {node.text && (
        <TurnBoundary text={node.text}>
          <MarkdownBody text={node.text} />
        </TurnBoundary>
      )}

      <TurnImages node={node} tree={tree} />

      <TurnHtml node={node} startComment={startComment} />

      {node.toolCalls.map((tc, ti) => {
        const tp = files ? toolPath(tc) : null;
        return (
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
            {tp && files && (
              <div className="px-2 pt-1 text-xs">
                <FileLinkButton fileRef={{ path: tp.path }} files={files} />
              </div>
            )}
            <div className="space-y-2 p-2">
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
              {tc.input && !tc.diffs?.length && <CodeBlock code={tc.input} lang="json" />}
              {tc.output && <CodeBlock code={tc.output} />}
              {tc.truncated && <p className="text-xs text-zinc-500">output truncated</p>}
            </div>
          </details>
        );
      })}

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
}: ThreadViewProps & {
  tree: ConversationTree;
  runningTool?: RunningTool | undefined;
  receivedAt?: number;
}) {
  // `picked` is an explicit branch choice; otherwise the view follows the live head.
  const [picked, setPicked] = useState<string | null>(initialLeafId ?? null);
  const [query, setQuery] = useState(initialQuery);
  const [pending, setPending] = useState<PendingComment | null>(null);
  const [showRetracted, setShowRetracted] = useState(false);
  const [visibleCount, setVisibleCount] = useState(DEFAULT_VISIBLE_ITEMS);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [allRuns, setAllRuns] = useState<boolean | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tab, setTab] = useState<ActiveTab>(loadDrawerTab);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const prevCount = useRef(0);

  const viewLeaf = picked ?? defaultLeaf(tree);
  const { comments, add, remove, markSent } = useComments(sessionKey, viewLeaf ?? undefined);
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
      openFile: (r) => setPreview({ type: "file", ...r }),
      openHtml: (html, title) => setPreview({ type: "html", html, title }),
    }),
    [],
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

  const worktreeTarget = target?.kind === "mu" ? target : undefined;
  const pill = useWorktreeSummary(
    worktreeTarget && { workstream: worktreeTarget.workstream, agent: worktreeTarget.agent },
    `${Object.keys(tree.nodes).length}:${runningTool?.name ?? ""}`,
  );

  const openTab = (t: ActiveTab) => {
    setPreview(null);
    setTab(t);
    setDrawerOpen(true);
    if (t !== "diff") saveDrawerTab(t);
  };
  const closeDrawer = () => {
    setPreview(null);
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

  function jumpToTurn(id: string) {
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
  // Re-registered each render so the handler sees current state. Capture phase, so Esc
  // closes only the open overlay before App's (bubble) handler can close the thread.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        // The actions menu closes itself (its own capture listener); never also close the drawer.
        const menuOpen = !!document.querySelector("[data-thread-actions] [role=menu]");
        const which = escapeOverlay({ menuOpen, drawerOpen, tab });
        if (which === "diff") setTab(loadDrawerTab());
        else if (which === "drawer") setDrawerOpen(false);
        if (which && which !== "menu") e.stopImmediatePropagation();
      } else if (e.key === "/") {
        focusSearchOnSlash(e, search.current);
      } else if (e.key === "G") {
        e.preventDefault();
        scrollToBottom("smooth");
      } else if (e.key === "g") {
        e.preventDefault();
        scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
      } else if (e.key === "\\") {
        e.preventDefault();
        toggleDrawer();
      } else if (e.key === "1") toggleTab("outline");
      else if (e.key === "2" && taskKey) toggleTab("task");
      else if (e.key === "3" && taskKey) toggleTab("lineage");
      else if (e.key === "4") toggleTab("artifacts");
      else if (e.key === "d" && diffAvailable) openTab("diff");
      else if (e.key === "O") {
        const runs = items.filter((i): i is WorkRun => i.kind === "work_run");
        const anyOpen = runs.some(isExpanded);
        setToggled({});
        setAllRuns(!anyOpen);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const actionContext = (a: ThreadAnchor, item: ThreadActionContext["item"]) => (
    <ThreadActionsMenu
      context={{ ...a, item, capability: tree.capability, harness: tree.harness }}
    />
  );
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
  const turnCard = (n: TurnNode, anchor: ThreadAnchor, prominence?: Prominence) => (
    <TurnCard
      key={n.id}
      node={n}
      tree={tree}
      pending={pending}
      startComment={setPending}
      cancelComment={() => setPending(null)}
      saveComment={saveComment}
      {...(prominence ? { prominence } : {})}
      actions={actionContext({ ...anchor, turnId: n.id }, { kind: "turn", id: n.id })}
    />
  );

  const renderRun = (run: WorkRun) => {
    const expanded = isExpanded(run);
    const tail = run.live && toggled[run.id] === undefined && allRuns === null && !searching;
    const shown = tail ? run.turns.slice(-LIVE_TAIL_TURNS) : run.turns;
    const prominent = (
      <>
        {run.turns.map((t) => (
          <div key={t.id}>
            <TurnImages node={t} tree={tree} />
            <TurnHtml node={t} startComment={setPending} />
          </div>
        ))}
        {hoistedDiffs(run).map((h) => (
          <ToolDiff
            key={`${h.turnId}-${h.diff.path}`}
            turnId={h.turnId}
            toolCallIndex={h.toolCallIndex}
            diff={h.diff}
            startComment={setPending}
          />
        ))}
        {run.turns.flatMap((t) =>
          t.settledDelegate
            ? [
                <p
                  key={`${t.id}-delegate`}
                  data-settled-delegate
                  className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-300"
                >
                  delegate {t.settledDelegate.verdict ?? "settled"}: {t.settledDelegate.summary}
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
        actions={actionContext(run.anchor, { kind: "work_run", id: run.id })}
        prominent={prominent}
      >
        {shown.map((t) => turnCard(t, run.anchor))}
      </WorkRunCard>
    );
  };

  const renderItem = (it: ThreadItem) => {
    if (it.kind === "work_run") return renderRun(it);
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
            {actionContext(threadAnchor, { kind: "thread", id: sessionKey })}
          </BreadcrumbBar>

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

          <div className="flex min-h-0 flex-1">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="relative min-h-0 flex-1">
                <div
                  ref={scroller}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const near = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
                    stuck.current = near;
                    setAtBottom(near);
                    if (near) setUnseen(0);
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
                            Showing latest {rendered.length} of {items.length} items ({hiddenCount}{" "}
                            older hidden)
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
                              onClick={() => loadOlder(items.length)}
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
                      {rendered.map((it) => (
                        <div key={it.id} data-item-id={it.id} className="rounded">
                          {renderItem(it)}
                        </div>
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
                    data-new-output={unseen}
                    aria-live="polite"
                    onClick={() => scrollToBottom("smooth")}
                    className="absolute right-5 bottom-3 rounded-full border border-zinc-700 bg-zinc-900/95 px-3 py-1 text-xs text-zinc-200 shadow-lg hover:bg-zinc-800"
                  >
                    {unseen > 0 ? `↓ New output · ${unseen} (G)` : "↓ Latest (G)"}
                  </button>
                )}
              </div>

              {runningTool && !historical && (
                <div
                  data-running-bar
                  className="flex items-center gap-2 border-t border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-400"
                >
                  <RunningToolPill
                    tool={{
                      ...runningTool,
                      elapsedMs:
                        (runningTool.elapsedMs ?? 0) + Math.max(0, now - (receivedAt || now)),
                    }}
                  />
                </div>
              )}

              <Composer
                target={target}
                jumpTarget={jumpTarget}
                blocked={blocked ?? false}
                historical={historical}
                comments={comments}
                turnOrder={path.map((n) => n.id)}
                onRemoveComment={remove}
                onMarkSent={markSent}
                diffPill={pill ?? undefined}
                onOpenDiff={() => openTab("diff")}
              />
            </div>
            {tree.capability !== "pane_only" && (
              <PromptRail
                tree={tree}
                viewLeafId={viewLeaf}
                currentTurnId={turn}
                onJump={pickTurn}
                onSelectBranch={(leaf) => setPicked(leaf === defaultLeaf(tree) ? null : leaf)}
              />
            )}
            {preview && (
              <ArtifactPreview
                target={preview}
                sessionKey={sessionKey}
                onClose={() => setPreview(null)}
                onAddComment={add}
              />
            )}
            <ThreadDrawer
              open={drawerOpen && !preview}
              tab={tab}
              onTab={openTab}
              onClose={() => setDrawerOpen(false)}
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
