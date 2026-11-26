import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useHighlight } from "../lib/highlight";
import { assetSrc } from "../lib/thread";
import { DiffViewer } from "./DiffViewer";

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
  return (
    <div data-markdown className="prose-sm max-w-none space-y-2 text-sm leading-6 text-zinc-200">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children }) {
            const code = String(children);
            const lang = /language-([\w+-]+)/.exec(className ?? "")?.[1];
            if (!lang && !code.includes("\n"))
              return <code className="rounded bg-zinc-800 px-1 text-[0.9em]">{children}</code>;
            if (lang === "diff" && /^@@ /m.test(code))
              return <DiffViewer path="diff" hunks={code} />;
            return <CodeBlock code={code} lang={lang} />;
          },
          pre: ({ children }) => <>{children}</>,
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
