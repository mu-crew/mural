// Pure renderer for debrief-review style feedback (spec §6, Spike 4 §4.4).
import type { CommentAnchor, InlineComment } from "./types.js";

const LEGEND: Record<string, string> = {
  issue: "ISSUE: Something is wrong. Fix it.",
  suggestion: "SUGGESTION: A better way to do it. Apply it, or say in your reply why not.",
  question:
    "QUESTION: The reviewer wants an answer. Answer in your reply; change code only if the answer shows a problem.",
  nit: "NIT: Minor or cosmetic. Fix it if it's cheap.",
};
const KIND_ORDER = ["issue", "suggestion", "question", "nit"] as const;
export const QUOTE_MAX_LINES = 40;

export interface FeedbackContext {
  taskKey?: string;
  note?: string;
  /** Turn ids in transcript order; comments sort by this, then anchor, then creation. */
  turnOrder?: string[];
}

/** Escape control characters so single-line fields cannot forge headings. */
export function oneLine(s: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: escaping controls
  return s.replace(/[\u0000-\u001f\u007f]/g, (c) =>
    c === "\n"
      ? "\\n"
      : c === "\r"
        ? "\\r"
        : c === "\t"
          ? "\\t"
          : `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
}

export function fenceFor(quote: string, tag = ""): [string, string] {
  let longest = 0;
  for (const m of quote.matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
  const f = "`".repeat(Math.max(3, longest + 1));
  return [f + tag, f];
}

export function quoteFor(quote: string): string {
  const lines = quote.replace(/\n+$/, "").split("\n");
  if (lines.length <= QUOTE_MAX_LINES) return lines.join("\n");
  return `${lines.slice(0, QUOTE_MAX_LINES).join("\n")}\n[… ${lines.length - QUOTE_MAX_LINES} more lines truncated]`;
}

function range(label: string, r?: { startLine: number; endLine: number }): string {
  if (!r) return "";
  return r.startLine === r.endLine
    ? `${label} line ${r.startLine}`
    : `${label} lines ${r.startLine}-${r.endLine}`;
}

function anchorLines(a: CommentAnchor): string[] {
  const out: string[] = [];
  switch (a.type) {
    case "diff": {
      out.push(`- File: ${oneLine(a.path)} (${a.side} side)`);
      out.push(
        a.lines.start === a.lines.end
          ? `- Line: ${a.lines.start}`
          : `- Lines: ${a.lines.start}-${a.lines.end}`,
      );
      out.push(`- Turn: ${oneLine(a.turnId)}`);
      out.push(`- Anchor: diff${a.hunk ? ` hunk ${oneLine(a.hunk.header)}` : ""}`);
      return out;
    }
    case "prose":
    case "code": {
      out.push(`- Turn: ${oneLine(a.turnId)}`);
      const r = range("", a.range).trim();
      out.push(
        `- Anchor: ${a.type}${a.type === "code" && a.lang ? ` (${oneLine(a.lang)})` : ""}, block ${a.blockIndex}${r ? `, ${r}` : ""}`,
      );
      return out;
    }
    case "artifact":
      out.push(`- Turn: ${oneLine(a.turnId)}`);
      out.push(
        `- Anchor: ${a.kind} artifact #${a.index}${a.title ? ` "${oneLine(a.title)}"` : ""}`,
      );
      return out;
    case "turn":
      out.push(`- Turn: ${oneLine(a.turnId)}`);
      out.push("- Anchor: turn");
      return out;
    case "worktree":
      out.push(`- File: ${oneLine(a.path)} (${a.side === "new" ? "new" : "old"} side)`);
      out.push(
        a.lines.start === a.lines.end
          ? `- Line: ${a.lines.start}`
          : `- Lines: ${a.lines.start}-${a.lines.end}`,
      );
      out.push(`- Revision: worktree vs ${a.base}`);
      out.push(`- Anchor: worktree diff${a.hunk ? ` hunk ${oneLine(a.hunk.header)}` : ""}`);
      return out;
  }
}

function sortKey(a: CommentAnchor): [number, number] {
  switch (a.type) {
    case "diff":
      return [a.toolCallIndex ?? 0, a.lines.start];
    case "prose":
    case "code":
      return [a.blockIndex, a.range?.startLine ?? 0];
    case "artifact":
      return [a.index, 0];
    default:
      return [-1, 0];
  }
}

/** Returns "" for an empty batch (nothing is sent). */
export function renderFeedback(comments: InlineComment[], ctx: FeedbackContext = {}): string {
  if (comments.length === 0) return "";
  const order = new Map((ctx.turnOrder ?? []).map((id, i) => [id, i]));
  const rank = (c: InlineComment) =>
    ("turnId" in c.anchor ? order.get(c.anchor.turnId) : undefined) ?? Number.MAX_SAFE_INTEGER;
  const sorted = [...comments].sort((x, y) => {
    const [xa, xb] = sortKey(x.anchor);
    const [ya, yb] = sortKey(y.anchor);
    return rank(x) - rank(y) || xa - ya || xb - yb || x.createdAt.localeCompare(y.createdAt);
  });
  const used = KIND_ORDER.filter((k) => sorted.some((c) => c.kind === k));
  const out: string[] = ["# Review feedback", ""];
  out.push(
    `The reviewer left these comments on your output in this thread${ctx.taskKey ? ` (task ${oneLine(ctx.taskKey)})` : ""}.`,
    "Address each item, and reference its number in your reply.",
    "",
  );
  if (ctx.note?.trim()) out.push(ctx.note.trim(), "");
  if (used.length > 0) {
    out.push("Items are tagged with a type:");
    for (const k of used) out.push(`- ${LEGEND[k]}`);
    out.push("");
  }
  sorted.forEach((c, i) => {
    out.push(`## Item ${i + 1}${c.kind ? ` [${c.kind.toUpperCase()}]` : ""}`);
    out.push(...anchorLines(c.anchor));
    const q = quoteFor(c.quote);
    const [open, close] = fenceFor(q, c.anchor.type === "diff" ? "diff" : "");
    out.push(open, q, close, c.body.trim(), "");
  });
  return `${out.join("\n").trimEnd()}\n`;
}
