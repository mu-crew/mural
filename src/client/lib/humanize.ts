// Best-effort heuristic formatter: terse agent-written mu briefs/verdicts/evidence → Markdown.
// Pure; never mutates input. Unrecognised text is returned unchanged.

export const NOTE_LABELS = [
  "FINAL ACTION",
  "DONE WHEN",
  "INTERFACES",
  "EVIDENCE",
  "VERDICT",
  "DETAILS",
  "VERIFY",
  "FILES",
  "GOAL",
  "FIX",
  "CLOSE",
] as const;

const ALT = NOTE_LABELS.join("|");
const LABEL_LINE = new RegExp(`^\\s*(?:[-*]\\s+)?\\**(${ALT})\\**:\\**\\s*(.*)$`);
const INLINE_SPLIT = new RegExp(`\\s+(?=(?:${ALT}):(?:\\s|$))`);
const KV = /^([A-Za-z][\w .-]{0,30}?)\s*(?:=|:\s)\s*(.+)$/;
const PATH =
  /(?<![\w`/.:-])((?:\.{0,2}\/)?(?:[\w@.-]+\/)+[\w@.-]+|[\w-]+\.(?:tsx?|jsx?|json|md|css|html|ya?ml|toml|sh|sql|py|rs|go|c|h))(?![\w`/-])/g;

const title = (l: string) => l.charAt(0) + l.slice(1).toLowerCase();
const cell = (s: string) => s.replace(/\|/g, "\\|");

/** Wrap bare file paths in backticks (chips), leaving existing code spans alone. */
export function chipPaths(text: string): string {
  return text
    .split(/(`[^`]*`)/)
    .map((seg, i) =>
      i % 2 ? seg : seg.replace(PATH, (m) => (/^\d+(\.\d+)+$/.test(m) ? m : `\`${m}\``)),
    )
    .join("");
}

interface Section {
  label: string | null;
  lines: string[];
}

function sections(text: string): Section[] {
  const out: Section[] = [{ label: null, lines: [] }];
  let fence = false;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const cur = out[out.length - 1] as Section;
    if (/^\s*```/.test(raw)) fence = !fence;
    if (fence || /^\s*```/.test(raw)) {
      cur.lines.push(raw);
      continue;
    }
    for (const piece of raw.split(INLINE_SPLIT)) {
      const m = LABEL_LINE.exec(piece);
      if (m) out.push({ label: m[1] as string, lines: m[2] ? [m[2]] : [] });
      else (out[out.length - 1] as Section).lines.push(piece);
    }
  }
  return out;
}

const splitPacked = (s: string) =>
  s
    .split(/\s*;\s+|\s*;(?=\S)/)
    .map((p) => p.trim())
    .filter(Boolean);

function renderBody(label: string | null, lines: string[]): string {
  const body = lines.map((l) => l.trimEnd());
  while (body.length && !(body[0] as string).trim()) body.shift();
  while (body.length && !(body[body.length - 1] as string).trim()) body.pop();
  if (!body.length) return "";
  if (body.some((l) => /^\s*```/.test(l))) return body.join("\n");

  let items: string[] | null = null;
  if (body.length === 1) {
    const one = (body[0] as string).trim();
    if (label === "FILES") items = one.split(/\s*[,;]\s*|\s+/).filter(Boolean);
    else if (label && label !== "GOAL") {
      const parts = splitPacked(one);
      if (parts.length > 1) items = parts;
    }
  }
  if (items) {
    const kvs = items.map((p) => KV.exec(p));
    if (label !== "FILES" && kvs.filter(Boolean).length >= 2 && kvs.every(Boolean)) {
      const rows = kvs.map(
        (m) =>
          `| ${cell((m as RegExpExecArray)[1] as string)} | ${cell(chipPaths(((m as RegExpExecArray)[2] as string).trim()))} |`,
      );
      return ["| Key | Value |", "| --- | --- |", ...rows].join("\n");
    }
    return items.map((p) => `- ${chipPaths(p)}`).join("\n");
  }
  return chipPaths(body.join("\n"));
}

/** True when the text contains at least one recognised section label. */
export function isStructured(text: string): boolean {
  return sections(text).some((s) => s.label);
}

export function humanize(text: string): string {
  const secs = sections(text);
  if (!secs.some((s) => s.label)) return text;
  const blocks: string[] = [];
  for (const s of secs) {
    const body = renderBody(s.label, s.lines);
    if (!s.label) {
      if (body) blocks.push(body);
      continue;
    }
    blocks.push(body ? `### ${title(s.label)}\n\n${body}` : `### ${title(s.label)}`);
  }
  return blocks.join("\n\n");
}
