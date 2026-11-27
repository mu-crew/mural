import { useState } from "react";
import type { AgentSummary } from "../../shared/types";
import { copyText } from "../lib/clipboard";
import {
  fileAsNote,
  groupMarkdown,
  groupOutbox,
  type OutboxGroup,
  type OutboxItem,
  type Poster,
  redirect,
  redirectTargets,
  removeItems,
  sendToAgent,
} from "../lib/outbox";
import { useEscapeCapture } from "../lib/useEscapeCapture";
import { ResizablePanel } from "./ResizablePanel";

const STATE_TONE: Record<OutboxItem["state"], string> = {
  draft: "text-zinc-400",
  sending: "text-sky-300",
  sent: "text-emerald-300",
  indeterminate: "text-amber-300",
  failed: "text-red-300",
};

const btn =
  "rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40";

export const needsConfirm = (g: OutboxGroup) => g.items.some((i) => i.state === "indeterminate");

export function ReviewOutbox({
  items,
  agents,
  get,
  set,
  onClose,
  post,
}: {
  items: OutboxItem[];
  agents: AgentSummary[];
  get: () => OutboxItem[];
  set: (items: OutboxItem[]) => unknown;
  onClose?: () => void;
  /** Test seam; defaults to the real action client. */
  post?: Poster;
}) {
  useEscapeCapture(true, () => onClose?.());
  const groups = groupOutbox(items, agents);
  return (
    <ResizablePanel
      storageKey="review-outbox"
      label="Review outbox"
      title={`Review outbox (${groups.reduce((n, g) => n + g.items.length, 0)})`}
      onClose={onClose}
    >
      <div data-review-outbox className="flex-1 space-y-3 overflow-auto p-3">
        {groups.length === 0 && <p className="text-sm text-zinc-500">Nothing undelivered.</p>}
        {groups.map((g) => (
          <GroupCard key={g.key} group={g} agents={agents} get={get} set={set} post={post} />
        ))}
      </div>
    </ResizablePanel>
  );
}

function GroupCard({
  group: g,
  agents,
  get,
  set,
  post,
}: {
  group: OutboxGroup;
  agents: AgentSummary[];
  get: () => OutboxItem[];
  set: (items: OutboxItem[]) => unknown;
  post: Poster | undefined;
}) {
  const [confirming, setConfirming] = useState(false);
  const [confirmingNote, setConfirmingNote] = useState(false);
  const [msg, setMsg] = useState("");
  const ids = g.items.map((i) => i.id);
  const busy = g.items.some((i) => i.state === "sending");
  const taskKey = g.taskKey ?? g.agent?.taskKey;
  const targets = redirectTargets(agents).filter((a) => a.sessionKey !== g.sessionKey);
  const unknown = needsConfirm(g);
  const opts = (confirmed: boolean) => ({ confirmed, ...(post ? { post } : {}) });

  const report = (r: { ok: boolean; code: string; message?: string } | null) =>
    setMsg(r ? (r.ok ? "Delivered" : `${r.code}${r.message ? `: ${r.message}` : ""}`) : "");

  const send = async (agent: AgentSummary, confirmed = false) => {
    setConfirming(false);
    report(await sendToAgent(get, set, ids, agent, opts(confirmed)));
  };
  const onSend = () => {
    if (!g.agent) return;
    if (unknown && !confirming) return setConfirming(true);
    return send(g.agent, unknown);
  };
  const onRedirect = async (sessionKey: string) => {
    const agent = agents.find((a) => a.sessionKey === sessionKey);
    if (!agent?.sessionKey) return;
    set(
      redirect(get(), ids, {
        sessionKey: agent.sessionKey,
        ...(agent.taskKey ? { taskKey: agent.taskKey } : {}),
      }),
    );
    // an unconfirmed batch moves group and waits for an explicit Retry there
    if (!unknown) await send(agent);
  };
  const onNote = async () => {
    if (!taskKey) return;
    // An unknown delivery may already be on the task: re-filing needs an explicit confirm.
    if (unknown && !confirmingNote) return setConfirmingNote(true);
    setConfirmingNote(false);
    report(
      await fileAsNote(get, set, ids, taskKey, {
        ...opts(unknown),
        ...(g.agent?.workstream ? { workstream: g.agent.workstream } : {}),
      }),
    );
  };

  return (
    <section data-outbox-group={g.key} className="rounded border border-zinc-800 bg-zinc-900 p-2">
      <header className="flex items-center gap-2 text-sm">
        <span
          data-destination={g.live ? "live" : "gone"}
          className={`rounded px-1.5 text-[10px] uppercase ${g.live ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}`}
        >
          {g.live ? "Live" : "Gone"}
        </span>
        <span className="min-w-0 flex-1 truncate text-zinc-200">
          {g.agent?.name ?? g.sessionKey}
          {taskKey ? <span className="text-zinc-500"> · {taskKey}</span> : null}
        </span>
        <span className="text-xs text-zinc-500">{g.items.length}</span>
      </header>
      <ul className="mt-2 space-y-1">
        {g.items.map((i) => (
          <li key={i.id} data-outbox-item={i.id} className="text-xs">
            <span data-state={i.state} className={`mr-1 font-mono ${STATE_TONE[i.state]}`}>
              {i.state}
            </span>
            {i.kind && <span className="mr-1 text-zinc-500">[{i.kind}]</span>}
            <span className="text-zinc-300">{i.body}</span>
            {i.error && <div className="text-[11px] text-zinc-500">{i.error}</div>}
          </li>
        ))}
      </ul>
      {unknown && (
        <p role="alert" data-ack-unknown className="mt-2 text-xs text-amber-300">
          Delivery of some comments is unknown (ack: unknown). Check the agent's status first:
          resending may duplicate the review.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {g.live && !confirming && (
          <button type="button" className={btn} disabled={busy} onClick={onSend}>
            {unknown ? "Retry…" : "Send"}
          </button>
        )}
        {g.live && confirming && (
          <button
            type="button"
            data-confirm-retry
            className={`${btn} border-amber-500/60 text-amber-200`}
            disabled={busy}
            onClick={onSend}
          >
            Confirm resend
          </button>
        )}
        {targets.length > 0 && (
          <select
            aria-label="Redirect to live agent"
            className="rounded border border-zinc-700 bg-zinc-950 px-1 py-0.5 text-xs text-zinc-200"
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && onRedirect(e.target.value)}
          >
            <option value="">Redirect →</option>
            {targets.map((a) => (
              <option key={a.id} value={a.sessionKey}>
                {a.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className={btn}
          disabled={busy || !taskKey}
          title={taskKey ? "Record as a review note on the task" : "No task known for this group"}
          onClick={onNote}
          {...(confirmingNote ? { "data-confirm-note": true } : {})}
        >
          {confirmingNote
            ? "Confirm re-file as note"
            : unknown
              ? "File as note…"
              : "File as task note"}
        </button>
        <button
          type="button"
          className={btn}
          onClick={async () =>
            setMsg(
              (await copyText(groupMarkdown({ items: g.items, ...(taskKey ? { taskKey } : {}) })))
                ? "Copied"
                : "Copy failed",
            )
          }
        >
          Copy Markdown
        </button>
        <button
          type="button"
          className={`${btn} text-zinc-500`}
          disabled={busy}
          onClick={() => set(removeItems(get(), ids))}
        >
          Discard
        </button>
        {msg && (
          <span role="status" className="text-xs text-zinc-400">
            {msg}
          </span>
        )}
      </div>
    </section>
  );
}
