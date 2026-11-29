// `f` whole-session fork (spec docs/design/fork-split-join-spec.md §3, §8 Slice 1b): the
// request/response shapes shared by the server route and the fork dialog.
import type { GoalData } from "./types.js";

/** Arms per fork (default 2). */
export const DEFAULT_ARMS = 2;
export const MAX_ARMS = 4;
/** Chat-fork worktrees are opt-in and capped: at most this many arms may get a worktree. */
export const MAX_WORKTREE_ARMS = 2;

export interface ForkRequest {
  /** Source session key (`pi:<uuid>`). */
  sessionKey: string;
  /** The entry the user selected; must be the session's active leaf (whole-session fork). */
  entryId: string;
  /** Workstream the arms spawn in (`mu agent spawn -w`). */
  workstream: string;
  /** One prompt per arm, sent on stdin (`--send -`). */
  arms: { prompt: string }[];
  /** The Goal the thread is pinned to: a LAUNCH [v1] note is written on it before launch. */
  goal?: { workstream: string; id: string };
  /** Opt-in: each arm runs in its own git worktree of the source repo at its HEAD. */
  worktree?: boolean;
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
  /** The Goal that got the LAUNCH note; absent for an unpinned fork (nothing written to mu). */
  launch?: { workstream: string; id: string };
  arms: ForkArmResult[];
  mux: string;
}

export interface ForkContext {
  sessionKey: string;
  activeLeafId: string | null;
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
