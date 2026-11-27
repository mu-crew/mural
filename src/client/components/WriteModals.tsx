// v0.4 write loop: Promote branch -> task, Split, Accept / Join. Each posts one action.
import { useState } from "react";
import type { ActionResult, ModelsResponse } from "../../shared/types";
import { describeResult, postAction } from "../lib/api";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";

export type WriteKind = "promote" | "split" | "accept";
export type PlacementKind = "local" | "remote_workspace" | "remote_loop";

export interface WriteContext {
  workstream?: string | undefined;
  /** Goal task id (new tasks block it; Accept records on it). */
  goal?: string | undefined;
  /** Umbrella task id for Split. */
  parent?: string | undefined;
  /** Where the work came from: session key, `session @ turn`, or a task key. */
  source?: string | undefined;
  /** Suggested title/brief. */
  title?: string | undefined;
}

export const WRITE_LABEL: Record<WriteKind, string> = {
  promote: "Promote branch → task…",
  split: "Split into tasks…",
  accept: "Accept / Join…",
};

/** mu task ids are `^[a-z0-9_-]+$`. */
export function slugId(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || ""
  );
}

export const EFFORTS_FALLBACK = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

// ---- request builders (pure) ----------------------------------------------

export interface PromoteForm {
  workstream: string;
  goal: string;
  id: string;
  title: string;
  note: string;
  spawn: boolean;
  agent: string;
  placement: PlacementKind;
  host: string;
  model: string;
  effort: string;
}

/** mu's placement guide: remote workspace = `--mule` (loop here, workspace there); remote loop = `--host` (both there). */
export function buildPromote(f: PromoteForm): Record<string, unknown> {
  const placement =
    f.placement === "local"
      ? { kind: "local" }
      : { kind: f.placement === "remote_workspace" ? "mule" : "host", host: f.host.trim() };
  return {
    workstream: f.workstream.trim(),
    goal: f.goal.trim(),
    id: f.id.trim(),
    title: f.title.trim(),
    ...(f.note.trim() ? { note: f.note.trim() } : {}),
    ...(f.spawn
      ? {
          spawn: {
            agent: f.agent.trim(),
            placement,
            ...(f.model ? { model: f.model } : {}),
            ...(f.model && f.effort ? { effort: f.effort } : {}),
          },
        }
      : {}),
  };
}

/** One `id: title` (or bare title) per line. */
export function parseSplitLines(text: string): { id: string; title: string }[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /^([a-z0-9_-]+)\s*:\s*(.+)$/.exec(l);
      return m
        ? { id: m[1] as string, title: (m[2] as string).trim() }
        : { id: slugId(l), title: l };
    });
}

export function buildSplit(f: {
  workstream: string;
  parent: string;
  lines: string;
  note: string;
}): Record<string, unknown> {
  return {
    workstream: f.workstream.trim(),
    parent: f.parent.trim(),
    tasks: parseSplitLines(f.lines),
    ...(f.note.trim() ? { note: f.note.trim() } : {}),
  };
}

export const buildAccept = (f: {
  workstream: string;
  goal: string;
  source: string;
  decision: string;
}) => ({
  workstream: f.workstream.trim(),
  goal: f.goal.trim(),
  source: f.source.trim(),
  decision: f.decision.trim(),
});

// ---- UI --------------------------------------------------------------------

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

const PLACEMENTS: [PlacementKind, string][] = [
  ["local", "local"],
  ["remote_workspace", "remote workspace"],
  ["remote_loop", "remote loop"],
];

export function WriteModal({
  kind,
  context,
  onClose,
  post = postAction,
  models,
}: {
  kind: WriteKind;
  context: WriteContext;
  onClose: () => void;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
  /** Test seam; otherwise fetched from `GET /api/models` when the spawn picker is shown. */
  models?: ModelsResponse;
}) {
  useEscapeCapture(true, onClose);
  const [workstream, setWorkstream] = useState(context.workstream ?? "");
  const [goal, setGoal] = useState(context.goal ?? "");
  const [parent, setParent] = useState(context.parent ?? context.goal ?? "");
  const [title, setTitle] = useState(context.title ?? "");
  const [id, setId] = useState("");
  const [note, setNote] = useState(
    kind === "promote" && context.source ? `Promoted from ${context.source}` : "",
  );
  const [lines, setLines] = useState("");
  const [source, setSource] = useState(context.source ?? "");
  const [decision, setDecision] = useState("");
  const [spawn, setSpawn] = useState(false);
  const [agent, setAgent] = useState("");
  const [placement, setPlacement] = useState<PlacementKind>("local");
  const [host, setHost] = useState("");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);

  const fetched = useJson<ModelsResponse>(
    kind === "promote" && spawn && !models ? "/api/models" : null,
  );
  const catalog = models ?? (fetched.state === "ok" ? fetched.data : undefined);

  const effId = id || slugId(title);
  const splitTasks = parseSplitLines(lines);
  const body =
    kind === "promote"
      ? buildPromote({
          workstream,
          goal,
          id: effId,
          title,
          note,
          spawn,
          agent,
          placement,
          host,
          model,
          effort,
        })
      : kind === "split"
        ? buildSplit({ workstream, parent, lines, note })
        : buildAccept({ workstream, goal, source, decision });
  const ready =
    workstream.trim() !== "" &&
    (kind === "promote"
      ? goal.trim() !== "" &&
        title.trim() !== "" &&
        effId !== "" &&
        (!spawn || (agent.trim() !== "" && (placement === "local" || host.trim() !== "")))
      : kind === "split"
        ? parent.trim() !== "" && splitTasks.length >= 2 && splitTasks.every((t) => t.id)
        : goal.trim() !== "" && source.trim() !== "" && decision.trim() !== "");

  const submit = async () => {
    setBusy(true);
    const r = await post(kind, body);
    setBusy(false);
    setResult(r);
  };
  const done = result?.ok === true;
  const described = result ? describeResult(result) : null;
  const heading = {
    promote: "Promote branch → task",
    split: "Split into parallel tasks",
    accept: "Accept / Join",
  }[kind];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        data-write-modal={kind}
        className="max-h-[90vh] w-[32rem] max-w-[95vw] space-y-2 overflow-y-auto rounded-lg border border-zinc-600 bg-zinc-900 p-4 text-zinc-200 shadow-2xl"
      >
        <h2 className="text-sm font-semibold">{heading}</h2>
        {context.source && kind !== "accept" && (
          <p data-source className="font-mono text-[11px] text-zinc-500">
            from {context.source}
          </p>
        )}
        <Field label="Workstream">
          <input
            aria-label="Workstream"
            className={input}
            value={workstream}
            onChange={(e) => setWorkstream(e.target.value)}
          />
        </Field>

        {kind === "promote" && (
          <>
            <Field label="Title">
              <input
                aria-label="Title"
                className={input}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field label="Task id">
              <input
                aria-label="Task id"
                className={input}
                placeholder={slugId(title)}
                value={id}
                onChange={(e) => setId(e.target.value)}
              />
            </Field>
            <Field label="Blocks goal">
              <input
                aria-label="Blocks goal"
                className={input}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </Field>
            <Field label="Brief note (optional)">
              <textarea
                aria-label="Note"
                rows={2}
                className={input}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <label className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={spawn} onChange={(e) => setSpawn(e.target.checked)} />
              Spawn a worker for it
            </label>
            {spawn && (
              <fieldset data-spawn className="space-y-2 rounded border border-zinc-700 p-2">
                <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                  Harness
                  <span
                    data-harness
                    className="rounded border border-zinc-700 px-1.5 text-zinc-200"
                  >
                    pi
                  </span>
                </div>
                <Field label="Agent name">
                  <input
                    aria-label="Agent name"
                    className={input}
                    value={agent}
                    onChange={(e) => setAgent(e.target.value)}
                  />
                </Field>
                <div role="radiogroup" aria-label="Placement" className="flex gap-3 text-xs">
                  {PLACEMENTS.map(([k, label]) => (
                    <label key={k} className="flex items-center gap-1">
                      <input
                        type="radio"
                        name="placement"
                        checked={placement === k}
                        onChange={() => setPlacement(k)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {placement !== "local" && (
                  <Field label={placement === "remote_loop" ? "Mule (loop) host" : "Host profile"}>
                    <input
                      aria-label="Host"
                      className={input}
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                    />
                  </Field>
                )}
                <div className="flex gap-2">
                  <Field label="Model">
                    <select
                      aria-label="Model"
                      className={input}
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                    >
                      <option value="">default</option>
                      {catalog?.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Effort">
                    <select
                      aria-label="Effort"
                      className={input}
                      disabled={!model}
                      value={effort}
                      onChange={(e) => setEffort(e.target.value)}
                    >
                      <option value="">default</option>
                      {(catalog?.efforts ?? EFFORTS_FALLBACK).map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </fieldset>
            )}
          </>
        )}

        {kind === "split" && (
          <>
            <Field label="Umbrella task (new tasks block it)">
              <input
                aria-label="Umbrella task"
                className={input}
                value={parent}
                onChange={(e) => setParent(e.target.value)}
              />
            </Field>
            <Field label="Parallel tasks, one per line: id: title (min 2)">
              <textarea
                aria-label="Tasks"
                rows={4}
                className={`${input} font-mono`}
                value={lines}
                onChange={(e) => setLines(e.target.value)}
              />
            </Field>
            <Field label="Shared brief note (optional)">
              <textarea
                aria-label="Note"
                rows={2}
                className={input}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <p className="text-[11px] text-zinc-500">
              {splitTasks.length} task{splitTasks.length === 1 ? "" : "s"}. Spawn workers from each
              task afterwards.
            </p>
          </>
        )}

        {kind === "accept" && (
          <>
            <Field label="Source (what is being accepted)">
              <input
                aria-label="Source"
                className={input}
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
            </Field>
            <Field label="Goal">
              <input
                aria-label="Goal"
                className={input}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </Field>
            <Field label="Decision note">
              <textarea
                aria-label="Decision"
                rows={3}
                className={input}
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
              />
            </Field>
          </>
        )}

        {described && (
          <p
            role="status"
            data-result={described.tone}
            className={`text-xs ${done ? "text-emerald-300" : "text-red-300"}`}
          >
            {done ? "Done" : described.text}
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
              data-action="write-submit"
              disabled={!ready || busy}
              onClick={() => void submit()}
              className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
            >
              {busy ? "Working…" : kind === "accept" ? "Record" : "Create"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
