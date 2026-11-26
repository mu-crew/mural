import type { SessionBinding, TaskDetail } from "../../shared/types";
import { PlacementBadge } from "../components/Badges";
import { BreadcrumbBar, type Crumbs } from "../components/Breadcrumb";
import { MarkdownBody } from "../components/Markdown";
import { useJson } from "../lib/useJson";

export interface TaskDetailViewProps {
  workstream: string;
  id: string;
  /** Preloaded detail (otherwise fetched from GET /api/tasks/:ws/:id). */
  detail?: TaskDetail;
  /** Sessions bound to this task; empty/absent = sessionless task. */
  bindings?: SessionBinding[];
  crumbs?: Crumbs;
  onOpenSession?: (sessionKey: string) => void;
  onOpenGraph?: (workstream: string) => void;
}

export function TaskDetailView(props: TaskDetailViewProps) {
  const fetched = useJson<TaskDetail>(
    props.detail
      ? null
      : `/api/tasks/${encodeURIComponent(props.workstream)}/${encodeURIComponent(props.id)}`,
  );
  if (props.detail) return <Body {...props} detail={props.detail} />;
  if (fetched.state === "loading")
    return <p className="p-4 text-sm text-zinc-500">Loading task…</p>;
  if (fetched.state === "error")
    return (
      <p role="alert" className="p-4 text-sm text-red-400">
        Could not load task: {fetched.message}
      </p>
    );
  return <Body {...props} detail={fetched.data} />;
}

function Body({
  detail,
  bindings = [],
  crumbs,
  onOpenSession,
  onOpenGraph,
}: TaskDetailViewProps & { detail: TaskDetail }) {
  return (
    <section
      data-task-detail
      className="flex h-full w-full flex-col overflow-y-auto bg-zinc-950 text-zinc-200"
    >
      <BreadcrumbBar
        crumbs={crumbs ?? { workstream: detail.workstream, current: detail.id }}
        onOpenGraph={onOpenGraph}
      />
      <div className="space-y-4 p-4">
        <header>
          <h1 className="text-lg font-semibold">{detail.title}</h1>
          <p className="text-xs text-zinc-400">
            {detail.key} · {detail.status}/{detail.substate}
            {detail.owner ? ` · owner ${detail.owner}` : ""}
          </p>
        </header>

        {bindings.length === 0 ? (
          <div
            data-banner="sessionless"
            className="rounded border border-zinc-700 px-3 py-2 text-xs text-zinc-400"
          >
            No session is bound to this task — showing task notes only.
          </div>
        ) : (
          <ul className="space-y-1">
            {bindings.map((b) => (
              <li key={b.sessionKey} className="flex items-center gap-2 text-xs">
                <PlacementBadge placement={b.placement} />
                <span className="text-zinc-400">
                  {b.harness} · {b.role}
                </span>
                <button
                  type="button"
                  className="text-blue-300 underline"
                  onClick={() => onOpenSession?.(b.sessionKey)}
                >
                  Open thread
                </button>
              </li>
            ))}
          </ul>
        )}

        {detail.verdicts.length > 0 && (
          <div data-verdicts>
            <h2 className="mb-1 text-sm font-medium">Verdicts</h2>
            <ul className="space-y-1 text-xs">
              {detail.verdicts.map((v) => (
                <li key={`${v.delegate}-${v.verdict}`}>
                  <b>{v.verdict}</b> · {v.delegate} — {v.summary}
                </li>
              ))}
            </ul>
          </div>
        )}
        {detail.delegates.length > 0 && (
          <ul className="space-y-1 text-xs text-zinc-300">
            {detail.delegates.map((d) => (
              <li key={d.callId}>
                delegate {d.callId}
                {d.agent ? ` (${d.agent})` : ""}: {d.status}
              </li>
            ))}
          </ul>
        )}

        <div>
          <h2 className="mb-1 text-sm font-medium">Notes</h2>
          <ol data-notes className="space-y-2">
            {detail.notes.map((n) => (
              <li key={n.seq} className="rounded border border-zinc-700 p-2">
                <div className="mb-1 text-[11px] text-zinc-500">
                  #{n.seq} · {n.kind} · {n.author} · {n.at}
                </div>
                <MarkdownBody text={n.text} />
              </li>
            ))}
            {detail.notes.length === 0 && <li className="text-xs text-zinc-500">No notes.</li>}
          </ol>
        </div>

        {detail.hints.length > 0 && (
          <div data-hints>
            <h2 className="mb-1 text-sm font-medium">Commands</h2>
            {detail.hints.map((h) => (
              <code key={h} className="mb-1 block select-all rounded bg-zinc-900 px-2 py-1 text-xs">
                {h}
              </code>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
