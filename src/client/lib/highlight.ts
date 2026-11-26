import { useEffect, useState } from "react";
import type { Tok } from "./diff";

const THEME = "github-dark";

/** Shiki tokens per line, or null when the language is unknown / shiki fails (render plain). */
export async function highlight(code: string, lang: string | undefined): Promise<Tok[][] | null> {
  if (!lang || lang === "text" || lang === "plaintext") return null;
  try {
    const shiki = await import("shiki");
    if (!(lang in shiki.bundledLanguages)) return null;
    const { tokens } = await shiki.codeToTokens(code, { lang: lang as never, theme: THEME });
    return tokens.map((l) => l.map((t) => ({ content: t.content, color: t.color })));
  } catch {
    return null;
  }
}

export function useHighlight(code: string, lang: string | undefined): Tok[][] | null {
  const [toks, setToks] = useState<Tok[][] | null>(null);
  useEffect(() => {
    let live = true;
    highlight(code, lang).then((t) => live && setToks(t));
    return () => {
      live = false;
    };
  }, [code, lang]);
  return toks;
}
