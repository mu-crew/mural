// Next set cards (spec §2.2, §5): one card per undecided candidate set of the pinned Goal (or one
// whose decision is in conflict, or unreadable), and a decided set resurfaces when its evidence
// moves after the decision. A decision is known by its id (a typed revision's content id, or a
// legacy JOIN note's `note:<seq>`), never by a note number alone. "After the decision" is
// a baseline this browser takes the first time it sees that decision (localStorage), so it is
// an attention cue, not a record: evidence that moved while mural was closed is in the
// baseline.
import { useEffect, useMemo, useState } from "react";
import type { DecisionState, GoalData, GoalDecision, GoalSet } from "../../shared/types";

export interface SetCard {
  /** `<goalKey>/<setId>`. */
  key: string;
  workstream: string;
  goal: string;
  set: GoalSet;
  reason: "undecided" | "new_evidence" | "conflict" | "unavailable";
}

type Baselines = Record<string, { id: string; evidence: string }>;

/** A set's decision state; a set read before slice 4 is decided exactly when it has one. */
export const decisionStateOf = (set: GoalSet): DecisionState =>
  set.decisionState ?? (set.decision ? "decided" : "undecided");
const STORE = "mural:set-baselines";

/**
 * What counts as evidence on a set: each slot's observed state, verdict, report and return; a
 * fork arm's own answer (entry and length); each call of a `wave:` slot (state, verdict, report
 * length), so one call finishing in an incomplete wave moves it.
 */
export function evidenceOf(set: GoalSet): string {
  return JSON.stringify(
    set.slots.map((s) => [
      s.ref,
      s.observed,
      s.state ?? null,
      s.verdict ?? null,
      s.reportLength ?? null,
      s.returned ?? false,
      s.answer ? [s.answer.entryId, s.answer.length] : null,
      (s.members ?? []).map((m) => [
        m.callId,
        m.state ?? null,
        m.verdict ?? null,
        m.reportLength ?? null,
      ]),
    ]),
  );
}

/** A decision's display label: a typed revision's short content id, a legacy note's number. */
export const decisionLabel = (d: GoalDecision): string =>
  d.kind === "typed" ? d.id.slice(0, 12) : `note #${d.seq ?? d.id.replace(/^note:/, "")}`;

/** Typed decisions are mu records (solid); legacy JOIN notes are prose conventions (dashed). */
export const decisionBorder = (d: Pick<GoalDecision, "kind"> | undefined): string =>
  d?.kind === "typed" ? "border-solid" : "border-dashed";

/** Pure: the cards for `goal`, given the baselines taken so far. */
export function setCards(goal: GoalData | undefined, seen: Baselines): SetCard[] {
  if (!goal) return [];
  const out: SetCard[] = [];
  for (const set of goal.sets ?? []) {
    const key = `${goal.goalKey}/${set.id}`;
    const base = { key, workstream: goal.workstream, goal: goal.id, set };
    const state = decisionStateOf(set);
    if (state !== "decided" || !set.decision)
      out.push({ ...base, reason: state === "decided" ? "undecided" : state });
    else {
      const b = seen[key];
      if (b && b.id === set.decision.id && b.evidence !== evidenceOf(set))
        out.push({ ...base, reason: "new_evidence" });
    }
  }
  return out;
}

/** New baselines for decisions not yet seen (null when nothing changes). */
export function nextBaselines(goal: GoalData | undefined, seen: Baselines): Baselines | null {
  let out: Baselines | null = null;
  for (const set of goal?.sets ?? []) {
    const key = `${goal?.goalKey}/${set.id}`;
    if (!set.decision || seen[key]?.id === set.decision.id) continue;
    out = { ...(out ?? seen), [key]: { id: set.decision.id, evidence: evidenceOf(set) } };
  }
  return out;
}

function load(): Baselines {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Baselines;
  } catch {
    return {};
  }
}

export function useSetCards(goal: GoalData | undefined): SetCard[] {
  const [seen, setSeen] = useState<Baselines>(load);
  useEffect(() => {
    const n = nextBaselines(goal, seen);
    if (!n) return;
    setSeen(n);
    try {
      localStorage.setItem(STORE, JSON.stringify(n));
    } catch {}
  }, [goal, seen]);
  return useMemo(() => setCards(goal, seen), [goal, seen]);
}

/** How often a Goal with fork sets is re-read: an arm's answer is in its transcript, which
 *  moves no mu state (latestSeq), so nothing else would show it. */
export const FORK_POLL_MS = 5000;

/** A counter that ticks every FORK_POLL_MS while `goal` has a fork set (else stays put). */
export function useForkPoll(goal: GoalData | null | undefined): number {
  const forks = !!goal?.sets?.some((s) => s.kind === "fork");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!forks) return;
    const id = setInterval(() => setN((x) => x + 1), FORK_POLL_MS);
    return () => clearInterval(id);
  }, [forks]);
  return n;
}
