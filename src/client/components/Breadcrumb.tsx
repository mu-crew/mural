import type { AgentPlacement } from "../../shared/types";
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
  onOpenGraph?: ((workstream: string) => void) | undefined;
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
