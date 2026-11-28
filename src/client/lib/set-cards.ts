// Next set cards (spec §2.2, §5): one card per undecided candidate set of the pinned Goal, and
// a decided set resurfaces when its evidence moves after the decision. "After the decision" is
// a baseline this browser takes the first time it sees that decision (localStorage), so it is
// an attention cue, not a record: evidence that moved while mural was closed is in the
// baseline.
import { useEffect, useMemo, useState } from "react";
import type { GoalData, GoalSet } from "../../shared/types";

export interface SetCard {
  /** `<goalKey>/<setId>`. */
  key: string;
  workstream: string;
  goal: string;
  set: GoalSet;
  reason: "undecided" | "new_evidence";
}

type Baselines = Record<string, { seq: number; evidence: string }>;
const STORE = "mural:set-baselines";

/** What counts as evidence on a set: each slot's observed state, verdict, report and return. */
export function evidenceOf(set: GoalSet): string {
  return JSON.stringify(
    set.slots.map((s) => [
      s.ref,
      s.observed,
      s.state ?? null,
      s.verdict ?? null,
      s.reportLength ?? null,
      s.returned ?? false,
      s.members?.length ?? 0,
    ]),
  );
}

/** Pure: the cards for `goal`, given the baselines taken so far. */
export function setCards(goal: GoalData | undefined, seen: Baselines): SetCard[] {
  if (!goal) return [];
  const out: SetCard[] = [];
  for (const set of goal.sets ?? []) {
    const key = `${goal.goalKey}/${set.id}`;
    const base = { key, workstream: goal.workstream, goal: goal.id, set };
    if (!set.decision) out.push({ ...base, reason: "undecided" });
    else {
      const b = seen[key];
      if (b && b.seq === set.decision.seq && b.evidence !== evidenceOf(set))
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
    if (!set.decision || seen[key]?.seq === set.decision.seq) continue;
    out = { ...(out ?? seen), [key]: { seq: set.decision.seq, evidence: evidenceOf(set) } };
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
