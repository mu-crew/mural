// One Next card per candidate set needing a decision (spec §5): the set's glyph, Goal, state
// tally, and why it is here (undecided, a decision conflict to reconcile, an unreadable
// decision history, or new evidence since its recorded decision). A typed decision (a mu
// record) is drawn solid and named by its content id; a legacy JOIN note dashed, by number.

import { decisionBorder, decisionLabel, type SetCard } from "../lib/set-cards";
import { slotState } from "./JoinReview";
import { GLYPH } from "./Vocab";

export function SetCardRow({
  card,
  current,
  onJoin,
}: {
  card: SetCard;
  current: boolean;
  onJoin: () => void;
}) {
  const { set } = card;
  const n = set.slots.length;
  const seen = set.slots.filter((s) => s.observed).length;
  const decided = set.decision ? set.decision.entries.length : 0;
  const shownDecision = set.decision ?? set.decisionConflict?.[0];
  const reason =
    card.reason === "undecided"
      ? "undecided"
      : card.reason === "conflict"
        ? `decision conflict · ${set.decisionHeads?.length ?? 0} heads to reconcile`
        : card.reason === "unavailable"
          ? "decision unavailable"
          : `new evidence since decision ${set.decision ? decisionLabel(set.decision) : "?"}`;
  const glyph = set.kind === "fork" ? GLYPH.fork : set.kind === "wave" ? `❐ ×${n}` : "▭";
  const states = new Map<string, number>();
  for (const s of set.slots) states.set(slotState(s), (states.get(slotState(s)) ?? 0) + 1);
  return (
    <li
      data-set-card={set.id}
      data-goal={`${card.workstream}/${card.goal}`}
      data-reason={card.reason}
      data-decision-id={set.decision?.id}
      data-decision-kind={shownDecision?.kind}
      aria-current={current}
      className={`rounded border ${decisionBorder(shownDecision)} border-sky-700/60 bg-[#14161b] p-3 ${current ? "ring-2 ring-blue-400" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-zinc-400">{glyph}</span>
        <button type="button" onClick={onJoin} className="font-medium">
          {set.kind} set {set.id}
        </button>
        <span className="font-mono text-xs text-zinc-400">
          {card.workstream}/{card.goal}
        </span>
        <span
          data-card-reason
          className={`rounded border px-1 text-[11px] ${
            card.reason === "undecided"
              ? "border-zinc-600 text-zinc-300"
              : card.reason === "new_evidence"
                ? "border-amber-500/60 text-amber-300"
                : "border-red-500/60 text-red-300"
          }`}
        >
          {reason}
        </span>
      </div>
      <p className="mt-1 text-xs text-zinc-400">
        {decided}/{n} decided · {seen}/{n} observed ·{" "}
        {[...states].map(([k, v]) => `${v} ${k}`).join(" · ")}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          data-action="join"
          onClick={onJoin}
          className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300"
        >
          Join review (J)
        </button>
      </div>
    </li>
  );
}
