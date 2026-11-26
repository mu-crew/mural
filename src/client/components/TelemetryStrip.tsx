import type { AgentTelemetry } from "../../shared/types";

export function shortCwd(cwd: string, home?: string): string {
  const h = home ?? cwd.match(/^\/(?:Users|home)\/[^/]+/)?.[0];
  return h && (cwd === h || cwd.startsWith(`${h}/`)) ? `~${cwd.slice(h.length)}` : cwd;
}

export function fmtTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${+(n / 1e3).toFixed(n < 1e4 ? 1 : 0)}k`;
  return `${+(n / 1e6).toFixed(1)}M`;
}

const pctTone = (p: number) =>
  p >= 85 ? "bg-rose-400" : p >= 60 ? "bg-amber-300" : "bg-emerald-400";

/** One-line agent telemetry: cwd, provider/model · effort, context pill, cache R/W, cost. */
export function TelemetryStrip({
  telemetry: t,
  className = "",
}: {
  telemetry?: AgentTelemetry;
  className?: string;
}) {
  if (!t) return null;
  const model = t.model ? (t.provider ? `${t.provider}/${t.model}` : t.model) : undefined;
  const pct = t.contextPct === undefined ? undefined : Math.max(0, Math.min(100, t.contextPct));
  const hasCache = t.cacheRead !== undefined || t.cacheWrite !== undefined;
  return (
    <div
      data-telemetry
      className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-zinc-400 ${className}`}
    >
      {t.cwd && (
        <span data-t="cwd" title={t.cwd} className="min-w-0 max-w-[24rem] truncate text-zinc-300">
          {shortCwd(t.cwd)}
        </span>
      )}
      {model && (
        <span data-t="model" className="truncate">
          {model}
          {t.effort && <span className="text-zinc-500"> · {t.effort}</span>}
        </span>
      )}
      {pct !== undefined && (
        <span
          data-t="context"
          title={
            t.contextTokens !== undefined && t.contextWindow !== undefined
              ? `${t.contextTokens} / ${t.contextWindow} tokens`
              : undefined
          }
          className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800/80 px-2 py-0.5"
        >
          <span className="h-1.5 w-12 overflow-hidden rounded-full bg-zinc-700">
            <span className={`block h-full ${pctTone(pct)}`} style={{ width: `${pct}%` }} />
          </span>
          <span className="tabular-nums text-zinc-200">{Math.round(pct)}%</span>
          {t.contextWindow !== undefined && (
            <span className="text-zinc-500">/{fmtTokens(t.contextWindow)}</span>
          )}
        </span>
      )}
      {hasCache && (
        <span data-t="cache" className="tabular-nums">
          R{fmtTokens(t.cacheRead ?? 0)} W{fmtTokens(t.cacheWrite ?? 0)}
        </span>
      )}
      {t.costTotal !== undefined && (
        <span data-t="cost" className="tabular-nums text-zinc-200">
          ${t.costTotal.toFixed(2)}
        </span>
      )}
    </div>
  );
}
