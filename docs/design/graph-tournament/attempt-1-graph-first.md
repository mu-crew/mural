# Attempt 1 (graph-first): the Goal Canvas

Mockup: `attempt-1-graph-first.html`. Facts: `ground-truth.md`.

## Summary

1. One canvas, anchored on a pinned goal task: the goal's blocker subtree, plus the threads that touched it.
2. Tasks keep mural's dagre layout (left to right, goal pinned right). Threads get no layout of their own. Each one is a **satellite** docked under its task, or a **lane** in the lineage band above.
3. Line pattern means provenance and nothing else: solid is exact, dashed is inferred. v0.3 ships no inferred edges.
4. Scale comes from aggregation: closed clusters, wave stacks, satellite stacks, fork spines and semantic zoom.
5. It is useful before upstream provenance. Upstream `actorAnchor` later moves links from the card to the exact turn.

## Data model (TS types)

```ts
type ThreadId = `${"pi"|"claude"|"codex"|"cursor"}:${string}`; // harness:uuid, never pane/title
type Prov = { confidence: "exact" | "inferred";
  source: "delegate_call"|"live_owner"|"spawner"|"fork_ids"|"actor_session" };
interface GoalCanvas {
  goal: string;                                   // "vtmux-osc75xx/osc75xx"
  tasks: WorkNode[]; taskEdges: WorkEdge[];       // goal's transitive blockers
  clusters: { id: string; members: string[]; tally: Record<string, number> }[];
  threads: ThreadNode[]; threadEdges: ThreadEdge[];
  waves: WaveNode[]; links: Link[];
  unlinked: { threads: number; adds: { actor: string; count: number }[] };
}
interface ThreadNode {
  id: ThreadId; agent?: string; host: string;
  capability: "tree" | "linear" | "pane_only";
  state: "busy" | "input" | "idle" | "closed";
  dock: { satellite: string } | "lineage";
  spine?: { prompts: number; branchPoints: { turnId: string; heads: number }[] }; // lazy
  freshSiblings?: ThreadId[];                    // same agent, `--fresh`
}
type ThreadEdge = Prov & (
  | { kind: "forked_from"; from: ThreadId; to: ThreadId; atTurnId?: string }
  | { kind: "spawned"; from: ThreadId; to: ThreadId });
interface WaveNode {
  id: string; caller: ThreadId; label: string; size: number; pruned: number;
  tally: { confirmed: number; refuted: number; pending: number; refused: number };
  atTurnId?: string;                              // only with actorAnchor
}
interface Link extends Prov {
  thread: ThreadId; turnId?: string; task: string;
  verb: "created"|"owns"|"dispatched"|"judged"|"noted"|"closed";
}
```

## Views & layout

- **Route:** `#/graph/<ws>?goal=<id>`. Without `goal`, the Graph is today's view.
- **Goal bar (sticky):** goal card, `n/m blockers closed`, lens (`subtree` | `+1 hop` | `whole ws`), and a `links: exact only` badge.
- **Task band:** existing `layoutGraph` with rankdir LR, limited to the goal subtree. Umbrella rule (fan ≥ 8) kept.
- **Satellites:** threads whose main link is to one task (live owner, delegate judging a task) dock under that card. Edges stay about 20 px long.
- **Lineage band:** orchestrators and fork parents become horizontal **spines**. A spine has one tick per user prompt and ⎇ glyphs on branch points. Waves hang below the spine, and their `judges` edges drop into the task band.
- **Peek:** a clicked thread or tick opens a right peek. Enter opens `#/thread/<id>?turn=<turnId>`.

## Visual vocabulary

Shape = type, colour = state, glyph = harness/verb. Reused in Next, Agents and Cmd+K.

| Kind | Shape | Colour = state | Icons |
|---|---|---|---|
| Task | square card, left status bar | zinc open, sky in progress, orange blocked/human, emerald closed, red rejected | `☐ ws/id` mono |
| Goal | task card, double border | as task | `⌖`, progress |
| Task cluster | square card with 2 offset shadows | segmented bar | `▤ 15 · 9✗` |
| Delegate check | diamond at the judged task | emerald ✓, red ✗, sky … pending, grey ⊘ refused | name on hover |
| Wave | 3 stacked diamonds | segmented tally | `label n✓ m✗ k… +p pruned` |
| Thread | rounded pill with chat tail | dot: pulsing sky busy, orange input, grey idle, hollow closed | `π` pi, `✻` claude, `◎` codex, `▸` cursor |
| Remote / pane_only | hatched pill, no spine | dot only | host |
| Branch point | ⎇ on a prompt tick | white current, grey abandoned | heads |
| Fork point | hollow circle on parent spine | — | `⑂` |
| Actor: you / agent / daemon | solid ring / dashed ring / no ring, 60% opacity, hidden by default | — | initials / name / `reaper` |

**Edges:**

- `blocks`: grey arrow.
- `judges`: violet, ending at the diamond. This changes today's dashed edge, because dashed now means inferred.
- `spawned` / `delegated`: teal, starting with a dot.
- `forked_from`: white, starting with ⑂.
- Verb glyphs at the task end: `＋` created, `▶` owns, `⇉` dispatched, `■` closed, `✎` noted.

## The goal loop walkthrough

**vtmux-osc75xx**, goal `osc75xx` (39 blockers). Orchestrator `pi:01a2172d…` made 18 delegate adds (exact) and 40 work-task adds (logged as `mtrojer`).

1. **Goal → thread (1 click).** Open `#/graph/vtmux-osc75xx?goal=osc75xx`. Open blockers are shown, and the 15 closed `review_*` tasks fold into one cluster. `fix_srv_7577_respawn_snap` carries satellite `π worker-16`, pulsing (live owner, exact). Click it.
2. **Thread → decision turn (1 click).** The spine expands. Click a tick; the peek shows the turn. Enter deep-links into ThreadView.
3. **Turn → fork/split (1 click).** On the orchestrator lane, waves `review-srv7577-core` (1✗) and `…-core-r2` (1✓) send violet edges to their tasks. A ⎇ on the lane opens the abandoned branch in the peek.
4. **Back (1 key).** `g` recentres on the goal and restores the lens. `Alt+[` walks history.

Four actions. Before `actorAnchor`, wave edges start at the orchestrator card (`dispatch turn unknown`).

## Fork / split / join

- **Fork:** a ⑂ edge from a parent tick to the child pill. The tick is exact for pi (last shared entry id) and Claude (`messageUuid`). Codex has only the parent id, so its edge starts at the parent card.
- **Branch:** ⎇ heads (at most 4 today) are short stubs. The current path is bright; abandoned heads are grey and folded.
- **Split:** a wave stack. Expanded, it is a chip grid, not cards.
- **Join:** the verdict diamond lands on the task, and the return edge bends back to the `settledDelegate` tick.

## Scale strategy

Target: crew-ladder has 376 sessions, 787 tasks, 1,400 edges and in-degree 357.

- **Goal lens by default** (largest subtree today: 87 tasks).
- **Closed clusters.** Linear runs and same-prefix siblings fold, and expand in place.
- **Satellite stacks.** Show the newest session, then `+k` for `--fresh` siblings (137 of 505 agent dirs hold more than one session).
- **Waves stack when n ≥ 2** (p90 8, max 77). Expanded, a wave is a 10-wide chip grid.
- **Spine, not tree.** 224 turns with 18 branch points make one lane with 18 glyphs.
- **Semantic zoom.** Below 0.5, cards become dots. Below 0.25, only clusters and waves remain.
- **Budget.** At most 150 rendered nodes. Links are pre-indexed server-side. Spines are read lazily, on expand.

## Honesty & degradation

- **Exact only.** `confidence` is reserved. Any future heuristic renders dashed with `≈`, opt-in.
- **Unlinked tray.** It names gaps instead of drawing them: `40 adds by mtrojer, session unknown`, `15 worker sessions, no task link`.
- **Pruned.** A wave shows `+71 pruned`; it never shrinks.
- **Remote / pane_only.** Hatched pill, no spine, links only via ownership. 0 of 28 remote actor ids resolve locally.
- **Closed panes.** Resolved by uuid from disk, including `delegate-sessions/`. Shown with a hollow dot, not removed.

## Incremental plan

**Before upstream (v0.3.0a):**

- `<harness>:<uuid>` identity.
- Goal lens.
- Satellites from live owners and delegate calls.
- Lanes from `delegate_calls.caller`, live `spawner` and fork ids.
- Spines with branch points.
- Waves from live delegate tasks.
- Unlinked tray.

**After upstream mu:**

1. `listLogs` gains `key`, `actorSession` and `actorAnchor`. This brings exact work-task links, ticks on every link, and pruned-wave history.
2. `spawner` is persisted and exposed.
3. A sync bump brings remote links.

**v0.4:** fork, split and promote write the same `Link` / `ThreadEdge` records.

## Rubric self-score

| Criterion | Score | Why |
|---|---|---|
| Goal-loop speed ×2 | 4 | 4 actions, but the dispatch turn is unknown pre-upstream |
| Readability at scale ×2 | 3 | aggregation helps; whole-ws lens on crew-ladder is still dense |
| Fork/split/join ×1 | 4 | spine, wave and return edge; Codex forks are coarse |
| Honesty ×1 | 5 | exact only, unlinked tray, pruned counts |
| Incrementally buildable ×1 | 3 | sparse pre-upstream (12% of verb groups session-exact) |
| Fits mural ×1 | 4 | reuses layoutGraph, routes and shapes; changes judges dash |

## What I rejected and why

1. **Linked dual view as primary.** Every hop becomes a visual search in the other pane, and the thread pane is nearly empty today (1 pi fork, 0 Claude forks).
2. **Free joint force layout.** It turns to spaghetti beyond about 10 × 30. Docking keeps the overlay without the two layouts fighting.
3. **Thread graph as root.** Session lineage is our thinnest data, and work tasks have 0% session-exact links.
4. **Time-window inference.** Reaches only 28–41%, needs local disk, and parallel tool calls defeat it.
5. **Timeline as primary.** Good for replay; loses DAG structure.
