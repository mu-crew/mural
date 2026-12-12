// Pure thread grouping (Spike 0.2-A §1): collapse intermediate tool-calling turns into WorkRuns.
import type { ToolCall, ToolCallDiff, TurnNode } from "../../shared/types";

/** Identity on every item: the v0.4.0+ Fork/Split seam. Pure data, no behaviour. */
export interface ThreadAnchor {
  sessionKey: string;
  turnId: string;
  branchHeadId: string | null;
  workstream: string | null;
  taskKey: string | null;
}

export type ToolBucket = "read" | "edit" | "bash" | "delegate" | "other";
export type Prominence = "user" | "final" | "error" | "meta";

export interface WorkRunStats {
  durationMs: number | null;
  counts: Record<ToolBucket, number>;
  toolCount: number;
  diffCount: number;
  diffPaths: string[];
  errorCount: number;
  turnCount: number;
}

export interface WorkRun {
  kind: "work_run";
  /** `wr:<firstTurnId>`, stable while the run grows live. */
  id: string;
  turnIds: string[];
  turns: TurnNode[];
  stats: WorkRunStats;
  live: boolean;
  anchor: ThreadAnchor;
}

export type ThreadItem =
  | { kind: "turn"; id: string; turn: TurnNode; prominence: Prominence; anchor: ThreadAnchor }
  | WorkRun;

export interface GroupOptions {
  live?: boolean;
  nowMs?: number;
  /** Turn ids that must never collapse (search hit, deep link, pending comment). */
  pinned?: ReadonlySet<string>;
}

const READ = new Set(["read", "grep", "find", "ls", "glob", "web_search", "web_fetch"]);
const EDIT = new Set(["edit", "write", "apply_patch", "multi_edit", "notebook_edit"]);
const BASH = new Set(["bash", "shell", "exec", "exec_command"]);

export function bucketOf(toolName: string): ToolBucket {
  const n = toolName.toLowerCase().replace(/^mcp__.*?__/, "");
  if (READ.has(n)) return "read";
  if (EDIT.has(n)) return "edit";
  if (BASH.has(n)) return "bash";
  if (n.startsWith("mu_")) return "delegate";
  return "other";
}

const isTool = (t: TurnNode) => t.role === "assistant" && t.toolCalls.length > 0;
const isTerminalFailure = (t: TurnNode) =>
  t.role === "assistant" && (t.stopReason === "error" || t.stopReason === "aborted");
const isFinal = (t: TurnNode) =>
  t.role === "assistant" && !isTool(t) && !isTerminalFailure(t) && t.text.trim() !== "";
const isMeta = (t: TurnNode) => t.role === "system" || t.role === "summary" || t.kind !== undefined;

function computeStats(
  turns: TurnNode[],
  boundary: TurnNode | undefined,
  live: boolean,
  nowMs: number,
): WorkRunStats {
  const counts: Record<ToolBucket, number> = { read: 0, edit: 0, bash: 0, delegate: 0, other: 0 };
  const paths: string[] = [];
  let errorCount = 0;
  let toolCount = 0;
  for (const t of turns) {
    for (const c of t.toolCalls) {
      counts[bucketOf(c.name)]++;
      toolCount++;
      if (c.isError) errorCount++;
      for (const d of c.diffs ?? []) if (!paths.includes(d.path)) paths.push(d.path);
    }
  }
  const start = Date.parse(turns[0]?.timestamp ?? "");
  const end = Date.parse((boundary ?? turns[turns.length - 1])?.timestamp ?? "");
  const raw = live && !boundary ? nowMs - start : end - start;
  return {
    durationMs: Number.isFinite(raw) ? Math.max(0, raw) : null,
    counts,
    toolCount,
    diffCount: paths.length,
    diffPaths: paths,
    errorCount,
    turnCount: turns.length,
  };
}

/** Input: the already-filtered linear path. Output covers every input turn exactly once. */
export function groupTurns(
  turns: TurnNode[],
  anchorBase: Omit<ThreadAnchor, "turnId">,
  opts: GroupOptions = {},
): ThreadItem[] {
  const { live = false, nowMs = Date.now(), pinned } = opts;
  const items: ThreadItem[] = [];
  let run: TurnNode[] = [];
  const turnItem = (turn: TurnNode, prominence: Prominence): ThreadItem => ({
    kind: "turn",
    id: turn.id,
    turn,
    prominence,
    anchor: { ...anchorBase, turnId: turn.id },
  });
  const flush = (boundary?: TurnNode, trailing = false) => {
    if (run.length === 0) return;
    const runLive = live && trailing;
    const stats = computeStats(run, boundary, runLive, nowMs);
    // Empty shells / a lone bare tool call are not worth a card.
    const trivial =
      !runLive && stats.diffCount === 0 && stats.errorCount === 0 && stats.toolCount < 2;
    const bare = run.every((t) => t.text.trim() === "" && t.toolCalls.length <= 1);
    if (trivial && bare && (run.length === 1 || stats.toolCount === 0)) {
      for (const t of run) items.push(turnItem(t, "meta"));
    } else {
      const first = run[0] as TurnNode;
      items.push({
        kind: "work_run",
        id: `wr:${first.id}`,
        turnIds: run.map((t) => t.id),
        turns: run,
        stats,
        live: runLive,
        anchor: { ...anchorBase, turnId: first.id },
      });
    }
    run = [];
  };
  for (const t of turns) {
    if (t.role === "user") {
      flush(t);
      items.push(turnItem(t, "user"));
    } else if (isMeta(t)) {
      flush(t);
      items.push(turnItem(t, "meta"));
    } else if (isTerminalFailure(t)) {
      flush(t);
      items.push(turnItem(t, "error"));
    } else if (isFinal(t)) {
      flush(t);
      items.push(turnItem(t, "final"));
    } else if (pinned?.has(t.id) || t.role !== "assistant") {
      flush(t);
      items.push(turnItem(t, t.text.trim() ? "final" : "meta"));
    } else run.push(t);
  }
  flush(undefined, true);
  return items;
}

/** Last diff per unique path across a run (latest state of each file) with its in-situ location. */
export function hoistedDiffs(
  run: WorkRun,
): { turnId: string; toolCallIndex: number; diff: ToolCallDiff }[] {
  const last = new Map<string, { turnId: string; toolCallIndex: number; diff: ToolCallDiff }>();
  for (const t of run.turns)
    t.toolCalls.forEach((c, ti) => {
      for (const diff of c.diffs ?? [])
        last.set(diff.path, { turnId: t.id, toolCallIndex: ti, diff });
    });
  return [...last.values()];
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return "<1s";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function formatRunSummary(s: WorkRunStats, live = false): string {
  const verb = live ? "Working" : "Worked";
  const parts = [
    s.counts.read && plural(s.counts.read, "read"),
    s.counts.edit && plural(s.counts.edit, "edit"),
    s.counts.bash && `${s.counts.bash} bash`,
    s.counts.delegate && plural(s.counts.delegate, "delegate"),
    s.counts.other && plural(s.counts.other, "tool"),
  ].filter(Boolean);
  const out = [s.durationMs === null ? verb : `${verb} ${formatDuration(s.durationMs)}`];
  if (parts.length) out.push(parts.join(", "));
  if (s.diffCount) out.push(plural(s.diffCount, "diff"));
  return out.join(" · ");
}

/** Where "fork from here" resolves: the state after a run, or the turn itself. */
export function forkPointOf(item: ThreadItem): string {
  return item.kind === "work_run" ? (item.turnIds[item.turnIds.length - 1] as string) : item.id;
}

export interface OutlineEntry {
  id: string;
  kind: "prompt" | "run" | "heading" | "final" | "error";
  depth: 0 | 1 | 2;
  label: string;
  turnId: string;
  ts: string;
  badge?: string;
}

const firstLine = (s: string, n = 80) => (s.trim().split("\n")[0] ?? "").slice(0, n);

export function buildOutline(items: ThreadItem[]): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  for (const it of items) {
    if (it.kind === "work_run") {
      const badge = it.stats.errorCount
        ? "failed"
        : it.stats.diffCount
          ? plural(it.stats.diffCount, "diff")
          : undefined;
      out.push({
        id: it.id,
        kind: "run",
        depth: 1,
        label: formatRunSummary(it.stats, it.live),
        turnId: it.anchor.turnId,
        ts: it.turns[0]?.timestamp ?? "",
        ...(badge ? { badge } : {}),
      });
      continue;
    }
    const { turn } = it;
    if (it.prominence === "meta" && !turn.text.trim()) continue;
    const base = { id: it.id, turnId: turn.id, ts: turn.timestamp };
    if (it.prominence === "user")
      out.push({ ...base, kind: "prompt", depth: 0, label: firstLine(turn.text) || "(prompt)" });
    else if (it.prominence === "error")
      out.push({
        ...base,
        kind: "error",
        depth: 1,
        label: firstLine(turn.text) || turn.stopReason || "error",
      });
    else if (it.prominence === "final") {
      out.push({ ...base, kind: "final", depth: 1, label: "Answer" });
      for (const [i, h] of turn.headings.slice(0, 8).entries())
        out.push({ ...base, id: `${turn.id}#h${i}`, kind: "heading", depth: 2, label: h });
    } else
      out.push({
        ...base,
        kind: "final",
        depth: 1,
        label: firstLine(turn.text) || turn.kind || "note",
      });
  }
  return out;
}

/** Row-level duration: `140 ms`, then `formatDuration` for ≥ 1 s. */
export function rowDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : formatDuration(ms);
}

/** Added/removed line counts across a tool call's unified diffs. */
export function diffStats(diffs: ToolCallDiff[] | undefined): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const d of diffs ?? [])
    for (const l of d.hunks.split("\n")) {
      if (l.startsWith("+") && !l.startsWith("+++")) add++;
      else if (l.startsWith("-") && !l.startsWith("---")) del++;
    }
  return { add, del };
}

const VERBS: Record<string, string> = {
  read: "read",
  edit: "edit",
  write: "write",
  bash: "ran",
  web_search: "search",
  web_fetch: "fetch",
  mu_delegate: "delegate",
  codemode: "script",
};

/** Verb for a tool row; unknown names fall through to the raw name (never hidden). */
export function toolVerb(name: string): string {
  return VERBS[name.toLowerCase()] ?? name;
}

/** Row target: summary, else path from JSON input / first diff, else first input line. */
export function toolTarget(tc: ToolCall): string {
  if (tc.summary) return tc.summary;
  try {
    const i = JSON.parse(tc.input ?? "") as Record<string, unknown>;
    const p = i.path ?? i.file_path ?? i.filePath ?? i.command ?? i.query ?? i.url;
    if (typeof p === "string" && p) return p.split("\n")[0]?.slice(0, 120) ?? "";
  } catch {
    // non-JSON input
  }
  return tc.diffs?.[0]?.path ?? (tc.input ?? "").split("\n")[0]?.slice(0, 120) ?? "";
}
