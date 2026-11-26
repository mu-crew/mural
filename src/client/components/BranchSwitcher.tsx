import { useState } from "react";
import type { ConversationTree } from "../../shared/types";

export interface BranchOption {
  nodeId: string;
  pointLabel: string;
  leafId: string;
  leafLabel: string;
  active: boolean;
  viewing: boolean;
}

const words = (s: string, n = 8) => s.trim().split(/\s+/).slice(0, n).join(" ") || "(empty)";

/** Branch points only (nodes with >1 child leaf path), as selectable leaves. */
export function branchOptions(tree: ConversationTree, viewLeafId: string | null): BranchOption[] {
  return tree.branchPoints.flatMap((bp) => {
    const point = tree.nodes[bp.nodeId];
    return bp.leafIds.map((leafId) => ({
      nodeId: bp.nodeId,
      pointLabel: bp.label ?? words(point?.text ?? bp.nodeId),
      leafId,
      leafLabel: words(tree.nodes[leafId]?.text ?? leafId),
      active: leafId === tree.activeLeafId,
      viewing: leafId === viewLeafId,
    }));
  });
}

interface Props {
  tree: ConversationTree;
  viewLeafId: string | null;
  onSelect: (leafId: string) => void;
  defaultOpen?: boolean;
}

/** Read-only `/tree` navigator: switches what is *viewed*, never the agent's active branch. */
export function BranchSwitcher({ tree, viewLeafId, onSelect, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const opts = branchOptions(tree, viewLeafId);
  if (opts.length === 0) return null;
  const groups = new Map<string, BranchOption[]>();
  for (const o of opts) groups.set(o.nodeId, [...(groups.get(o.nodeId) ?? []), o]);
  return (
    <div className="relative" data-branch-switcher>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded border border-zinc-600 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
      >
        ⎇ {tree.branchPoints.length} branch point{tree.branchPoints.length === 1 ? "" : "s"}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-1 w-96 rounded border border-zinc-600 bg-zinc-900 p-2 text-xs shadow-xl"
        >
          <p className="mb-2 text-zinc-500">
            Read-only view. The agent stays on its active branch.
          </p>
          {[...groups.entries()].map(([nodeId, list]) => (
            <div key={nodeId} className="mb-2" data-branch-point={nodeId}>
              <div className="text-zinc-400">at “{list[0]?.pointLabel}”</div>
              {list.map((o) => (
                <button
                  type="button"
                  role="menuitem"
                  key={o.leafId}
                  data-leaf={o.leafId}
                  onClick={() => {
                    onSelect(o.leafId);
                    setOpen(false);
                  }}
                  className={`block w-full truncate rounded px-2 py-1 text-left hover:bg-zinc-800 ${o.viewing ? "bg-zinc-800 text-white" : "text-zinc-300"}`}
                >
                  {o.viewing ? "● " : "○ "}
                  {o.leafLabel}
                  {o.active && <span className="ml-2 text-green-400">active</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
