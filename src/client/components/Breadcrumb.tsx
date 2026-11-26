import type { AgentPlacement, SessionBinding } from "../../shared/types";
import type { DagContext, DagLink } from "../lib/dag-context";
import { PlacementBadge } from "./Badges";

export interface Crumbs {
  workstream: string;
  upstream?: string[];
  current: string;
  unblocks?: number;
}

/** Slim macro breadcrumb: workstream › upstream › current › unblocks N. */
export function BreadcrumbBar({
  crumbs,
  placement,
  onOpenTask,
  onOpenGraph,
  children,
}: {
  crumbs?: Crumbs | undefined;
  placement?: AgentPlacement | undefined;
  onOpenTask?: ((taskKey: string) => void) | undefined;
  onOpenGraph?: ((workstream: string, focus?: string) => void) | undefined;
  children?: React.ReactNode;
}) {
  const link = "hover:underline";
  return (
    <nav
      aria-label="Breadcrumb"
      data-breadcrumb
      className="flex items-center gap-2 border-b border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-400"
    >
      {crumbs ? (
        <>
          <button type="button" className={link} onClick={() => onOpenGraph?.(crumbs.workstream)}>
            {crumbs.workstream}
          </button>
          {crumbs.upstream?.map((u) => (
            <span key={u} className="flex gap-2">
              <span>›</span>
              <button type="button" className={link} onClick={() => onOpenTask?.(u)}>
                {u}
              </button>
            </span>
          ))}
          <span>›</span>
          <span className="text-zinc-100">{crumbs.current}</span>
          {crumbs.unblocks !== undefined && crumbs.unblocks > 0 && (
            <>
              <span>›</span>
              <span>unblocks {crumbs.unblocks}</span>
            </>
          )}
        </>
      ) : (
        <span>standalone session</span>
      )}
      <span className="ml-auto flex items-center gap-2">
        <PlacementBadge placement={placement} />
        {children}
      </span>
    </nav>
  );
}

const STATUS_TONE: Record<string, string> = {
  running: "text-blue-300 border-blue-400/40",
  working: "text-blue-300 border-blue-400/40",
  open: "text-blue-300 border-blue-400/40",
  blocked: "text-orange-400 border-orange-400/40",
  closed: "text-green-400 border-green-400/40",
  done: "text-green-400 border-green-400/40",
  failed: "text-red-400 border-red-400/40",
};
const VERDICT_GLYPH = { confirmed: "✓", refuted: "✗", refused: "∅", pending: "…" } as const;
const pill = "rounded border px-1.5 py-0.5 hover:bg-zinc-800";
const toneOf = (status: string) => STATUS_TONE[status] ?? "text-zinc-300 border-zinc-600";
const MAX_INLINE = 3;

export interface DagStripHandlers {
  onOpenGraph?: ((workstream: string, focus?: string) => void) | undefined;
  onOpenTask?: ((taskKey: string) => void) | undefined;
  onOpenSession?: ((sessionKey: string, binding?: SessionBinding) => void) | undefined;
  /** Opens the Task & Verdicts drawer tab. */
  onOpenTaskDrawer?: (() => void) | undefined;
}

function LinkPills({
  links,
  onOpen,
  max = MAX_INLINE,
}: {
  links: DagLink[];
  onOpen: (l: DagLink) => void;
  max?: number;
}) {
  return (
    <>
      {links.slice(0, max).map((l) => (
        <button
          type="button"
          key={`${l.kind}:${l.key}:${l.sessionKey ?? ""}:${l.label}`}
          data-dag-link={l.key}
          title={l.title}
          onClick={() => onOpen(l)}
          className={`${pill} ${toneOf(l.status)}`}
        >
          {l.verdict && <span aria-hidden>{VERDICT_GLYPH[l.verdict]} </span>}
          {l.label}
        </button>
      ))}
      {links.length > max && (
        <span
          data-dag-overflow
          title={links
            .slice(max)
            .map((l) => l.label)
            .join(", ")}
        >
          +{links.length - max}
        </span>
      )}
    </>
  );
}

/** Rich DAG strip under the breadcrumb: workstream, blockers, task pill, unblocks, delegates, attempts. */
export function DagContextStrip({
  ctx,
  onOpenGraph,
  onOpenTask,
  onOpenSession,
  onOpenTaskDrawer,
}: { ctx: DagContext } & DagStripHandlers) {
  if (!ctx.task) return null;
  const open = (l: DagLink) =>
    l.sessionKey ? onOpenSession?.(l.sessionKey, l.binding) : onOpenTask?.(l.key);
  const task = ctx.task;
  return (
    <div
      data-dag-strip
      className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-zinc-800 bg-zinc-900/60 px-3 py-1 text-xs text-zinc-400"
    >
      {ctx.workstream && (
        <button
          type="button"
          data-dag-workstream
          title="Back to Graph"
          onClick={() => ctx.workstream && onOpenGraph?.(ctx.workstream, task.key)}
          className={`${pill} border-zinc-600 text-zinc-300`}
        >
          ⌂ {ctx.workstream}
        </button>
      )}
      {ctx.blockedBy.length > 0 && (
        <span data-dag-blockers className="flex items-center gap-1">
          <span>← blocked by:</span>
          <LinkPills links={ctx.blockedBy} onOpen={open} />
        </span>
      )}
      <button
        type="button"
        data-dag-task
        title={`${task.title} — open Task & Verdicts (⌘-click: full page)`}
        onClick={(e) => (e.metaKey || e.ctrlKey ? onOpenTask?.(task.key) : onOpenTaskDrawer?.())}
        className={`${pill} ${toneOf(task.status)}`}
      >
        ● {task.status ? `${task.status}${task.substate ? `/${task.substate}` : ""} ` : ""}
        {task.id}
      </button>
      {ctx.unblocks.length > 0 && (
        <details data-dag-unblocks className="relative">
          <summary className={`${pill} cursor-pointer list-none border-zinc-600 text-zinc-300`}>
            unblocks {ctx.unblocks.length}
          </summary>
          <div className="absolute z-20 mt-1 flex max-w-sm flex-wrap gap-1 rounded border border-zinc-600 bg-zinc-900 p-2 shadow-xl">
            <LinkPills links={ctx.unblocks} onOpen={open} max={ctx.unblocks.length} />
          </div>
        </details>
      )}
      {ctx.delegates.length > 0 && (
        <span data-dag-delegates className="flex items-center gap-1">
          <span>⎇ checks:</span>
          <LinkPills links={ctx.delegates} onOpen={open} />
        </span>
      )}
      {ctx.attempts.length > 0 && (
        <span data-dag-attempts className="flex items-center gap-1">
          <span>↺ attempts:</span>
          <LinkPills links={ctx.attempts} onOpen={open} />
        </span>
      )}
    </div>
  );
}
