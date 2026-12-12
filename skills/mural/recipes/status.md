# status: workstream or Goal board

## When to use
"Status", "board", "show the DAG" for a workstream (`<ws>`) or one Goal (`<ws>/<goal>`).

## Data to gather
- `mu task list -w <ws> --all --json`
- `mu agent list -w <ws> --json`
- `mu state -w <ws> --json` (active waves, current caller only; for all callers join `delegate_calls dc JOIN tasks t ON t.id = dc.task_id` grouped by `dc.caller, t.wave`)
- `mu delegates tally -w <delegate-ws> --wave <label> --json` (`-w` required; delegates usually run in `scratch`). Tally aggregates all callers sharing `(ws, wave)`; disambiguate via `mu delegates list -w <delegate-ws> --caller <caller> --json` or filter `delegate_calls` by `dc.caller` first.
- `mu log -w <ws> --json`
- `mu decision list <goal-id> -w <ws> --json`, `mu landing list <unit-id> -w <ws> --json`
- `mu sql --all` for `task_edges`, `task_notes`, `worktrees(path, agent, workstream, root, base, target_ref)` and `human_needs`; join `workstreams w` and filter `w.torn_down_at IS NULL`.
- Only if diff stats are requested: `git -C <wt> diff --shortstat <base>...HEAD`.

## Invariants
- Agent liveness comes from `mu state`/`mu agent list`, never `agents.status`.
- Decisions and landings come from their verbs, not raw SQL.
- Worker cards link to child threads natively; do not draw transcripts.

## Loose visual & handoff
Starting layout, four panels:
1. KPI strip plus stacked status bar; tab toggle to Event Log.
2. Left-to-right SVG DAG: `col = max(dep.col) + 1`, cubic Bézier edges, responsive `viewBox`. Click a node to highlight its chain and fill an inspector.
3. Merge queue and active workers strip.
4. Filterable, sortable task table.

Refine on request: drop unrelated panels, expand the one asked about, pivot to one Goal, add diff stats, or show only blocked work.

Handoff: short IDs per task; reply `"drill <id>"`, `"join <goal>"`, `"land <goal>"`.
