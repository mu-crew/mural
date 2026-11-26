import { splitTaskRefs } from "./dag-context";

/** A file reference found in text: path plus optional 1-based `:line[:col]`. */
export interface FileRef {
  path: string;
  line?: number;
  col?: number;
}

export type LinkPart =
  | string
  | { type: "url"; text: string; href: string }
  | ({ type: "file"; text: string } & FileRef);

/** Known extensions only: avoids linking `1.2.3`, `e.g.` and similar prose. */
const EXT =
  "md|markdown|html|htm|ts|tsx|js|jsx|mjs|cjs|json|jsonl|css|scss|py|rs|go|sh|bash|zsh|yml|yaml|toml|txt|svg|png|jpe?g|gif|webp|sql|c|h|cpp|hpp|java|kt|rb|lock|log|csv|diff|patch|xml|ini|env";
const PATH_SRC = `(?:~\\/|\\/|\\.{1,2}\\/)?(?:[\\w@.+-]+\\/)*[\\w@+-][\\w@.+-]*\\.(?:${EXT})`;
const POS_SRC = "(?::(\\d+)(?::(\\d+))?)?";
const FILE_ONLY = new RegExp(`^(${PATH_SRC})${POS_SRC}$`, "i");

const MAX_LINKABLE = 20_000;

// Alternation order matters: md link, then URL, then file path.
const TOKEN = new RegExp(
  [
    "\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)",
    "(https?:\\/\\/[^\\s<>\"'`\\]]+)",
    `(?<![\\w./~:@+-])(${PATH_SRC})${POS_SRC}(?![\\w/]|\\.\\w)`,
  ].join("|"),
  "gi",
);

const isHttp = (s: string) => /^https?:\/\/\S+$/i.test(s);

/** Trailing sentence punctuation / unbalanced `)` don't belong to a bare URL. */
function trimUrl(u: string): string {
  let s = u;
  for (;;) {
    const t = s.replace(/[.,;:!?]+$/, "");
    const unbalanced =
      t.endsWith(")") && (t.match(/\)/g)?.length ?? 0) > (t.match(/\(/g)?.length ?? 0);
    const next = unbalanced ? t.slice(0, -1) : t;
    if (next === s) return s;
    s = next;
  }
}

/** Parses a whole string as one file ref (`src/a.ts:12:3`), else null. Used for inline code and hrefs. */
export function parseFileRef(s: string): FileRef | null {
  const m = FILE_ONLY.exec(s.trim());
  if (!m) return null;
  return fileRef(m[1] as string, m[2], m[3]);
}

function fileRef(path: string, line?: string, col?: string): FileRef {
  return { path, ...(line ? { line: Number(line) } : {}), ...(col ? { col: Number(col) } : {}) };
}

/** Pure splitter: text → text | http(s) URL | md link | file path parts. */
export function splitLinks(text: string): LinkPart[] {
  if (text.length > MAX_LINKABLE) return [text];
  const parts: LinkPart[] = [];
  let last = 0;
  const push = (index: number, len: number, part: LinkPart) => {
    if (index > last) parts.push(text.slice(last, index));
    parts.push(part);
    last = index + len;
  };
  for (const m of text.matchAll(TOKEN)) {
    const [whole, label, href, url, path, line, col] = m;
    if (label !== undefined && href !== undefined) {
      if (isHttp(href)) push(m.index, whole.length, { type: "url", text: label, href });
      else {
        const f = parseFileRef(href);
        if (f) push(m.index, whole.length, { type: "file", text: label, ...f });
      }
    } else if (url) {
      const u = trimUrl(url);
      push(m.index, u.length, { type: "url", text: u, href: u });
    } else if (path) {
      push(m.index, whole.length, { type: "file", text: whole, ...fileRef(path, line, col) });
    }
  }
  if (last === 0) return [text];
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export type ComposedPart = LinkPart | { ref: string; taskKey: string };

/** Composes links with known task refs: task refs are looked up in the remaining plain text. */
export function splitLinksAndTasks(text: string, tokens: Map<string, string>): ComposedPart[] {
  return splitLinks(text).flatMap((p): ComposedPart[] =>
    typeof p === "string" ? splitTaskRefs(p, tokens) : [p],
  );
}
