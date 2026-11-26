import type { ConversationTree, ToolCall, TurnNode } from "../../shared/types";
import { type FileRef, splitLinks } from "./links";

// Local until the server worker's shared types land; reconcile at merge.
export interface FileInfo {
  path: string;
  kind: "markdown" | "html" | "code" | "image" | "binary";
  lang?: string;
  size: number;
  mime: string;
  text?: string;
  truncated: boolean;
  rawUrl: string;
}

export interface ArtifactRef {
  path: string;
  kind: FileInfo["kind"];
  source: "write" | "edit" | "read" | "link" | "html_block";
  turnId: string;
}

export type PreviewTarget =
  | ({ type: "file" } & FileRef)
  | { type: "html"; html: string; title?: string | undefined };

export const HTML_BLOCK_PREFIX = "html-block:";

const EXT_KIND: [RegExp, FileInfo["kind"]][] = [
  [/\.(md|markdown)$/i, "markdown"],
  [/\.html?$/i, "html"],
  [/\.(png|jpe?g|gif|webp|svg)$/i, "image"],
  [/\.(lock|log|csv|jsonl)$/i, "code"],
];

/** Best-effort kind from the extension (the server's FileInfo.kind is authoritative once loaded). */
export function kindOfPath(path: string): FileInfo["kind"] {
  return EXT_KIND.find(([re]) => re.test(path))?.[1] ?? "code";
}

const TOOL_SOURCE = /^(write|edit|multiedit|read)/i;

/** `write`/`edit`/`read` tool call → the file it touches (from its JSON input, else its first diff). */
export function toolPath(tc: ToolCall): { path: string; source: "write" | "edit" | "read" } | null {
  const m = TOOL_SOURCE.exec(tc.name);
  if (!m) return null;
  const source = (m[1] as string).toLowerCase().replace("multiedit", "edit") as
    | "write"
    | "edit"
    | "read";
  let path: unknown;
  try {
    const i = JSON.parse(tc.input ?? "") as Record<string, unknown>;
    path = i.path ?? i.file_path ?? i.filePath;
  } catch {
    // non-JSON input
  }
  path ??= tc.diffs?.[0]?.path;
  return typeof path === "string" && path ? { path, source } : null;
}

const FENCE = /```html[^\n]*\n([\s\S]*?)```/g;

/** Model-emitted HTML in a turn: `htmlArtifacts` then fenced ```html blocks in its text. */
export function htmlBlocks(node: TurnNode): { title?: string | undefined; html: string }[] {
  const fenced = [...node.text.matchAll(FENCE)].map((m) => ({ html: m[1] as string }));
  return [...(node.htmlArtifacts ?? []), ...fenced];
}

export const htmlBlockPath = (turnId: string, i: number) => `${HTML_BLOCK_PREFIX}${turnId}#${i}`;

/** Inverse of `htmlBlockPath`; null when the path is not an html block of this tree. */
export function resolveHtmlBlock(tree: ConversationTree, path: string) {
  if (!path.startsWith(HTML_BLOCK_PREFIX)) return null;
  const [turnId, i] = path.slice(HTML_BLOCK_PREFIX.length).split("#");
  const node = turnId ? tree.nodes[turnId] : undefined;
  return node ? (htmlBlocks(node)[Number(i)] ?? null) : null;
}

/**
 * Every file the agent wrote/edited/read, linked files and html blocks.
 * Newest first, deduped by path (newest wins); HTML reports pinned on top.
 */
export function collectArtifacts(tree: ConversationTree): ArtifactRef[] {
  const out: ArtifactRef[] = [];
  const seen = new Set<string>();
  const add = (r: ArtifactRef) => {
    if (seen.has(r.path)) return;
    seen.add(r.path);
    out.push(r);
  };
  for (const n of Object.values(tree.nodes).reverse()) {
    htmlBlocks(n).forEach((_, i) => {
      add({ path: htmlBlockPath(n.id, i), kind: "html", source: "html_block", turnId: n.id });
    });
    for (const tc of [...n.toolCalls].reverse()) {
      const t = toolPath(tc);
      if (t) add({ path: t.path, kind: kindOfPath(t.path), source: t.source, turnId: n.id });
    }
    for (const p of splitLinks(n.text))
      if (typeof p !== "string" && p.type === "file")
        add({ path: p.path, kind: kindOfPath(p.path), source: "link", turnId: n.id });
  }
  return [...out.filter((a) => a.kind === "html"), ...out.filter((a) => a.kind !== "html")];
}

export type LoadedFile = { state: "ok"; info: FileInfo } | { state: "notice"; message: string };

/** `GET /api/files`; 404/403 and network failures become a plain-text notice, never a throw. */
export async function loadFileInfo(
  path: string,
  sessionKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LoadedFile> {
  try {
    const res = await fetchImpl(
      `/api/files?path=${encodeURIComponent(path)}&session=${encodeURIComponent(sessionKey)}`,
    );
    const body = (await res.json().catch(() => ({}))) as FileInfo & { error?: string };
    if (res.ok) return { state: "ok", info: body };
    const why = res.status === 403 ? "Access denied" : res.status === 404 ? "Not found" : "Failed";
    return { state: "notice", message: `${why}: ${body.error ?? path}` };
  } catch (e) {
    return {
      state: "notice",
      message: `Could not load ${path}: ${e instanceof Error ? e.message : e}`,
    };
  }
}
