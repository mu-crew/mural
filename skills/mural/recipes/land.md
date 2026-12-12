# land: landing ladder and Close Guard

## When to use
"Did it land?", attest a landing, or close a Goal with evidence.

## Data to gather
- `mu task list -w <ws> --all --json` plus `task_edges` (`mu sql --all`) for the Goal's blockers.
- `mu landing list <unit-id> -w <ws> --json`
- Live `worktrees(path, agent, workstream, root, base, target_ref)`.
- Closed unit whose `worktrees` row was deleted: `mu sql --all` on `ops WHERE intent = 'agent.close' AND json_valid(payload)` (some close rows have non-JSON payloads; for one full record use `mu log --seq <seq> --json`). `ops.payload` is JSON text: landing fields nest under `$.landing` (`repo_root, target_ref, base_sha, head_sha, preserved_ref`), incarnation under `$.agent_id`. Match the claimant incarnation, not just agent name; if ambiguous, use rung 4 Unverified.
- Read-only git: `git --no-replace-objects -C <repo> ...` with `GIT_*` env scrubbed (`merge-base --is-ancestor`, `cherry`).

## Invariants
Only git-verified ancestry draws solid.
1. **Landed** (solid): `source_sha` is ancestor of exact `refs/heads/<target>`, base known, `base..source` non-empty.
2. **Attested** (solid): squash/cherry-pick `landed_sha` verified by `--is-ancestor`, recorded with `mu landing record`.
3. **Patch-matched** (dashed): `git cherry` match only; a hint, not proof.
4. **Unverified** (dashed): `CLOSED/done` in mu, no git proof.

**Close Guard**, then `mu task close <goal> -w <ws> --if-ready --evidence "<summary>"`. Refuse when:
- a required blocker is rejected (dropping it in Join Review does not waive it)
- a linked wave is still running
- the merge tip is detached

## Loose visual & handoff
Starting layout: per-unit ladder table (unit, completion, ref/SHA, solid/dashed rung badge, dirty/detached flags) above a Close Guard pass/fail checklist.

Handoff: `"attest <unit> as <sha> on <branch>"` (`mu landing record`) or `"close goal: <evidence>"`.
