import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentSummary } from "../../shared/types";
import { PlacementBadge, SourceBadge } from "../components/Badges";
import { HarnessAvatar, ThreadMark } from "../components/Vocab";
import { fuzzyFilter } from "../lib/fuzzy";
import { isTypingTarget, navIndex } from "../lib/nav";
import { loadViewState, saveViewState } from "../lib/view-state";

const STATE_TONE: Record<string, string> = {
  busy: "border-sky-500/60 bg-sky-500/15 text-sky-300",
  working: "border-sky-500/60 bg-sky-500/15 text-sky-300",
  running: "border-sky-500/60 bg-sky-500/15 text-sky-300",
  blocked: "border-orange-500/60 bg-orange-500/15 text-orange-300",
  needs_input: "border-orange-500/60 bg-orange-500/15 text-orange-300",
  permission: "border-orange-500/60 bg-orange-500/15 text-orange-300",
  input: "border-orange-500/60 bg-orange-500/15 text-orange-300",
  done: "border-emerald-500/60 bg-emerald-500/10 text-emerald-400",
  idle: "border-zinc-700 bg-zinc-800/60 text-zinc-400",
  error: "border-red-500/60 bg-red-500/15 text-red-300",
  crashed: "border-red-500/60 bg-red-500/15 text-red-300",
  dead: "border-red-500/60 bg-red-500/15 text-red-300",
  stalled: "border-amber-500/60 bg-amber-500/15 text-amber-300",
};

interface Props {
  agents: AgentSummary[];
  onOpen: (agent: AgentSummary) => void;
  keysEnabled: boolean;
}

export function AgentsView({ agents, onOpen, keysEnabled }: Props) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(() => loadViewState("agents").index ?? 0);
  const search = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const mounted = useRef(false);

  const shown = useMemo(
    () =>
      fuzzyFilter(
        agents,
        query,
        (a) =>
          `${a.name} ${a.harness} ${a.state} ${a.host ?? ""} ${a.workstream ?? ""} ${a.taskKey ?? ""}`,
      ),
    [agents, query],
  );
  const sel = shown.length ? Math.min(index, shown.length - 1) : -1;

  useEffect(() => {
    const scroller = listRef.current?.closest("main");
    if (!scroller) return;
    const saved = loadViewState("agents").scrollTop;
    let raf = 0;
    if (typeof saved === "number") {
      scroller.scrollTop = saved;
      raf = requestAnimationFrame(() => {
        scroller.scrollTop = saved;
      });
    }
    const onScroll = () => saveViewState("agents", { scrollTop: scroller.scrollTop });
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    if (sel >= 0) saveViewState("agents", { index: sel });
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
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) {
        if (e.key === "Escape") (e.target as HTMLElement).blur();
        return;
      }
      const n = navIndex(e.key, Math.max(sel, 0), shown.length);
      if (n !== null) {
        e.preventDefault();
        setIndex(n);
      } else if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === "Enter" && sel >= 0) {
        e.preventDefault();
        const item = shown[sel];
        if (item) onOpen(item);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keysEnabled, sel, shown, onOpen]);

  return (
    <section aria-label="Agents" className="mx-auto max-w-3xl p-4">
      <div className="mb-3 flex items-center gap-2">
        <input
          ref={search}
          value={query}
          placeholder="Filter agents (/)"
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          className="flex-1 rounded border border-zinc-700 bg-transparent px-2 py-1 text-sm outline-none"
        />
        <span className="text-xs text-zinc-500">
          {shown.length}/{agents.length}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">No live agents.</p>
      ) : (
        <ul ref={listRef} className="flex flex-col gap-2">
          {shown.map((a, i) => {
            const tone =
              STATE_TONE[a.state.toLowerCase()] ?? "border-zinc-700 bg-zinc-800/50 text-zinc-300";
            return (
              <li
                key={a.id}
                data-testid="agent-item"
                aria-current={i === sel}
                className={`rounded-2xl rounded-bl-sm border bg-[#14161b] p-3 transition-colors ${i === sel ? "border-blue-400" : "border-zinc-800 hover:border-zinc-700"}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${tone}`}
                  >
                    {a.state}
                  </span>
                  <ThreadMark />
                  <HarnessAvatar harness={a.harness} live={tone.includes("sky")} />
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                    {a.harness}
                  </span>
                  <SourceBadge source={a.source} />
                  <PlacementBadge placement={a.placement} />
                  <button
                    type="button"
                    onClick={() => onOpen(a)}
                    className="font-medium text-zinc-100 hover:text-blue-300"
                  >
                    {a.name}
                  </button>
                  {a.workstream && (
                    <span className="ml-auto font-mono text-xs text-zinc-500">
                      {a.taskKey ?? a.workstream}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
