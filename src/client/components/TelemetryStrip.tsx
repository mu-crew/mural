import type { AgentTelemetry } from "../../shared/types";
import { Context } from "./ai-elements/context";

export function shortCwd(cwd: string, home?: string): string {
  const h = home ?? cwd.match(/^\/(?:Users|home)\/[^/]+/)?.[0];
  return h && (cwd === h || cwd.startsWith(`${h}/`)) ? `~${cwd.slice(h.length)}` : cwd;
}

export function fmtTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${+(n / 1e3).toFixed(n < 1e4 ? 1 : 0)}k`;
  return `${+(n / 1e6).toFixed(1)}M`;
}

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
        <Context
          usage={{
            pct,
            tokens: t.contextTokens,
            window: t.contextWindow,
            cacheRead: t.cacheRead,
            cacheWrite: t.cacheWrite,
            cost: t.costTotal,
          }}
        />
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
