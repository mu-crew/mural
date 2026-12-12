# Attempt 5 — Question-first fork / split / join

**Evidence shorthand.** `[C]` = [`gt-capabilities.md`](gt-capabilities.md), `[U]` =
[`gt-usage.md`](gt-usage.md), and `[G]` = [`../graph-spec.md`](../graph-spec.md).
Commands marked **ASK** do not exist. Everything else is an existing CLI surface.

## 1. Thesis

1. A Goal is the pinned `mu` task, presented as a question: **“What must be true for this Goal to advance?”**
2. A fork adds one alternative answer; a split creates N explicit hypotheses or N necessary parts.
3. A join is not completion, delivery, closure, or Git integration: it is a recorded **decision**.
4. Every decision says **pick**, **combine**, or **reject**, naming what was kept, what was dropped, and why.
5. Mural optimizes the interval from “I need alternatives” to “I can defend this decision,” then exposes integration separately.

### What this attempt rejects

- **Chat-first:** conversation lineage is excellent evidence, but a returned answer is not a decision and a chat is
  not the durable Goal. One human cross-session fork in 4,683 files is also a warning against centering today's
  navigation habit rather than the target loop. `[U §1, §5.1]`
- **Task-first:** a 90-second research hypothesis should not need a work task. Nearly half of completed live
  delegates have no verdict, so useful exploration does not always fit task lifecycle semantics. `[U §3.1]`
- **Git model:** “merge” conflates choosing an idea, accepting evidence, and integrating code. Actual code
  integration is 99.8% linear, mostly cherry-pick / fast-forward / rebase / apply, not retained merge commits.
  `[U §3.4, §5.5]`
- **Boring minimal:** today's `ACCEPT:` note is durable prose but not typed, validated, or projected as an
  acceptance. Keeping it would preserve the central ambiguity this tournament is meant to remove. `[C §5]`

The approved Goal remains a pinned task plus its transitive `blocks` cone; this attempt adds no track table and
uses the approved outline, bounded topology strip, Prompt Rail, receipts, and vocabulary. `[G §2 Q1–Q5]`

## 2. Gestures

All view-level shortcuts stand down while typing. `Esc` closes one layer, `?` shows the local key map, and
`j`/`k` moves the shared selection. These follow mural's keyboard contract rather than inventing a second one.

| Gesture | Where and keyboard path | Command / upstream surface | Durable record |
|---|---|---|---|
| **Fork prompt into one or N alternatives** | Thread Prompt Rail or selected user turn: `f`; choose `1–9`, edit each hypothesis, `Enter`, then confirm | **ASK F1:** N calls to `mu agent spawn NAME -w WS --fork-session pi:UUID --fork-entry ENTRY --fork-position before --send - --json`; alternative prompt on stdin | Child pi session header lineage; `agent.spawn`; exact `{parentSession, originEntryId, childSession}` fork receipt returned by F1; an open Decision Set after D1 |
| **Fork whole session, coarse fallback** | Thread header: `f`, then `w`; enter alternative prompt, `Enter` | Existing pi: `mu agent spawn NAME -w WS --command 'pi --fork SESSION' --send - --json`. Claude uses command value `claude --resume ID --fork-session`; Codex uses `codex fork ID`. Session IDs are validated before interpolation | Native child-session lineage only. Parent relation is exact where readable; the selected turn is **not** recorded and is shown as `fork point unknown` or a dashed derived boundary. `[C §1, §2, §5]` |
| **Fork a task attempt** | Goal/Graph/Next selected task: `f`; title the alternative; optional `w` to spawn a worker | `mu task add NEW --title=TITLE -w WS --blocks U1,U2 --note - --json`; stdin says `Alternative to WS/SOURCE` and the hypothesis. Optional `mu agent spawn NAME -w WS --task NEW --worktree --json` | New task and exact `blocks` edges. Before D1, the alternative relation is only prose and is labelled **relation not recorded**; D1 records both candidates in a Decision Set |
| **Split question into delegates** | Goal question, Thread turn, or Next question: `s`, `d`, choose N, edit hypothesis/prompt/model rows, `Enter` | Today, per row: `mu delegates register CALL --caller pi:UUID --text - --label LABEL --wave WAVE --record WS/GOAL -w EXEC_WS --json`, then bounded parallel `mu delegates run CALL --json`. **ASK W1** replaces N registrations with one atomic manifest | Existing delegate tasks, `delegate_calls`, wave label, optional judged target, result/report/verdict. Registration is not return or acceptance. `[C §3]` |
| **Split question/task into subtasks** | Goal or selected task: `s`, `t`; choose “hypotheses” (alternatives) or “parts” (all needed); edit N rows; `Enter` | `mu task add ID1 … IDN --title=T1 … --title=TN -w WS --blocks PARENT --note - --json`. Optional per row: `mu agent spawn NAME -w WS --task ID --worktree --json` | Atomic tasks and `blocks` edges; shared brief. The mode is durable only after D1 creates the Decision Set; before D1 it is displayed as an untyped split batch. Existing Split starts no workers. `[C §3, §5]` |
| **Open Join Review** | Any candidate, `⇠` port, wave, Goal, Graph bundle, or Next row: `J`; no write | Reads `mu` SDK task/edge/note/delegate/check data and harness session adapters; never raw SQL | None. A browser selection is explicitly **draft, not recorded** |
| **Decide: pick / combine / reject** | Join Review: `1` Pick, `2` Combine, `3` Reject; `Space` toggles kept candidates; `Enter` moves to required rationale; `Ctrl+Enter` records | **ASK D1:** `mu decision resolve DECISION -w WS --outcome pick|combine|reject --keep REF … --drop REF … --rationale - --json`; rationale on stdin | Typed Decision with Goal, candidates, kept/dropped refs, outcome, rationale, provenance, timestamp, and durable entity receipt |
| **Apply task outcomes** | Post-decision checklist: `Enter` per selected action | Losers: `mu task close ID -w WS --as superseded --why 'decision:DECISION' --json`; rejected findings use `--as rejected`. This is optional and never implied by D1 | Task close notes remain separate from the Decision. A closed loser is not evidence that the winner was integrated. `[C §3]` |
| **Propose a worktree integration** | Join Review after `combine`, or selected worker results: `m`; inspect commits/diffs, `Enter` | `mu task add JOIN --title=TITLE -w WS --blocked-by A,B,C,D --blocks PARENT --note - --json`; stdin carries candidate refs and the `mu` merge-recipe brief. Optional `mu agent spawn MERGER -w WS --task JOIN --worktree --json` | Integration task and DAG edges. State is **proposed**, not merged. `mu` does not merge; the recipe does. `[C §3]` |
| **Record integration review** | Integration task diff: `r`; comment, `Ctrl+Enter` | `mu task note JOIN -w WS --review --json -`; review on stdin | Append-only `kind=review` note; no acceptance or lifecycle change. `[C §3]` |
| **Finish integration / parent** | After the merge recipe reports an integrated commit: `J`, inspect receipt, `Enter` | The integrating actor runs `mu task close JOIN -w WS --evidence 'MERGED:<sha>; gate:<command/result>' --json`; mural then offers `mu task close PARENT -w WS --if-ready --evidence 'decision:DECISION; integration:WS/JOIN' --json` | Separate close evidence for integration and parent. UI says **integration reported** with a `mu` receipt, not “Git verified”; parent close is explicit and readiness-checked. `[C §3]` |

Mural continues to invoke `execFile` with argv arrays and sends notes, prompts, manifests, and rationales over stdin.
It never writes `mu`/`murmur` stores or harness JSONL. Whole-session fallback is available only for a
workstream-bound thread that `mu` can spawn; `murmur jump/prompt` cannot create a fork. `[C §4–§5]`

## 3. Data model

### Existing records read or created today

```ts
Task { key: "ws/id"; status; substate; kind; title; notes[] }
WorkEdge { kind: "blocks" | "judges"; from; to }
DelegateCall { callId; caller; task; wave?; record?; state; verdict?; request }
SessionFork { childSessionKey; parentSessionKey?; originEntryId?; receipt }
Provenance { taskKey; intent; actorSession?; actorAnchor?; receipt }
Receipt { source; precision: "entity"|"entry"|"tool_call";
          durability: "durable"|"live_only" }
```

- `blocks` is a DAG edge, not hierarchy or a join. A split batch is `task.add`, not a split entity. `[C §3]`
- A wave is repeated delegate calls sharing a label, not an atomic launch record. `[C §3]`
- pi stores stable entry IDs and session parent paths; exact arbitrary-entry operations exist in its SDK, but
  mural has no write bridge today. Claude and Codex have SDK/app-server entry forks, but installed CLIs have no
  entry selector. `[C §1–§2]`
- Worktrees and commits are execution evidence. `mu agent collect` fetches and prints a merge command; `mu`
  itself does not merge. `[C §3]`
- Provenance after capture v7 is exact for local bash-issued work add/claim/close/block, but delegate extension
  ops still lack `actor_session`, and 98.9% of historical ops predate v7. Legacy links stay absent or dashed.
  `[U §4]`

### Upstream D1: Decision Set

```ts
DecisionSet {
  id: string; workstream: string; goalTask: string;
  question: string;
  mode: "pick" | "combine" | "reject" | null; // null while open
  candidates: CandidateRef[];
  kept: CandidateRef[]; dropped: CandidateRef[];
  rationale: string | null;
  integrationTask?: string;
  openedAt: string; decidedAt?: string;
  actorSession?: string; actorAnchor?: string;
}
type CandidateRef =
  | { kind: "thread"; sessionKey: string; entryId?: string }
  | { kind: "task"; taskKey: string }
  | { kind: "delegate"; callId: string }
  | { kind: "wave"; caller: string; workstream: string; wave: string };
```

D1 is append-only and synced by `mu`; mural reads it through `listDecisions(workstream, {goal?})` and writes
only through `mu decision`. Resolving appends a resolution rather than overwriting history. Reopening appends
`supersedes: <decision-id>`. Candidate refs do **not** claim availability, delivery, correctness, merge, or task
closure; those remain independently receipted projections.

Mural owns no durable workflow database. Before D1, candidate selection lives only in the open modal and is
lost on reload; current `ACCEPT:` notes render as **legacy ruling · untyped · acceptance not recorded** because
`mu task accept` means triage acceptance, not result acceptance. `[C §3, §5]`

## 4. Views

### Goal page

The FocusBar reads `Question · WS/GOAL` and the unchanged task title. Immediately below it:

1. **Open questions** — Decision Sets or, before D1, a non-durable “Compare selected…” tray.
2. **Goal Outline** — approved task rails; sibling hypotheses receive `A/B/C`, while necessary parts receive
   `1/2/3`. No new shape competes with `▭`, `◇`, `◖`, `⑂`, `❐ ×N`, or `⇠`. `[G §2 Q5]`
3. **Evidence lane** — each candidate shows `available`, exact `⇠ returned`, and `accepted by DECISION` as three
   independent columns. A task may be accepted without a return if the user inspected its durable result
   directly; that fact is visible, not normalized away.
4. **Decision strip** — `PICK A`, `COMBINE A+C`, or `REJECT ALL`, rationale excerpt, actor/anchor receipt, and
   `integration pending | proposed | reported`.

### Thread

Each user prompt remains a Prompt Rail anchor. `f` opens alternatives from that prompt; `s` opens delegate or
task hypotheses. Child headers show `⑂ parent @ origin`; coarse or legacy anchors are dashed and labelled.
A decided child gets a compact banner: `PICKED`, `COMBINED`, or `DROPPED — reason`, linking to the Goal.
Historical `/tree` arms remain read-only because mural's browser selection does not navigate the live harness;
`⎇ n` is still reserved for those in-session branches. `[C §5; G §2 Q5]`

### Graph

The bounded topology strip shows candidates as ordinary thread/task/wave nodes around the selected Goal path.
It adds no global join arcs: paired `⇠` ports show exact returns, and a decision annotation brackets the selected
candidate set. Dashed means inferred only. `z` retains the approved `16/24 → 25/40` expansion budgets. `[G §2]`

### Next

A first section, **Questions needing a decision**, ranks:

1. every candidate available and at least one exact return;
2. every candidate available but return incomplete;
3. failures/refusals or open candidates.

A row reads, for example, `❐ ×8 · 8 available · 6 ⇠ returned · no decision`. `Enter` opens Join Review; it does
not silently accept. Ordinary ready tasks remain below, unchanged.

### Join Review

The screen is a dense comparison table, not another graph:

```text
Question: Which fix survives the reproducer?                 [1 Pick] [2 Combine] [3 Reject]
    candidate      result        returned       evidence                 integration
> ✓ A pi:…         available     ⇠ exact        test 18/18 · diff +12    —
  ✗ B pi:…         available     not recorded   repro still fails         —
  … C task:c       running       —              worktree +4/-1            —
Kept: A                 Dropped: B, C
Rationale: [A fixes the race without widening the lock scope…                         ]
Receipt preview: source mu:decisions · entity · durable             Ctrl+Enter record
```

`e` opens evidence/thread/diff in the docked Peek; `r` adds review commentary without deciding. Missing returns
are never upgraded by reading the delegate task directly. The footer always previews exactly what D1 will write.

## 5. Walkthroughs

### A. “Try 3 approaches to this bug” — fork, compare, keep one

1. In the Goal Peek, open the orchestrator thread; `j`/`k` selects the user prompt containing the reproducer.
2. Press `f`, then `3`. Enter hypotheses `lock scope`, `generation token`, `cancel stale callback` and distinct
   prompts. `Enter` previews; `Enter` confirms.
3. After F1, mural invokes three exact `mu agent spawn … --fork-session … --fork-entry …` calls. Before F1,
   this route is disabled; `f w` offers only a coarse whole-session fork with an honest anchor warning.
4. Goal shows three `⑂` child threads. As each stops, its result is **available**; no `⇠` appears merely because
   it stopped.
5. Press `J`. `j`/`k` scans the three columns; `e` opens each patch and test output. Press `1`, `Space` on
   `generation token`, then `Enter`.
6. Type the rationale and `Ctrl+Enter`. D1 records `pick`, keeps B, drops A/C. The chosen idea is **accepted**;
   it is not called merged. Optional post-actions close task-backed losers as `superseded`.

### B. “Research this question” — wave of 8, synthesise, accept

1. On the Goal question press `s d 8`. Mural proposes eight non-overlapping lenses; edit each prompt/model.
2. `Enter` registers eight calls under one wave and target. Today registrations are sequential and mural reports
   `5/8 registered` if interrupted; W1 makes roster creation atomic. Runs are admitted in a bounded pool.
3. Goal immediately shows `❐ ×8`; `/` filters and failures sort first. Finished calls become **available**.
4. Exact settle entries add `⇠`; wake pointers alone do not. An interrupted caller may therefore show
   `8 available · 5 returned`. This is expected: 26.4% of measured calls never settled into the caller transcript.
   `[U §3.2]`
5. Select the wave and press `J`, then `2` Combine. `Space` keeps the six useful reports and drops two as
   duplicative, not “failed.” Press `e` to inspect source receipts.
6. Write the synthesis in the required rationale and `Ctrl+Enter`. D1 records the six sources and two drops.
   The caller can receive the synthesis later, but that delivery is a new `⇠`, not retroactive proof of return.

### C. “Build this feature” — four worktrees, review, integrate, close

1. On the parent task press `s t 4`, choose **parts**, and enter `server`, `client`, `tests`, `docs`.
2. `Enter` runs one atomic `mu task add … --blocks PARENT`. Toggle `w` on each row to run four existing
   `mu agent spawn … --task … --worktree` calls; partial spawn failures leave their tasks visible and unclaimed.
3. Workers close their own tasks with commit/test evidence. Their results are available; worktree completion is
   neither return nor integration. All four return ports, if any, remain independently receipted.
4. Press `J`, inspect diffs with `e`, choose `2` Combine, keep all four, and record why their interfaces cohere.
5. Press `m`. Mural creates `feature-join`, blocked by the four tasks and blocking the parent, then optionally
   spawns a merger worktree. The card says **integration proposed**.
6. Review its diff with `r`; mural writes a `kind=review` note. The merger/orchestrator follows `mu`'s existing
   merge recipe (cherry-pick, gate pinned tip, integrate); mural does not implement Git merge mechanics.
7. The integrating actor closes `feature-join` with resulting SHA and gate evidence. Mural shows
   **integration reported · mu close receipt**. Press `J`, inspect that receipt, then `Enter` runs parent
   `close --if-ready`. Parent closure is the final, separate state transition.

## 6. Honesty and degradation

| Concern | Today / before ask | After ask |
|---|---|---|
| Exact pi turn fork | Disabled. Whole-session fallback says `origin not recorded`; historical branch stays read-only. | F1 enables exact entry fork and durable fork receipt. |
| Claude/Codex turn fork | Whole-session CLI fork only; Claude SDK and Codex app-server capabilities are not claimed as installed CLI features. `[C §2]` | Remains degraded until provider-specific bridges are separately proven; F1 is pi-only. |
| Task alternative | Task and `blocks` edges exact; “alternative to” is prose, so relation is not drawn as exact. | D1 groups typed candidates. |
| Delegate wave | Existing per-call register/run; partial registration and no atomic N-launch. Completion means available only. | W1 atomically records the intended roster; execution and return can still fail independently. |
| Return | Mural-only fix: singular fallback deliveries count; wake pointers do not. Exact transcript entry gets `⇠`; otherwise `return not recorded`. Current reader has the opposite blind spots. `[C §5]` | No upstream dependency. |
| Acceptance | Existing `ACCEPT:` is shown as legacy untyped prose, never accepted. | D1 resolution is accepted with `{source, precision, durability}`. |
| Worktree join | Proposed/reviewed/reported are separate. No Git action is fabricated from task closure. | D1 adds rationale; Git mechanics intentionally remain the recipe. |
| Legacy provenance | Absent stays absent; inferred anchors/roles are dashed; synced history cannot acquire local-only fields. `[C §3; U §4]` | New decisions/forks are exact; old records are not backfilled. |
| Parent close | Children closing does not auto-close it; `--if-ready` may no-op and list blockers/checks. `[C §3]` | Unchanged and explicit. |

## 7. Upstream asks

### F1 — `mu`: pi exact fork-spawn flags

Add to `mu agent spawn`:

```text
--fork-session <pi:uuid> --fork-entry <entry-id> --fork-position <before|at>
```

For pi only, use the already-existing SDK entry fork, start the child agent, and return
`{parentSession, originEntryId, childSession, precision:"entry"}` in `--json`. Reject busy/unknown/non-pi
sources without spawning. This is smaller and safer than mural writing session files, and unlocks **Fork prompt**.
The underlying pi SDK already supports exact navigation/forking; stock mu ctl does not. `[C §1, §3]`

### D1 — `mu`: append-only Decision Sets

Add these exact writes plus `mu decision show|list`:

```text
mu decision open DECISION -w WS --goal GOAL --question - \
  --candidate thread:pi:UUID@ENTRY --candidate task:WS/ID --json
mu decision resolve DECISION -w WS --outcome pick|combine|reject \
  --keep REF --drop REF --rationale - --json
```

`--question -` and `--rationale -` read stdin; candidate grammar is
`thread:<session>[@entry] | task:<ws/id> | delegate:<call-id> | wave:<caller>/<exec-ws>/<label>`.
Every fork/split gesture invokes `decision open` after its candidates exist. Add SDK
`listDecisions(db, {workstream, goal?})`. Sync the records; stamp existing operation provenance. Validate that
`kept ∪ dropped` equals the candidate set and require rationale on resolution. This unlocks typed **pick / combine /
reject**, durable grouping for task alternatives/splits, and reviewable join quality. It does not close tasks.

### W1 — `mu`: atomic delegate roster registration

Add:

```text
mu delegates register-batch --caller <id> --wave <label> --manifest - -w <exec-ws> --json
```

Manifest rows contain `{callId,label,text,model?,record?}`. Validate all, then register all or none in one op
group; do not start them. Existing `mu delegates run CALL --json` remains the executor. This unlocks honest
all-or-nothing **Split to 5–20 delegates** without inventing a mural wave database.

No ask is made for a `mu merge` verb: merge mechanics are explicitly out of scope and the existing recipe is the
truthful boundary. No Claude/Codex exact-turn ask is bundled into F1; they stay visibly coarse until separately
implemented and verified.

## 8. Incremental plan

1. **Slice 1 — mural-only, today.** Reframe Goal as question; add `f/s/J` key layers; ship read-only Join Review;
   launch delegate register/run waves; compose atomic task split plus optional worker spawns; create/review
   integration tasks; label legacy `ACCEPT:` untyped; fix direct-fallback vs wake-pointer return projection.
   Exact prompt fork remains disabled, but coarse whole-session fork is available where `mu` can spawn it.
2. **Slice 2 — W1.** Replace sequential wave registration; preserve the same roster/read model and runner.
3. **Slice 3 — F1.** Enable N exact pi forks from a Prompt Rail anchor; index child lineage into Goal/Thread/Graph.
4. **Slice 4 — D1.** Persist open candidate sets and resolutions; enable record in Join Review, decision strips,
   Next's decision queue, and optional task-outcome/integration follow-ups.
5. **Acceptance replays.** Run the three walkthroughs plus waves of 20, 100 short inactive forks, a diamond Goal,
   partial spawn, interrupted wave registration, missing returns, rejected-all, and a merge-task gate failure.

## 9. Risks

- **Decision ceremony:** forcing rationale can slow obvious “take the only passing patch” cases. Mitigation: `1`,
  `Space`, `Enter`, one-line rationale; never make a Decision Set mandatory for ordinary task completion.
- **Question projection can feel artificial:** “update dependency” is work, not always inquiry. The UI asks what
  must be true without rewriting the underlying task title or pretending every necessary part is an alternative.
- **Direct delegate running:** mural's bounded child-process supervisor is less durable than mu-owned admission;
  every call is registered first, and W1 improves roster atomicity, but a mural crash can still leave queued calls.
- **Two-stage fork spawn:** F1 must reject or clean up a child session if pane startup fails; otherwise the session
  exists without a live agent. The receipt must report that state rather than erasing it.
- **Decision truth is human truth:** D1 proves who chose what and why, not that evidence is correct or a commit is
  integrated. The UI must keep evidence receipts and integration state beside the decision.
- **Scale:** 100 abandoned alternatives could dominate a Goal. Default-collapse dropped candidates; virtualize
  rosters; retain the approved topology budgets; index lineage incrementally rather than scanning the session fleet.

**Strongest argument against this attempt:** it adds a new synced `mu` entity and asks users to frame routine
parallel work as epistemic choice. A disciplined minimal design could keep tasks, waves, close evidence, and one
structured review note, shipping sooner with fewer concepts. If users mostly decompose conjunctive work—and
today's task DAGs are wide, shallow, and often diamond-shaped—Question-first may optimize the rarer moment of
choice at the cost of the common act of execution. `[U §2.4, §5.4]` Its answer is that the highest-cost failure is
not creating work; it is losing why one result displaced another, which today's 880 prose `ACCEPT:` notes and only
4 typed review notes do not solve. `[U §3.3]`
