import type { AdapterHealth } from "../../shared/types";

export type View = "next" | "agents" | "graph" | "goal";

export function healthTone(mu: AdapterHealth, murmur: AdapterHealth | undefined): string {
  const all = [mu, murmur].filter((h): h is AdapterHealth => !!h);
  if (all.length === 0) return "bg-zinc-600";
  if (all.some((h) => h.status === "io_error" || h.status === "version_mismatch"))
    return "bg-red-500";
  if (all.some((h) => h.status === "not_initialized")) return "bg-orange-400";
  return "bg-green-500";
}

interface Props {
  view: View;
  onView: (v: View) => void;
  nextCount: number;
  agentsCount?: number;
  graphCount: number;
  health?: { mu: AdapterHealth; murmur: AdapterHealth } | undefined;
  reconnecting: boolean;
  onPalette: () => void;
  canBack?: boolean;
  canForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  uiScale?: number;
  onUiScale?: (delta: number) => void;
  workstreams?: string[];
  wsFilter?: string | null;
  onWsFilter?: (ws: string | null) => void;
  /** Undelivered review comments (already scoped by the workstream filter). */
  outboxCount?: number;
  /** Present: shows the `💬 N` Review Outbox badge. */
  onOutbox?: () => void;
  outboxOpen?: boolean;
}

export function TopBar({
  view,
  onView,
  nextCount,
  agentsCount = 0,
  graphCount,
  health,
  reconnecting,
  onPalette,
  canBack = false,
  canForward = false,
  onBack,
  onForward,
  uiScale = 110,
  onUiScale,
  workstreams = [],
  wsFilter = null,
  onWsFilter,
  outboxCount = 0,
  onOutbox,
  outboxOpen = false,
}: Props) {
  const arrow = (label: string, glyph: string, title: string, on: boolean, fn?: () => void) => (
    <button
      type="button"
      aria-label={label}
      title={title}
      disabled={!on}
      onClick={(e) => {
        fn?.();
        if (e.detail > 0) e.currentTarget.blur(); // mouse: leave Enter to the view
      }}
      className="rounded px-1.5 py-0.5 text-sm text-zinc-300 enabled:hover:bg-zinc-800 disabled:text-zinc-700"
    >
      {glyph}
    </button>
  );
  const tab = (v: View, label: string, n?: number) => (
    <button
      type="button"
      onClick={(e) => {
        onView(v);
        // Mouse clicks leave focus here; drop it so Enter goes to the view's active box.
        if (e.detail > 0) e.currentTarget.blur();
      }}
      aria-current={view === v ? "page" : undefined}
      className={`px-3 py-1 text-sm ${view === v ? "border-b-2 border-blue-400 text-white" : "text-zinc-400"}`}
    >
      {label}
      {n !== undefined && ` (${n})`}
    </button>
  );
  const detail = health
    ? `mu: ${health.mu.status}${health.mu.message ? ` (${health.mu.message})` : ""}; murmur: ${health.murmur.status}${health.murmur.message ? ` (${health.murmur.message})` : ""}`
    : "no snapshot yet";
  return (
    <header className="flex items-center gap-2 border-b border-zinc-800 bg-[#0e0f12]/90 px-3 py-1">
      <button
        type="button"
        title="mural (mu-crew)"
        onClick={(e) => {
          onView("next");
          if (e.detail > 0) e.currentTarget.blur();
        }}
        className="flex shrink-0 items-center gap-1.5 rounded px-1 py-0.5 hover:bg-zinc-800/70"
      >
        <img src="/mu-crew.svg" alt="mu-crew" className="h-6 w-6 rounded" />
      </button>
      <div className="flex">
        {arrow("Back", "←", "Back (Alt+[)", canBack, onBack)}
        {arrow("Forward", "→", "Forward (Alt+])", canForward, onForward)}
      </div>
      <nav className="flex gap-1">
        {tab("next", "Next", nextCount)}
        {tab("agents", "Agents", agentsCount)}
        {tab("graph", "Graph", graphCount)}
        {tab("goal", "Goal")}
      </nav>
      <div className="ml-auto flex items-center gap-3">
        {onWsFilter && (
          <span className="flex items-center text-xs">
            <select
              aria-label="Workstream filter"
              title="Workstream filter"
              value={wsFilter ?? ""}
              onChange={(e) => {
                onWsFilter(e.target.value || null);
                e.currentTarget.blur();
              }}
              className={`rounded-full border bg-transparent px-2 py-0.5 ${wsFilter ? "border-blue-400 text-blue-300" : "border-zinc-700 text-zinc-400"}`}
            >
              <option value="">All workstreams</option>
              {(wsFilter && !workstreams.includes(wsFilter)
                ? [wsFilter, ...workstreams]
                : workstreams
              ).map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
            {wsFilter && (
              <button
                type="button"
                aria-label="Clear workstream filter"
                title="Clear workstream filter"
                onClick={() => onWsFilter(null)}
                className="ml-1 rounded px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                ×
              </button>
            )}
          </span>
        )}
        {onOutbox && (
          <button
            type="button"
            data-outbox-badge
            aria-label={`Review outbox (${outboxCount})`}
            aria-expanded={outboxOpen}
            title="Review outbox"
            onClick={onOutbox}
            className={`rounded-full border px-2 py-0.5 text-xs ${
              outboxCount > 0
                ? "border-amber-500/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                : "border-zinc-700 text-zinc-500 hover:bg-zinc-800"
            }`}
          >
            <span aria-hidden="true">💬</span> {outboxCount}
          </button>
        )}
        {reconnecting && (
          <span
            role="status"
            className="rounded-full bg-orange-400/20 px-2 py-0.5 text-xs text-orange-300"
          >
            Reconnecting…
          </span>
        )}
        {onUiScale && (
          <span className="flex items-center gap-0.5 text-xs text-zinc-400">
            <button
              type="button"
              aria-label="Zoom out UI"
              title="Smaller UI text"
              onClick={() => onUiScale(-10)}
              className="rounded border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800 hover:text-zinc-200"
            >
              A−
            </button>
            <span className="w-9 text-center font-mono text-[11px]">{uiScale}%</span>
            <button
              type="button"
              aria-label="Zoom in UI"
              title="Larger UI text"
              onClick={() => onUiScale(10)}
              className="rounded border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800 hover:text-zinc-200"
            >
              A+
            </button>
          </span>
        )}
        <button
          type="button"
          onClick={onPalette}
          className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400"
        >
          ⌘K
        </button>
        <span
          role="img"
          aria-label="adapter health"
          title={detail}
          className={`h-2.5 w-2.5 rounded-full ${healthTone(health?.mu ?? { status: "ok" }, health?.murmur)}`}
        />
      </div>
    </header>
  );
}
