import { useEffect, useRef, useState } from "react";
import type { ConversationTree, TurnNode } from "../../shared/types";
import { useEscapeCapture } from "../lib/useEscapeCapture";

export interface BranchOption {
  nodeId: string;
  pointLabel: string;
  leafId: string;
  leafLabel: string;
  turns: number;
  active: boolean;
  viewing: boolean;
}

const words = (s: string, n = 10) => {
  const t = s.trim().replace(/\s+/g, " ");
  if (!t) return "";
  const parts = t.split(" ");
  return parts.length > n ? `${parts.slice(0, n).join(" ")}…` : t;
};

function pathTo(tree: ConversationTree, leafId: string): TurnNode[] {
  const out: TurnNode[] = [];
  const seen = new Set<string>();
  for (let id: string | null = leafId; id && !seen.has(id); ) {
    seen.add(id);
    const n: TurnNode | undefined = tree.nodes[id];
    if (!n) break;
    out.push(n);
    id = n.parentId;
  }
  return out.reverse();
}

/** Pick a meaningful human label for a branch: first user prompt after the fork, else last non-empty turn. */
function labelForLeaf(
  tree: ConversationTree,
  bpNodeId: string,
  leafId: string,
): { label: string; turns: number } {
  const p = pathTo(tree, leafId);
  const bpIdx = p.findIndex((n) => n.id === bpNodeId);
  const after = bpIdx >= 0 ? p.slice(bpIdx + 1) : p;
  const firstUserAfter = after.find((n) => n.role === "user" && n.text.trim());
  if (firstUserAfter) return { label: words(firstUserAfter.text), turns: p.length };
  const lastNonEmpty = [...after].reverse().find((n) => n.text.trim());
  if (lastNonEmpty) return { label: words(lastNonEmpty.text), turns: p.length };
  const anyUser = [...p].reverse().find((n) => n.role === "user" && n.text.trim());
  if (anyUser) return { label: words(anyUser.text), turns: p.length };
  const leaf = tree.nodes[leafId];
  const toolSummary = leaf?.toolCalls[0]?.name ? `(${leaf.toolCalls[0].name})` : leafId.slice(0, 8);
  return { label: toolSummary, turns: p.length };
}

/** Deduplicated selectable branch leaves across all branch points (active branch first). */
export function branchOptions(tree: ConversationTree, viewLeafId: string | null): BranchOption[] {
  const byLeaf = new Map<string, BranchOption>();
  for (const bp of tree.branchPoints) {
    const point = tree.nodes[bp.nodeId];
    const pointLabel = bp.label ?? (words(point?.text ?? "") || bp.nodeId.slice(0, 8));
    for (const leafId of bp.leafIds) {
      const { label, turns } = labelForLeaf(tree, bp.nodeId, leafId);
      // Deeper branch point wins so the label reflects the most specific diverging prompt.
      byLeaf.set(leafId, {
        nodeId: bp.nodeId,
        pointLabel,
        leafId,
        leafLabel: label,
        turns,
        active: leafId === tree.activeLeafId,
        viewing: leafId === viewLeafId,
      });
    }
  }
  return [...byLeaf.values()].sort((a, b) => Number(b.active) - Number(a.active));
}

interface Props {
  tree: ConversationTree;
  viewLeafId: string | null;
  onSelect: (leafId: string) => void;
  defaultOpen?: boolean;
}

/** Read-only `/tree` branch switcher: lists unique branches by their diverging user prompt. */
export function BranchSwitcher({ tree, viewLeafId, onSelect, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<HTMLDivElement>(null);
  useEscapeCapture(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  const opts = branchOptions(tree, viewLeafId);
  if (opts.length < 2) return null;
  return (
    <div ref={root} className="relative" data-branch-switcher>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded border border-violet-500/50 bg-violet-950/40 px-2 py-0.5 text-xs text-violet-200 hover:bg-violet-900/50"
      >
        ⎇ {opts.length} branches
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1 w-96 rounded border border-zinc-600 bg-[#14161c] p-2 text-xs shadow-xl"
        >
          <p className="mb-2 text-[11px] text-zinc-500">
            Switch viewed branch (read-only; agent stays on live branch).
          </p>
          <ul className="space-y-1">
            {opts.map((o, idx) => (
              <li key={o.leafId} data-branch-point={o.nodeId}>
                <button
                  type="button"
                  role="menuitem"
                  data-leaf={o.leafId}
                  onClick={() => {
                    onSelect(o.leafId);
                    setOpen(false);
                  }}
                  className={`flex w-full items-start gap-2 rounded border px-2 py-1.5 text-left ${
                    o.viewing
                      ? "border-sky-500/60 bg-sky-500/15 text-sky-100"
                      : "border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-800"
                  }`}
                >
                  <span className="shrink-0 font-mono text-[10px] text-zinc-500">#{idx + 1}</span>
                  <span className="min-w-0 flex-1 line-clamp-2">{o.leafLabel}</span>
                  <span className="shrink-0 font-mono text-[10px] text-zinc-500">{o.turns}t</span>
                  {o.active && (
                    <span className="shrink-0 rounded bg-emerald-500/20 px-1 text-[10px] text-emerald-300">
                      live
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
