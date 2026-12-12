# split: fan out

## When to use
Parallelise work: advice from a wave, required subtasks, or a pi thread fork.

## Data to gather
`mu task list -w <ws> --all --json`; the umbrella `CONCURRENCY:` note (cap, default 2; not `mu agent list`), the repo root and base SHA.

## Invariants
**Wave** (advice, taskless, never `blocks`):
- In pi: `mu_delegate` with `wave` + `record`.
- Else: `mu delegates register <call-id> --wave <label> --record <ws>/<goal> --text -` (add `--caller` without `PI_SESSION_ID`, `-w` if needed), then `mu delegates run <call-id>`.

**Subtasks** (required work, blocks the Goal):
- `mu task add <id> -w <ws> -t "<title>" --blocks <goal>`
- `mu task block <id> --by <dep> -w <ws>` for `after`/diamond edges
- `mu agent spawn <name> -w <ws> --task <id> --worktree --root <repo> --from <sha> --send - --json`
- Respect the concurrency cap; queue the rest.

**Fork** (pi thread experiment, taskless):
- `mu agent spawn fork -w <ws> --next-free --cli pi --command "pi --fork '<src>' --session-id <uuid>" --json`, without `--send`.
- Then `mu agent navigate <arm> -w <ws> --entry <id> --send - --json`.
- Lineage (`parentSession`) lives in the pi `.jsonl` header, not mu SQLite.

Always pass `--json` on `--send` and `mu wait` so workers become clickable child threads.

## Loose visual & handoff
REQUIRED before launching non-trivial splits: a plan preview, either the proposed DAG (subtasks) or wave/fork cards with model, worktree and brief. Mark what blocks the Goal. The user adjusts; only then launch.

Handoff: `"launch"`, `"drop #2"`, `"model #3 = <m>"`. After launch, point to [join](join.md) for review.
