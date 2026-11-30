// Thread bands: exact `GoalData.provenance` (mu op -> harness session/turn), grouped per session.
import type { ActionContextView, GoalFork, Provenance } from "../../shared/types";
import { formatRoute } from "./history";

export interface BandVerb {
  verb: string;
  taskKey: string;
  turnId?: string;
  at: string;
  /** mu's recorded actor role of the op (the session's capacity), when it recorded one. */
  role?: Provenance["role"];
  /** The op's declared action context: who said they asked, for whom, from where. Declared
   *  attribution, kept apart from the session/role above and from transcript returns. */
  action?: ActionContextView;
  /** The op's HLC and peer: its identity (one verb like `task.close` can be several ops). */
  hlc?: string;
  machineId?: string;
}

/** A declared action context as short display parts (never merged with the actor/session). */
export function actionParts(a: ActionContextView): {
  initiator: string;
  onBehalfOf?: string;
  origin?: string;
} {
  const o = a.origin;
  const origin =
    o?.kind === "thread"
      ? `thread:${o.sessionKey}@${o.entryId}`
      : o?.kind === "task"
        ? `task:${o.task}`
        : undefined;
  return {
    initiator: a.initiator,
    ...(a.onBehalfOf ? { onBehalfOf: a.onBehalfOf } : {}),
    ...(origin ? { origin } : {}),
  };
}

export interface Band {
  sessionKey: string;
  /** Palette slot, stable per session within one goal. */
  color: number;
  taskKeys: string[];
  verbs: BandVerb[];
}

export const BAND_COLORS = ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#f472b6", "#fb923c"];

/** `#/thread/<key>?turn=<anchor>` */
export const threadHref = (sessionKey: string, turn?: string): string =>
  `#${formatRoute({ kind: "thread", sessionKey, ...(turn ? { turn } : {}) })}`;

/** One band per session, in first-seen order; verbs keep upstream (oldest-first) order. */
export function buildBands(provenance: Provenance[]): Band[] {
  const bands = new Map<string, Band>();
  for (const p of provenance) {
    let b = bands.get(p.sessionKey);
    if (!b) {
      b = {
        sessionKey: p.sessionKey,
        color: bands.size % BAND_COLORS.length,
        taskKeys: [],
        verbs: [],
      };
      bands.set(p.sessionKey, b);
    }
    if (!b.taskKeys.includes(p.taskKey)) b.taskKeys.push(p.taskKey);
    b.verbs.push({
      verb: p.verb,
      taskKey: p.taskKey,
      at: p.at,
      ...(p.turnId ? { turnId: p.turnId } : {}),
      ...(p.role ? { role: p.role } : {}),
      ...(p.actionContext ? { action: p.actionContext } : {}),
      ...(p.hlc ? { hlc: p.hlc } : {}),
      ...(p.machineId ? { machineId: p.machineId } : {}),
    });
  }
  return [...bands.values()];
}

export interface TaskBand {
  sessionKey: string;
  color: number;
  /** Turn of the most recent verb this session ran on the task. */
  turnId?: string;
  verbs: string[];
}

/** Per task: which sessions touched it (for the strip's node pips). */
export function bandsByTask(bands: Band[]): Map<string, TaskBand[]> {
  const out = new Map<string, TaskBand[]>();
  for (const b of bands) {
    for (const taskKey of b.taskKeys) {
      const vs = b.verbs.filter((v) => v.taskKey === taskKey);
      const turnId = [...vs].reverse().find((v) => v.turnId)?.turnId;
      out.set(taskKey, [
        ...(out.get(taskKey) ?? []),
        {
          sessionKey: b.sessionKey,
          color: b.color,
          verbs: [...new Set(vs.map((v) => v.verb))],
          ...(turnId ? { turnId } : {}),
        },
      ]);
    }
  }
  return out;
}

/** `/tree` branch chips: child thread plus the parent turn it forked from. */
export const forkLinks = (forks: GoalFork[]) =>
  forks.map((f) => ({
    child: f.childSessionKey,
    parent: f.parentSessionKey,
    ...(f.originEntryId ? { origin: f.originEntryId } : {}),
  }));
