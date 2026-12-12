import type { ConversationTree, TurnNode } from "../../shared/types";

/** Root → leaf node ids (the linear path viewed for one `/tree` leaf). */
export function pathTo(tree: ConversationTree, leafId: string | null): TurnNode[] {
  const out: TurnNode[] = [];
  const seen = new Set<string>();
  for (let id = leafId; id && !seen.has(id); ) {
    seen.add(id);
    const n = tree.nodes[id];
    if (!n) break;
    out.unshift(n);
    id = n.parentId;
  }
  return out;
}

/** Fallback leaf when activeLeafId is null: last node in insertion order. */
export function defaultLeaf(tree: ConversationTree): string | null {
  if (tree.activeLeafId) return tree.activeLeafId;
  const ids = Object.keys(tree.nodes);
  return ids[ids.length - 1] ?? null;
}

export function turnText(n: TurnNode): string {
  return [
    n.text,
    ...n.headings,
    ...n.toolCalls.flatMap((t) => [
      t.name,
      t.summary,
      t.input,
      t.output,
      ...(t.diffs ?? []).flatMap((d) => [d.path, d.hunks]),
    ]),
    n.settledDelegate?.summary,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Inline `/` search: case-insensitive substring over turns and tool calls. */
export function turnMatches(n: TurnNode, q: string): boolean {
  const s = q.trim().toLowerCase();
  return !s || turnText(n).toLowerCase().includes(s);
}

/** data:/http(s): as is; local paths → /api/assets; blobId → session blob endpoint. */
export function imageSrc(
  img: { src?: string | undefined; blobId?: string | undefined },
  sessionKey: string,
  nodeId: string,
  index: number,
): string | undefined {
  if (img.blobId)
    return `/api/sessions/${encodeURIComponent(sessionKey)}/blob/${encodeURIComponent(nodeId)}/${index}`;
  return assetSrc(img.src);
}

export function assetSrc(src: string | undefined): string | undefined {
  if (!src) return undefined;
  if (/^(data:image\/|https?:\/\/|\/api\/)/i.test(src)) return src;
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^file:/i.test(src)) return undefined; // javascript:, etc.
  return `/api/assets?path=${encodeURIComponent(src.replace(/^file:\/\//i, ""))}`;
}

/** Which overlay a bare Escape closes inside a thread (innermost first); null = let App handle it. */
export function escapeOverlay(o: {
  menuOpen: boolean;
  drawerOpen: boolean;
  tab: string;
}): "menu" | "diff" | "drawer" | null {
  if (o.menuOpen) return "menu";
  if (o.drawerOpen) return o.tab === "diff" ? "diff" : "drawer";
  return null;
}

/** Provenance anchors are `<entryId>` or `<entryId>:<toolCallId>`; the entry id names the turn. */
export const entryIdOf = (turnOrAnchor: string): string =>
  turnOrAnchor.split(":")[0] ?? turnOrAnchor;

/**
 * `?turn=` on a non-viewed `/tree` branch: a leaf whose path contains `turnId`, or null when
 * the turn is unknown or already on the viewed path. Prefers the active leaf, else the latest.
 */
export function leafForTurn(
  tree: ConversationTree,
  anchor: string,
  viewLeaf: string | null,
): string | null {
  const turnId = entryIdOf(anchor);
  if (!tree.nodes[turnId] || pathTo(tree, viewLeaf).some((n) => n.id === turnId)) return null;
  const ids = Object.keys(tree.nodes);
  const parents = new Set(ids.map((id) => tree.nodes[id]?.parentId));
  const leaves = ids.filter(
    (id) => !parents.has(id) && pathTo(tree, id).some((n) => n.id === turnId),
  );
  const active = tree.activeLeafId;
  return active && leaves.includes(active) ? active : (leaves[leaves.length - 1] ?? null);
}

/** `/` focuses the thread search and keeps the key from reaching outer (Goal roster) handlers. */
export function focusSearchOnSlash(
  e: { preventDefault(): void; stopPropagation(): void },
  input: { focus(): void } | null,
) {
  e.preventDefault();
  e.stopPropagation();
  input?.focus();
}
