# next: cross-workstream attention

## When to use
"What needs me?", "what's next", morning triage across every live workstream.

## Data to gather
- `mu workstream list --all --json`
- Per live workstream: `mu state --json` or `mu agent list -w <ws> --json`. Never `agents.status` (always `'spawning'`).
- `mu sql --all`, joining `workstreams w` with `w.torn_down_at IS NULL`, for:
  - open `human_needs`
  - `OPEN/triage` finding tasks
  - completed `delegate_calls` waves
- `mu decision list --json` to find undecided sets.
- `mu landing list --json` to find closed code tasks not landed.

## Invariants
- **One card per undecided set**, never one per arm.
- Skip torn-down workstreams.
- Cards state a suggested next action, not just a status.

## Loose visual & handoff
Starting layout: a priority-grouped queue, each card with a short ID (`#1`, `#2`, ...), workstream, age and suggested action.

1. Human needed / blocked agents
2. Undecided sets (waves, subtasks, forks)
3. Ready to land or close
4. Triage findings

Collapse empty groups. Refine on request: filter by workstream, sort by age, hide a group, or expand a card into its recipe.

Handoff replies: `"drill #2"` (open [status](status.md) for that item), `"join #1"` (see [join](join.md)), `"answer #3: <text>"` (answer the human need via `mu`).
