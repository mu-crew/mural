// `R` relay (spec §2.5 "relayed by mural", §3): mural sends a digest of chosen results to the
// asking thread. Nothing is recorded as a return: the only receipt is the digest observed in
// the target transcript, recognised by its line-1 sentinel. That is a mural convention inside
// free text (anyone could type it), so the mark is drawn dashed and labelled, never as `⇠`.
import type { ConversationTree } from "./types.js";

export const RELAY_RECEIPT = "mural-convention:relay (observed in transcript)";
const HEAD = /^RELAY \[v1\] by mural id=([A-Za-z0-9_-]{4,64})$/;
/** Per-result cap: a 28K report is relayed as an excerpt, never silently cut. */
export const RELAY_ITEM_MAX = 8000;

export interface RelayItem {
  /** Immutable candidate ref (`thread:pi:<uuid>@<entry>`, `task:`, `delegate:` …). */
  ref: string;
  /** Where the text was read: "report", "close note", "answer at entry a2" … */
  from: string;
  text: string;
}

export function formatRelay(id: string, items: RelayItem[], context?: string): string {
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) throw new Error(`bad relay id: ${id}`);
  const out = [
    `RELAY [v1] by mural id=${id}`,
    "Results relayed to you by mural for the user. Not recorded as a return; nothing was written to mu.",
  ];
  if (context) out.push(context);
  for (const it of items) {
    const t = it.text.trim();
    const cut = t.length > RELAY_ITEM_MAX;
    out.push(
      "",
      `## ${it.ref} · ${it.from}`,
      cut
        ? `${t.slice(0, RELAY_ITEM_MAX)}\n[excerpt: first ${RELAY_ITEM_MAX} of ${t.length} chars]`
        : t,
    );
  }
  return out.join("\n");
}

/** The relay id when line 1 is the exact sentinel; null for any other text. */
export function relayIdOf(text: string): string | null {
  const first = text.replace(/^\s+/, "").split("\n", 1)[0] ?? "";
  return HEAD.exec(first.trimEnd())?.[1] ?? null;
}

/**
 * Latest assistant answer at or above `from` (an immutable ref's entry), else on the active
 * branch (walk up from the active leaf). An entry the transcript lacks has no answer.
 * A fork's history up to its fork point (`forkedFrom.nodeId`) is the parent's, copied: the
 * walk stops there, so an arm that has not answered yet has no answer. A fork whose own branch
 * starts at the root (`forkedFrom.atRoot`, before prompt 1) inherits nothing on that branch.
 */
export function latestAnswerNode(
  t: Pick<ConversationTree, "activeLeafId" | "nodes" | "forkedFrom">,
  from?: string,
): { id: string; text: string } | null {
  const inherited = new Set<string>();
  for (
    let id = t.forkedFrom?.nodeId;
    id && !inherited.has(id);
    id = t.nodes[id]?.parentId ?? undefined
  )
    inherited.add(id);
  const start = from ?? t.activeLeafId;
  for (let n = start ? t.nodes[start] : undefined; n && !inherited.has(n.id); ) {
    if (n.role === "assistant" && !n.retracted && n.text.trim()) return { id: n.id, text: n.text };
    n = n.parentId ? t.nodes[n.parentId] : undefined;
  }
  return null;
}
