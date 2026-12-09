import { HoverCard, HoverCardContent, HoverCardTrigger } from "../ui/hover-card";

export interface ContextUsage {
  /** 0–100 */
  pct: number;
  tokens?: number | undefined;
  window?: number | undefined;
  cacheRead?: number | undefined;
  cacheWrite?: number | undefined;
  cost?: number | undefined;
}

const tone = (p: number) => (p >= 85 ? "bg-rose-400" : p >= 60 ? "bg-amber-300" : "bg-emerald-400");

function fmt(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${+(n / 1e3).toFixed(n < 1e4 ? 1 : 0)}k`;
  return `${+(n / 1e6).toFixed(1)}M`;
}

function Row({ k, label, value }: { k: string; label: string; value: string }) {
  return (
    <div data-context-row={k} className="flex justify-between gap-2">
      <span className="text-zinc-500">{label}</span>
      <span className="tabular-nums text-zinc-200">{value}</span>
    </div>
  );
}

/** AI Elements "Context": compact "N% context" pill; hover shows a progress bar + token/cost breakdown. */
export function Context({ usage }: { usage: ContextUsage }) {
  const pct = Math.max(0, Math.min(100, usage.pct));
  const { tokens, window: win, cacheRead, cacheWrite, cost } = usage;
  return (
    <HoverCard>
      <HoverCardTrigger
        data-t="context"
        render={<button type="button" />}
        className="inline-flex cursor-default items-center gap-1.5 rounded-full bg-zinc-800/80 px-2 py-0.5 font-mono text-[11px]"
      >
        <span className="h-1.5 w-12 overflow-hidden rounded-full bg-zinc-700">
          <span className={`block h-full ${tone(pct)}`} style={{ width: `${pct}%` }} />
        </span>
        <span className="tabular-nums text-zinc-200">{Math.round(pct)}% context</span>
        {usage.window !== undefined && <span className="text-zinc-500">/{fmt(usage.window)}</span>}
      </HoverCardTrigger>
      <HoverCardContent data-context-card>
        <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-zinc-700">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pct)}
            className={`h-full ${tone(pct)}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="space-y-1">
          <Row k="pct" label="Used" value={`${Math.round(pct)}%`} />
          {tokens !== undefined && (
            <Row
              k="tokens"
              label="Tokens"
              value={win !== undefined ? `${fmt(tokens)} / ${fmt(win)}` : fmt(tokens)}
            />
          )}
          {cacheRead !== undefined && (
            <Row k="cache-read" label="Cache read" value={fmt(cacheRead)} />
          )}
          {cacheWrite !== undefined && (
            <Row k="cache-write" label="Cache write" value={fmt(cacheWrite)} />
          )}
          {cost !== undefined && <Row k="cost" label="Cost" value={`$${cost.toFixed(2)}`} />}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
