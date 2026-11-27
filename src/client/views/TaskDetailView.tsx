import { useEffect, useRef, useState } from "react";
import type { SessionBinding, TaskDetail } from "../../shared/types";
import { PlacementBadge } from "../components/Badges";
import { BreadcrumbBar, type Crumbs } from "../components/Breadcrumb";
import { CommentBox } from "../components/Composer";
import { HumanizedNote, ModeToggle, type NoteMode } from "../components/HumanizedNote";
import { MarkdownBody } from "../components/Markdown";
import { modalOpen } from "../lib/keys";
import { type OutboxItem, sendNow, sendNowNotice, taskComment } from "../lib/outbox";
import { escapeLayerOpen } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";
import { loadViewState, saveViewState } from "../lib/view-state";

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
  /** Add a review comment to the global Review Outbox; absent hides the comment buttons. */
  onComment?: (item: OutboxItem) => void;
  /** Bumped when snapshot/mu state updates so notes re-fetch live without flicker. */
  refreshKey?: string | number | undefined;
}

export function TaskDetailView(props: TaskDetailViewProps) {
  const [localRev, setLocalRev] = useState(0);
  const fetched = useJson<TaskDetail>(
    props.detail
      ? null
      : `/api/tasks/${encodeURIComponent(props.workstream)}/${encodeURIComponent(props.id)}`,
    `${props.refreshKey ?? ""}:${localRev}`,
  );
  if (props.detail)
    return <Body {...props} detail={props.detail} onPosted={() => setLocalRev((n) => n + 1)} />;
  if (fetched.state === "loading")
    return <p className="p-4 text-sm text-zinc-500">Loading task…</p>;
  if (fetched.state === "error")
    return (
      <p role="alert" className="p-4 text-sm text-red-400">
        Could not load task: {fetched.message}
      </p>
    );
  return <Body {...props} detail={fetched.data} onPosted={() => setLocalRev((n) => n + 1)} />;
}

function Body({
  detail,
  bindings = [],
  crumbs,
  onOpenSession,
  onOpenGraph,
  onComment,
  onPosted,
}: TaskDetailViewProps & { detail: TaskDetail; onPosted: () => void }) {
  const beautify = useBeautify(detail);
  const viewKey = `task:${detail.key}`;
  // Which comment box is open: the whole task, or a note by seq.
  const [commenting, setCommenting] = useState<number | "task" | null>(null);
  // Active note index for j/k navigation + `r` reply (restored on Back).
  const [activeNote, setActiveNote] = useState<number>(() => loadViewState(viewKey).index ?? -1);
  const sectionRef = useRef<HTMLElement>(null);
  const noteListRef = useRef<HTMLOListElement>(null);
  const mounted = useRef(false);
  const [added, setAdded] = useState(0);
  const [notice, setNoticeState] = useState<{ ok: boolean; text: string } | null>(null);
  const setNotice = (text: string, ok = true) => setNoticeState({ ok, text });
  useEffect(() => {
    const scroller = sectionRef.current;
    if (!scroller) return;
    const saved = loadViewState(viewKey).scrollTop;
    let raf = 0;
    if (typeof saved === "number") {
      scroller.scrollTop = saved;
      raf = requestAnimationFrame(() => {
        scroller.scrollTop = saved;
      });
    }
    const onScroll = () => saveViewState(viewKey, { scrollTop: scroller.scrollTop });
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [viewKey]);
  useEffect(() => {
    if (!notice?.ok) return; // errors stay until the next action
    const t = setTimeout(() => setNoticeState(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    saveViewState(viewKey, { index: activeNote });
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    // Only when the highlight moves: a note arriving live must not yank the viewport.
    if (activeNote < 0) return;
    const el = noteListRef.current?.querySelector<HTMLElement>(`[data-note-idx="${activeNote}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeNote, viewKey]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        el?.tagName === "INPUT" ||
        el?.tagName === "TEXTAREA" ||
        el?.tagName === "SELECT" ||
        !!el?.isContentEditable;
      if (e.metaKey || e.ctrlKey || e.altKey || modalOpen() || escapeLayerOpen() || typing) return;
      if (e.key === "j" || e.key === "ArrowDown") {
        if (detail.notes.length === 0) return;
        e.preventDefault();
        setActiveNote((i) => Math.min(detail.notes.length - 1, i < 0 ? 0 : i + 1));
      } else if (e.key === "k" || e.key === "ArrowUp") {
        if (detail.notes.length === 0) return;
        e.preventDefault();
        setActiveNote((i) => (i <= 0 ? 0 : i - 1));
      } else if (e.key === "G" || e.key === "End") {
        if (detail.notes.length === 0) return;
        e.preventDefault();
        setActiveNote(detail.notes.length - 1);
      } else if (e.key === "Home" || e.key === "0") {
        if (detail.notes.length === 0) return;
        e.preventDefault();
        setActiveNote(0);
      } else if (e.key === "r" && onComment && activeNote >= 0) {
        const n = detail.notes[activeNote];
        if (n) {
          e.preventDefault();
          setCommenting(n.seq);
        }
      } else if (e.key === "c" && onComment) {
        e.preventDefault();
        setCommenting("task");
      } else if (e.key === "Escape" && activeNote >= 0 && commenting === null) {
        // Capture phase + stopImmediatePropagation: clear the highlight, never close the page.
        e.preventDefault();
        e.stopImmediatePropagation();
        setActiveNote(-1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onComment, detail.notes, activeNote, commenting]);
  const sessionKey = (bindings.find((b) => b.active) ?? bindings[0])?.sessionKey;
  const makeItem = (body: string, kind: Parameters<typeof taskComment>[1]["kind"]) => {
    const note =
      typeof commenting === "number" ? detail.notes.find((n) => n.seq === commenting) : undefined;
    return taskComment(detail, { body, kind, sessionKey, note });
  };
  const save = (body: string, kind: Parameters<typeof taskComment>[1]["kind"]) => {
    onComment?.(makeItem(body, kind));
    setCommenting(null);
    setAdded((n) => n + 1);
  };
  // ⌘↵: persisted to the outbox before delivery; the editor closes only once it is saved.
  const posting = useRef(false);
  const [postingNow, setPostingNow] = useState(false);
  const postNow = async (body: string, kind: Parameters<typeof taskComment>[1]["kind"]) => {
    if (posting.current) return;
    posting.current = true;
    setPostingNow(true);
    try {
      const o = await sendNow(makeItem(body, kind), {
        kind: "note",
        taskKey: detail.key,
        workstream: detail.workstream,
      });
      const n = sendNowNotice(o, "Note posted");
      setNotice(n.text, n.ok);
      if (o.persisted) setCommenting(null);
      if (n.ok) onPosted();
    } finally {
      posting.current = false;
      setPostingNow(false);
    }
  };
  const commentBtn = (target: number | "task", label: string) =>
    onComment && (
      <button
        type="button"
        data-action="comment-task"
        onClick={() => setCommenting(target)}
        className="rounded border border-amber-500/50 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/20"
      >
        💬 {label}
        {target === "task" && (
          <kbd className="ml-1.5 rounded border border-amber-500/40 px-1 font-mono text-[10px] text-amber-300/80">
            c
          </kbd>
        )}
      </button>
    );
  const box = (target: number | "task", label: string) =>
    commenting === target && (
      <CommentBox
        label={label}
        onSave={save}
        onSendNow={(b, k) => void postNow(b, k)}
        sendLabel="Post note"
        busy={postingNow}
        onCancel={() => setCommenting(null)}
      />
    );
  return (
    <section
      ref={sectionRef}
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
          <div className="mt-1 flex items-center gap-2">
            {commentBtn("task", "Comment on task")}
            {added > 0 && (
              <span role="status" data-comment-added className="text-[11px] text-amber-300">
                {added} in review outbox
              </span>
            )}
            {notice && (
              <span
                role="status"
                className={`text-[11px] ${notice.ok ? "text-emerald-300" : "text-red-300"}`}
              >
                {notice.text}
              </span>
            )}
          </div>
          {box("task", `Comment on ${detail.key}`)}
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
          <div className="mb-1 flex items-center gap-2">
            <h2 className="text-sm font-medium">Notes</h2>
            {detail.notes.some((n) => n.kind !== "review") && <BeautifyBar b={beautify} />}
          </div>
          {beautify.mode === "beautified" && beautify.markdown !== null && (
            <div data-beautified className="mb-2 rounded border border-blue-900 p-2">
              <MarkdownBody text={beautify.markdown} />
            </div>
          )}
          <ol ref={noteListRef} data-notes className="space-y-2">
            {detail.notes.map((n, idx) => {
              const active = idx === activeNote;
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard j/k navigation is handled at window level
                <li
                  key={n.seq}
                  data-note-idx={idx}
                  data-active={active ? "true" : undefined}
                  onClick={() => setActiveNote(idx)}
                  className={`rounded border p-2 transition-colors ${
                    active
                      ? "border-blue-400/70 bg-blue-500/5 ring-1 ring-blue-400/40"
                      : "border-zinc-700"
                  }`}
                >
                  <div className="mb-1 flex items-center gap-2 text-[11px] text-zinc-500">
                    <span>
                      #{n.seq} · {n.kind} · {n.author} · {n.at}
                    </span>
                    <span className="ml-auto flex items-center gap-1">
                      {active && onComment && (
                        <kbd className="rounded border border-zinc-700 px-1 font-mono text-[10px] text-zinc-400">
                          r
                        </kbd>
                      )}
                      {commentBtn(n.seq, "Comment")}
                    </span>
                  </div>
                  {box(n.seq, `Comment on note #${n.seq}`)}
                  <HumanizedNote
                    text={n.text}
                    mode={beautify.mode === "raw" ? "raw" : "formatted"}
                  />
                </li>
              );
            })}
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

function useBeautify(detail: TaskDetail) {
  const [mode, setMode] = useState<NoteMode>("formatted");
  const [markdown, setMarkdown] = useState<string | null>(null);
  // A beautified result belongs to the exact title + notes it was made from: drop it when a
  // note arrives or the title changes (live refresh), so it is never stale.
  const inputs = `${detail.key}|${detail.title}|${detail.status}|${detail.substate}|${detail.notes.map((n) => n.seq).join(",")}`;
  // Latest inputs, so a reply that lands after the task changed is dropped, not rendered.
  const current = useRef(inputs);
  current.current = inputs;
  const [madeFrom, setMadeFrom] = useState(inputs);
  if (madeFrom !== inputs) {
    setMadeFrom(inputs);
    setMarkdown(null);
    if (mode === "beautified") setMode("formatted");
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (markdown !== null) return setMode("beautified");
    const askedFor = inputs;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(detail.workstream)}/${encodeURIComponent(detail.id)}/beautify`,
        { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
      );
      const j = (await res.json().catch(() => ({}))) as {
        markdown?: string;
        error?: string;
        message?: string;
      };
      if (!res.ok || typeof j.markdown !== "string")
        throw new Error(j.error ?? j.message ?? `${res.status} ${res.statusText}`);
      if (current.current !== askedFor) return; // task changed while waiting: stale result
      setMarkdown(j.markdown);
      setMode("beautified");
    } catch (e) {
      // A late failure for inputs that have since changed is as stale as a late success.
      if (current.current === askedFor) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { mode, setMode, markdown, busy, error, run };
}

function BeautifyBar({ b }: { b: ReturnType<typeof useBeautify> }) {
  return (
    <div className="flex items-center gap-2">
      <ModeToggle
        modes={b.markdown !== null ? ["beautified", "formatted", "raw"] : ["formatted", "raw"]}
        mode={b.mode}
        onChange={b.setMode}
      />
      <button
        type="button"
        data-beautify
        title="Sends this task's notes to the configured Beautify model (MURAL_BEAUTIFY_MODEL) to reformat them; the AI output is a reformat, not a verified copy"
        disabled={b.busy}
        onClick={() => void b.run()}
        className="rounded border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-300 disabled:opacity-50"
      >
        {b.busy ? "Beautifying…" : "✨ Beautify"}
      </button>
      {b.error && (
        <span role="alert" className="text-[11px] text-red-400">
          {b.error}
        </span>
      )}
    </div>
  );
}
