import { Children, createContext, type ReactNode, useContext } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { splitTaskRefs, type TaskRefMap } from "../lib/dag-context";
import { useHighlight } from "../lib/highlight";
import { assetSrc } from "../lib/thread";
import { DiffViewer } from "./DiffViewer";

export interface TaskLinks {
  refs: TaskRefMap;
  /** Plain click: thread if bound else task page. `newPage` (cmd/ctrl-click): task page. */
  onOpen: (taskKey: string, newPage: boolean) => void;
}

/** Makes known `<task_id>` / `<ws>/<id>` in prose and inline code clickable. */
export const TaskLinksContext = createContext<TaskLinks | null>(null);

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

function linkify(children: ReactNode, links: TaskLinks | null): ReactNode {
  if (!links) return children;
  return Children.map(children, (c) =>
    typeof c === "string"
      ? splitTaskRefs(c, links.refs.tokens).map((p, i) =>
          typeof p === "string" ? (
            p
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: static split parts
            <TaskRefButton key={i} text={p.ref} taskKey={p.taskKey} links={links} />
          ),
        )
      : c,
  );
}

export function CodeBlock({ code, lang }: { code: string; lang?: string | undefined }) {
  const toks = useHighlight(code, lang);
  const lines = code.replace(/\n$/, "").split("\n");
  return (
    <pre
      data-code-block
      data-lang={lang}
      className="my-2 overflow-x-auto rounded border border-zinc-700 bg-zinc-900 p-2 text-xs"
    >
      <code>
        {lines.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static lines
          <div key={i}>
            {toks?.[i]?.length
              ? toks[i]?.map((t, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static tokens
                  <span key={j} style={t.color ? { color: t.color } : undefined}>
                    {t.content}
                  </span>
                ))
              : l || " "}
          </div>
        ))}
      </code>
    </pre>
  );
}

/** Browser-native GFM. Raw HTML is NOT interpreted (no rehype-raw); HTML artifacts use the sandboxed frame. */
export function MarkdownBody({ text }: { text: string }) {
  const links = useContext(TaskLinksContext);
  return (
    <div data-markdown className="prose-sm max-w-none space-y-2 text-sm leading-6 text-zinc-200">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children }) {
            const code = String(children);
            const lang = /language-([\w+-]+)/.exec(className ?? "")?.[1];
            if (!lang && !code.includes("\n")) {
              const taskKey = links?.refs.tokens.get(code);
              if (links && taskKey)
                return <TaskRefButton text={code} taskKey={taskKey} links={links} code />;
            }
            if (!lang && !code.includes("\n"))
              return <code className="rounded bg-zinc-800 px-1 text-[0.9em]">{children}</code>;
            if (lang === "diff" && /^@@ /m.test(code))
              return <DiffViewer path="diff" hunks={code} />;
            return <CodeBlock code={code} lang={lang} />;
          },
          pre: ({ children }) => <>{children}</>,
          p: ({ children }) => <p>{linkify(children, links)}</p>,
          li: ({ children }) => <li>{linkify(children, links)}</li>,
          td: ({ children }) => <td>{linkify(children, links)}</td>,
          img: ({ src, alt }) => {
            const s = assetSrc(typeof src === "string" ? src : undefined);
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
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-300 underline"
            >
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="border-collapse text-xs [&_td]:border [&_td]:border-zinc-700 [&_td]:px-2 [&_th]:border [&_th]:border-zinc-700 [&_th]:px-2">
                {children}
              </table>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
