import type { AgentSummary, NextItem } from "../../shared/types";
import type { GoalPick } from "../components/FocusBar";

export const WS_FILTER_KEY = "mural:ws-filter";

/** Filter value: a workstream name, or `null` for "All workstreams". */
export type WsFilter = string | null;

function wsOf(x: { workstream?: string; taskKey?: string }): string | undefined {
  if (x.workstream) return x.workstream;
  const i = x.taskKey?.indexOf("/") ?? -1;
  return i > 0 ? x.taskKey?.slice(0, i) : undefined;
}

function scope<T>(items: T[], ws: WsFilter, of: (x: T) => string | undefined): T[] {
  return ws ? items.filter((x) => of(x) === ws) : items;
}

export const filterNextByWs = (items: NextItem[], ws: WsFilter): NextItem[] =>
  scope(items, ws, wsOf);
export const filterAgentsByWs = (items: AgentSummary[], ws: WsFilter): AgentSummary[] =>
  scope(items, ws, wsOf);
export const filterGoalsByWs = (items: GoalPick[], ws: WsFilter): GoalPick[] =>
  scope(items, ws, (g) => g.workstream);

export function loadWsFilter(): WsFilter {
  try {
    return globalThis.localStorage?.getItem(WS_FILTER_KEY) || null;
  } catch {
    return null;
  }
}

export function saveWsFilter(ws: WsFilter): void {
  try {
    if (ws) globalThis.localStorage?.setItem(WS_FILTER_KEY, ws);
    else globalThis.localStorage?.removeItem(WS_FILTER_KEY);
  } catch {
    // storage unavailable
  }
}
