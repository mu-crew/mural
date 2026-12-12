// Pure unified-diff parsing, word-diff emphasis, and context collapsing for DiffViewer.

export type RowKind = "ctx" | "add" | "del" | "hunk";
export interface DiffRow {
  kind: RowKind;
  oldNo?: number;
  newNo?: number;
  text: string;
  /** Char ranges [start,end) of intra-line changes (word diff). */
  emph?: [number, number][];
}
export type FoldItem = { fold: true; id: number; rows: DiffRow[] } | { fold: false; row: DiffRow };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseUnified(hunks: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let o = 0;
  let n = 0;
  let inHunk = false;
  for (const line of hunks.replace(/\n$/, "").split("\n")) {
    const m = HUNK.exec(line);
    if (m) {
      o = Number(m[1]);
      n = Number(m[2]);
      inHunk = true;
      rows.push({ kind: "hunk", text: line });
    } else if (!inHunk) {
      // file headers (diff --git, index, ---, +++) before the first hunk
    } else if (line.startsWith("+")) rows.push({ kind: "add", newNo: n++, text: line.slice(1) });
    else if (line.startsWith("-")) rows.push({ kind: "del", oldNo: o++, text: line.slice(1) });
    else if (line.startsWith("\\")) {
      // "\ No newline at end of file"
    } else rows.push({ kind: "ctx", oldNo: o++, newNo: n++, text: line.slice(1) });
  }
  markWordDiffs(rows);
  return rows;
}

const TOKEN = /\s+|\w+|[^\w\s]/g;
/** Max ta.length * tb.length for the LCS matrix (~40KB of Int32). */
const MAX_TOKEN_PRODUCT = 10_000;
const tokens = (s: string) => s.match(TOKEN) ?? [];

/** Ranges of `a` and `b` that are not in their token-level LCS. */
export function wordDiff(a: string, b: string): { a: [number, number][]; b: [number, number][] } {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.length * tb.length > MAX_TOKEN_PRODUCT) {
    // Too big for an LCS matrix: emphasise whole lines rather than freeze the UI.
    return { a: a ? [[0, a.length]] : [], b: b ? [[0, b.length]] : [] };
  }
  const w = tb.length + 1;
  const dp = new Int32Array((ta.length + 1) * w);
  const at = (i: number, j: number) => dp[i * w + j] ?? 0;
  for (let i = ta.length - 1; i >= 0; i--)
    for (let j = tb.length - 1; j >= 0; j--)
      dp[i * w + j] = ta[i] === tb[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const ka = new Set<number>();
  const kb = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < ta.length && j < tb.length) {
    if (ta[i] === tb[j]) {
      ka.add(i++);
      kb.add(j++);
    } else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  const ranges = (t: string[], keep: Set<number>) => {
    const out: [number, number][] = [];
    let pos = 0;
    t.forEach((tok, idx) => {
      const end = pos + tok.length;
      if (!keep.has(idx)) {
        const last = out[out.length - 1];
        if (last && last[1] === pos) last[1] = end;
        else out.push([pos, end]);
      }
      pos = end;
    });
    return out;
  };
  return { a: ranges(ta, ka), b: ranges(tb, kb) };
}

/** Pair del/add runs positionally and attach word-diff ranges. */
function markWordDiffs(rows: DiffRow[]): void {
  for (let i = 0; i < rows.length; ) {
    if (rows[i]?.kind !== "del") {
      i++;
      continue;
    }
    let d = i;
    while (rows[d]?.kind === "del") d++;
    let a = d;
    while (rows[a]?.kind === "add") a++;
    const pairs = Math.min(d - i, a - d);
    for (let k = 0; k < pairs; k++) {
      const del = rows[i + k];
      const add = rows[d + k];
      if (!del || !add) continue;
      const w = wordDiff(del.text, add.text);
      if (w.a.length) del.emph = w.a;
      if (w.b.length) add.emph = w.b;
    }
    i = Math.max(a, i + 1);
  }
}

/** Fold runs of more than `min` context lines, keeping `keep` lines at each edge. */
export function collapseContext(rows: DiffRow[], keep = 3, min = 8): FoldItem[] {
  const out: FoldItem[] = [];
  let id = 0;
  for (let i = 0; i < rows.length; ) {
    const cur = rows[i];
    if (!cur) break;
    if (cur.kind !== "ctx") {
      out.push({ fold: false, row: cur });
      i++;
      continue;
    }
    let j = i;
    while (rows[j]?.kind === "ctx") j++;
    const run = rows.slice(i, j);
    if (run.length > min) {
      const head = i === 0 ? 0 : keep;
      const tail = j === rows.length ? 0 : keep;
      for (const r of run.slice(0, head)) out.push({ fold: false, row: r });
      out.push({ fold: true, id: id++, rows: run.slice(head, run.length - tail) });
      for (const r of run.slice(run.length - tail)) out.push({ fold: false, row: r });
    } else for (const r of run) out.push({ fold: false, row: r });
    i = j;
  }
  return out;
}

export interface SplitRow {
  left?: DiffRow;
  right?: DiffRow;
  hunk?: DiffRow;
}
/** Align rows for side-by-side display. */
export function toSplit(rows: DiffRow[]): SplitRow[] {
  const out: SplitRow[] = [];
  for (let i = 0; i < rows.length; ) {
    const r = rows[i];
    if (!r) break;
    if (r.kind === "hunk") {
      out.push({ hunk: r });
      i++;
    } else if (r.kind === "ctx") {
      out.push({ left: r, right: r });
      i++;
    } else {
      const dels: DiffRow[] = [];
      const adds: DiffRow[] = [];
      for (let x = rows[i]; x?.kind === "del"; x = rows[i]) {
        dels.push(x);
        i++;
      }
      for (let x = rows[i]; x?.kind === "add"; x = rows[i]) {
        adds.push(x);
        i++;
      }
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
        const s: SplitRow = {};
        const left = dels[k];
        const right = adds[k];
        if (left) s.left = left;
        if (right) s.right = right;
        out.push(s);
      }
    }
  }
  return out;
}

export interface Seg {
  text: string;
  color?: string | undefined;
  emph: boolean;
}
export interface Tok {
  content: string;
  color?: string | undefined;
}
/** Merge syntax tokens with emphasis ranges into renderable segments. */
export function segments(
  text: string,
  toks: Tok[] | undefined,
  emph: [number, number][] = [],
): Seg[] {
  const base: Tok[] = toks?.length ? toks : [{ content: text }];
  const cuts = new Set<number>();
  for (const [s, e] of emph) cuts.add(s).add(e);
  const out: Seg[] = [];
  let pos = 0;
  for (const t of base) {
    let start = pos;
    const end = pos + t.content.length;
    const inner = [...cuts].filter((c) => c > start && c < end).sort((x, y) => x - y);
    for (const c of [...inner, end]) {
      if (c === start) continue;
      out.push({
        text: t.content.slice(start - pos, c - pos),
        color: t.color,
        emph: emph.some(([s, e]) => start >= s && c <= e),
      });
      start = c;
    }
    pos = end;
  }
  return out;
}

const EXT: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  md: "markdown",
  py: "python",
  rs: "rust",
  go: "go",
  rb: "ruby",
  java: "java",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  hpp: "cpp",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  css: "css",
  html: "html",
  sql: "sql",
  swift: "swift",
  kt: "kotlin",
  lua: "lua",
  php: "php",
  cs: "csharp",
  hs: "haskell",
  lean: "lean",
};
export function langFromPath(path: string): string | undefined {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext && ext !== path.toLowerCase() ? EXT[ext] : undefined;
}
