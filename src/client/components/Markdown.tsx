// biome-ignore-all lint/suspicious/noArrayIndexKey: split parts, lines and tokens are static

import { Children, createContext, type ReactNode, useContext } from "react";
import { defaultUrlTransform } from "react-markdown";
import remend from "remend";
import { Block, defaultRemarkPlugins, parseMarkdownIntoBlocks } from "streamdown";
import type { TaskRefMap } from "../lib/dag-context";
import { useHighlight } from "../lib/highlight";
import { type FileRef, isRelPath, joinRel, parseFileRef, splitLinksAndTasks } from "../lib/links";
import { assetSrc } from "../lib/thread";
import { CopyButton } from "./CopyButton";
import { DiffViewer } from "./DiffViewer";

export interface TaskLinks {
  refs: TaskRefMap;
  /** Plain click: thread if bound else task page. `newPage` (cmd/ctrl-click): task page. */
  onOpen: (taskKey: string, newPage: boolean) => void;
}

/** Makes known `<task_id>` / `<ws>/<id>` in prose and inline code clickable. */
export const TaskLinksContext = createContext<TaskLinks | null>(null);

export interface FileLinks {
  openFile: (ref: FileRef) => void;
  openHtml: (html: string, title?: string) => void;
  /** Directory of the artifact being rendered: relative image srcs resolve against it. */
  baseDir?: string | undefined;
}

/** Makes file paths clickable (→ Artifact Preview). Absent = paths stay plain text. */
export const FileLinksContext = createContext<FileLinks | null>(null);

const labelOf = (r: FileRef) => `${r.path}${r.line ? `:${r.line}` : ""}${r.col ? `:${r.col}` : ""}`;

export function FileLinkButton({
  fileRef,
  text,
  files,
  code,
}: {
  fileRef: FileRef;
  text?: ReactNode;
  files: FileLinks;
  code?: boolean | undefined;
}) {
  const t = text ?? labelOf(fileRef);
  return (
    <button
      type="button"
      data-file-link={fileRef.path}
      title={`Preview ${labelOf(fileRef)}`}
      onClick={() => files.openFile(fileRef)}
      className="text-blue-300 underline decoration-dotted hover:decoration-solid"
    >
      {code ? <code className="rounded bg-zinc-800 px-1 text-[0.9em]">{t}</code> : t}
    </button>
  );
}

function TaskRefButton({
  text,
  taskKey,
  links,
  code,
}: {
  text: string;
  taskKey: string;
  links: TaskLinks;
  code?: boolean;
}) {
  return (
    <button
      type="button"
      data-task-ref={taskKey}
      title={links.refs.titles.get(taskKey)}
      onClick={(e) => links.onOpen(taskKey, e.metaKey || e.ctrlKey)}
      className="text-blue-300 underline decoration-dotted hover:decoration-solid"
    >
      {code ? <code className="rounded bg-zinc-800 px-1 text-[0.9em]">{text}</code> : text}
    </button>
  );
}

function linkify(children: ReactNode, links: TaskLinks | null, files: FileLinks | null): ReactNode {
  return Children.map(children, (c) =>
    typeof c === "string"
      ? splitLinksAndTasks(c, links?.refs.tokens ?? new Map()).map((p, i) => {
          if (typeof p === "string") return p;
          if ("ref" in p)
            return (
              <TaskRefButton key={i} text={p.ref} taskKey={p.taskKey} links={links as TaskLinks} />
            );
          if (p.type === "url")
            return (
              <ExternalLink key={i} href={p.href}>
                {p.text}
              </ExternalLink>
            );
          return files ? (
            <FileLinkButton key={i} fileRef={p} text={p.text} files={files} />
          ) : (
            p.text
          );
        })
      : c,
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-300 underline">
      {children}
    </a>
  );
}

export function CodeBlock({
  code,
  lang,
  lineNumbers,
  highlightLine,
}: {
  code: string;
  lang?: string | undefined;
  lineNumbers?: boolean | undefined;
  highlightLine?: number | undefined;
}) {
  const toks = useHighlight(code, lang);
  const lines = code.replace(/\n$/, "").split("\n");
  return (
    <div className="group/code relative">
      <CopyButton
        text={code.replace(/\n$/, "")}
        label="Copy code"
        className="absolute top-1 right-1 z-10 bg-zinc-900/90 opacity-0 group-hover/code:opacity-100 focus:opacity-100"
      />
      <pre
        data-code-block
        data-lang={lang}
        className="my-2 overflow-x-auto rounded border border-zinc-700 bg-zinc-900 p-2 text-xs"
      >
        <code>
          {lines.map((l, i) => (
            <div
              key={i}
              data-line={lineNumbers ? i + 1 : undefined}
              className={highlightLine === i + 1 ? "bg-yellow-500/20" : undefined}
            >
              {lineNumbers && (
                <span className="mr-3 inline-block w-8 select-none text-right text-zinc-600">
                  {i + 1}
                </span>
              )}
              {toks?.[i]?.length
                ? toks[i]?.map((t, j) => (
                    <span key={j} style={t.color ? { color: t.color } : undefined}>
                      {t.content}
                    </span>
                  ))
                : l || " "}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

const RASTER_DATA_URL = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i;

/** Default sanitizer, plus pasted raster images (`data:image/...;base64,`) on `<img src>` only. */
function urlTransform(url: string, key: string, node: { tagName?: string }): string {
  if (key === "src" && node.tagName === "img" && RASTER_DATA_URL.test(url)) return url;
  return defaultUrlTransform(url);
}

/**
 * Streaming-safe GFM via streamdown (repairs unclosed fences/links/tables mid-stream).
 * Raw HTML is NOT interpreted; HTML artifacts use the sandboxed frame.
 */
export function MarkdownBody({ text }: { text: string }) {
  const links = useContext(TaskLinksContext);
  const files = useContext(FileLinksContext);
  return (
    <div data-markdown className="prose-sm max-w-none space-y-2 text-sm leading-6 text-zinc-200">
      {parseMarkdownIntoBlocks(remend(text)).map((block, index) => (
        <Block
          key={index}
          index={index}
          isIncomplete={false}
          content={block}
          shouldParseIncompleteMarkdown={false}
          shouldNormalizeHtmlIndentation={false}
          rehypePlugins={[]}
          remarkPlugins={Object.values(defaultRemarkPlugins)}
          urlTransform={urlTransform}
          components={{
            code({ className, children }) {
              const code = String(children);
              const lang = /language-([\w+-]+)/.exec(className ?? "")?.[1];
              if (!lang && !code.includes("\n")) {
                const taskKey = links?.refs.tokens.get(code);
                if (links && taskKey)
                  return <TaskRefButton text={code} taskKey={taskKey} links={links} code />;
              }
              if (files && !lang && !code.includes("\n")) {
                const f = parseFileRef(code);
                if (f) return <FileLinkButton fileRef={f} text={code} files={files} code />;
              }
              if (!lang && !code.includes("\n")) {
                if (/^https?:\/\/\S+$/i.test(code.trim())) {
                  const href = code.trim();
                  return (
                    <ExternalLink href={href}>
                      <code className="rounded bg-zinc-800 px-1 text-[0.9em]">{href}</code>
                    </ExternalLink>
                  );
                }
                return <code className="rounded bg-zinc-800 px-1 text-[0.9em]">{children}</code>;
              }
              if (lang === "diff" && /^@@ /m.test(code))
                return <DiffViewer path="diff" hunks={code} />;
              if (lang === "html" && files)
                return (
                  <>
                    <CodeBlock code={code} lang={lang} />
                    <button
                      type="button"
                      data-open-full-html
                      onClick={() => files.openHtml(code)}
                      className="-mt-1 mb-2 rounded border border-zinc-700 px-2 py-0.5 text-xs text-blue-300 hover:bg-zinc-800"
                    >
                      Open full
                    </button>
                  </>
                );
              return <CodeBlock code={code} lang={lang} />;
            },
            pre: ({ children }) => <>{children}</>,
            p: ({ children }) => <p>{linkify(children, links, files)}</p>,
            li: ({ children }) => <li>{linkify(children, links, files)}</li>,
            td: ({ children }) => <td>{linkify(children, links, files)}</td>,
            strong: ({ children }) => <strong>{linkify(children, links, files)}</strong>,
            em: ({ children }) => <em>{linkify(children, links, files)}</em>,
            img: ({ src, alt }) => {
              const raw = typeof src === "string" ? src : undefined;
              const s = assetSrc(
                raw && files?.baseDir && isRelPath(raw) ? joinRel(files.baseDir, raw) : raw,
              );
              return s ? (
                <img
                  src={s}
                  alt={alt ?? ""}
                  loading="lazy"
                  className="max-h-96 rounded border border-zinc-700"
                />
              ) : (
                <span>[{alt ?? "image"}]</span>
              );
            },
            a: ({ href, children }) => {
              if (href && /^https?:\/\//i.test(href))
                return <ExternalLink href={href}>{children}</ExternalLink>;
              let f: FileRef | null = null;
              try {
                f = href ? parseFileRef(decodeURI(href)) : null;
              } catch {
                // malformed escape: plain text
              }
              if (f && files) return <FileLinkButton fileRef={f} text={children} files={files} />;
              return <span>{children}</span>; // unresolvable / unsafe href: plain text, no dead link
            },
            table: ({ children }) => (
              <div className="overflow-x-auto">
                <table className="border-collapse text-xs [&_td]:border [&_td]:border-zinc-700 [&_td]:px-2 [&_th]:border [&_th]:border-zinc-700 [&_th]:px-2">
                  {children}
                </table>
              </div>
            ),
          }}
        />
      ))}
    </div>
  );
}
