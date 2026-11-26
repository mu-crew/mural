import type { GoalData } from "../../shared/types";
import { stateTone, TaskMark } from "./Vocab";

export interface GoalPick {
  key: string;
  workstream: string;
  id: string;
  title: string;
  blockers: number;
}

interface Props {
  workstream: string;
  id: string;
  data?: GoalData | undefined;
  /** Ranked by the server: umbrellas first, parked/triage excluded. */
  candidates: GoalPick[];
  onPick: (workstream: string, id: string) => void;
  /** `u` / `g`: return to the Goal. */
  onReturn: () => void;
}

export function goalProgress(data: GoalData | undefined): { closed: number; total: number } {
  const tasks = (data?.nodes ?? []).filter((n) => n.kind === "task");
  return { closed: tasks.filter((n) => n.status === "CLOSED").length, total: tasks.length };
}

/** Persistent bar: pinned Goal, status, progress, picker, one-key return. */
export function FocusBar({ workstream, id, data, candidates, onPick, onReturn }: Props) {
  const { closed, total } = goalProgress(data);
  const key = `${workstream}/${id}`;
  const options = candidates.some((c) => c.key === key)
    ? candidates
    : [{ key, workstream, id, title: data?.title ?? "", blockers: 0 }, ...candidates];
  return (
    <div
      data-focus-bar
      className="flex items-center gap-3 border-b border-zinc-800 bg-zinc-900/70 px-3 py-1 text-xs"
    >
      <button
        type="button"
        onClick={onReturn}
        title="Return to Goal (u / g)"
        className="flex items-center gap-1.5 rounded px-1 text-zinc-200 hover:bg-zinc-800"
      >
        <TaskMark />
        <span data-goal-key className="font-mono">
          {key}
        </span>
      </button>
      {data && (
        <span
          data-goal-status
          className={`rounded border px-1 text-[10px] ${stateTone(data.status)}`}
        >
          {data.status}
        </span>
      )}
      {data && <span className="max-w-[28ch] truncate text-zinc-400">{data.title}</span>}
      {data && (
        <span data-goal-progress className="text-zinc-400">
          {closed}/{total} closed
        </span>
      )}
      <label className="ml-auto flex items-center gap-1 text-zinc-500">
        <span>Goal</span>
        <select
          aria-label="Goal picker"
          value={key}
          onChange={(e) => {
            const c = options.find((o) => o.key === e.target.value);
            if (c) onPick(c.workstream, c.id);
          }}
          className="max-w-[32ch] rounded border border-zinc-700 bg-zinc-950 px-1 py-0.5 text-zinc-300"
        >
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.key}
              {o.title ? ` — ${o.title}` : ""}
              {o.blockers > 0 ? ` (${o.blockers})` : ""}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
