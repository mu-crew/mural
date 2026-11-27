import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CommentAnchor, InlineComment } from "../../shared/types";
import { type FileInfo, type LoadedFile, loadFileInfo, type PreviewTarget } from "../lib/artifacts";
import { copyImageFromUrl } from "../lib/clipboard";
import { modalOpen } from "../lib/keys";
import { dirOf, withBase } from "../lib/links";
import { isTypingTarget } from "../lib/nav";
import { escapeLayerOpen, useDismiss } from "../lib/useEscapeCapture";
import { CommentBox } from "./Composer";
import { CopyButton } from "./CopyButton";
import { CodeBlock, type FileLinks, FileLinksContext, MarkdownBody } from "./Markdown";
import { ResizablePanel } from "./ResizablePanel";

const btn = "rounded border border-zinc-700 px-1.5 py-0.5 text-xs hover:bg-zinc-800";

function OpenInTab({ href }: { href: string }) {
  return (
    <a
      data-open-new-tab
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-xs text-blue-300 hover:underline"
    >
      Open in new tab
    </a>
  );
}

/** Rendered report (default) or source. NEVER add `allow-same-origin` to the sandbox. */
export function HtmlPreview({
  html,
  title,
  openHref,
  src,
  truncated,
}: {
  html: string;
  title: string;
  openHref?: string | undefined;
  /** File-backed HTML: load from its sandboxed /artifact URL so relative href/src resolve. */
  src?: string | undefined;
  truncated?: boolean | undefined;
}) {
  const [mode, setMode] = useState<"preview" | "source">("preview");
  return (
    <div data-html-preview className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-1">
        {(["preview", "source"] as const).map((m) => (
          <button
            type="button"
            key={m}
            data-html-mode={m}
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`${btn} ${mode === m ? "bg-zinc-700 text-zinc-100" : "text-zinc-400"}`}
          >
            {m === "preview" ? "Preview" : "Source"}
          </button>
        ))}
        <span className="ml-auto" />
        {openHref && <OpenInTab href={openHref} />}
      </div>
      {truncated && !src && (
        <p className="text-xs text-yellow-300">
          Truncated at 1 MB — open in new tab for the full file.
        </p>
      )}
      {mode === "preview" ? (
        <iframe
          title={title}
          sandbox="allow-scripts"
          {...(src ? { src } : { srcDoc: html })}
          className="min-h-[300px] w-full flex-1 rounded border border-zinc-700 bg-white"
        />
      ) : (
        <CodeBlock code={html} lang="html" lineNumbers />
      )}
    </div>
  );
}

function Fallback({ info, why }: { info: FileInfo; why: string }) {
  return (
    <div data-artifact-fallback className="space-y-1 text-xs text-zinc-400">
      <p>{why}</p>
      <p>
        {info.mime} · {info.size.toLocaleString()} bytes
      </p>
      <OpenInTab href={info.rawUrl} />
    </div>
  );
}

function artifactCommentKind(kind: FileInfo["kind"]): "markdown" | "html" | "image" {
  if (kind === "html") return "html";
  if (kind === "image") return "image";
  return "markdown";
}

function MarkdownPreview({ info }: { info: FileInfo }) {
  const text = info.text ?? "";
  return (
    <div data-md-preview>
      <MarkdownBody text={text} />
      {info.truncated && <Fallback info={info} why="Truncated at 1 MB." />}
    </div>
  );
}

/** Presentational: one loaded file. Pure for SSR tests. */
export function ArtifactPreviewBody({
  info,
  line,
}: {
  info: FileInfo;
  line?: number | undefined;
  onComment?: ((p: { quote: string; label: string; anchor: CommentAnchor }) => void) | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (line)
      root.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView?.({ block: "center" });
  }, [line]);
  const hasText = info.text !== undefined;
  return (
    <div ref={root} data-artifact-kind={info.kind} className="flex min-h-0 flex-1 flex-col">
      {info.kind === "markdown" && hasText && <MarkdownPreview info={info} />}
      {info.kind === "html" && hasText && (
        <HtmlPreview
          html={info.text as string}
          title={info.path}
          openHref={info.rawUrl}
          src={info.rawUrl}
          truncated={info.truncated}
        />
      )}
      {info.kind === "code" && hasText && (
        <>
          <CodeBlock code={info.text as string} lang={info.lang} lineNumbers highlightLine={line} />
          {info.truncated && <Fallback info={info} why="Truncated at 1 MB." />}
        </>
      )}
      {info.kind === "image" && (
        <img
          data-artifact-image
          src={info.rawUrl}
          alt={info.path}
          className="max-h-full max-w-full rounded border border-zinc-700"
        />
      )}
      {(info.kind === "binary" || (info.kind !== "image" && !hasText)) && (
        <Fallback info={info} why="Binary or too large to preview." />
      )}
    </div>
  );
}

/** Esc closes the panel (capture phase, before ThreadView/App). Skips typing targets and the open actions menu. */
function useEscapeClose(onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey)
        return;
      if (modalOpen() || escapeLayerOpen()) return;
      e.stopImmediatePropagation();
      ref.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

/** Right-side panel in ThreadView (replaces the drawer while open). */
export function ArtifactPreview({
  target,
  sessionKey,
  onClose,
  onBack,
  onAddComment,
  fetchImpl,
}: {
  target: PreviewTarget;
  sessionKey: string;
  onClose: () => void;
  onBack?: (() => void) | undefined;
  onAddComment?:
    | ((anchor: CommentAnchor, quote: string, body: string, kind: InlineComment["kind"]) => void)
    | undefined;
  fetchImpl?: typeof fetch;
}) {
  useEscapeClose(onClose);
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRoot = useRef<HTMLDivElement>(null);
  useDismiss(menuOpen, menuRoot, () => setMenuOpen(false));
  const [pending, setPending] = useState<{
    quote: string;
    label: string;
    anchor: CommentAnchor;
  } | null>(null);
  const path = target.type === "file" ? target.path : null;
  const base = target.type === "file" ? target.base : undefined;
  useEffect(() => {
    setLoaded(null);
    setPending(null);
    if (!path) return;
    let live = true;
    loadFileInfo(path, sessionKey, fetchImpl, base).then((r) => live && setLoaded(r));
    return () => {
      live = false;
    };
  }, [path, base, sessionKey, fetchImpl]);

  const title = target.type === "file" ? target.path : (target.title ?? "HTML artifact");
  const okInfo = loaded?.state === "ok" ? loaded.info : null;
  // Links inside this artifact resolve relative to its own directory (then the session cwd).
  const parentLinks = useContext(FileLinksContext);
  const docDir = okInfo ? dirOf(okInfo.path) : undefined;
  const docLinks = useMemo<FileLinks | null>(
    () =>
      parentLinks && docDir
        ? {
            openFile: (r) => parentLinks.openFile(withBase(r, docDir)),
            openHtml: parentLinks.openHtml,
            baseDir: docDir,
          }
        : parentLinks,
    [parentLinks, docDir],
  );
  const openArtifactComment = () => {
    setMenuOpen(false);
    const selected = globalThis.getSelection?.()?.toString().trim();
    if (target.type === "html") {
      setPending({
        quote: selected || target.html.slice(0, 200),
        label: `Comment on ${title}`,
        anchor: { type: "artifact", turnId: "", kind: "html", index: 0, title },
      });
      return;
    }
    if (!okInfo) return;
    const fallback =
      okInfo.kind === "image"
        ? okInfo.path
        : (okInfo.text ?? "").split("\n").slice(0, 20).join("\n") || okInfo.path;
    setPending({
      quote: selected || fallback,
      label: `Comment on ${okInfo.path}${target.line ? `:${target.line}` : ""}`,
      anchor: {
        type: "artifact",
        turnId: "",
        kind: artifactCommentKind(okInfo.kind),
        index: 0,
        title: okInfo.path,
        src: okInfo.path,
      },
    });
  };
  const copyItem =
    okInfo?.kind === "image" && okInfo.rawUrl ? (
      <CopyButton
        role="menuitem"
        label="Copy image"
        showLabel
        onCopy={() => copyImageFromUrl(okInfo.rawUrl)}
        className="flex w-full !px-2 !py-1 !text-xs text-zinc-200"
      />
    ) : target.type === "html" || okInfo?.text !== undefined ? (
      <CopyButton
        role="menuitem"
        label="Copy artifact"
        showLabel
        text={target.type === "html" ? target.html : (okInfo?.text ?? "")}
        className="flex w-full !px-2 !py-1 !text-xs text-zinc-200"
      />
    ) : null;
  const actions =
    onAddComment || okInfo?.rawUrl || copyItem ? (
      <div ref={menuRoot} className="relative" data-thread-actions>
        <button
          type="button"
          aria-label="Artifact actions"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
          className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
        >
          …
        </button>
        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 z-30 mt-1 w-48 rounded border border-zinc-600 bg-zinc-900 p-1 text-xs shadow-xl"
          >
            {onAddComment && (target.type === "html" || okInfo) && (
              <button
                type="button"
                role="menuitem"
                data-action="comment-artifact"
                onClick={openArtifactComment}
                className="mb-1 flex w-full items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-left font-medium text-amber-200 hover:bg-amber-500/25"
              >
                <span aria-hidden="true">💬</span>
                <span>Comment</span>
              </button>
            )}
            {copyItem}
            {okInfo?.rawUrl && (
              <a
                role="menuitem"
                href={okInfo.rawUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="block w-full rounded px-2 py-1 text-left text-zinc-200 hover:bg-zinc-800"
              >
                Open in new tab ↗
              </a>
            )}
          </div>
        )}
      </div>
    ) : null;
  return (
    <div data-artifact-preview className="contents">
      <ResizablePanel
        label="Artifact preview"
        storageKey="artifact-preview"
        defaultWidth={560}
        onClose={onClose}
        onBack={onBack}
        headerActions={actions}
        title={
          <span data-preview-title className="font-medium" title={title}>
            {title}
          </span>
        }
      >
        <FileLinksContext.Provider value={docLinks}>
          <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto p-2">
            {target.type === "html" && <HtmlPreview html={target.html} title={title} />}
            {target.type === "file" && !loaded && <p className="text-xs text-zinc-500">Loading…</p>}
            {loaded?.state === "notice" && (
              <p data-artifact-notice role="note" className="text-xs text-zinc-400">
                {loaded.message}
              </p>
            )}
            {loaded?.state === "ok" && target.type === "file" && (
              <ArtifactPreviewBody
                info={loaded.info}
                line={target.line}
                onComment={onAddComment ? setPending : undefined}
              />
            )}
            {pending && (
              <CommentBox
                label={pending.label}
                onCancel={() => setPending(null)}
                onSave={(body, kind) => {
                  onAddComment?.(pending.anchor, pending.quote, body, kind);
                  setPending(null);
                }}
              />
            )}
          </div>
        </FileLinksContext.Provider>
      </ResizablePanel>
    </div>
  );
}
