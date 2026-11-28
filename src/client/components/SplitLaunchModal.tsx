// The Goal's `s` gesture (fork-split-join spec §3): Split -> wave (mural-registered delegate
// calls, run by mural's bounded runner) or Split -> subtasks (tasks blocking the Goal, workers in
// worktrees, capped). Posts one `/api/actions/split` with a `mode`; the server writes LAUNCH [v1]
// on the Goal first, so the set shows at once with its slots dashed until mu shows them.
import { useEffect, useRef, useState } from "react";
import type { ActionResult, GoalSet } from "../../shared/types";
import { describeResult, postAction } from "../lib/api";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";

export type SplitMode = "wave" | "subtasks";
export interface SplitPartLine {
  id: string;
  text: string;
  after?: string[];
}

const LINE = /^([a-z0-9_][a-z0-9_-]*)(?:\s+after\s+([a-z0-9_,\s-]+?))?\s*:\s*(.+)$/;

/** One part per line: `id: text`, or (subtasks) `id after a,b: text`. Bad lines are kept as errors. */
export function parseSplitParts(text: string): { parts: SplitPartLine[]; bad: string[] } {
  const parts: SplitPartLine[] = [];
  const bad: string[] = [];
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l) continue;
    const m = LINE.exec(l);
    if (!m) {
      bad.push(l);
      continue;
    }
    const after = (m[2] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    parts.push({
      id: m[1] as string,
      text: (m[3] as string).trim(),
      ...(after.length ? { after } : {}),
    });
  }
  return { parts, bad };
}

export function buildSplitLaunch(f: {
  mode: SplitMode;
  workstream: string;
  goal: string;
  label: string;
  repo: string;
  base: string;
  brief: string;
  parts: string;
}): Record<string, unknown> {
  return {
    mode: f.mode,
    workstream: f.workstream,
    goal: f.goal,
    label: f.label.trim(),
    repo: f.repo.trim(),
    ...(f.mode === "subtasks" && f.base.trim() ? { base: f.base.trim() } : {}),
    ...(f.brief.trim() ? { brief: f.brief.trim() } : {}),
    parts: parseSplitParts(f.parts).parts,
  };
}

export interface RunnerStatus {
  cap: number;
  waves: { running: string[]; errors: Record<string, string> };
  subtasks: { spawning: string[]; errors: Record<string, string> };
}

/** How often the Goal re-reads the runner's errors while it has split sets. */
export const SPLIT_POLL_MS = 5000;

/** The runner's errors for `sets` only: wave calls by call id, subtask spawns by task key. */
export function splitErrorsFor(
  status: RunnerStatus,
  sets: readonly GoalSet[],
): { key: string; kind: "wave" | "subtasks"; message: string }[] {
  const mine = new Set<string>();
  for (const set of sets)
    for (const s of set.slots) {
      for (const m of s.members ?? []) mine.add(m.callId);
      if (s.callId) mine.add(s.callId);
      if (s.taskKey) mine.add(s.taskKey);
      if (s.ref.startsWith("task:")) mine.add(s.ref.slice(5));
      // A call the runner failed before mu observed it still names its slot.
      if (s.ref.startsWith("delegate:")) mine.add(s.ref.slice("delegate:".length));
    }
  const pick = (kind: "wave" | "subtasks", errors: Record<string, string>) =>
    Object.entries(errors)
      .filter(([k]) => mine.has(k))
      .map(([key, message]) => ({ key, kind, message }));
  return [...pick("wave", status.waves.errors), ...pick("subtasks", status.subtasks.errors)];
}

/** The split runner's errors for this Goal's sets (they fail after the modal is gone). */
export function GoalSplitErrors({
  goalKey,
  sets,
  refreshKey,
}: {
  goalKey: string;
  sets: readonly GoalSet[];
  refreshKey?: string | number | undefined;
}) {
  const split = sets.filter((s) => s.kind === "wave" || s.kind === "subtasks");
  const [poll, setPoll] = useState(0);
  const any = split.length > 0;
  useEffect(() => {
    if (!any) return;
    const id = setInterval(() => setPoll((n) => n + 1), SPLIT_POLL_MS);
    return () => clearInterval(id);
  }, [any]);
  const status = useJson<RunnerStatus>(
    any ? `/api/split/status?goal=${encodeURIComponent(goalKey)}` : null,
    `${refreshKey ?? ""}:${poll}`,
  );
  if (status.state !== "ok") return null;
  const errors = splitErrorsFor(status.data, split);
  if (!errors.length) return null;
  return (
    <ul
      data-goal-split-errors
      role="alert"
      aria-label="Split runner errors"
      className="space-y-0.5 border-b border-zinc-800 px-3 py-1 text-[11px] text-red-300"
    >
      {errors.slice(0, 8).map((e) => (
        <li key={`${e.kind}:${e.key}`}>
          {e.kind === "wave" ? "wave run" : "worker spawn"}{" "}
          <span className="font-mono">{e.key}</span>: {e.message}
        </li>
      ))}
      {errors.length > 8 && <li>… {errors.length - 8} more</li>}
    </ul>
  );
}

const REPO_KEY = "mural.split.repo";
const input =
  "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 disabled:opacity-50";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="block text-[11px] text-zinc-400">
      <span className="mb-0.5 block">{label}</span>
      {children}
    </div>
  );
}

export function SplitLaunchModal({
  workstream,
  goal,
  onClose,
  onChanged,
  post = postAction,
}: {
  workstream: string;
  goal: string;
  onClose: () => void;
  onChanged?: () => void;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
}) {
  useEscapeCapture(true, onClose);
  // Focus the first control so Enter / Space never hit the button behind the modal.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("input:not([disabled]), textarea")?.focus();
  }, []);
  const [mode, setMode] = useState<SplitMode>("wave");
  const [label, setLabel] = useState("");
  const [repo, setRepo] = useState(() => {
    try {
      return localStorage.getItem(REPO_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [base, setBase] = useState("");
  const [brief, setBrief] = useState("");
  const [parts, setParts] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const status = useJson<RunnerStatus>("/api/split/status", result ? 1 : 0);
  const runner = status.state === "ok" ? status.data : null;

  const parsed = parseSplitParts(parts);
  const hasAfter = parsed.parts.some((p) => p.after);
  const ready =
    /^[a-z0-9_][a-z0-9_-]*$/.test(label.trim()) &&
    repo.trim().startsWith("/") &&
    parsed.parts.length >= 2 &&
    parsed.bad.length === 0 &&
    !(mode === "wave" && hasAfter);
  const submit = async () => {
    setBusy(true);
    try {
      localStorage.setItem(REPO_KEY, repo.trim());
    } catch {}
    const r = await post(
      "split",
      buildSplitLaunch({ mode, workstream, goal, label, repo, base, brief, parts }),
    );
    setBusy(false);
    setResult(r);
    // LAUNCH is written first: even a partial launch moved the Goal.
    if (r.ok || (r.data && typeof r.data === "object")) onChanged?.();
  };
  const done = result?.ok === true;
  const described = result ? describeResult(result) : null;
  const errors = runner
    ? Object.entries(mode === "wave" ? runner.waves.errors : runner.subtasks.errors)
    : [];
  const cap = runner?.cap;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50">
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label="Split goal"
        data-write-modal="split-launch"
        className="max-h-[90vh] w-[34rem] max-w-[95vw] space-y-2 overflow-y-auto rounded-lg border border-zinc-600 bg-zinc-900 p-4 text-zinc-200 shadow-2xl"
      >
        <h2 className="text-sm font-semibold">
          Split <span className="font-mono">{`${workstream}/${goal}`}</span>
        </h2>
        <div role="radiogroup" aria-label="Split mode" className="flex gap-3 text-xs">
          {(
            [
              ["wave", "wave (delegate calls)"],
              ["subtasks", "subtasks (workers in worktrees)"],
            ] as const
          ).map(([k, text]) => (
            <label key={k} className="flex items-center gap-1">
              <input
                type="radio"
                name="split-mode"
                data-split-mode={k}
                checked={mode === k}
                onChange={() => setMode(k)}
              />
              {text}
            </label>
          ))}
        </div>
        <Field label={mode === "wave" ? "Wave label (also the set id)" : "Set id"}>
          <input
            aria-label="Set label"
            className={input}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
        <Field label="Repo (absolute path of a git checkout)">
          <input
            aria-label="Repo"
            className={`${input} font-mono`}
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
          />
        </Field>
        {mode === "subtasks" && (
          <Field label="Worktree base sha (default: the repo's HEAD)">
            <input
              aria-label="Base sha"
              className={`${input} font-mono`}
              value={base}
              onChange={(e) => setBase(e.target.value)}
            />
          </Field>
        )}
        <Field
          label={
            mode === "wave"
              ? "Parts, one per line: id: prompt (min 2)"
              : "Parts, one per line: id: title, or id after a,b: title (min 2)"
          }
        >
          <textarea
            aria-label="Parts"
            rows={5}
            className={`${input} font-mono`}
            value={parts}
            onChange={(e) => setParts(e.target.value)}
          />
        </Field>
        {parsed.bad.length > 0 && (
          <p data-split-bad className="text-[11px] text-red-300">
            not a part line: {parsed.bad[0]}
          </p>
        )}
        {mode === "wave" && hasAfter && (
          <p className="text-[11px] text-red-300">wave parts run in parallel: no `after`</p>
        )}
        <Field
          label={
            mode === "wave"
              ? "Shared brief (before each prompt)"
              : "Shared brief (after each part's title)"
          }
        >
          <textarea
            aria-label="Brief"
            rows={3}
            className={input}
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
          />
        </Field>
        <p data-split-explain className="text-[11px] text-zinc-500">
          {mode === "wave"
            ? `Writes LAUNCH [v1] on the goal, registers each part as a mu delegate call (caller mural:<installation-id>, recorded on this goal), then this mural server runs them with \`mu delegates run\`, ${cap ?? "a few"} at a time; the rest wait as queued calls in mu. Runs fork a foreground pi: start mural from a normal terminal, not inside an agent sandbox.`
            : `Writes LAUNCH [v1] on the goal, adds each part as a task blocking it (after-edges wired), then spawns a pi worker per ready task in its own worktree, ${cap ?? "a few"} at a time; the rest wait in mu until a slot frees.`}
        </p>
        {errors.length > 0 && (
          <ul data-split-errors className="space-y-0.5 text-[11px] text-red-300">
            {errors.slice(0, 5).map(([k, m]) => (
              <li key={k}>
                <span className="font-mono">{k}</span>: {m}
              </li>
            ))}
          </ul>
        )}
        {described && (
          <p
            role="status"
            data-result={described.tone}
            className={`text-xs ${done ? "text-emerald-300" : "text-red-300"}`}
          >
            {done
              ? "Launched: the set is on the goal (slots dashed until mu shows them)"
              : described.text}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200"
          >
            {done ? "Close" : "Cancel"}
          </button>
          {!done && (
            <button
              type="button"
              data-submit
              disabled={!ready || busy}
              onClick={() => void submit()}
              className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
            >
              {busy ? "Launching…" : "Launch"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
