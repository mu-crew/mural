interface Props {
  html: string;
  title?: string | undefined;
  height?: number;
  onComment?: () => void;
  /** Opens the full Artifact Preview panel. */
  onOpenFull?: (() => void) | undefined;
}

/**
 * Model-emitted HTML runs in an isolated origin: `allow-scripts` ONLY.
 * NEVER add `allow-same-origin` — it would expose mural's DOM and /api/actions/*.
 * The comment affordance lives in host chrome; no postMessage channel exists.
 */
export function HtmlArtifactFrame({ html, title, height = 320, onComment, onOpenFull }: Props) {
  return (
    <figure data-html-artifact className="relative rounded border border-zinc-700">
      <figcaption className="flex items-center gap-2 border-b border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-400">
        <span>{title ?? "HTML artifact"}</span>
        <span className="rounded border border-zinc-600 px-1 text-[10px]">sandboxed</span>
        {onOpenFull && (
          <button
            type="button"
            data-open-full-html
            onClick={onOpenFull}
            className="ml-auto text-blue-300 hover:underline"
          >
            Open full
          </button>
        )}
        {onComment && (
          <button
            type="button"
            onClick={onComment}
            className={`${onOpenFull ? "" : "ml-auto "}text-blue-300 hover:underline`}
          >
            Comment
          </button>
        )}
      </figcaption>
      <iframe
        title={title ?? "HTML artifact"}
        sandbox="allow-scripts"
        srcDoc={html}
        style={{ height }}
        className="w-full bg-white"
      />
    </figure>
  );
}
