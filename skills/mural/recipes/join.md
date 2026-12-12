# join: review and decide

## When to use
A wave, subtask set or fork set has finished and candidates need keep/drop/defer.

## Data to gather
- `mu delegates tally -w <delegate-ws> --wave <label> --json`
- `mu sql --all` for `delegate_calls` and `task_notes` (`report`, `verdict`); filter `w.torn_down_at IS NULL`.
- Fork `.jsonl` headers (`parentSession`) and latest answers.
- `mu decision list <goal-id> -w <ws> --json`; `mu decision show <goal-id> -w <ws> --set <set-id> --json`
- `mu state` shows only the current caller's waves; use `mu sql --all` on `delegate_calls` grouped by `caller, wave`. Tally aggregates across callers sharing `(ws, wave)`; filter by `caller`.
- Per live candidate worktree: `git -C <wt> status --porcelain --untracked-files=all`

## Invariants
- `setId`: wave label for waves, `subtasks:<goal>`, `fork:<goal>` (or user-named).
- Refs: `task:<ws>/<id>`, `delegate:<callId>`, `wave:<caller>/<ws>/<label>`, `thread:pi:<uuid>@<entryId>`.
- No implicit drops: `kept ∪ dropped ∪ deferred = candidates` before `mu decision record`.
- Dirty worktree: warn, and refuse to decide that unit unless the user overrides.
- Exit 4 (`DecisionHeadsConflictError`): re-read `mu decision show <goal-id> -w <ws> --set <set-id> --json`, reconcile, never overwrite; pass parents from ONLY the matching candidate roster lane, never foreign roster heads.
- Decide ≠ Promote ≠ Relay ≠ Merge. A decision closes and merges nothing.
  - Promote: `mu task add ... --blocks <goal>`; no auto-dispatch.
  - Relay: `mu agent send` or `murmur prompt`.
  - Merge: see mu's merge recipe.

## Loose visual & handoff
Starting layout:
- Compact roster: short ID, status, verdict badge, report length, dirty flag.
- Two pinned side-by-side previews; click a roster row to swap one.
- Keep/Drop/Defer toggles per row, rationale input, **Copy reply**.

Refine on request: more previews, diff view, or a verdict-only table.

Handoff: `"keep 1, drop 2, defer 3: <why>"`. Run `mu decision record` yourself, then offer Promote/Relay and [land](land.md).
