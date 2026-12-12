import { type ReactNode, useRef, useState } from "react";
import type { ActionResult, TaskDetail, WorkGraph } from "../../shared/types";
import type { ArtifactRef } from "../lib/artifacts";
import { buildLineage, type LineageNode, splitKey } from "../lib/dag-context";
import { THREAD_ACTIONS, type ThreadActionContext, writeContext } from "../lib/thread-actions";
import { useDismiss } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";
import type { OutlineEntry } from "../lib/work-runs";
import { FileTree } from "./ai-elements/file-tree";
import { CopyButton } from "./CopyButton";
import { MarkdownBody } from "./Markdown";
import { ResizablePanel } from "./ResizablePanel";
import { type WriteKind, WriteModal } from "./WriteModals";

export type DrawerTab = "outline" | "task" | "lineage" | "artifacts";
/** `diff` is the ephemeral 4th tab opened by the `± N files` pill. */
export type ActiveTab = DrawerTab | "diff";

export const DRAWER_TABS: { id: DrawerTab; label: string; key: string }[] = [
  { id: "outline", label: "Outline", key: "1" },
  { id: "task", label: "Task & Verdicts", key: "2" },
  { id: "lineage", label: "Lineage", key: "3" },
  { id: "artifacts", label: "Artifacts", key: "4" },
];

export const KIND_ICON: Record<ArtifactRef["kind"], string> = {
  markdown: "📝",
  html: "🌐",
  code: "📄",
  image: "🖼",
  binary: "📦",
};

export function ArtifactsPanel({
  artifacts,
  onOpen,
}: {
  artifacts: ArtifactRef[];
  onOpen?: ((a: ArtifactRef) => void) | undefined;
}) {
  if (artifacts.length === 0)
    return <p className="text-xs text-zinc-500">No files written or linked yet.</p>;
  const pinned = artifacts.filter((a) => a.kind === "html" || a.source === "html_block");
  const files = artifacts.filter((a) => !pinned.includes(a));
  return (
    <div data-artifacts className="space-y-1">
      {pinned.length > 0 && (
        <ul data-artifacts-pinned className="space-y-0.5 text-xs">
          {pinned.map((a) => (
            <li key={a.path}>
              <button
                type="button"
                data-artifact-ref={a.path}
                data-artifact-kind={a.kind}
                title={a.source === "html_block" ? "HTML block" : a.path}
                onClick={() => onOpen?.(a)}
                className="flex w-full gap-1 rounded px-1 py-0.5 text-left hover:bg-zinc-800"
              >
                <span aria-hidden>{KIND_ICON[a.kind]}</span>
                <span className="min-w-0 flex-1 truncate text-zinc-200">
                  {a.source === "html_block" ? "HTML block" : a.path}
                </span>
                <span className="shrink-0 text-zinc-500">{a.source}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <FileTree
          onSelect={(path) => {
            const a = files.find((x) => x.path === path);
            if (a) onOpen?.(a);
          }}
          items={files.map((a) => ({
            path: a.path,
            title: a.path,
            attrs: { "data-artifact-ref": a.path, "data-artifact-kind": a.kind },
            icon: <span aria-hidden>{KIND_ICON[a.kind]}</span>,
            trailing: <span className="shrink-0 text-zinc-500">{a.source}</span>,
          }))}
        />
      )}
    </div>
  );
}

const DRAWER_STORE = "mural.thread.drawer";
/** Only the tab persists; the drawer always starts closed. */
export function loadDrawerTab(): DrawerTab {
  try {
    const t = JSON.parse(globalThis.localStorage?.getItem(DRAWER_STORE) ?? "{}").tab;
    return t === "task" || t === "lineage" || t === "artifacts" ? t : "outline";
  } catch {
    return "outline";
  }
}
export function saveDrawerTab(tab: DrawerTab) {
  try {
    globalThis.localStorage?.setItem(DRAWER_STORE, JSON.stringify({ tab }));
  } catch {
    // storage unavailable
  }
}

const INDENT = ["", "pl-3", "pl-6"] as const;

export function OutlinePanel({
  entries,
  activeId,
  onJump,
}: {
  entries: OutlineEntry[];
  activeId?: string | undefined;
  onJump: (e: OutlineEntry) => void;
}) {
  if (entries.length === 0) return <p className="text-xs text-zinc-500">Nothing to outline yet.</p>;
  return (
    <ul data-outline className="space-y-0.5 text-xs">
      {entries.map((e) => (
        <li key={e.id} className={INDENT[e.depth]}>
          <button
            type="button"
            data-outline-entry={e.id}
            aria-current={e.id === activeId}
            onClick={() => onJump(e)}
            className={`flex w-full gap-1 rounded px-1 py-0.5 text-left hover:bg-zinc-800 ${
              e.kind === "error"
                ? "text-red-400"
                : e.kind === "prompt"
                  ? "text-blue-300"
                  : "text-zinc-300"
            } ${e.id === activeId ? "bg-zinc-800" : ""}`}
          >
            <span className="min-w-0 flex-1 truncate">{e.label}</span>
            {e.badge && <span className="shrink-0 text-zinc-500">{e.badge}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

const VERDICT = { confirmed: "✓", refuted: "✗", refused: "∅" } as Record<string, string>;

export const verdictGlyph = (verdict: string): string => VERDICT[verdict.toLowerCase()] ?? "…";

export function TaskPanelBody({
  detail,
  onOpenTask,
}: {
  detail: TaskDetail;
  onOpenTask?: ((taskKey: string) => void) | undefined;
}) {
  const h = "mb-1 mt-3 text-[11px] uppercase tracking-wide text-zinc-500";
  return (
    <div data-task-panel className="text-xs">
      <div className="flex items-center gap-2">
        <span className="font-medium text-zinc-100">{detail.id}</span>
        <span className="rounded border border-zinc-600 px-1">
          {detail.status}/{detail.substate}
        </span>
        <button
          type="button"
          onClick={() => onOpenTask?.(detail.key)}
          className="ml-auto text-blue-300 hover:underline"
        >
          Open full page
        </button>
      </div>
      <p className="mt-1 text-zinc-300">{detail.title}</p>
      {detail.owner && <p className="text-zinc-500">owner {detail.owner}</p>}

      <h3 className={h}>Verdicts</h3>
      {detail.verdicts.length === 0 ? (
        <p className="text-zinc-500">none</p>
      ) : (
        <ul data-verdicts className="space-y-1">
          {detail.verdicts.map((v) => (
            <li key={`${v.delegate}-${v.summary}`}>
              <span className="font-medium">
                {verdictGlyph(v.verdict)} {v.delegate}
              </span>{" "}
              <span className="line-clamp-4 text-zinc-400">{v.summary}</span>
            </li>
          ))}
        </ul>
      )}

      <h3 className={h}>Notes</h3>
      <ul data-notes className="space-y-2">
        {[...detail.notes].reverse().map((n) => (
          <li key={n.seq}>
            <div className="text-zinc-500">
              <span className="rounded bg-zinc-800 px-1">{n.kind}</span> {n.author} · {n.at}
            </div>
            <div className={n.kind === "evidence" ? "" : "line-clamp-6"}>
              <MarkdownBody text={n.text} />
            </div>
          </li>
        ))}
      </ul>

      {detail.delegates.length > 0 && (
        <>
          <h3 className={h}>Delegates</h3>
          <ul data-delegates>
            {detail.delegates.map((d) => (
              <li key={d.callId}>
                {d.agent ?? d.callId} · {d.status}
              </li>
            ))}
          </ul>
        </>
      )}

      {detail.hints.length > 0 && (
        <>
          <h3 className={h}>Hints</h3>
          <ul data-hints className="space-y-1">
            {detail.hints.map((hint) => (
              <li key={hint} className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded bg-zinc-800 px-1">{hint}</code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(hint)}
                  className="rounded border border-zinc-700 px-1 hover:bg-zinc-800"
                >
                  Copy
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function TaskPanel(props: { taskKey: string; onOpenTask?: ((k: string) => void) | undefined }) {
  const p = splitKey(props.taskKey);
  const r = useJson<TaskDetail>(
    p ? `/api/tasks/${encodeURIComponent(p.workstream)}/${encodeURIComponent(p.id)}` : null,
  );
  if (r.state === "loading") return <p className="text-xs text-zinc-500">Loading task…</p>;
  if (r.state === "error")
    return (
      <p role="alert" className="text-xs text-red-400">
        Could not load task: {r.message}
      </p>
    );
  return <TaskPanelBody detail={r.data} onOpenTask={props.onOpenTask} />;
}

const MAX_LINEAGE = 12;

function LineageColumn({
  title,
  nodes,
  onOpen,
}: {
  title: string;
  nodes: LineageNode[];
  onOpen: (n: LineageNode) => void;
}) {
  if (nodes.length === 0) return null;
  return (
    <div data-lineage-group={title}>
      <h3 className="mb-1 mt-3 text-[11px] uppercase tracking-wide text-zinc-500">{title}</h3>
      <ul className="space-y-0.5">
        {nodes.slice(0, MAX_LINEAGE).map((n) => (
          <li key={n.key} style={{ paddingLeft: `${(n.depth - 1) * 12}px` }}>
            <button
              type="button"
              data-lineage-node={n.key}
              title={n.title}
              onClick={() => onOpen(n)}
              className="rounded px-1 py-0.5 text-left hover:bg-zinc-800"
            >
              <span className="text-zinc-500">{n.status} </span>
              {n.id}
            </button>
          </li>
        ))}
        {nodes.length > MAX_LINEAGE && (
          <li className="text-zinc-500">+{nodes.length - MAX_LINEAGE} more</li>
        )}
      </ul>
    </div>
  );
}

export function LineagePanel({
  graph,
  taskKey,
  branchCount = 0,
  onOpenTask,
  onOpenSession,
}: {
  graph: WorkGraph | undefined;
  taskKey: string;
  branchCount?: number;
  onOpenTask?: ((k: string) => void) | undefined;
  onOpenSession?: ((k: string) => void) | undefined;
}) {
  if (!graph) return <p className="text-xs text-zinc-500">Loading graph…</p>;
  const m = buildLineage(graph, taskKey);
  const open = (n: LineageNode) =>
    n.sessionKey ? onOpenSession?.(n.sessionKey) : onOpenTask?.(n.key);
  return (
    <div data-lineage className="text-xs">
      <LineageColumn title="ancestors" nodes={m.ancestors} onOpen={open} />
      <div
        data-lineage-focus
        className="mt-3 rounded border border-blue-400/50 px-2 py-1 text-zinc-100"
      >
        {taskKey.split("/").pop()}
      </div>
      <LineageColumn title="siblings" nodes={m.siblings} onOpen={open} />
      <LineageColumn title="children" nodes={m.children} onOpen={open} />
      <p className="mt-3 text-zinc-500">
        {branchCount} branch point{branchCount === 1 ? "" : "s"}
      </p>
    </div>
  );
}

/** On-demand right drawer. Closed = renders nothing (no DOM, no fetches). */
export function ThreadDrawer({
  open,
  tab,
  onTab,
  onClose,
  outline,
  activeOutlineId,
  onJump,
  taskKey,
  graph,
  branchCount,
  diff,
  onOpenTask,
  onOpenSession,
  artifacts,
  onOpenArtifact,
  onBack,
}: {
  open: boolean;
  tab: ActiveTab;
  onTab: (t: DrawerTab) => void;
  onClose: () => void;
  onBack?: (() => void) | undefined;
  outline: OutlineEntry[];
  activeOutlineId?: string | undefined;
  onJump: (e: OutlineEntry) => void;
  taskKey: string | null;
  graph: WorkGraph | undefined;
  branchCount?: number;
  /** Content of the ephemeral Diff tab. */
  diff?: ReactNode;
  onOpenTask?: ((k: string) => void) | undefined;
  onOpenSession?: ((k: string) => void) | undefined;
  artifacts?: ArtifactRef[];
  onOpenArtifact?: ((a: ArtifactRef) => void) | undefined;
}) {
  if (!open) return null;
  const wide = tab === "diff";
  const tabs = (
    <div role="tablist" className="flex items-center gap-1 text-xs">
      {wide ? (
        <>
          <span className="font-medium text-zinc-200">Diff</span>
          <button
            type="button"
            onClick={() => onTab("outline")}
            className="text-zinc-400 hover:underline"
          >
            ← back
          </button>
        </>
      ) : (
        DRAWER_TABS.map((t) => {
          const disabled = (t.id === "task" || t.id === "lineage") && !taskKey;
          return (
            <button
              type="button"
              role="tab"
              key={t.id}
              aria-selected={tab === t.id}
              disabled={disabled}
              title={disabled ? "Not bound to a task" : `${t.label} (${t.key})`}
              onClick={() => onTab(t.id)}
              className={`rounded px-1.5 py-0.5 disabled:opacity-40 ${tab === t.id ? "bg-zinc-700 text-zinc-100" : "text-zinc-400 hover:bg-zinc-800"}`}
            >
              {t.label}
            </button>
          );
        })
      )}
    </div>
  );
  return (
    <div data-thread-drawer data-tab={tab} className="contents">
      <ResizablePanel
        label="Thread drawer"
        storageKey={wide ? "worktree-diff" : "thread-drawer"}
        defaultWidth={wide ? 560 : 360}
        title={tabs}
        onClose={onClose}
        onBack={onBack}
      >
        <div className="h-full min-h-0 overflow-y-auto p-2">
          {tab === "outline" && (
            <OutlinePanel entries={outline} activeId={activeOutlineId} onJump={onJump} />
          )}
          {tab === "task" && taskKey && <TaskPanel taskKey={taskKey} onOpenTask={onOpenTask} />}
          {tab === "lineage" && taskKey && (
            <LineagePanel
              graph={graph}
              taskKey={taskKey}
              branchCount={branchCount ?? 0}
              onOpenTask={onOpenTask}
              onOpenSession={onOpenSession}
            />
          )}
          {tab === "artifacts" && (
            <ArtifactsPanel artifacts={artifacts ?? []} onOpen={onOpenArtifact} />
          )}
          {tab === "diff" && diff}
        </div>
      </ResizablePanel>
    </div>
  );
}

/** `…` Thread Actions menu: renders the single THREAD_ACTIONS registry (v0.4.0 Fork/Split seam). */
export function ThreadActionsMenu({
  context,
  onComment,
  onFork,
  copyText,
  defaultOpen = false,
  post,
}: {
  context: ThreadActionContext;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
  onComment?: (() => void) | undefined;
  onFork?: (() => void) | undefined;
  /** Markdown for the "Copy turn" item. */
  copyText?: string | undefined;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [write, setWrite] = useState<WriteKind | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // Esc (when topmost) or clicking outside closes only the menu.
  useDismiss(open, root, () => setOpen(false));
  return (
    <div ref={root} className="relative" data-thread-actions>
      <button
        type="button"
        aria-label="Thread actions"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
      >
        …
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1 w-52 rounded border border-zinc-600 bg-zinc-900 p-1 text-xs shadow-xl"
        >
          {onComment && (
            <button
              type="button"
              role="menuitem"
              data-action="comment-turn"
              onClick={() => {
                setOpen(false);
                onComment();
              }}
              className="mb-1 flex w-full items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-left font-medium text-amber-200 hover:bg-amber-500/25"
            >
              <span aria-hidden="true">💬</span>
              <span>Comment</span>
            </button>
          )}
          {copyText !== undefined && (
            <CopyButton
              role="menuitem"
              text={copyText}
              label="Copy turn"
              showLabel
              className="mb-1 flex w-full !px-2 !py-1 !text-xs text-left text-zinc-200"
            />
          )}
          {THREAD_ACTIONS.map((a) => {
            const en = a.enabled(context);
            const unavailable = en.ok
              ? a.id === "fork_branch" && !onFork
                ? "No transcript entry to fork from"
                : undefined
              : en.reason;
            return (
              <button
                type="button"
                role="menuitem"
                key={a.id}
                data-action-id={a.id}
                disabled={unavailable !== undefined}
                title={unavailable}
                onClick={() => {
                  if (a.id === "fork_branch") onFork?.();
                  else if (a.write) setWrite(a.write);
                  else void a.run?.(context);
                  setOpen(false);
                }}
                className="block w-full rounded px-2 py-1 text-left hover:bg-zinc-800 disabled:opacity-40"
              >
                {a.label}
              </button>
            );
          })}
        </div>
      )}
      {write && (
        <WriteModal
          kind={write}
          context={writeContext(context)}
          onClose={() => setWrite(null)}
          {...(post ? { post } : {})}
        />
      )}
    </div>
  );
}
