import { useEffect, useState } from "react";
import type { ConversationTree } from "../../shared/types";

export interface PromptMarker {
  id: string;
  index: number;
  preview: string;
  /** `/tree` branches starting at this prompt (0 = none). */
  branches: number;
  /** On the agent's active path. */
  active: boolean;
}

const preview = (s: string) => {
  const t = s.trim().replace(/\s+/g, " ");
  return t.length > 120 ? `${t.slice(0, 119)}…` : t || "(empty)";
};

function pathTo(tree: ConversationTree, leafId: string | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let id = leafId; id && !seen.has(id); id = tree.nodes[id]?.parentId ?? null) {
    seen.add(id);
    out.push(id);
  }
  return out.reverse();
}

/** One marker per user prompt on the viewed path. */
export function promptMarkers(tree: ConversationTree, viewLeafId: string | null): PromptMarker[] {
  const activePath = new Set(pathTo(tree, tree.activeLeafId));
  return pathTo(tree, viewLeafId ?? tree.activeLeafId)
    .map((id) => tree.nodes[id])
    .filter((n) => n?.role === "user" && !n.retracted)
    .map((n, index) => {
      const node = n as NonNullable<typeof n>;
      const own = tree.branchPoints.find((bp) => bp.nodeId === node.id)?.leafIds.length ?? 0;
      const siblings = Object.values(tree.nodes).filter(
        (x) => x.role === "user" && x.parentId === node.parentId,
      ).length;
      return {
        id: node.id,
        index,
        preview: preview(node.text),
        branches: own || (siblings > 1 ? siblings : 0),
        active: activePath.has(node.id),
      };
    });
}

/** Previous/next prompt relative to `currentId` (no current: first for next, last for prev). */
export function stepPrompt(
  markers: PromptMarker[],
  currentId: string | null | undefined,
  dir: 1 | -1,
): string | null {
  if (markers.length === 0) return null;
  const i = markers.findIndex((m) => m.id === currentId);
  if (i < 0) return (dir === 1 ? markers[0] : markers[markers.length - 1])?.id ?? null;
  return markers[Math.min(markers.length - 1, Math.max(0, i + dir))]?.id ?? null;
}

interface Props {
  tree: ConversationTree;
  viewLeafId: string | null;
  currentTurnId?: string | null;
  onJump: (turnId: string) => void;
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Slim scrollback rail: one marker per user prompt; `[` / `]` step prev/next prompt. */
export function PromptRail({ tree, viewLeafId, currentTurnId, onJump }: Props) {
  const markers = promptMarkers(tree, viewLeafId);
  const [menu, setMenu] = useState<string | null>(null);
  const ids = markers.map((m) => m.id).join("\0");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ids` stands in for `markers`
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || typing(e.target)) return;
      const dir = e.key === "[" ? -1 : e.key === "]" ? 1 : 0;
      if (!dir) return;
      const id = stepPrompt(markers, currentTurnId, dir);
      if (id) onJump(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ids, currentTurnId, onJump]);
  if (markers.length === 0) return null;
  return (
    <nav
      aria-label="Prompt rail"
      data-prompt-rail
      className="flex w-8 shrink-0 flex-col items-center gap-1 overflow-y-auto border-l border-zinc-800 py-2"
    >
      {markers.map((m) => (
        <div key={m.id} className="group relative" data-prompt-anchor={m.id}>
          <button
            type="button"
            title={m.preview}
            aria-label={`Prompt ${m.index + 1}: ${m.preview}`}
            aria-current={m.id === currentTurnId ? "true" : undefined}
            data-active-path={m.active ? "true" : undefined}
            onClick={() => onJump(m.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(menu === m.id ? null : m.id);
            }}
            className={`flex h-5 min-w-5 items-center justify-center rounded text-[10px] ${
              m.id === currentTurnId
                ? "bg-sky-500 text-zinc-950"
                : m.active
                  ? "bg-zinc-600 text-zinc-100"
                  : "bg-zinc-800 text-zinc-500"
            }`}
          >
            {m.branches > 0 ? `⎇ ${m.branches}` : "•"}
          </button>
          <button
            type="button"
            aria-label="Prompt actions"
            aria-haspopup="menu"
            aria-expanded={menu === m.id}
            onClick={() => setMenu(menu === m.id ? null : m.id)}
            className="absolute -left-4 top-0 hidden h-5 w-4 text-[10px] text-zinc-500 group-hover:block"
          >
            ⋯
          </button>
          {menu === m.id && (
            <div
              role="menu"
              className="absolute right-full top-0 z-20 mr-1 w-52 rounded border border-zinc-600 bg-zinc-900 p-1 text-xs shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                disabled
                title="Arrives in v0.4.0"
                className="w-full cursor-not-allowed rounded px-2 py-1 text-left text-zinc-500"
              >
                Fork from here (v0.4.0)
              </button>
            </div>
          )}
          <div className="pointer-events-none absolute right-full top-0 z-10 mr-1 hidden w-64 rounded border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-300 group-hover:block">
            {m.preview}
          </div>
        </div>
      ))}
    </nav>
  );
}
