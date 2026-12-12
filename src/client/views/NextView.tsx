import { useEffect, useRef, useState } from "react";
import type { ActionResult, NextItem, NextKind } from "../../shared/types";
import { KindBadge, PlacementBadge, SourceBadge } from "../components/Badges";
import { SetCardRow } from "../components/SetCardRow";
import {
  HarnessAvatar,
  harnessOfKey,
  ROLE_STYLE,
  RoleBadge,
  roleOf,
  TaskMark,
  ThreadMark,
} from "../components/Vocab";
import { describeResult, type Tone } from "../lib/api";
import { fuzzyFilter } from "../lib/fuzzy";
import { modalOpen } from "../lib/keys";
import { blurStaleButton, isInteractiveTarget, isTypingTarget, navIndex } from "../lib/nav";
import type { SetCard } from "../lib/set-cards";
import { escapeLayerOpen } from "../lib/useEscapeCapture";
import { loadViewState, saveViewState } from "../lib/view-state";

export type NextShape = "task" | "thread" | "combined";
const TERMINAL: NextKind[] = ["done", "error", "crashed", "dead", "refused_delegate"];

/** Pure task / pure thread / combined task+thread. Threads win ties as the rounded card. */
export const nextShape = (i: NextItem): NextShape =>
  i.sessionKey ? (i.taskKey ? "combined" : "thread") : "task";

export type NextFilter = { source?: NextItem["source"]; kind?: NextKind; query?: string };

const searchText = (i: NextItem) =>
  [i.title, i.summary, i.kind, i.source, i.workstream, i.taskKey, i.host].filter(Boolean).join(" ");

/** Filter by source/kind/fuzzy query. `both` items match either source. Urgency-sorted (desc). */
export function filterNext(items: NextItem[], f: NextFilter): NextItem[] {
  const base = items
    .filter((i) => !f.source || i.source === f.source || i.source === "both")
    .filter((i) => !f.kind || i.kind === f.kind)
    .sort((a, b) => b.urgency - a.urgency);
  return fuzzyFilter(base, f.query ?? "", searchText);
}

const ACTION_LABEL: Record<NextItem["actions"][number], string> = {
  reply: "Reply",
  answer: "Answer",
  abort: "Abort",
  jump: "Jump",
  open_task: "Open task",
};

interface Props {
  items: NextItem[];
  /** Enter / click on an item. */
  onOpen: (item: NextItem) => void;
  /** Resolve with the ActionResult (if the action posted) so failures can be shown on the card. */
  onAction?: (
    item: NextItem,
    action: NextItem["actions"][number],
  ) => Promise<ActionResult | undefined> | undefined;
  /** Disable window key handling (e.g. while an overlay is open). */
  keysEnabled?: boolean;
  initialFilter?: NextFilter;
  /** Candidate sets needing a decision (spec §5): listed first; `J` / Enter opens the review. */
  sets?: SetCard[];
  onJoin?: (card: SetCard) => void;
}

const TONE: Record<Tone, string> = {
  success: "text-green-400",
  warning: "text-yellow-400",
  error: "text-red-400",
  note: "text-zinc-400",
};

const SOURCES: NonNullable<NextFilter["source"]>[] = ["mu", "murmur"];

export function NextView({
  items,
  onOpen,
  onAction,
  keysEnabled = true,
  initialFilter = {},
  sets = [],
  onJoin,
}: Props) {
  const [filter, setFilter] = useState<NextFilter>(initialFilter);
  const [index, setIndex] = useState(() => loadViewState("next").index ?? 0);
  const search = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const mounted = useRef(false);
  /** Item whose Abort awaits an explicit inline confirmation. */
  const [confirmAbort, setConfirmAbort] = useState<string | null>(null);
  const [status, setStatus] = useState<{ id: string; tone: Tone; text: string } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  // Rows: set cards first (indices 0..cards-1), then the items.
  // Set cards are mu Goal sets: hidden under a kind filter and under the murmur-only chip.
  const cards =
    filter.kind || filter.source === "murmur"
      ? []
      : fuzzyFilter(sets, filter.query ?? "", (c) => `${c.key} ${c.set.kind} set ${c.reason}`);
  const shown = filterNext(items, filter);
  const total = cards.length + shown.length;
  const sel = Math.min(index, Math.max(total - 1, 0));

  // Restore saved scroll position on mount and persist it as the user scrolls.
  useEffect(() => {
    // The always-mounted <section> (the list may be empty on first load); <main> is shared
    // with other tabs, so an unvisited view starts at the top instead of inheriting scroll.
    const scroller = sectionRef.current?.closest("main");
    if (!scroller) return;
    const saved = loadViewState("next").scrollTop ?? 0;
    scroller.scrollTop = saved;
    const raf = requestAnimationFrame(() => {
      scroller.scrollTop = saved;
    });
    const onScroll = () => saveViewState("next", { scrollTop: scroller.scrollTop });
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    saveViewState("next", { index: sel });
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const el = listRef.current?.querySelector<HTMLElement>('[aria-current="true"]');
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [sel]);

  useEffect(() => {
    if (!keysEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || modalOpen() || escapeLayerOpen()) return;
      if (isTypingTarget(e.target)) {
        if (e.key === "Escape") {
          setFilter((f) => ({ ...f, query: "" }));
          search.current?.blur();
        }
        return;
      }
      const n = navIndex(e.key, sel, total);
      const card = cards[sel];
      const item = shown[sel - cards.length];
      if (n !== null) {
        e.preventDefault();
        blurStaleButton();
        setIndex(n);
      } else if (card && (e.key === "J" || (e.key === "Enter" && !isInteractiveTarget(e.target)))) {
        e.preventDefault();
        onJoin?.(card);
      } else if (e.key === "Enter" && item && !isInteractiveTarget(e.target)) {
        e.preventDefault();
        onOpen(item);
      } else if (e.key === "Escape") {
        setFilter({});
      } else if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keysEnabled, sel, shown, onOpen, cards, total, onJoin]);

  const act = async (item: NextItem, a: NextItem["actions"][number]) => {
    if (a === "abort") {
      setConfirmAbort(null);
    }
    setPending(item.id);
    setStatus(null);
    try {
      const r = await onAction?.(item, a);
      if (r) setStatus({ id: item.id, ...describeResult(r) });
    } finally {
      setPending(null);
    }
  };

  const chip = (active: boolean) =>
    `rounded-full border px-2 py-0.5 text-xs ${active ? "border-blue-400 text-blue-300" : "border-zinc-700 text-zinc-400"}`;

  return (
    <section ref={sectionRef} aria-label="Next" className="mx-auto max-w-3xl p-4">
      <div className="mb-3 flex items-center gap-2">
        <input
          ref={search}
          value={filter.query ?? ""}
          placeholder="Filter (/)"
          onChange={(e) => {
            setFilter((f) => ({ ...f, query: e.target.value }));
            setIndex(0);
          }}
          className="flex-1 rounded border border-zinc-700 bg-transparent px-2 py-1 text-sm outline-none"
        />
        {SOURCES.map((s) => (
          <button
            key={s}
            type="button"
            className={chip(filter.source === s)}
            onClick={() => setFilter((f) => ({ ...f, source: f.source === s ? undefined : s }))}
          >
            {s}
          </button>
        ))}
      </div>
      {total === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">Nothing needs you.</p>
      ) : (
        <ul ref={listRef} className="flex flex-col gap-2">
          {cards.map((c, i) => (
            <SetCardRow key={c.key} card={c} current={i === sel} onJoin={() => onJoin?.(c)} />
          ))}
          {shown.map((item, i) => (
            <li
              key={item.id}
              data-testid="next-item"
              aria-current={i + cards.length === sel}
              data-shape={nextShape(item)}
              data-role={item.role ? roleOf(item.role) : undefined}
              className={`border p-3 ${
                item.role ? ROLE_STYLE[roleOf(item.role)].card : "border-zinc-800 bg-[#14161b]"
              } ${
                nextShape(item) === "task"
                  ? "rounded-none border-l-4 border-l-zinc-400"
                  : "rounded-2xl rounded-bl-sm"
              } ${i + cards.length === sel ? "ring-2 ring-blue-400" : ""}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                {nextShape(item) === "task" ? (
                  <TaskMark />
                ) : (
                  <>
                    <ThreadMark />
                    <HarnessAvatar
                      harness={harnessOfKey(item.sessionKey)}
                      live={!TERMINAL.includes(item.kind)}
                    />
                  </>
                )}
                {nextShape(item) === "combined" && (
                  <span
                    data-chip="task"
                    className="rounded-none border border-zinc-600 px-1 font-mono text-[10px] text-zinc-300"
                  >
                    <TaskMark /> {item.taskKey}
                  </span>
                )}
                <RoleBadge role={item.role} />
                <KindBadge kind={item.kind} />
                <SourceBadge source={item.source} />
                <PlacementBadge placement={item.placement} />
                <button type="button" onClick={() => onOpen(item)} className="font-medium">
                  {item.title}
                </button>
              </div>
              <p className="mt-1 text-sm text-zinc-400">{item.summary}</p>
              <div className="mt-2 flex gap-2">
                {item.actions.map((a) =>
                  a === "abort" && confirmAbort === item.id ? (
                    <span key={a} className="flex items-center gap-1">
                      <button
                        type="button"
                        data-action="abort-confirm"
                        disabled={pending === item.id}
                        onClick={() => void act(item, a)}
                        className="rounded bg-red-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-red-600 disabled:opacity-40"
                      >
                        Confirm abort
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAbort(null)}
                        className="rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:text-zinc-200"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      key={a}
                      type="button"
                      data-action={a}
                      disabled={pending === item.id}
                      onClick={() => (a === "abort" ? setConfirmAbort(item.id) : void act(item, a))}
                      className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 disabled:opacity-40"
                    >
                      {ACTION_LABEL[a]}
                    </button>
                  ),
                )}
              </div>
              {status?.id === item.id && (
                <div
                  role="status"
                  data-status={status.tone}
                  className={`mt-2 text-xs ${TONE[status.tone]}`}
                >
                  {status.text}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
