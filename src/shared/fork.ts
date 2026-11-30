// `f` fork (spec docs/design/fork-split-join-spec.md §3, §8 Slices 1b and 3): the
// request/response shapes shared by the server route and the fork dialog.
import type { GoalData, TurnNode } from "./types.js";

/** Arms per fork (default 2). */
export const DEFAULT_ARMS = 2;
export const MAX_ARMS = 4;
/** Chat-fork worktrees are opt-in and capped: at most this many arms may get a worktree. */
export const MAX_WORKTREE_ARMS = 2;

export interface ForkRequest {
  /** Source session key (`pi:<uuid>`). */
  sessionKey: string;
  /**
   * The entry the user selected (a TurnNode id of the source). Every arm spawns bare, then
   * `mu agent navigate`s there with its prompt (the active leaf too: the source may move on).
   */
  entryId: string;
  /** Workstream the arms spawn in (`mu agent spawn -w`). */
  workstream: string;
  /** One prompt per arm, sent on stdin (`mu agent navigate --send -`). */
  arms: { prompt: string }[];
  /** The Goal the thread is pinned to: a LAUNCH [v1] note is written on it before launch. */
  goal?: { workstream: string; id: string };
  /** Opt-in: each arm runs in its own git worktree of the source repo at its HEAD. */
  worktree?: boolean;
  /**
   * An explicit Retry of an earlier submit (same requestId): the server re-drives only a request
   * it still holds in memory, and refuses one it does not know (mural restarted): never a new
   * set, never a relaunched arm.
   */
  retry?: boolean;
}

export interface ForkArmResult {
  index: number;
  /** Pre-minted pi session uuid (`--session-id`). */
  uuid: string;
  /** The LAUNCH slot ref: `thread:pi:<uuid>`. */
  slot: string;
  status: "spawned" | "failed";
  /** mu's agent name (`--next-free` may pick another). */
  agent?: string;
  /**
   * mu's `send.delivered`; false = the pane is up but the prompt did not land; `"unknown"` = mu
   * wrote the prompt but got no reply (`delivery: "unknown"`): check the pane, never re-send blindly.
   */
  delivered?: boolean | "unknown";
  /** mu's message on failure (or on an undelivered prompt). */
  message?: string;
}

export interface ForkResultData {
  set: string;
  /** The Goal that got the LAUNCH note; absent for an unpinned fork (nothing written to mu);
   *  `false`: a pinned fork whose LAUNCH note was not written (nothing launched; Retry re-asks it). */
  launch?: { workstream: string; id: string } | false;
  arms: ForkArmResult[];
  mux: string;
}

/**
 * Where an arm's new branch starts, by pi's navigateTree semantics (pi 1.6.1):
 * - `leaf`: the active leaf as read now (not a user prompt): whole-session fork;
 * - `at`: any other non-user entry: the arm continues right after it;
 * - `before`: a user prompt: the arm re-asks from its parent (prompt 1: from the root). pi treats
 *   a custom message (mural's `system` nodes: mu-delegate, keep-driving, relay) the same way.
 */
export type ForkPosition = "leaf" | "at" | "before";

export function forkPosition(
  nodes: Readonly<Record<string, Pick<TurnNode, "role">>>,
  activeLeafId: string | null,
  entryId: string,
): ForkPosition | null {
  const n = Object.hasOwn(nodes, entryId) ? nodes[entryId] : undefined;
  if (!n) return null;
  if (landsBefore(n)) return "before";
  return entryId === activeLeafId ? "leaf" : "at";
}

/**
 * The raw transcript entry `mu agent navigate --entry` takes for a fork/continue at `entryId`:
 * a user prompt itself (pi lands before it), else the last entry folded into the turn (an
 * assistant turn's final tool result), so the branch keeps the turn's tool results.
 */
export function navigateEntry(
  nodes: Readonly<Record<string, Pick<TurnNode, "role" | "lastEntryId">>>,
  entryId: string,
): string {
  const n = Object.hasOwn(nodes, entryId) ? nodes[entryId] : undefined;
  return n && !landsBefore(n) && n.lastEntryId ? n.lastEntryId : entryId;
}

/** pi's navigateTree lands on a user / custom message entry's parent, on any other entry itself. */
export const landsBefore = (n: Pick<TurnNode, "role">): boolean =>
  n.role === "user" || n.role === "system";

export interface ForkContext {
  sessionKey: string;
  activeLeafId: string | null;
  /** Where the selected entry (`?entry=`, else the active leaf) forks from. */
  position?: ForkPosition;
  /** `before`: what the selected entry is (a user prompt, or a custom `system` message). */
  beforeRole?: "user" | "system";
  /** `before` prompt 1: the arms' branch starts at the root. */
  fromRoot?: boolean;
  /** The selected entry is not in the source transcript (the fork would be refused). */
  entryUnknown?: string;
  /** Why this thread cannot be forked at all (not pi, no file, no cwd); else absent. */
  unforkable?: string;
  cwd?: string;
  /** The mux mural's mu calls land on, as mu detects it from mural's env. */
  mux: string;
  /** The pinned Goal records the fork (its LAUNCH resolves the source thread). */
  pinned: boolean;
  /** Why a pinned Goal cannot record this fork (the thread has no recorded link to it). */
  pinReason?: string;
  maxArms: number;
  maxWorktreeArms: number;
}

/**
 * Sessions a Goal's LAUNCH note can name as its source: the ones the Goal records a link to
 * (task bindings, wave callers, live owners, provenance). Mirrors goals.ts `resolves` from
 * the Goal read model, as a subset: never accepts what the Goal would reject. (`forks` is
 * left out: it also lists LAUNCH-observed arms, which goals.ts does not resolve.)
 */
export function goalSessions(g: GoalData): Set<string> {
  const s = new Set<string>();
  const add = (k: string | undefined) => k && s.add(k.toLowerCase());
  for (const n of g.nodes) for (const b of n.sessionBindings) add(b.sessionKey);
  for (const w of g.waves) add(w.callerSessionKey);
  for (const o of Object.values(g.liveOwners)) add(o.sessionKey);
  for (const p of g.provenance) add(p.sessionKey);
  return s;
}
