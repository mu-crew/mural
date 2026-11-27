# Attempt 3: Git model — branch, merge, drop

**Philosophy:** branch/merge semantics for chats *and* tasks. Every fork or split creates **branches with a recorded base**; every join is a **merge record** with explicit parents, a result artifact, the dropped branches and why, and the conflicts that were resolved. Abandoned branches and conflicts are first-class states, not silence.

## 1. Thesis, and what this attempt rejects

1. A fork, a delegate call and a subtask worker are the **same object**: a *branch* = `base` (where it started: session@entry and/or task and/or commit) + `head` (where it is now) + `artifact` (what it would contribute).
2. A split is an **octopus fan-out**: N branches from one base in one gesture, sharing a `group` id. A join is a **merge** of one group into a **target** (the Goal task, plus optionally the base chat). The merge record is the join receipt.
3. **Refs live in the harness, merges live in mu.** A chat branch's ref is its session file; a code branch's ref is mu's worktree and its kept `mu/<ws>/<agent>-<sha12>` branch; a task branch's ref is the task. Only *decisions* (`BRANCH`, `MERGE`) are written into mu, on the target task.
4. Join states are git-shaped and kept apart: **available** (head has an artifact) → **returned** (`⇠` delivered into the base chat) → **accepted** (merge recorded) → **landed** (code only: patch-equivalent on the target). Each carries its own `Receipt`.
5. A `/tree` rewind (⎇) is `commit --amend`, not a branch: 98.9% of branch points are 1-turn rewinds (gt-usage §1.3). They stay in the thread's reflog and never enter a merge review unless promoted.

**Rejects.**
- **Chat-first** has no *code* base. "Try 3 approaches to this bug" in one cwd means three agents editing the same files; a chat branch without a worktree and a base commit is not an alternative you can compare or land. Code joins are where the goal loop is slowest (worker 10.4 min → goal 9.0 h, gt-usage §3.5).
- **Task-first** makes every fork a task. 92.2% of abandoned arms live ≤60 s (gt-usage §1.3); a task per fork floods the DAG that is already up to 677 blockers. Git's lesson: branches are cheap refs; only merges are history.
- **Boring minimal** keeps `ACCEPT: <source> — <decision>`: one source, free text, no list of what was dropped, no base, no conflict. 880 such notes already mix triage rulings and result joins (gt-usage §3.3). That is "closing things", not a reviewable join.
- **Question-first** records a decision but not its parents or its artifact. I keep its best idea (a mandatory `why`) inside the merge record: a merge *is* a decision with parents and a result.

## 2. Gestures

Vocabulary unchanged (graph-spec Q5): `⑂` chat branch, `▭` task branch, `◇` delegate branch, `❐ ×N` group, `⇠` return, `⎇` reflog only. Two additions, both text-paired: `⊕` merge record, `≠` conflict. Dropped = muted + strikethrough + the word `dropped`.

| # | Gesture | Where · keys | Calls (today) | Records |
|---|---|---|---|---|
| G1 | **Branch chat at HEAD** (⑂ ×1) | Thread on a turn at the leaf: `b`; Goal row of a thread: `b` | `mu agent spawn <fork-a> -w WS --worktree --root <parent repo> --from <sha> --command "pi --fork <parent.jsonl> --session-id <uuid>" --send -` (variant prompt on stdin). Claude: `--cli claude --command "claude --resume <id> --fork-session"`; Codex: `--cli codex --command "codex fork <uuid>"` (both interactive in the pane) | `BRANCH` note on the Goal (§3); child lineage from the session file |
| G2 | **Branch chat at an older turn** | Thread, non-leaf turn: `b` | Disabled: "fork at an older turn needs pi `--fork-at` (U1)". Fork at HEAD offered instead | — |
| G3 | **Fan-out chat ×N** (octopus) | Thread / Goal: `B`, then N variant prompts, one per line | G1 × N, one group id | one `BRANCH` note listing N heads |
| G4 | **Split task ×N** (▭ group) | Goal / Task / Thread: `s` | existing `mu task add id1..idN --title=… -w WS --blocks PARENT --note -`; then per child, opt-in `mu agent spawn w-<id> -w WS --task <id> --worktree --from <sha>` | tasks + `blocks` edges (exact); `BRANCH` note on PARENT with base sha |
| G5 | **Split question ×N** (◇ wave) | Thread of a live orchestrator / Goal: `S` | Default: ask the caller chat to fan out — `mu agent send <orch> -w WS -` (or `murmur prompt <target> -`) with a generated brief naming `wave=<label>`, `record=<ws/goal>`. Direct mode (no live caller): per call `mu delegates register <id> -w scratch --caller mural:<host> --text - --wave <label> --record <ws/goal> --state starting` + `mu delegates run <id> --json` | delegate tasks, wave label, `judges` (exact, mu); `BRANCH` note with origin turn |
| G6 | **Promote** chat branch → task branch (`checkout -b` with upstream) | Thread / Goal: `p` | existing Promote (`task add … --blocks GOAL` + optional spawn) — brief prefilled `BRANCH-OF: session:pi:<uuid> @ <entry>` | task; origin in brief (prose, labelled) |
| G7 | **Drop** a branch (`branch -D` with reason) | Any branch row: `x`, one-line reason required | task: `mu task close <id> -w WS --as rejected --why "<reason> [drop <bid>]"`; chat/delegate: `DROP` line on the Goal note stream (`mu task note GOAL -w WS -`); optional `mu agent close <agent> -w WS` (preview, then `--if <rev>`; unmerged commits are kept on `mu/<ws>/<agent>-<sha12>`) | exact close substate, or `DROP` note |
| G8 | **Prune** (`branch --merged` / no-artifact sweep) | Group row: `X` | G7 for every branch with no artifact, one shared reason | same as G7, batched |
| G9 | **Merge review** | Group row / Next item: `m` → `#/merge/<ws>/<goal>/<group>` | reads only (§4) | — |
| G10 | **Merge** (pick / combine / none) | Merge review: `w`, then `why` | `mu task note GOAL -w WS -` with a `MERGE` block (§3); for dropped task branches G7; for kept code: `mu task add merge_<g> --title=… -w WS --blocks GOAL --blocked-by <kept…> --note -` (cherry-pick order) + `mu agent spawn merger -w WS --task merge_<g> --worktree` (mu's merge recipe) | `MERGE` note = **accepted**; merger's `CLOSE:` sha = **landed** |
| G11 | **Return** the merge into the base chat | Merge review, after `w`: `r` (off for wave merges whose caller already settled) | `mu agent send <base-agent> -w WS -` or `murmur prompt <target> -`, text tagged `[mural merge m-<ulid>]` | **returned** when that tag appears in a base user entry |
| G12 | **Close parent** | Goal: `C` | `mu task close GOAL -w WS --if-ready --evidence "MERGE m-… landed <sha>; <gate cmd + result>"`; no-op lists what it waits for | close note (exact) |

**Routes and write order.** New `POST /api/actions/{branch,drop,merge,return}` beside the existing promote/split/accept: `execFile` argv plus stdin prose, serialized per target task by the projector. Decision first, effects second. G1/G3 write the `BRANCH` note (with pre-chosen session UUIDs) and *then* spawn; a failed spawn leaves its lane `spawn failed · no session` (the UUID never appears, so it cannot pass for a live branch), and `[retry]` reuses the same UUID. G10 writes `MERGE` first, then the drops, then the merge task; a later failure shows on the `⊕` row as `accepted · <step> failed`, never as landed.

The existing `Accept / Join…` becomes G10 with one parent (`pick`, group of 1); `Fork branch from here` becomes G1/G2. `Esc` closes each layer; `?` lists these keys per view.

## 3. Data model

**Read model (mural, derived; never stored by mural).**

```ts
type Ref =                                   // what a branch head points at
  | { kind: "session"; key: string; entryId?: string }        // pi:<uuid> @ entry
  | { kind: "task"; key: string }                             // ws/id
  | { kind: "call"; callId: string; taskKey: string }         // delegate
  | { kind: "commit"; sha: string; ref?: string; repo: string }; // worktree head / mu/<ws>/<agent>-<sha12>
interface Branch {
  id: string;                     // "b1".."bN" inside its group, or the task key / call id
  kind: "chat" | "task" | "delegate";           // ⑂ ▭ ◇
  group?: string;                 // g-<ulid> from the BRANCH note; wave label for delegates
  base: { session?: Ref; commit?: string; task?: string; inheritsContext: boolean };
  head: Ref[];                    // a chat fork in a worktree has a session AND a commit
  aheadBy?: { turns?: number; commits?: number };   // exact: session file / git rev-list
  baseMoved?: { turns?: number; commits?: number }; // "behind": the base chat/target moved on
  state: "open" | "available" | "merged" | "dropped" | "inactive"; // never "abandoned" unrecorded
  artifact?: { ref: Ref; summary: string; verdict?: "CONFIRMED" | "REFUTED" | "UNVERIFIED" };
  receipts: { available?: Receipt; returned?: Receipt; accepted?: Receipt; landed?: Receipt; dropped?: Receipt };
}
interface Merge {
  id: string; into: { goal: string; session?: Ref };
  strategy: "pick" | "combine" | "none";
  kept: Ref[]; dropped: { ref: Ref; why: string }[];
  conflicts: { between: Ref[]; about: string; resolution: string; precision: "exact" | "inferred" | "user" }[];
  result: Ref | { kind: "text"; body: string }; why: string; receipt: Receipt;
}
```

**Written records (today: ordinary `mu task note` prose with a strict header, so they parse unambiguously; `MERGED:` (83 notes) and `ACCEPT:` never match).**

```
BRANCH g-01JDX8 fork×3 from session:pi:019f2c…@9c0d11 code:crew/mu@4c1e9a0 (context: inherited)
- b1 session:pi:7a10…  agent:fork-a  "Approach A: lease is never released by reaper"
- b2 session:pi:7a11…  agent:fork-b  "Approach B: pane close races the claim"
- b3 session:pi:7a12…  agent:fork-c  "Approach C: add a timeout and see"
```
```
MERGE m-01JDY2 into crew-rex/fix-pane-leak strategy:pick group:g-01JDX8
kept: b1 session:pi:7a10…@e91f0a commit:3f2a1bc (mu/crew-rex/fork-a-3f2a1bc0d9e1)
dropped: b2 — fixes the symptom; reproduces only under --mule
dropped: b3 — no artifact (aborted after 1 turn)
conflict: b1≠b2 root cause (user) — resolved: b1, repro at e91f0a
result: commit:3f2a1bc → merge_fix-pane-leak
why:
<multi-line rationale, stdin>
```

| Record | Source | Today | After upstream |
|---|---|---|---|
| Chat branch base/head | pi child header + shared entry IDs (mural's existing `forkOf`; `--session-id` makes the child key known before spawn) | exact for pi (shared IDs); `parentSession` for `--fork` **UNVERIFIED**; Claude parent+message; Codex parent only → `fork point unknown` | U2: typed `agent.spawn` fork payload |
| Branch group | `BRANCH` note on target | prose, mural-written, `precision: entity` | U4 note kind `merge`/`branch` |
| Task branch | `task add --blocks`, `claim`, `close` | exact (mu) + `actor_session` since v7 | — |
| Delegate branch | `delegate_calls`, `tasks.wave`, `judges` | exact (mu); origin turn only via caller transcript | U5 exact origin |
| Code base/head | SDK `listWorktrees` (`path`, `base`) + `git rev-parse`/`rev-list` read-only; after close, `mu/<ws>/<agent>-<sha12>` (mu keeps unmerged commits) | live exact; after close found by branch-name convention | U3 head/branch on `agent.close` |
| Conflict | verdicts (exact), file overlap `git diff --name-only base..head` (inferred, dashed), merger `CONFLICT:` note (reported), user mark | as listed | — |
| Accepted | `MERGE` note | prose header | U4 typed |
| Returned | delegate settle (existing reader) or `[mural merge m-…]` in base user entry | exact entry | — |
| Landed | `git cherry <target> <sha>` = patch-equivalent (read-only), or merger `CLOSE:` with sha | exact | — |
| Dropped | `task close --as rejected --why` (exact), `DROP`/`MERGE dropped:` lines | exact / prose | U4 |

## 4. Views

**Goal page: git-log lanes in the outline** (the approved lane gutter, graph-spec Q1). A group is one row that expands into lanes:

```
▭ crew-rex/fix-pane-leak                     open · 1 merge pending landing
├─ ⑂ ×3 g-01JDX8 from π 019f…@9c0d · 4c1e9a0  2 available · 1 dropped · ≠1      [m] review
│  ├─ b1 ⑂ π fork-a   +4 turns +2 commits      available  (entry · durable)
│  ├─ b2 ⑂ π fork-b   +6 turns +1 commit       available  ≠ b1 (user)
│  ╰─ b3 ⑂ π fork-c   +1 turn                  ~~dropped~~ no artifact
╰─ ⊕ m-01JDY2 pick b1 → merge_fix-pane-leak     accepted · landing (merger running)
```

Waves keep the existing failure-first roster; the group row adds `available n · returned k · merged/dropped`. Large groups (5–20) collapse to the row; lanes page at 8. Branches with no recorded fate print `inactive`, never `abandoned`.

**Thread.** Header: `⑂ branch b1 of π 019f…@9c0d11 · +4 turns · base moved +3 turns · code 4c1e9a0 +2 commits` (each with its receipt). Prompt Rail marks entries that spawned branches (`⑂3`) and the entry chosen as a merged artifact (`⊕`). `⎇` arms remain the reflog. In a branch thread, `a` marks the selected entry as this branch's artifact (default: last assistant reply after base).

**Graph.** `⑂`/`▭`/`◇` heads hang off their base node; a `⊕` node takes kept parents as solid emerald edges and dropped parents as muted solid edges labelled `dropped`; inferred overlaps are dashed `≠`.

**Next.** New item kinds, ranked above ordinary ready tasks for the pinned Goal: `merge ready g-… (3/3 available)`, `conflict in g-…`, `branch b2 behind base by 3 turns`, `landed m-… → close goal? [C]`.

**Merge review** (`#/merge/<ws>/<goal>/<group>`). ≤4 branches side-by-side, more as a list with a docked Peek. Per branch: kind, base, head, `ahead/behind`, artifact (last reply / result note / `git log --oneline base..head` + diffstat), verdict, the four receipts, conflicts. Footer: strategy, kept/dropped counts, each drop's reason, the result, the `why` box.

Keys: `j`/`k` branch · `Space` keep/unkeep · `1`–`9` pick only this one · `x` drop (reason) · `X` drop all without artifact · `!` mark conflict between kept ones · `d` diff (existing worktree diff reader, base..head) · `Enter` Peek · `a` choose artifact entry · `w` write merge · `r` return to base chat · `Esc` back. `w` refuses `combine` with no result, `pick` with an unresolved `≠` on the kept branch, or any drop without a reason.

## 5. Walkthroughs

**(a) Try 3 approaches to this bug.** Thread of orchestrator `π 019f…` on `crew-rex/fix-pane-leak` (bound), cwd at `4c1e9a0` with 2 dirty files.
1. `G` (leaf) → `B`. Modal: base `9c0d11` (leaf) · code `4c1e9a0` · warning "2 uncommitted files are not carried; commit first or accept". Three lines: approach A/B/C. `Enter`.
2. mural writes the `BRANCH g-01JDX8` note, then 3 × `mu agent spawn fork-a … --worktree --from 4c1e9a0 --command "pi --fork <019f….jsonl> --session-id <uuid-a>" --send -`. Goal shows `⑂ ×3` with three `open` lanes within seconds (lineage by known session ID, no scan).
3. `j`/`k` + `Space` peeks each; fork-c aborts after one turn. Next shows `merge ready g-01JDX8 (2/3 available)`. `m`.
4. Review: b1 and b2 disagree on root cause → `!` (user `≠`). `d` on b1: 2 commits. `1` picks b1; `X` drops b3 ("no artifact"); `x` on b2: "fixes symptom only". `w`, type `why`, `Enter`.
5. mural writes `MERGE m-01JDY2` (accepted), offers `mu agent close fork-b/fork-c` (preview → `--if`; their commits survive on `mu/crew-rex/fork-b-…`), creates `merge_fix-pane-leak` + merger spawn. `r` returns the result to `π 019f…` (returned when the tag lands).
6. Merger closes `CLOSE: 9e8d7c6 …`; `git cherry` confirms landed. Next: `landed → close goal? [C]`. `C`. **Keys: `G B ⏎ m ! 1 X x w ⏎ r C`.**

**(b) Research this question: wave of 8.** Goal `mural-040/fsj-question`; orchestrator `π 01ab…` is live.
1. Goal → `S`. Modal: question, 8 angles, wave `fsj-q`, record = Goal. `Enter` → `mu agent send orch -w mural-040 -` with a brief: "Run 8 `mu_delegate` calls, `wave: fsj-q`, `record: mural-040/fsj-question`, angles 1–8; when they settle reply with `SYNTHESIS fsj-q`." mural writes `BRANCH g-… wave:fsj-q origin:session:pi:01ab…@<entry> (context: none, brief only)`. The row says `requested` until calls register; then `◇ ×8`.
2. Roster fills: 7 done, 1 failed. Each row: available (delegate `done`) and returned (settle entry) separately; 2 rows `available · return not recorded` (the 26.4% case, gt-usage §3.2) with "open result" from the delegate task note.
3. The orchestrator's `SYNTHESIS fsj-q` reply appears; `m` opens review in list mode. `a` sets the synthesis entry as the `combine` result. `Space` keeps 6; `x` drops the failed call ("timeout") and one off-topic answer.
4. `w` → `MERGE … strategy:combine kept: call:… ×6 dropped: ×2 result: session:pi:01ab…@<synth>`. `r` is off (already settled in the caller). **Keys: `S ⏎ m a Space… x x w ⏎`.**

**(c) Build this feature: 4 subtasks, workers in worktrees.** Goal `crew-rex/feature-x`, repo `crew/mu` at `a1b2c3d`.
1. Goal → `s`. Four `id: title` lines, `[x] spawn a worker per subtask in a worktree from a1b2c3d`. `Enter` → `mu task add f1 f2 f3 f4 --title=… ×4 -w crew-rex --blocks feature-x --note -`, `BRANCH` note with base, 4 × `mu agent spawn w-f1 -w crew-rex --task f1 --worktree --from a1b2c3d`. If spawn k fails, the lane shows `task created · spawn failed [retry]` (actions.ts `taskCreated`), never a silent orphan.
2. Lanes show `+commits` live; f2 and f3 touch `src/ctl/protocol.ts` → dashed `≠ inferred (same file)`. Optional `mu task block f3 --by f2` offered (mu's own advice: chain same-file tasks).
3. Workers close with `CLOSE: <sha> …`. `m`: four code columns, diffstats, review verdicts. Keep all (`combine`), order f1,f2,f3,f4, result = the merge task. `w`.
4. mural: `MERGE` note, `mu task add merge_feature-x … --blocks feature-x --blocked-by f1,f2,f3,f4 --note -` (shas in order) + `mu agent spawn merger -w crew-rex --task merge_feature-x --worktree`. If the merger hits a cherry-pick conflict, its `CONFLICT:` note turns `≠` solid ("reported") and Next shows it.
5. Merger closes with the gated tip; the orchestrator pushes (mu recipe). `C` → `close --if-ready`. **Keys: `s ⏎ m Space×4 w ⏎ C`.**

## 6. Honesty & degradation

| State | Before asks (slice 1) | After |
|---|---|---|
| Chat fork base | pi: exact from shared entry IDs, at HEAD only; G1 refuses when the parent's last appended entry is not the rendered leaf (pi reopens at the last entry, gt-cap §1), so a fork never silently continues the wrong arm. Codex `fork point unknown` | U1: any entry, `position: at/before`; U2: typed fork record for all harnesses |
| Branch group | `BRANCH` prose, receipt `mu:note/BRANCH · entity · durable`, tooltip "mural convention" | U4: typed note kind, refs validated by mu |
| Delegate origin turn | from caller transcript `call_id` pairing; codemode-launched calls (51%) get the mural reader fix; else "caller turn not recorded" | U5: `actor_anchor` on `delegate.register` |
| Returned | existing settle reader + `[mural merge]` tag; wake-pointer-only shown as `wake only · report not delivered`, and the direct `details.call_id` fallback is added (mural fix) | — |
| Accepted | `MERGE` prose, parsed by strict header; unparsable → shown raw as a note, never as a join | U4 |
| Landed | `git cherry` / merger `CLOSE:` sha; repo unreadable → `landing not verified` | U3 makes closed-worker heads discoverable without name matching |
| Dropped | exact for tasks; prose for chats/delegates; unrecorded → `inactive` | U4 |
| Cross-machine | provenance is local (sync v2 drops it): remote branches show `base unknown (remote)` | graph-spec v3 sync bundle |

Nothing is inferred into a join: available without a `MERGE` line is never "merged"; a `MERGE` naming a ref mural cannot resolve shows that ref as `unresolved` in red.

## 7. Upstream asks

- **U1 · pi:** `pi --fork <path|id> --fork-at <entryId> [--fork-position at|before]` (startup entry selector; SDK `runtime.fork(entryId,{position})` already exists, gt-cap §1). Unlocks G2.
- **U2 · mu:** `mu agent spawn <name> --fork-of <harness:session>[@<entryId>]` mapping to `pi --fork [--fork-at] --session-id`, `claude --resume --fork-session`, `codex fork`, and recording `{forkOf, originEntryId, childSession}` in the `agent.spawn` op (graph-spec v3 "explicit fork records"). Unlocks typed G1/G3 without `--command`.
- **U3 · mu:** put `{base, head, keptBranch}` from `releaseWorktree` on the `agent.close` op (today the branch exists; only its record is missing). Unlocks durable code heads by lookup.
- **U4 · mu:** `mu task note <id> --kind merge|branch` (new note kinds; body validated: refs `task:` `call:` `session:` `commit:` must parse, `task:`/`call:` must exist). Later, optionally `mu task merge`. Unlocks typed accepted/dropped receipts.
- **U5 · mu:** `mu/extension/mu-run.ts` sets `MU_ACTOR_SESSION` / `MU_ACTOR_ANCHOR` for delegate subprocesses (gt §8: 0/44 today). Unlocks exact wave origin.
- **U6 · mu:** document non-pi `--caller` for `delegates register` and add `mu delegates run --detach` so mural-launched waves survive a mural restart. Unlocks G5 direct mode beyond a single foreground run.

## 8. Incremental plan

- **Slice 1 (mural only, today).** Branch read model (BRANCH/MERGE parsing on cone tasks, `forkOf`, `listWorktrees`, read-only git `rev-list`/`diff --name-only`/`cherry`); reader fixes (direct `call_id` fallback, codemode call pairing, wake-only label); G1/G3 at HEAD behind a **smoke gate** (verify `--command "pi --fork … --session-id"` keeps mu's ctl handshake; else ship with `--no-ctl` and send through `murmur prompt`); G4 with spawn, G5 via orchestrator send, G6, G7, G8, merge review, G10–G12. Fix Promote's reversed placement labels (gt-cap §5). Mark G5 direct mode experimental (UNVERIFIED `--caller` format).
- **Slice 2 (U4, U5).** Swap prose for typed notes; exact wave origins. No UI change beyond solid receipts.
- **Slice 3 (U1, U2).** Enable G2; drop the `--command` path; typed fork lineage for Claude/Codex.
- **Slice 4 (U3, U6).** Closed-worker heads by record; detached mural-launched waves.

## 9. Risks, and the strongest argument against this attempt

- **Strongest argument against: the metaphor oversells.** Crew repos almost never make merge commits (99.8% linear integration; 0/1,327 in vtmux, gt-usage §3.4), and two conversations cannot be merged at all, only their artifacts. Calling a join a "merge" invites users to expect mural to run `git merge` or to blend chats. Answer: the record is a *squash-merge decision* whose code result is landed by mu's cherry-pick recipe; the UI says `accepted` / `landed` and never `merged` alone. Still, the word costs clarity for people who don't think in git.
- **Forks are heavy.** A fork here is a pane + a worktree; today people rewind in 5.9 s instead. If cheap forks don't change behaviour, G1/G3 are machinery for ~0 users (1 fork in 4,683 sessions). Mitigation: `/tree` stays the amend path; only `b`/`B` cost a pane.
- **Prose records until U4.** A hand-written note can mimic a `MERGE` header. Mitigation: mural shows author/`actor_session` on every parsed record; U4 is small.
- **Notes pile up on the Goal.** One `BRANCH` per group plus one `MERGE` per join; at 20-wide waves that is 2 notes, not 20, but long goals still collect dozens.
- **`--command` fork is a passthrough** (gt-cap §3), not a receipt; until U2, lineage depends on the session file being readable on this machine.
