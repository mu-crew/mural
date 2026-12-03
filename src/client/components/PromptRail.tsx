import { useEffect, useState } from "react";
import type { ConversationTree } from "../../shared/types";
import { modalOpen } from "../lib/keys";
import { escapeLayerOpen, useEscapeCapture } from "../lib/useEscapeCapture";
import { WRITE_LABEL, type WriteKind, WriteModal } from "./WriteModals";

export interface BranchChoice {
  leafId: string;
  preview: string;
  isActive: boolean;
  isCurrent: boolean;
}

export interface PromptMarker {
  id: string;
  index: number;
  preview: string;
  /** `/tree` branches starting at this prompt (0 = none). */
  branches: number;
  /** Selectable branches at this fork point (for switching directly from the rail). */
  choices: BranchChoice[];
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

function branchChoicesFor(
  tree: ConversationTree,
  nodeId: string,
  parentId: string | null,
  viewLeafId: string | null,
): BranchChoice[] {
  const bp =
    tree.branchPoints.find((x) => x.nodeId === nodeId) ??
    (parentId ? tree.branchPoints.find((x) => x.nodeId === parentId) : undefined);
  if (!bp || bp.leafIds.length < 2) return [];
  const currentLeaf = viewLeafId ?? tree.activeLeafId;
  return bp.leafIds.map((leafId) => {
    const p = pathTo(tree, leafId);
    const bpIdx = p.indexOf(bp.nodeId);
    const firstAfter =
      p
        .slice(bpIdx >= 0 ? bpIdx + 1 : 0)
        .map((id) => tree.nodes[id])
        .find((x) => x?.role === "user") ?? tree.nodes[leafId];
    return {
      leafId,
      preview: preview(firstAfter?.text ?? leafId),
      isActive: leafId === tree.activeLeafId,
      isCurrent: leafId === currentLeaf,
    };
  });
}

/** One marker per user prompt on the viewed path. */
export function promptMarkers(tree: ConversationTree, viewLeafId: string | null): PromptMarker[] {
  const activePath = new Set(pathTo(tree, tree.activeLeafId));
  return pathTo(tree, viewLeafId ?? tree.activeLeafId)
    .map((id) => tree.nodes[id])
    .filter((n) => n?.role === "user" && !n.retracted)
    .map((n, index) => {
      const node = n as NonNullable<typeof n>;
      const choices = branchChoicesFor(tree, node.id, node.parentId, viewLeafId);
      const siblings = Object.values(tree.nodes).filter(
        (x) => x.role === "user" && x.parentId === node.parentId,
      ).length;
      return {
        id: node.id,
        index,
        preview: preview(node.text),
        branches: choices.length || (siblings > 1 ? siblings : 0),
        choices,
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
  onSelectBranch?: (leafId: string) => void;
  /** Fork from a prompt (pi: before it); `f` with its ⋯ menu open does the same. */
  onFork?: (entryId: string) => void;
  /** Identity for the write loop (Promote / Split / Accept from a prompt). */
  sessionKey?: string;
  workstream?: string | null;
  /** Task id this thread works on; defaults the goal/parent fields. */
  taskId?: string | null;
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Slim scrollback rail: one marker per user prompt; `[` / `]` step prev/next prompt; clicking `⎇ n` switches branches. */
export function PromptRail({
  tree,
  viewLeafId,
  currentTurnId,
  onJump,
  onSelectBranch,
  onFork,
  sessionKey = tree.sessionKey,
  workstream,
  taskId,
}: Props) {
  const [write, setWrite] = useState<{ kind: WriteKind; marker: PromptMarker } | null>(null);
  const markers = promptMarkers(tree, viewLeafId);
  const [menu, setMenu] = useState<string | null>(null);
  const [forkOpen, setForkOpen] = useState<string | null>(null);
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 0, right: 0 });
  const place = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setPos({ top: r.top, right: Math.max(0, window.innerWidth - r.left + 4) });
  };
  // A popover is an Esc layer only while its marker still renders (a live refresh can drop it).
  const popOpen =
    markers.length > 0 &&
    ((forkOpen !== null &&
      markers.some((m) => m.id === forkOpen && m.choices.length > 1) &&
      !!onSelectBranch) ||
      (menu !== null && markers.some((m) => m.id === menu)));
  const closePops = () => {
    setForkOpen(null);
    setMenu(null);
  };
  useEscapeCapture(popOpen, closePops);
  useEffect(() => {
    if (!popOpen) return;
    const down = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-prompt-anchor]")) {
        setForkOpen(null);
        setMenu(null);
      }
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [popOpen]);
  const ids = markers.map((m) => m.id).join("\0");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ids` stands in for `markers`
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || typing(e.target) || modalOpen()) return;
      // `f` inside a prompt's open ⋯ menu (an Esc layer every view key stands down behind).
      if (e.key === "f" && menu !== null && onFork && markers.some((m) => m.id === menu)) {
        e.preventDefault();
        setMenu(null);
        onFork(menu);
        return;
      }
      if (escapeLayerOpen()) return;
      const dir = e.key === "[" ? -1 : e.key === "]" ? 1 : 0;
      if (!dir) return;
      const id = stepPrompt(markers, currentTurnId, dir);
      if (id) onJump(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ids, currentTurnId, onJump, menu, onFork]);
  if (markers.length === 0) return null;
  return (
    <nav
      aria-label="Prompt rail"
      data-prompt-rail
      className="relative flex w-12 shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-l border-zinc-800 py-2"
    >
      {markers.map((m) => (
        <div key={m.id} className="group relative pl-4" data-prompt-anchor={m.id}>
          <button
            type="button"
            title={m.preview}
            aria-label={`Prompt ${m.index + 1}: ${m.preview}`}
            aria-current={m.id === currentTurnId ? "true" : undefined}
            data-active-path={m.active ? "true" : undefined}
            onClick={(e) => {
              onJump(m.id);
              place(e.currentTarget);
              // One popover at a time: the ⎇ branch list never stacks over a ⋯ menu.
              setMenu(null);
              if (m.choices.length > 1 && onSelectBranch) {
                setForkOpen((cur) => (cur === m.id ? null : m.id));
              } else {
                setForkOpen(null);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              place(e.currentTarget);
              setForkOpen(null);
              setMenu(menu === m.id ? null : m.id);
            }}
            className={`flex h-6 min-w-6 items-center justify-center rounded px-1 text-[11px] ${
              m.id === currentTurnId
                ? "bg-sky-500 font-semibold text-zinc-950"
                : m.branches > 0
                  ? "border border-violet-500/60 bg-violet-950/60 text-violet-200 hover:bg-violet-900/60"
                  : m.active
                    ? "bg-zinc-600 text-zinc-100"
                    : "bg-zinc-800 text-zinc-500"
            }`}
          >
            {m.branches > 0 ? `⎇ ${m.branches}` : "•"}
          </button>
          {forkOpen === m.id && m.choices.length > 1 && onSelectBranch && (
            <div
              role="menu"
              data-fork-popover={m.id}
              style={{ top: pos.top, right: pos.right }}
              className="fixed z-30 w-72 rounded-md border border-violet-500/50 bg-[#14161c] p-2 text-xs shadow-xl"
            >
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-violet-300">
                <span>⎇ Follow branch ({m.choices.length})</span>
                <button
                  type="button"
                  onClick={() => setForkOpen(null)}
                  className="text-zinc-500 hover:text-zinc-200"
                >
                  ✕
                </button>
              </div>
              <ul className="space-y-1">
                {m.choices.map((ch, idx) => (
                  <li key={ch.leafId}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBranch(ch.leafId);
                        setForkOpen(null);
                      }}
                      className={`flex w-full items-start gap-1.5 rounded border px-2 py-1.5 text-left ${
                        ch.isCurrent
                          ? "border-sky-500/60 bg-sky-500/15 text-sky-100"
                          : "border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-800"
                      }`}
                    >
                      <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                        #{idx + 1}
                      </span>
                      <span className="min-w-0 flex-1 line-clamp-2">{ch.preview}</span>
                      {ch.isActive && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1 text-[10px] text-emerald-300">
                          live
                        </span>
                      )}
                      {ch.isCurrent && <span className="shrink-0 text-[10px] text-sky-300">●</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            aria-label="Prompt actions"
            aria-haspopup="menu"
            aria-expanded={menu === m.id}
            onClick={(e) => {
              place(e.currentTarget);
              setForkOpen(null);
              setMenu(menu === m.id ? null : m.id);
            }}
            className="absolute left-0 top-0 h-6 w-4 rounded text-xs text-zinc-400 hover:bg-zinc-700 hover:text-white focus-visible:outline focus-visible:outline-sky-400"
          >
            ⋯
          </button>
          {menu === m.id && (
            <div
              role="menu"
              style={{ top: pos.top, right: pos.right }}
              className="fixed z-20 w-52 rounded border border-zinc-600 bg-zinc-900 p-1 text-xs shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                data-rail-fork
                disabled={!onFork}
                title={
                  onFork
                    ? "Fork new arms that re-ask from just before this prompt (f)"
                    : "Forking from a prompt requires a pi conversation"
                }
                onClick={() => {
                  setMenu(null);
                  onFork?.(m.id);
                }}
                className="block w-full rounded px-2 py-1 text-left hover:bg-zinc-800 disabled:opacity-40"
              >
                ⑂ Fork from here <span className="text-zinc-500">f</span>
              </button>
              {(["promote", "split", "accept"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="menuitem"
                  data-write={k}
                  disabled={!workstream}
                  title={workstream ? undefined : "This thread is not bound to a workstream"}
                  onClick={() => {
                    setWrite({ kind: k, marker: m });
                    setMenu(null);
                  }}
                  className="block w-full rounded px-2 py-1 text-left hover:bg-zinc-800 disabled:opacity-40"
                >
                  {WRITE_LABEL[k]}
                </button>
              ))}
            </div>
          )}
          <div className="pointer-events-none absolute right-full top-0 z-10 mr-1 hidden w-64 rounded border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-300 group-hover:block">
            {m.preview}
          </div>
        </div>
      ))}
      {write && (
        <WriteModal
          kind={write.kind}
          onClose={() => setWrite(null)}
          context={{
            workstream: workstream ?? undefined,
            goal: taskId ?? undefined,
            parent: taskId ?? undefined,
            source: `${sessionKey} @ ${write.marker.id}`,
            title: write.kind === "promote" ? write.marker.preview.slice(0, 80) : undefined,
          }}
        />
      )}
    </nav>
  );
}
