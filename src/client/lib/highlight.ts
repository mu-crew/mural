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
  // Keyed by (code, lang): tokens for older text must never paint over the new text.
  const [res, setRes] = useState<{
    code: string;
    lang: string | undefined;
    toks: Tok[][] | null;
  }>();
  useEffect(() => {
    let live = true;
    highlight(code, lang).then((toks) => live && setRes({ code, lang, toks }));
    return () => {
      live = false;
    };
  }, [code, lang]);
  return res && res.code === code && res.lang === lang ? res.toks : null;
}
