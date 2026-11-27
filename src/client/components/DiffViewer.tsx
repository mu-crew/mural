import { useMemo, useState } from "react";
import {
  collapseContext,
  type DiffRow,
  langFromPath,
  parseUnified,
  type Seg,
  type SplitRow,
  segments,
  type Tok,
  toSplit,
} from "../lib/diff";
import { useHighlight } from "../lib/highlight";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { CopyButton } from "./CopyButton";

export interface DiffCommentRequest {
  path: string;
  side: "old" | "new";
  lines: { start: number; end: number };
  hunk?: { header: string };
  quote: string;
}

interface Props {
  path: string;
  /** Unified diff text (hunks). */
  hunks: string;
  language?: string | undefined;
  initialMode?: "unified" | "split";
  /** Start with every context fold expanded. */
  expanded?: boolean;
  /** Start collapsed to a compact 1-line header bar (clickable to expand inline or ⤢ Split). */
  defaultCollapsed?: boolean;
  /** Optional subtitle badge (e.g. "3 earlier edits" when deduped in a WorkRun). */
  badge?: string | undefined;
  onComment?: (req: DiffCommentRequest) => void;
}

const ROW_BG = { add: "bg-green-500/10", del: "bg-red-500/10", ctx: "", hunk: "bg-blue-500/10" };
const EMPH_BG = { add: "bg-green-500/35", del: "bg-red-500/35" };
const SIGN = { add: "+", del: "-", ctx: " ", hunk: "" };

function Code({ row, toks }: { row: DiffRow; toks?: Tok[] | undefined }) {
  const segs: Seg[] = segments(row.text, toks, row.emph);
  const emphBg = row.kind === "add" || row.kind === "del" ? EMPH_BG[row.kind] : "";
  return (
    <>
      {segs.map((s, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: static segments
          key={i}
          data-emph={s.emph ? "true" : undefined}
          className={s.emph ? `${emphBg} rounded-sm` : undefined}
          style={s.color ? { color: s.color } : undefined}
        >
          {s.text}
        </span>
      ))}
    </>
  );
}

export function DiffViewer({
  path,
  hunks,
  language,
  initialMode = "unified",
  expanded = false,
  defaultCollapsed = false,
  badge,
  onComment,
}: Props) {
  const [mode, setMode] = useState(initialMode);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [wide, setWide] = useState(false);
  useEscapeCapture(wide, () => setWide(false));
  const rows = useMemo(() => parseUnified(hunks), [hunks]);
  const lang = language ?? langFromPath(path);
  const oldSide = useMemo(() => rows.filter((r) => r.kind === "ctx" || r.kind === "del"), [rows]);
  const newSide = useMemo(() => rows.filter((r) => r.kind === "ctx" || r.kind === "add"), [rows]);
  const oldToks = useHighlight(oldSide.map((r) => r.text).join("\n"), lang);
  const newToks = useHighlight(newSide.map((r) => r.text).join("\n"), lang);
  const tokOf = (r: DiffRow): Tok[] | undefined => {
    if (r.kind === "hunk") return undefined;
    if (r.kind === "del") return oldToks?.[oldSide.indexOf(r)];
    return newToks?.[newSide.indexOf(r)];
  };
  const items = useMemo(() => collapseContext(rows), [rows]);
  const stats = {
    add: rows.filter((r) => r.kind === "add").length,
    del: rows.filter((r) => r.kind === "del").length,
  };

  const header = (r: DiffRow) =>
    rows
      .slice(0, rows.indexOf(r) + 1)
      .filter((x) => x.kind === "hunk")
      .pop()?.text;
  const comment = (r: DiffRow, side: "old" | "new") => {
    if (!onComment) return;
    const n = (side === "old" ? r.oldNo : r.newNo) ?? 0;
    const h = header(r);
    onComment({
      path,
      side,
      lines: { start: n, end: n },
      ...(h ? { hunk: { header: h } } : {}),
      quote: `${SIGN[r.kind]}${r.text}`,
    });
    if (wide) setWide(false);
  };

  const gutter = (r: DiffRow, n: number | undefined, side: "old" | "new") => (
    <button
      type="button"
      data-gutter="line"
      disabled={!onComment || n === undefined}
      onClick={() => comment(r, side)}
      title={onComment ? "Comment on this line" : undefined}
      className="w-10 shrink-0 select-none px-1 text-right text-zinc-500 hover:text-blue-300 disabled:hover:text-zinc-500"
    >
      {n ?? ""}
    </button>
  );

  const unifiedRow = (r: DiffRow, key: string) =>
    r.kind === "hunk" ? (
      <div key={key} className={`${ROW_BG.hunk} px-2 text-blue-300`}>
        {r.text}
      </div>
    ) : (
      <div key={key} data-row={r.kind} className={`flex ${ROW_BG[r.kind]}`}>
        {gutter(r, r.oldNo, "old")}
        {gutter(r, r.newNo, "new")}
        <span className="w-4 shrink-0 select-none text-center text-zinc-500">{SIGN[r.kind]}</span>
        <span className="whitespace-pre-wrap break-all">
          <Code row={r} toks={tokOf(r)} />
        </span>
      </div>
    );

  const half = (r: DiffRow | undefined, key: string, side: "old" | "new") =>
    r ? (
      <div key={key} data-row={r.kind} className={`flex min-w-0 flex-1 ${ROW_BG[r.kind]}`}>
        {gutter(r, side === "old" ? r.oldNo : r.newNo, side)}
        <span className="whitespace-pre-wrap break-all pl-1">
          <Code row={r} toks={tokOf(r)} />
        </span>
      </div>
    ) : (
      <div key={key} className="flex-1 bg-zinc-800/40" />
    );

  const splitRow = (s: SplitRow, key: string) =>
    s.hunk ? (
      <div key={key} className={`${ROW_BG.hunk} px-2 text-blue-300`}>
        {s.hunk.text}
      </div>
    ) : (
      <div key={key} className="flex divide-x divide-zinc-700">
        {half(s.left, `${key}l`, "old")}
        {half(s.right, `${key}r`, "new")}
      </div>
    );

  const body = items.flatMap((it, i): (DiffRow | string)[] => {
    if (!it.fold) return [it.row];
    return expanded || open.has(it.id) ? it.rows : [`fold:${it.id}:${it.rows.length}:${i}`];
  });
  // render, grouping consecutive DiffRows so split pairing sees whole runs
  const out: React.ReactNode[] = [];
  let run: DiffRow[] = [];
  const flush = () => {
    if (mode === "split")
      for (const [i, s] of toSplit(run).entries()) out.push(splitRow(s, `s${out.length}-${i}`));
    else for (const [i, r] of run.entries()) out.push(unifiedRow(r, `u${out.length}-${i}`));
    run = [];
  };
  for (const b of body) {
    if (typeof b === "string") {
      flush();
      const [, id, count] = b.split(":");
      out.push(
        <button
          type="button"
          key={b}
          data-fold={id}
          onClick={() => setOpen((s) => new Set(s).add(Number(id)))}
          className="w-full bg-zinc-800/60 px-2 py-0.5 text-left text-zinc-400 hover:text-zinc-200"
        >
          {`⋯ ${count} unchanged lines`}
        </button>,
      );
    } else run.push(b);
  }
  flush();

  const card = (
    <div
      data-diff-viewer
      data-mode={mode}
      data-expanded={wide ? "true" : undefined}
      className={`flex flex-col overflow-hidden rounded border border-zinc-700 text-xs ${
        wide ? "h-full w-full shadow-2xl" : ""
      }`}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-zinc-700 bg-zinc-800 px-2 py-1">
        <button
          type="button"
          data-action="diff-toggle"
          aria-expanded={wide || !collapsed}
          onClick={() => setCollapsed((c) => !c)}
          className="flex min-w-0 items-center gap-1.5 text-left hover:text-white"
          title={collapsed ? "Expand diff inline" : "Collapse diff"}
        >
          <span aria-hidden className="shrink-0 text-zinc-400">
            {wide || !collapsed ? "▾" : "▸"}
          </span>
          <span className="min-w-0 truncate font-mono text-zinc-200" title={path}>
            {path}
          </span>
        </button>
        <span className="shrink-0 text-green-400">+{stats.add}</span>
        <span className="shrink-0 text-red-400">-{stats.del}</span>
        {lang && <span className="shrink-0 text-zinc-500">{lang}</span>}
        {badge && (
          <span className="shrink-0 rounded bg-zinc-700/70 px-1.5 py-0.5 text-[10px] text-zinc-300">
            {badge}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <CopyButton text={hunks} label="Copy diff" />
          {(wide || !collapsed) &&
            (["unified", "split"] as const).map((m) => (
              <button
                type="button"
                key={m}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`rounded px-1.5 py-0.5 ${mode === m ? "bg-zinc-600 text-white" : "text-zinc-400"}`}
              >
                {m}
              </button>
            ))}
          <button
            type="button"
            data-action="diff-expand"
            aria-pressed={wide}
            title={wide ? "Restore inline (Esc)" : "Open side-by-side Split modal"}
            onClick={() => {
              if (!wide) {
                setMode("split");
                setCollapsed(false);
              }
              setWide((w) => !w);
            }}
            className="rounded border border-zinc-600 px-1.5 py-0.5 text-zinc-200 hover:bg-zinc-700"
          >
            {wide ? "⤡ Close" : "⤢ Split"}
          </button>
        </span>
      </div>
      {(wide || !collapsed) && (
        <div
          className={`overflow-auto bg-zinc-900 font-mono leading-5 ${wide ? "min-h-0 flex-1" : ""}`}
        >
          {out}
        </div>
      )}
    </div>
  );

  if (!wide) return card;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click closes expanded diff; Esc handled by useEscapeCapture
    <div
      data-diff-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setWide(false);
      }}
    >
      <div className="h-[88vh] w-[94vw]">{card}</div>
    </div>
  );
}
