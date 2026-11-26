import type { CSSProperties } from "react";

// Catppuccin Mocha-inspired ANSI 16-color palette for dark terminal readability.
const BASE16 = [
  "#45475a",
  "#f38ba8",
  "#a6e3a1",
  "#f9e2af",
  "#89b4fa",
  "#cba6f7",
  "#94e2d5",
  "#bac2de",
  "#585b70",
  "#f38ba8",
  "#a6e3a1",
  "#f9e2af",
  "#89b4fa",
  "#cba6f7",
  "#94e2d5",
  "#cdd6f4",
];

function color256(n: number): string | undefined {
  if (n < 0 || n > 255) return undefined;
  if (n < 16) return BASE16[n];
  if (n >= 232) {
    const v = 8 + (n - 232) * 10;
    return `rgb(${v},${v},${v})`;
  }
  const idx = n - 16;
  const r = Math.floor(idx / 36);
  const g = Math.floor((idx % 36) / 6);
  const b = idx % 6;
  const ch = (x: number) => (x === 0 ? 0 : 55 + x * 40);
  return `rgb(${ch(r)},${ch(g)},${ch(b)})`;
}

interface AnsiSpan {
  text: string;
  style: CSSProperties;
}

const ESC = String.fromCharCode(0x1b);
const SGR_RE = new RegExp(`${ESC}\\[([0-9;]*)m`, "g");

export function parseAnsi(input: string): AnsiSpan[] {
  const out: AnsiSpan[] = [];
  let fg: string | undefined;
  let bg: string | undefined;
  let bold = false;
  let dim = false;
  let italic = false;
  let underline = false;
  let last = 0;

  const push = (text: string) => {
    if (!text) return;
    const style: CSSProperties = {};
    if (fg) style.color = fg;
    if (bg) style.backgroundColor = bg;
    if (bold) style.fontWeight = 600;
    if (dim) style.opacity = 0.65;
    if (italic) style.fontStyle = "italic";
    if (underline) style.textDecoration = "underline";
    out.push({ text, style });
  };

  for (const m of input.matchAll(SGR_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) push(input.slice(last, idx));
    last = idx + m[0].length;
    const raw = m[1] ?? "";
    const codes = raw === "" ? [0] : raw.split(";").map((x) => Number(x || 0));
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i] ?? 0;
      if (c === 0) {
        fg = undefined;
        bg = undefined;
        bold = false;
        dim = false;
        italic = false;
        underline = false;
      } else if (c === 1) bold = true;
      else if (c === 2) dim = true;
      else if (c === 3) italic = true;
      else if (c === 4) underline = true;
      else if (c === 22) {
        bold = false;
        dim = false;
      } else if (c === 23) italic = false;
      else if (c === 24) underline = false;
      else if (c >= 30 && c <= 37) fg = BASE16[c - 30];
      else if (c === 39) fg = undefined;
      else if (c >= 40 && c <= 47) bg = BASE16[c - 40];
      else if (c === 49) bg = undefined;
      else if (c >= 90 && c <= 97) fg = BASE16[8 + (c - 90)];
      else if (c >= 100 && c <= 107) bg = BASE16[8 + (c - 100)];
      else if (c === 38 || c === 48) {
        const mode = codes[i + 1];
        let color: string | undefined;
        if (mode === 5 && codes[i + 2] !== undefined) {
          color = color256(codes[i + 2] ?? 0);
          i += 2;
        } else if (mode === 2 && codes[i + 4] !== undefined) {
          color = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`;
          i += 4;
        }
        if (color) {
          if (c === 38) fg = color;
          else bg = color;
        }
      }
    }
  }
  if (last < input.length) push(input.slice(last));
  return out;
}

const RULE_LINE_RE = /^[\s─━═┄┅┈┉-]+$/;
const WIDE_PAD_RE = / {8,}/g;

// pi's bottom footer: a bare cwd line (optionally with a branch) above `↑in ↓out R.. W.. $cost ..`.
// Before the first turn it is just the context gauge, e.g. `0.0%/200k (auto)`.
const FOOTER_USAGE_RE = /^(?:↑\S+.*\$\d|\d+(?:\.\d+)?%\/\d+(?:\.\d+)?[kKmM]\b.*)/;
const FOOTER_CWD_RE = /^~?\/\S*(?: \([^)]*\))?$/;

function stripPiFooter(lines: string[]): string[] {
  const plain = (l: string) => l.replace(SGR_RE, "").trim();
  let end = lines.length;
  while (end > 0 && plain(lines[end - 1] ?? "") === "") end--;
  if (end === 0 || !FOOTER_USAGE_RE.test(plain(lines[end - 1] ?? ""))) return lines;
  end--;
  if (end > 0 && FOOTER_CWD_RE.test(plain(lines[end - 1] ?? ""))) end--;
  return lines.slice(0, end);
}

/** Clean raw TUI pane captures for web display: drop wide box-drawing rule lines, collapse wide status padding, trim trailing whitespace, drop pi's redundant footer (usage + cwd lines). */
export function cleanGlanceForWeb(input: string): string {
  const out: string[] = [];
  let blanks = 0;
  for (const rawLine of input.split("\n")) {
    const plain = rawLine.replace(SGR_RE, "").trim();
    if (plain.length >= 10 && RULE_LINE_RE.test(plain)) continue;
    if (plain === "") {
      blanks++;
      if (blanks <= 1) out.push("");
      continue;
    }
    blanks = 0;
    out.push(rawLine.replace(/[ \t]+$/g, "").replace(WIDE_PAD_RE, "  "));
  }
  const kept = stripPiFooter(out);
  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  return kept.join("\n");
}

export function AnsiText({ text, className = "" }: { text: string; className?: string }) {
  const spans = parseAnsi(cleanGlanceForWeb(text));
  return (
    <pre
      data-glance
      className={`overflow-x-hidden whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-zinc-200 ${className}`}
    >
      {spans.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static parsed ANSI span list
        <span key={i} style={s.style}>
          {s.text}
        </span>
      ))}
    </pre>
  );
}
