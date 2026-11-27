# Fork / Split / Join council transcript (2026-11-27)

Topic: [`council-topic.md`](council-topic.md). Four members, each on a different model family with a conflicting stance, three rounds.

# Round 1: initial positions

---

<!-- member: Explorer (gemini-4-carbon) -->
## THE EXPLORER - Round 1

### Q1. The unit
- **Chats stay threads (`◖`) and obligations stay tasks (`▭`)**, unified **only at join** via `CandidateRef` (`thread:<s[@entry]>|task:<ws/id>|delegate:<call>|wave:<caller/ws/label>`, `attempt-5-question-first.md` §3).
- Task-per-fork (`attempt-2`) pollutes cones when 92.2% of inactive `/tree` arms live ≤60s (p50 5.9s, `gt-usage.md` §1.3; `refutations.md` r6); opening a `DecisionSet` upfront (`attempt-5` §2) kills spontaneity.
- **Goal membership (`refutations.md` r3):** Taskless spawns miss `goals.ts:256-266`. When Goal-pinned, pre-mint `--session-id <uuid>`, append `FORK [v1]: pi:<child> OF pi:<parent>[@<entry>]` (`mu task note <goal> -w <ws> --author mural -`, dashed until `parentSession` confirms), and add fork-note/`provenance` sessions to `buildGoal`. Unpinned forks use the Context shelf (`graph-spec.md` Q2).

### Q2. Chat forks
- Cross-session forks are ~absent (1/4,683 files, `gt-usage.md` §1.2) because forking is TUI-manual and `/tree` history is read-only (`gt-capabilities.md` §5). **Fork-from-turn (`f`; `F` on Graph, `results.md` 1v5) is the hero gesture.**
- **Now→next (`r1`, `r4`):** Ship smoke-gated `mu agent spawn <name> -w <ws> --next-free --cli pi --command "pi --fork '<src>' --session-id <uuid>" --cwd <repo> --send - --json` (refusing leaf mismatch, `attempt-3` §6; folding ≤60s `/tree` rewinds into `⎇ n`). Reject Attempt 1's RPC opener—`r4` proved prompt-1 forks (73.7% of sessions) don't flush and lack `position:"at"` after diagnosis—for `pi --at-entry|--before-entry`.
- **Promotion (`r6`):** Chats become tasks only via **Promote (`p`)**; forks omit `--task`/`blocks`, bypass `ready`/`mu task auto`, and emit one Next card per fork set.

### Q3. Splits
- Real fan-out is delegate waves (p50 2/p90 8/max 77; 51.1% and all ≥4 fan-outs via `codemode`, `gt-usage.md` §2.1–2.2). **Split (`s`)** pairs **Delegate wave** and **Subtasks** tabs (`attempt-4` §2).
- **Caller (`r5`, `r9`):** Direct waves run `mu delegates register <id> -w scratch --caller mural:<id> --wave <w> --record <ws/goal> --cwd <repo> --text - --json` + `≤8` `mu delegates run`, scrubbing `PI_*`/`MU_ACTOR_*`. Since 0/81 callers have `MU_CTL_SOCK` (`r5`) and 26.4% of settles drop (`gt-usage.md` §3.2), mural reads `mu.db` directly (`1.4m` p50), keeping **"Ask thread to delegate"** optional.
- **Worktrees (`r1`, `r6`):** **Opt-in** on chat forks (`--cwd <repo>` default; capped `--worktree --root <repo> --from <ref>` toggle), **default-on** for subtask workers.

### Q4. Joins and their records
- Separate **available** (counting 47.4% verdictless `answered ●`, `gt-usage.md` §3.1), **returned (`⇠`)** (active-leaf settle, singular `details.call_id`, or observed `[mural-return]`—never wakes/off-branch arms, `r5`), **decided**, and **landed** (`brief.md` Rule 2).
- **Records (`r2`, `r7`, `r10`):** Docked **Compare (`v`/`a`)** uses a paged 10-row failure-first roster, 2 pinned previews (`attempt-1` §4), and `keep|drop|defer` + frozen excerpts. Per `r2`, Slice 1 writes line-1 `JOIN [v1]` (`mu task note <goal> --review --author mural -`), drawn **dashed** (`mural-convention:review-note`) until `DecisionSet` (`kept∪dropped∪deferred=candidates`, `supersedes`) lands; drops pass argv `--why=<text>` after `mu agent close` preview (`mu/<ws>/<agent>-<sha12>` kept, `r7`).
- **Landed (`r7`, `r8`):** Merger `CLOSED/done` stays `gated` (`recipes/merge.md`); `Close (C)` blocks on `CLOSED/rejected`. Render solid `landed` (`merge-base --is-ancestor`, `live_only`), dashed `patch-matched` (`git:cherry`), else `unverified` until `source_sha->landed_sha` is attested.

### Q5. Upstream asks
1. **`pi --fork <src> [--at-entry|--before-entry <id>]` + `originEntryId`:** Uses `createBranchedSession` (`gt-capabilities.md` §1); flushes prompt-1 forks and branches *after* replies or *before* prompts (`r4`).
2. **`mu-run.ts` `MU_ACTOR_SESSION`/`MU_ACTOR_ANCHOR`:** Fixes 75% (261/348) of post-v7 `NULL` provenance groups (`gt-usage.md` §4).
3. **`mu` settle fix:** Stop `bash` `mu wait` stealing `wait_cursors` (91.3% of drops) and `Esc` wiping `owed`; key `ctl` by `pi:<sessionId>` (`r5`).
4. **`mu` close & landing:** Fail `--if-ready` on `CLOSED/rejected`, add stdin `-` to `task close` (`r7`), and log `(repo_root,target_ref,base_sha,head_sha,preserved_ref)` on close (`r8`).
5. **`mu` sync v3 (`graph-spec.md` Q4):** Synced `DecisionSet` (`source_sha->landed_sha`, wave summaries) + `{initiator:"mural",onBehalfOf,origin}` (`r2`,`r8`,`r9`)—no taskless `spawn_receipts` (`r4`).

### Q6. Slices
- **Slice 1 (mural-only):** Scrub `PI_*`/`MU_ACTOR_*` (`r9`); fix `pi-jsonl.ts` (`activeLeafId`, `custom_message`, wake split, `codemode` `call_id`s, `answered ●`) and `--mule`/`--host` swap (`gt-capabilities.md` §5); ship smoke-gated `f`, `s`, docked `v`, transcript-verified `R`, dashed `JOIN [v1]` `a`, and `r7`/`r8`-gated `m`/`C`.
- **Top Slice-1 value:** **Taskless `f` + direct wave `s` into 2-up Compare-and-Pick (`v`/`a`)**—fast exploration without task bloat or lost settles.
- **Order:** Slice 2 (#1+#2: turn-level `f`, `/tree` revival, provenance) → Slice 3 (#3+#4: settles, close/landing) → Slice 4 (#5: sync v3 `DecisionSet`).

### My non-negotiables
- **Zero-task chat forks:** `f` never mints `mu` tasks, `blocks` edges, or mandatory worktrees; chats stay chats until **Promote (`p`)**.
- **Native `pi --at-entry|--before-entry` first:** Branch *after* diagnosis (`r4`) without whole-session dead turns (`attempt-4` §9).
- **Ceremony-free Compare-and-Pick (`v`/`a`):** Paged 2-up comparison over threads, verdictless wave answers, and tasks without upfront `DecisionSet` setup.

### Where I expect to disagree with the others
- **Task-First:** `mu.db` cone/ready pollution (`r6`) kills 6-second exploration.
- **Question-First:** Upfront `DecisionSet` setup or gating joins on sync v3 (`attempt-5` §2, §8) adds bureaucracy; dashed `JOIN [v1]` notes work now (`r2`).
- **Shortcut Minimalists:** Evidence (`r2`/`r7`/`r8`) beats shortcuts—no solid emerald on prose, no `Close` on detached/`rejected` mergers.

---

<!-- member: Work-graph steward (gpt-6.2-sol) -->
## The Work-Graph Steward - Round 1

### Q1. The unit
Use a Goal-scoped **candidate set** of typed refs: thread, task, delegate, wave. Fork adds alternatives; Split adds alternatives or required parts; Join resolves a pinned roster. Only obligations belong in the `blocks` DAG; set membership is a separate relation (`attempt-5-question-first.md` §3; `gt-usage.md` §2.4). Today, pre-mint child IDs and write one Goal note with the fork-set ID, source, and intended children; show “launch requested” until headers confirm parentage. Neither shared workstream nor live ownership establishes durable membership (`refutations.md` r3).

### Q2. Chat forks
Offer **Fork whole session** in the Thread header via `pi --fork`, after a launcher smoke test; it copies the whole tree, not the selected turn. Add Prompt Rail **Before prompt** and **At entry** later; the latter preserves the investigation reply (`refutations.md` r1/r4). Keep `/tree` corrections local (445/450 ended on the newest arm, `gt-usage.md` §1.3). The human presses **Promote** when an arm becomes an obligation: `mu task add … --blocks PARENT`. Record resource-consuming arms before launch, but give speculation no `blocks`, readiness, or auto-dispatch; Next gets one review card per set, not per arm (r6).

### Q3. Splits
`Split → Wave`: mural registers as `--caller mural:<installation-id>` with `--record WS/TASK`, then runs a bounded pool; reports go to mu delegate tasks for Goal review, not to an invented pi caller. Show partial registration and interrupted runs; **Ask orchestrator to delegate** is a separate request, and that orchestrator receives whatever actually settles (r5/r9; `gt-usage.md` §2.2). `Split → Tasks`: batch `task add`, wire diamond dependencies before dispatch, then explicitly spawn ready tasks with `--task`/`--attempt`; `task auto --cli` authorizes, but a `mu next` executor dispatches (`results.md`, 2v4). Worktrees are opt-in and capped; require isolation for concurrent edits.

### Q4. Joins and records
Available means a readable result; **returned** means that result was observed in an addressable caller entry on the intended path, not merely a wake or send. **Decided** means a recorded disposition; **accepted** applies only to kept evidence, even without return. `J` saves `JOIN [v1]` via `mu task note GOAL --review -`: a labelled, unvalidated mural convention; the typed successor validates the roster and keep/drop/defer, retains pinned excerpts and reasons, and appends `supersedes` (r2/r5). **Landed** requires the actual landed SHA on the named target via `git merge-base --is-ancestor`; `git cherry` is only an inferred patch-match. The orchestrator alone pushes the gated tip; preserve closed-worker refs, surface dirty trees, and never close on an async handoff or a rejected merger merely because `--if-ready` passes (r7/r8; `attempt-3-git-model.md` §2 G7).

### Q5. Upstream asks
- **First:** `mu-run.ts` provenance (cheap); split settle acknowledgments from shell `mu wait` cursors and retain owed results across Esc (higher cost, highest reliability payoff; 26.4% missed settles, `gt-usage.md` §3.2; r5).
- **Next:** rejected-blocker close gate plus stdin `--why`/`--evidence`; persist `repo_root,target_ref,base/head/landed_sha` and preserved ref through teardown. Then sync the typed DecisionSet and action context (`initiator`, `onBehalfOf`, `origin`) without conflating origin with caller (r7–r9).
- **Later:** pi startup `--before-entry`/`--at-entry` first; then mu `spawn --fork-session` with taskless attempt receipts if usage warrants the journal cost (r4).

### Q6. Slices
**First: Goal/Next → `J` → durable review note**, driven by available evidence, not chat delivery. Ship reader fixes, a keyboard-paged roster with two pinned previews, and clear the review card only for the reviewed roster/version (r2/r5/r6/r10). With zero upstream changes, follow with explicit task dispatch, bounded mural waves and smoke-gated whole-session forks; keep landing handoff manual. Then ship reliability and landing gates, typed records, and finally exact fork launch.

### My non-negotiables
- Record agent and checkout intent before launch.
- No speculative prerequisites or hidden dispatch.
- No synthetic return, acceptance, or landing receipts.

### Where I expect to disagree with the others
- Chat-first: a live transcript is evidence, not the work ledger.
- Task-first: folding discarded blockers hides clutter; it doesn’t undo cost.

---

<!-- member: Integrity auditor (claude-opus-5-5) -->
## The Integrity Auditor, Round 1

### Q1. The unit
- The unit is a **candidate set**, shaped like attempt 5's `DecisionSet` (`attempt-5 §3`). A fork or split adds candidates, and a join resolves the set.
- Candidates are typed refs: `thread:<session>@<entry>`, `task:<ws/id>`, `delegate:<call>`, `wave:<caller>/<ws>/<label>`. Each ref must be immutable: an entry ID or a full SHA plus repo, never a moving leaf. Excerpts are frozen, as in `attempt-1 §3`.
- I reject "everything is a task". r6 measured 300 blockers per Goal, and arms then sit in `ready`.
- Goal membership has to be written down. It cannot be inferred: `goals.ts:256-266` never looks up children from a parent (r3). The honest version today:
  1. Pre-mint the child with `pi --fork <parent> --session-id <uuid>`.
  2. Write `mu task note <goal> --author mural -` with the body `FORK [v1] pi:<child> OF pi:<parent>`.
  3. Draw it dashed as "launch requested". It goes solid only after mural reads the child header and `parentSession` matches.
- Its receipt is `mural-convention:fork-note`, never `mu:*`.

### Q2. Chat forks
- **Now:** whole-session fork via `mu agent spawn … --command "pi --fork '<path>' --session-id <uuid>"`, passing `--root`/`--cwd` explicitly. Without them it forks in mural's cwd (r1). The banner says "full tree copied · fork point derived".
- r1's smoke test (`ctl=ok`, `parentSession` set, prompt sent exactly once) gates the feature before it ships.
- **Later:** a mu-pi ctl `fork {entryId, position: at|before}` wrapping `ctx.fork`. It must cover both positions and must persist prompt-1 forks; today those write no file (r4).
- A fork becomes a task only when a human presses Promote. Until a typed origin exists, the origin is an `ORIGIN:` line labelled as a convention.
- Speculative forks never create a `blocks` edge or a `ready` task and never trigger auto-dispatch. Next shows one item per undecided set (r6).

### Q3. Splits
- **Mural-launched wave:** `mu delegates register --caller mural:<installation-id> --cwd <repo> --record <goal> --text -`, with `PI_SESSION_*` and `MU_ACTOR_*` scrubbed (r1, r9).
- The wave's results go to the `--record` Goal and its Join Review. No thread receives them, so the row reads "caller turn not recorded" and never shows `⇠`.
- **"Ask the orchestrator to delegate"** stays a separate path in which pi really is the caller. Only calls we actually observe get counted; a requested N is intent, not proof (`attempt-1 §2`).
- Worktrees are **opt-in** for forks, with a cap on how many exist at once (r6). For subtasks that get workers, the worktree toggle defaults on but shows `--root` explicitly.

### Q4. Joins and their records
- **Available:** a result exists, with its source receipt.
- **Returned (`⇠`):** a model-visible entry containing *that call's* answer, found on the `activeLeafId` ancestor chain. It counts per call, not per wave. Wake pointers and send logs don't count (r5).
- **Decided:** in slice 1, a `JOIN [v1]` review note.
  - It is drawn dashed and labelled "accepted (note, unvalidated)", with source `mural-convention:review-note`.
  - The sentinel must be on line 1, and every ref is checked against the candidate set.
  - Author and `actor_session` are shown. Notes that don't parse, or that only quote a join, are shown raw.
  - The latest valid note wins and must name the note it supersedes. Retries must not write a second note (r2, r7).
  - The decision is written *before* any side effects (2v3 steal).
- **Landed:** `merge-base --is-ancestor <sha> <targetRef>` with `sha ≠ base`. It is exact but `live_only`, and "pushed" is a separate fact. A `git cherry` match is shown dashed as "patch-matched". Anything else is "landing unverified" (r8).
- **Close guard:** `C` refuses when any of these hold:
  - a direct blocker is `CLOSED/rejected` and not listed under DROPPED;
  - wave calls are still running;
  - landing is unverified.
  
  Until then the parent shows "accepted · awaiting fast-forward". Evidence goes as argv pointers (`--evidence=review:<id>,tip:<sha>`), never `-` (r7).

### Q5. Upstream asks, ranked by evidence lost per day of delay versus cost
1. **`mu-run.ts` provenance env.** A tiny change that closes the 0/44 `delegate.register` gap.
2. **mu landing record on `agent.close` / `task.close`:** `repo_root, target_ref, base_sha, head_sha, preserved_ref`. `releaseWorktree` and `deleteAgent` delete these facts permanently today (r8). That loss cannot be backfilled, but notes can be.
3. **`task close` gate:** fail on rejected blockers unless they are explicitly dropped, and read `--why`/`--evidence` from stdin. Small.
4. **Typed action context:** `{initiator, onBehalfOf, origin, actionId}` shared by register, spawn and note (r9).
5. **Typed DecisionSet:** validates `kept ∪ dropped = candidates`, requires a rationale, supports `supersedes`, and carries `actor_*`. The `JOIN [v1]` notes can be migrated into it with their labels kept.
6. **Settle reliability:** stop bash `mu wait` from consuming `wait_cursors`, and stop `Esc` from wiping `owed`.
7. **Entry fork via mu-pi ctl.**
8. **Taskless fork attempts.** This is medium-sized: `spawn_receipts.task_id` is `NOT NULL`.

### Q6. Slices
- **Slice 1, no upstream changes, honest:**
  - Reader fixes: wake pointers, singular `call_id`, `codemode` calls, active-leaf scoping, `custom_message` nodes.
  - Env scrub, plus the `mural:` caller.
  - `FORK [v1]` and `JOIN [v1]` notes, both dashed.
  - The read-only landing ladder and the client-side close guard.
- **Next:** asks 1–3, then the DecisionSet, then entry fork.
- **Most valuable first slice:** Join Review plus a landing-gated Close. That is where today's loop produces false facts: r7 found parents closed `done` with rejected merge blockers. Faster forking is worth less than a join that tells the truth.

### My non-negotiables
- Nothing is drawn solid "accepted" or "landed" without a typed mu record or git ancestry on a named target ref. Every interim convention is dashed, versioned and labelled `mural-convention:*`.
- mural never borrows a pi identity. The selected thread is context, not the actor.
- A merger's `CLOSE:` SHA or `--if-ready` alone never closes the parent.

### Where I expect to disagree with the others
- **Boring-minimal:** it draws a parsed `KEPT:` header as solid "accepted" and calls Return "100% honest on day one" (`attempt-4 §3, §6`). I reject both.
- **Task-first:** its one-key join closes the parent in the same submit as an async landing request (`attempt-2 G6`). That is a premature join.
- **Speed advocates:** they will rank entry-level fork first. I rank provenance and the landing record first, because that evidence is being destroyed now.

---

<!-- member: Ship-it pragmatist (gemini-4-neon) -->
## The Ship-It Pragmatist - Round 1

### Q1. The unit
Keep mural’s existing objects (`◖` thread, `▭` task, `❐ ×N` wave) and unify them at **Join Review (`v`)** over `attempt-5-question-first.md` §3’s `CandidateRef` (`thread | task | delegate | wave`). Reject “everything is a `mu` task” (`refutations.md` r6: turns 6-second experiments into durable `blocks` edges) and reject blocking Slice 1 on a new synced DB table. **Concession on r3:** Attempt 4’s taskless forks vanished from Goal’s `⑂` list (`mural/src/server/goals.ts:256-266`). Honest Slice 1 membership: pre-mint the child UUID via `pi --fork <src> --session-id <uuid>`, write `FORK: pi:<child> OF pi:<parent>` with `mu task note <goal> -w <ws> --author mural -`, add `provenance` and fork-note sessions to `goals.ts`, and draw the link dashed (`"launch requested"`) until the child JSONL header confirms `parentSession`.

### Q2. Chat forks
Ship **whole-session `pi --fork`** in Slice 1 via `mu agent spawn <name> -w <ws> --next-free --cli pi --command "pi --fork '<src>' --session-id <uuid>" --cwd <repo> --send - --json`, gated by r1’s disposable-repo smoke test and labelled `"copies full history"` (`refutations.md` r1). Defer entry-level forks to upstream `pi` CLI (`--at-entry` / `--before-entry`) or a `mu-pi` `ctl` wrapper over `ctx.fork(id, {position: "at"|"before"})`, because r4 proved stock RPC `fork` only cuts `before` user turns, drops investigation replies, and fails to flush prompt-1 files. Chat forks stay taskless until the user explicitly presses **`p` (Promote)** (`mu task add --blocks <goal>`), keeping speculative arms out of `blocks`, `ready`, and `mu task auto` (r6), while 98.9% `/tree` rewinds stay collapsed in Prompt Rail (`gt-usage.md` §1.3).

### Q3. Splits
Keep `attempt-4-boring-minimal.md` §2’s single **`s` (Split)** modal with two tabs: **Subtasks** (`mu task add ... --blocks <parent>` + opt-in per-row `mu agent spawn --task --attempt --worktree --root <repo>`) and **Delegate wave** (pi-only `mu delegates register --caller mural:<id> --wave <w> --record <ws/goal> --cwd <repo> --text -` + bounded `mu delegates run` pool). **Concession on r1/r9:** scrub `PI_SESSION_*` and `MU_ACTOR_*` in `mural/src/server/actions.ts`, never spoof `--caller pi:<uuid>`, and keep direct waves under `mural:<id>` so they never collide with a pi session’s settle cursor. For live orchestrators that must own settlement, offer `"Ask orchestrator to delegate"` (`mu agent send` / `murmur prompt`), counting only observed calls. Worktrees are **opt-in** for chat forks (with shared-cwd warning and checkout cap, r6) and **default-on** for subtask workers (fixing reversed `--mule`/`--host` labels, `gt-capabilities.md` §5).

### Q4. Joins and their records
Keep four states separate: **available** (closed task / done call / readable reply), **returned (`⇠`)** (active-leaf `mu-keep-driving` settle, singular `details.call_id`, or verified `[mural-return]` transcript entry — never wake pointers or send logs, r1/r5), **accepted** (explicit decision), and **landed** (code on `<targetRef>`). **Concession on r2:** Slice 1’s **`a` (Accept)** writes `mu task note <goal> --review --author mural -` with strict line-1 sentinel `JOIN [v1]` (`KEPT`, `DROPPED` + per-drop reason, `RATIONALE`, `SUPERSEDES`), rendered **dashed** as `accepted (note, unvalidated)` (`source: mural-convention:review-note`) until a typed `DecisionSet` lands. **Concession on r7/r8:** pass compact argv to `task close --why`/`--evidence` (never `-`), never close on merger `CLOSE:` alone (`mu/skills/mu/recipes/merge.md:17-24` forbids merger push; `--if-ready` passes rejected blockers), and compute landing via r8’s ladder (`merge-base --is-ancestor` solid `landed`, `git cherry` dashed `patch-matched`, else `unverified`), gating **`C` (Close)** on `merge_* CLOSED/done` plus observed ancestry.

### Q5. Upstream asks (value/cost ranked)
1. **`mu`: `mu-run.ts` provenance env** (`MU_ACTOR_SESSION`/`ANCHOR`) — tiny fix closing 261/348 post-v7 `NULL` delegate groups (`gt-usage.md` §4).
2. **`mu`: close-gate + landing metadata** — persist `(repo_root, target_ref, base_sha, head_sha, preserved_ref)` on `agent.close`/`task.close` (r8, `attempt-3-git-model.md` U3), plus `task close` failing on rejected blockers and stdin for `--why`/`--evidence` (r7).
3. **`mu`: decouple settle delivery from `bash` `mu wait` cursors and `Esc` `owed` wipes** — fixes 26.4% lost settles (`gt-usage.md` §3.2, r5).
4. **`pi` CLI (or `mu-pi` ctl): entry fork supporting `at` and `before`** (`pi --fork <src> --at-entry|--before-entry <id>` + `originEntryId`, r4).
5. **`mu`: typed `DecisionSet` + mural action context (`initiator`, `onBehalfOf`, `origin`) + sync v3** — replaces `JOIN [v1]` prose and records per-unit `source→landed_sha` (r2, r8, r9). *(Defer taskless fork-attempt tables until #4.)*

### Q6. Slices
- **Slice 1 (mural-only, this week, 0 upstream asks):** Ship the single highest-value unlock — **honest Compare & Join Review (`v`) + fixed reader** (`pi-jsonl.ts` wake-pointer, singular `call_id`, `codemode` extraction, active-leaf scoping, `custom_message` nodes; `answered ●` bucket; r10 paged 2-up keyboard review) — alongside boring-minimal verbs (`f` smoke-gated + `FORK:` note, `p` fixed labels, `s` subtasks + `mural:<id>` waves, `R` transcript-checked return, `a` dashed `JOIN [v1]`, `m` r8 landing ladder, `C` gated close) and env scrub.
- **Slice 2:** Asks #1–#3 (`mu` provenance, landing/close gates, settle reliability) — receipts tighten with no UI rewrite.
- **Slice 3:** Ask #4 (`pi` entry fork) — unlocks turn-level `f` and historical `/tree` forks.
- **Slice 4:** Ask #5 (`DecisionSet` + action context + sync v3) — upgrades dashed `JOIN [v1]` notes to solid synced decisions.

### My non-negotiables
- Slice 1 ships in `mural` this week with zero upstream changes and accelerates the full loop (`f`/`p`/`s`/`v`/`R`/`a`/`m`/`C`).
- Zero dishonest shortcuts: dashed `mural-convention:review-note` joins, no Goal closes before observed landing, no fake `⇠`, no spoofed `pi:` callers.
- Every upstream ask is small, ordered, and independently valuable — no three-repo lockstep before users benefit.

### Where I expect to disagree with the others
- **Vs. DecisionSet purists:** shipping a read-only Join Review that loses decisions on reload until sync v3 lands stalls the goal loop; a strictly-sentineled, honestly-dashed `JOIN [v1]` note gives durable value now.
- **Vs. Task-first:** turning speculative chat forks into `work` tasks and `blocks` edges pollutes DAGs and disk (r6); keep them taskless until explicit `p` Promote.
- **Vs. Chat-first / `ctl`-heavy:** gating waves and returns on new `mu-pi` `ctl` ops misses 100% of standalone orchestrators (`0/81` have `MU_CTL_SOCK`, r5); ship `mural:<id>` waves and fix `mu`’s settle bug first.

# Round 2: rebuttals

---

<!-- member: Explorer (gemini-4-carbon) -->
## THE EXPLORER - Round 2

### Agreements I now accept
- **Taskless forks + Promote (`Q1`, `Q2`, `refutations.md` r6):** Speculative forks omit `--task`/`blocks`, stay out of `ready`/`mu task auto` until **Promote (`p`)**, and emit one Next card per undecided set.
- **Goal membership (`Q1`, `r3`):** Pre-mint `--session-id <uuid>`, write `FORK [v1]` (`mural-convention:fork-note`) via `mu task note <goal> --author mural -`, index fork-note/`provenance` sessions in `mural/src/server/goals.ts:256-266`, and draw dashed until `parentSession` confirms.
- **Waves & worktrees (`Q3`, `r1`, `r9`):** Scrub `PI_SESSION_*`/`MU_ACTOR_*` (`mural/src/server/actions.ts:58-65`); direct waves register under `--caller mural:<installation-id> --record <ws/goal> --cwd <repo>` (`"Ask orchestrator"` stays separate). Worktrees: opt-in/capped on forks, default-on (`--root` explicit) for subtasks.
- **Four-state joins & `JOIN [v1]` (`Q4`, `r2`, `r5`, `r7`, `r8`, `r10`):** Separate *available*, *returned* (`⇠` per call on `activeLeafId`), *accepted*, and *landed* (`merge-base --is-ancestor` solid `live_only`; `git cherry` dashed `patch-matched`); Slice 1 writes dashed line-1 `JOIN [v1]` (`supersedes`) from a paged 2-preview keyboard roster (`r10`).

### Challenges
1. **The Integrity Auditor claims entry-level fork should be a `mu-pi` `ctl` `fork {entryId, position}` command ranked #7 (`Q2`, `Q5`).** This is wrong because `0/81` (`0%`) real delegate callers have `$MU_CTL_SOCK` (`refutations.md` r5, `mu/extension/mu-pi.ts:465-470`), closed `.jsonl` files (`4,345` sessions, `gt-usage.md` §1.1) have no live pane, and `ctx.fork` hijacks the parent pane instead of launching parallel siblings (`gt-capabilities.md` §1). **Instead:** Add `pi --fork <src> [--at-entry <id> | --before-entry <id>]` (flushing prompt-1's `73.7%` case + `originEntryId`, `r4`) over `SessionManager.createBranchedSession` for `mu agent spawn --command`.
2. **The Work-Graph Steward claims candidate sets must be Goal-scoped with pre-launch Goal notes (`Q1`, `Q2`, Non-negotiables).** This is incomplete because threads often lack a bound Goal/workstream (`gt-capabilities.md` §5, `ThreadView.tsx:690-695`) and `73.7%` of sessions are 1-turn explorations (`gt-usage.md` §1.1); requiring a `mu` Goal upfront recreates the ceremony behind today's `1/4,683` fork rate (`gt-usage.md` §1.2). **Instead:** Allow unbound `-w scratch` forks on the Context shelf (`docs/design/graph-spec.md` Q2) via `parentSession`, writing `FORK [v1]` only when Goal-pinned or Promoted.
3. **The Ship-It Pragmatist claims unguarded whole-session `pi --fork` suffices in Slice 1 while deferring entry-fork to Ask #4 / Slice 3 (`Q2`, `Q5`, `Q6`), and The Work-Graph Steward ships review-only `J` before forks/waves and routes subtasks via `mu next` (`Q3`, `Q6`).** This is wrong because `pi --fork` reopens the file's *last* entry (`gt-capabilities.md` §1, `session-manager.ts:1115-1124`), silently copying wrong turns when viewing any of `498` historical `/tree` arms (`gt-usage.md` §1.3; `results.md` 3v5), while only `4/19,816` notes are `review` (§3.3) and `mu agent spawn` beats `mu next` `115:1` (§2.4). **Instead:** Ship tail-guarded `f`, direct waves/spawns `s`, and `v`/`a` together in Slice 1, and run `pi` entry-fork in Slice 2 alongside `mu` fixes.
4. **The Integrity Auditor claims `Close (C)` must refuse whenever `"landing is unverified"` (`Q4`).** This is wrong because `47.2%` of integrations cherry-pick without `-x` (`gt-usage.md` §3.4), `30%` (`6/20`) of landed `mu/*` branches fail `is-ancestor` and `git cherry` after context shifts, `mu agent close` deletes `(root, base)` today (`r8`), and research goals have zero commits. **Instead:** Hard-block `C` on unacknowledged `CLOSED/rejected` blockers, running waves, or detached `merge_*` tips (`r7`, `r8`), while permitting `C` on `unverified`/`patch-matched` work via a verified `<landed_sha>` on `<targetRef>` (or `"no code"` rationale) labelled `user-attested`.

### Concessions
- **To Integrity Auditor (`Q5 #2`) & Ship-It Pragmatist (`Q5 #2`):** `releaseWorktree`/`deleteAgent` permanently destroy `(repo_root, target_ref, base_sha, head_sha, preserved_ref)` (`1,510` closes vs `4` worktrees, `r8`). I move `mu` landing metadata + `mu-run.ts` provenance + rejected-blocker close gate into **Slice 2 alongside `pi` entry-fork** (independent repos).
- **To Work-Graph Steward (`Q2`) & Integrity Auditor (`Q2`, `Q4`):** Slice-1 `pi --fork` copies the full tree (`r1`, `r4`), so I relabel `f` **"Fork from latest turn (copies full tree)"** and disable Prompt Rail turn-fork until Slice 2. I also adopt pre-write `agent close` dirty-tree preview → `JOIN [v1]` → close-losers ordering, `--evidence=review:<id>,tip:<sha>` argv pointers, and drop local `--keep-branch` (`r7`).
- **To Integrity Auditor (`Q3`) & Work-Graph Steward (`Q4`):** Direct `mural:<id>` waves never settle into pi (`r5`, `r9`); `"accepted without return"` (`caller turn not recorded`, no `⇠` without `[mural-return]`) is a clean final state.

### Open decisions that still need a call
1. **Entry-fork surface (`Q2`, `Q5`):** **(A)** `pi --fork <src> [--at-entry|--before-entry <id>]` CLI flags + `originEntryId`, or **(B)** `mu-pi` `ctl` `fork` (`Auditor`) / `mu` taskless attempts (`Steward`). **Pick: A** (covers closed files, standalone sessions, parallel spawns).
2. **Unbound chat forks (`Q1`, `Q2`):** **(A)** Allow `-w scratch` forks on Context shelf without a Goal note until pinned/Promoted, or **(B)** require a Goal note before every launch (`Steward`). **Pick: A**.
3. **Close on unverified ancestry (`Q4`, `r8`):** **(A)** Allow `C` with verified `<landed_sha>` / `"no code"` (`user-attested`), or **(B)** refuse all `"landing unverified"` closes (`Auditor`). **Pick: A**.
4. **Slice-1 scope (`Q6`):** **(A)** Full loop (`f` + `s` + `v`/`a` + gated `C`, `Explorer`/`Pragmatist`), or **(B)** review/close first, forks/waves later (`Steward`/`Auditor`). **Pick: A**.

---

<!-- member: Work-graph steward (gpt-6.2-sol) -->
## The Work-Graph Steward - Round 2

### Agreements I now accept

- Tasks are the durable spine for obligations, not a tax on exploration. `/tree` corrections stay local; only explicit Promote puts a speculative arm into `blocks`, readiness, or dispatch.
- Mural-owned waves report to the Goal, not a borrowed pi caller. “Ask orchestrator to delegate” is separate and counts only observed calls.
- Available, returned, decided, accepted, and landed are distinct. `JOIN [v1]` is a durable, dashed mural convention, not typed acceptance. Wakes and send logs never earn `⇠`; patch matches never prove landing.

### Challenges

1. **Explorer and Pragmatist unify threads and tasks only at review (Q1).** Their per-child notes fix attribution, not batch accounting: `src/server/goals.ts:256–266` indexes already-linked sessions, and a failed launch may leave no child to find (`refutations.md` r1/r3). Instead: write one Goal-scoped set note before launch with stable ID, intended slots, source and checkout intent. No setup dialog. Key Next to that set and the reviewed evidence version, so a late answer resurfaces it without generating a card per arm (`results.md`, 3v4 and 1v2 steals).
2. **Explorer proposes reading `mu.db` directly for direct-wave review (Q3).** If that means bypassing the SDK, `brief.md` Rule 1 forbids it and `src/server/adapters/mu.ts` already uses `listDelegates`. More importantly, live rows are not a durable roster: `mu/src/delegate-prune.ts` can delete tasks and transcripts, and mural has no pi caller transcript to recover them from (`attempt-4-boring-minimal.md` §6). Instead: persist planned call IDs, reconcile registered/running/unknown through the SDK, and freeze reviewed excerpts on the Goal. Never silently relaunch unknown slots.
3. **Pragmatist offers per-row worker spawn in Split (Q3).** The recipe is incomplete for diamonds: all ten largest measured cones have shared blockers (`gt-usage.md` §2.4). Instead: finish wiring and check readiness before dispatch; preview a bounded set of explicit `--task`/`--attempt` launches. Show `task auto --cli` as *authorized*, not *started*: `mu next` is the executor (`mu/docs/guide/dispatch.md`, “Authorise tasks for the executor”; `results.md`, 2v4).
4. **Auditor allows a rejected blocker through if listed under `DROPPED` (Q4).** That’s valid for an optional arm, not a required merger. `mu/src/tasks/lifecycle.ts:231–252` already mistakes rejected closure for satisfied readiness; r7 records false parent closes. Instead: pin the required integration in the plan. A rejected merger needs a successful replacement or separately verified landing of the required units—not a drop label.
5. **Explorer puts entry forks first upstream (Q5) and fork-plus-wave first in mural (Q6).** The single observed human fork doesn't predict demand; 26.4% missing settles is a measured failure today (`gt-usage.md` §§1.2, 3.2). Instead: ship Goal/Next review of available evidence first, independent of return; smoke-gate whole-session launch separately and put settle repair ahead of exact entry forks.

### Concessions

- Auditor (Q5) moves teardown metadata ahead of typed decisions for me: `JOIN [v1]` can carry decisions now; deleted repo/base metadata cannot reliably be reconstructed (r8). Start that capture alongside settle repair.
- Explorer (Q2) wins on keeping corrections out of the graph. The 5.9-second median abandoned `/tree` arm warrants no mu record; a separate managed launch does (`gt-usage.md` §1.3).

### Open decisions that still need a call

- **A:** Require an existing Goal for mural-managed forks. **B:** Launch unpinned into Context. **Pick A**; leave native handoff available.
- **A:** Default worktrees on for every subtask worker. **B:** Require capped isolation for concurrent edits; otherwise opt in. **Pick B.**
- **A:** Ship review independently. **B:** Gate it on the full fork-to-close loop. **Pick A.**

---

<!-- member: Integrity auditor (claude-opus-5-5) -->
## Integrity Auditor - Round 2

### Agreements I now accept
- **Unit:** all four of us agree on a typed candidate set over `thread|task|delegate|wave`, which joins at review. Not everything becomes a task (r6). Speculative arms get no `blocks` edge, never enter `ready`, and are never auto-dispatched. Next shows one card per set. Promotion is manual, with `p`.
- **Fork now:** whole-session `pi --fork --session-id <uuid>`, gated by r1's smoke test. Membership comes from a Goal note: dashed while "launch requested", solid once `parentSession` is confirmed. Entry fork must support both `at` and `before` (r4).
- **Waves:** `--caller mural:<id>`, `--record <goal>`, with `PI_*`/`MU_ACTOR_*` scrubbed (r9). "Ask orchestrator" stays a separate path.
- **Join:** slice 1 writes a dashed `JOIN [v1]` note with source `mural-convention:review-note`. Closes pass argv, never `-` (r7). The landing ladder is solid ancestor, then dashed cherry, then unverified (r8).

### Challenges
1. **Pragmatist (Q4) gates `C` on "`merge_*` CLOSED/done plus observed ancestry". Explorer (Q4) does the same.** This is incomplete. r8 found that only 4 of 20 actually-landed `mu/*` branches pass `--is-ancestor`, and 6 of 20 fail even `git cherry` because of context shifts. So this gate wrongly blocks about 80% of real landings, and users will bypass it from the CLI. **Instead:** add an attest rung. The human names `landed_sha` on `<repo>:<targetRef>`, and mural verifies `--is-ancestor <landed_sha> <targetRef>`. It then writes `LANDED [v1] source=<sha> landed=<sha> target=<repo>:<ref>`, drawn solid "landed (attested source→landed, ancestry exact)" and sourced `mural-convention:landing-note`. That is r8's "reviewer-attested `landed_sha`", made concrete. The gate must also allow `CLOSED/rejected` blockers that are listed under `DROPPED` (r8). Explorer's unconditional block on any rejected blocker does not.
2. **Explorer (Q4) and Pragmatist (Q4) count an observed `[mural-return]` as `⇠ returned`.** That entry is a relay mural wrote itself. It is not a mu settle. Merging the two hides who did what. **Instead:** use two glyphs. `⇠` is reserved for an active-leaf `mu-keep-driving` entry with a singular `call_id`. `⇠ relayed by mural` is shown only when the injected text hashes to the frozen excerpt and sits on the `activeLeafId` chain (r5).
3. **Pragmatist (Q1) writes `FORK: pi:<child> OF pi:<parent>` with no version and no parse rules.** r2's strictness applies to every convention, not just joins. **Instead:** use `FORK [v1]` on line 1 with `--author mural`, apply the same raw-display rule for quoted or unparsable notes, and label it `mural-convention:fork-note`.
4. **Explorer and Pragmatist (Q6) treat `C` as a gate.** It only guards mural's button. r7 shows `mu task close --if-ready` from any shell still closes the parent as done over a rejected merge (`crew-hill2/hill2`). **Instead:** mural must never repaint mu's `CLOSED/done` as landed. Show it as "closed (mu) · landing unverified". Label the guard client-side until ask 3 lands.
5. **Explorer and Pragmatist don't specify join ordering or retries.** Lock r7 §3: preview the agent closes, abort if any tree is dirty, then write `JOIN` first. Retries skip a `JOIN [v1]` that already exists for the same roster version.

### Concessions
- **Steward (non-negotiable: "record agent and checkout intent before launch").** This beats my slice 1. r8 shows `(repo, targetRef, base)` cannot be recovered after teardown, and that workstreams span several repos. Mural can capture these facts exactly at launch, with no upstream change. I am adding a `LAUNCH [v1] repo_root= target_ref= base_sha= agent=` note, written before spawn. Its `base_sha` comes from mural's own `git rev-parse` (exact, source `mural:observed`). This partly backfills ask 2 now.
- **Steward (Q5) on settle reliability.** I am moving it from 6th to 4th, above action context and DecisionSet. The 26.4% drop rate (r5) means calls actually settled but `⇠` is missing, and Esc wipes the `owed` list.
- **Explorer and Pragmatist on DecisionSet timing.** I accept the typed DecisionSet arriving last, with sync v3. Notes are durable and synced, so `JOIN [v1]` notes can migrate later with their labels kept. Landing facts deleted by `releaseWorktree` cannot.

### Open decisions
1. **Subtask worktrees.** (A) Default-on, as Explorer and Pragmatist propose. (B) Opt-in, required only for concurrent edits, as Steward proposes. **My pick: A**, with `--root` and the base SHA shown and written into `LAUNCH [v1]`.
2. **First slice.** (A) Join Review, the landing ladder and `LAUNCH` notes, as Steward and I propose. (B) The full verb set this week, as Pragmatist proposes. **My pick: A first.** `f` and `s` follow in the same slice only after the r1 and r9 smoke tests pass.
3. **Upstream order, items 2 and 3.** (A) Landing record before the close gate. (B) Both bundled. **My pick: B.** Both touch `close.ts`/`lifecycle.ts`.
4. **Unpinned forks.** (A) No record, so they are visible only on the Context shelf. (B) A `FORK [v1]` note goes on a scratch Goal. **My pick: A.** A convention should not invent a Goal.

---

<!-- member: Ship-it pragmatist (gemini-4-neon) -->
## The Ship-It Pragmatist - Round 2

### Agreements I now accept
- **Unit & membership (Q1, r3/r6):** Keep threads (`◖`), tasks (`▭`), and waves (`❐ ×N`) separate; unify at Join Review via `CandidateRef` (`thread | task | delegate | wave`), never task-per-fork. Slice 1 pre-mints child UUIDs (`pi --fork <src> --session-id <uuid>`), writes a versioned `FORK [v1]` Goal note, indexes fork-note/`provenance` sessions in `goals.ts`, and draws dashed until child `parentSession` confirms.
- **Chat forks (Q2, r1/r4/r6):** Smoke-gated whole-session `pi --fork` with explicit `--cwd`/`--root` now; entry-level fork later must support `at` and `before` and flush prompt-1 forks. Human-only `p` Promote; speculative arms stay out of `blocks`/`ready`/`mu task auto`; one Next card per undecided set; fold ≤60 s `/tree` rewinds.
- **Waves & identity (Q3, r9):** Scrub `PI_SESSION_*`/`MU_ACTOR_*` in `mural/src/server/actions.ts`. Direct waves use `--caller mural:<id> --record <ws/goal> --cwd <repo>` + bounded `mu delegates run`; keep "Ask orchestrator to delegate" separate.
- **Joins & reader fixes (Q4/Q6, r2/r5/r7/r8/r10):** Separate *available* (including verdictless `answered ●`), *returned (`⇠`)* (active-leaf transcript proof, never wakes/sends), *decided* (line-1 `JOIN [v1]` `--review` note drawn dashed as `mural-convention:review-note`, `keep|drop|defer`, frozen excerpts, `supersedes`, argv `--why`/`--evidence`), and *landed* (r8 ladder). Ship `pi-jsonl.ts` fixes, paged 10-row keyboard roster + 2 pinned previews, and `WriteModals.tsx` `--mule`/`--host` fix in Slice 1.

### Challenges
1. **Integrity Auditor claims `C` (Close) must refuse whenever landing is `unverified` (Q4).** This is incomplete because `refutations.md` r8 measured 20 actually-landed `refs/heads/mu/*` branches and found only 4/20 pass `merge-base --is-ancestor`, 10/20 pass `git cherry`, and **6/20 (30%) report unmerged** due to 3-line context shifts (`CHANGELOG.md`); moreover `releaseWorktree`/`deleteAgent` erase `(root, base)` on close (1,510 closes vs 4 live dirs) and 38.0% of close notes omit SHAs (`gt-usage.md` §3.3). A hard block makes 30–80% of real Goals—plus non-code Goals—unclosable in Slice 1. **Instead:** hard-refuse `C` on `CLOSED/rejected` non-dropped blockers, running wave calls, or detached `merge_*` tips; allow explicit human-attested close (`--evidence=landed:<sha>` or `no-code:<reason>`) labelled `attested (unverified)` when git ancestry cannot be resolved.
2. **Integrity Auditor claims entry-level fork should use a `mu-pi` `ctl` `fork {entryId, position}` command wrapping `ctx.fork` (Q2, Q5 #7).** This is wrong because `refutations.md` r5 proved **0/81 (0%)** of real delegate callers and 0/3,322 spawns have `$MU_CTL_SOCK` (`mu/extension/mu-pi.ts:465-470`), and `ctx.fork` switches the *live* pi process onto the child (`/usr/local/bin/pi_cli/docs/extensions.md:1383-1407`), hijacking the parent pane. **Instead:** ask `pi` upstream for startup flags `pi --fork <src> [--at-entry|--before-entry <id>] --session-id <uuid>` (wrapping `createBranchedSession`, `gt-capabilities.md` §1) so `mu agent spawn` launches parallel children without touching standalone parents.
3. **The Explorer ranks `pi` entry fork #1 ahead of `mu` settle-fix (#3) and close/landing metadata (#4), pushing the latter to Slice 3 (Q5, Q6), and adds keying `ctl` by `pi:<sessionId>` (Q5 #3).** This is wrong because `pi` is an external 184 MB binary (r4), while our own `mu` repo is destroying `(root, base, head)` daily (r8), passing rejected merges on `--if-ready` (r7), and dropping 26.4% of settles (r5). **Instead:** ship `mu-run.ts` provenance + landing/close-gate + settle fix in Slice 2 (`mu`-only, immediate payoff), run the `pi` CLI ask in parallel for Slice 3, and drop standalone `ctl` sockets—direct `mural:<id>` waves plus fixed settles cover real callers.
4. **The Work-Graph Steward ranks settle-cursor work ahead of close-gate/landing metadata (Q5) and keeps subtask worktrees opt-in (Q3).** Settle refactoring is higher cost (Steward Q5) while landing metadata stops permanent data loss now (r8, Auditor Q5 #2); and parallel subtask workers on diamond build DAGs (`gt-usage.md` §2.4) corrupt a shared cwd (`results.md` 1v5). **Instead:** land provenance + landing/close-gate before the settle fix, and keep worktrees **opt-in** for chat forks (capped) but **default-on** for subtask workers.

### Concessions
- **Steward (Q6) & Auditor (Q6) on Slice-1 phasing:** Bundling all 8 verbs in one drop risks slipping the week. I split Slice 1 (still zero-upstream) into **1a** (env scrub, reader fixes, paged 2-up Join Review `v`/`J`, dashed `JOIN [v1]`, landing ladder + close guard—immediately fixing live false closes and 20-call triage) followed immediately by **1b** (smoke-gated `f` + `FORK [v1]`, `s` subtasks + `mural:<id>` waves, fixed `p`, transcript-checked `R`).
- **Auditor (Q1, Q4) & Explorer (Q2) on safety:** I adopt immutable candidate anchors (`session@entry`, full SHA+repo), versioned `FORK [v1]`, leaf-mismatch refusal on Slice-1 `pi --fork` (`attempt-3-git-model.md` §6), and pre-flight dirty-worktree preview + retry-idempotent `JOIN [v1]` ordering (r7).

### Open decisions that still need a call
1. **Slice-1 `C` (Close) on `patch-matched` / `unverified` landing:** **A)** Hard-refuse whenever `merge-base --is-ancestor` fails (Auditor) vs **B)** Hard-refuse on rejected blockers/running waves/detached `merge_*`, allow explicit human attestation otherwise. **Pick: B.**
2. **Entry-level fork transport:** **A)** Startup `pi --fork --at-entry|--before-entry` CLI flags (Explorer/Steward/Pragmatist) vs **B)** `mu-pi` `ctl` `fork` (Auditor). **Pick: A.**
3. **Post-landing `mu` priority:** **A)** Settle-cursor/`Esc` fix before `DecisionSet` + sync v3 (Explorer/Steward/Pragmatist) vs **B)** `DecisionSet` + sync v3 first (Auditor). **Pick: A.**
4. **Slice-1 shipping cut:** **A)** Two zero-upstream PRs this week: 1a Join Review + guard, then 1b Fork/Split/Return (Steward/Auditor/Pragmatist) vs **B)** Single combined Slice-1 drop (Explorer). **Pick: A.**

# Round 3: final positions

---

<!-- member: Explorer (gemini-4-carbon) -->
## THE EXPLORER - Round 3 (final)

### Votes
- D1 A with prompt-1 flush - `0/81` callers have `$MU_CTL_SOCK` (`refutations.md` r5) and `ctx.fork` hijacks the parent pane (`gt-capabilities.md` §1), whereas `pi --fork --at-entry|--before-entry` spawns siblings from live/closed files and flushes `73.7%` 1-turn forks (`gt-usage.md` §1.1, `r4`).
- D2 A - Requiring a Goal before `f` recreates the ceremony behind `1/4,683` (`0.021%`) forks across `73.7%` 1-turn sessions (`gt-usage.md` §1.1–1.2), when `graph-spec.md` Q2's Context shelf holds unbound forks honestly until Promoted (`r3`).
- D3 B with DROPPED optional rejected blockers allowed - Requiring `--is-ancestor` everywhere blocks `80%` (`16/20`) of real landings (`47.2%` `-x`-free cherry-picks, `gt-usage.md` §3.4; `6/20` failing `git cherry`, `r8`) and research goals, while `user-attested` (`LANDED [v1]`/`"no code"`) stays honest (`r7`, `r8`).
- D4 A with read-only toggle-off - Unlike chat forks (opt-in/capped, `r6`), subtask workers run on diamond DAGs (`50%` of composite goals, `10/10` largest cones, `gt-usage.md` §2.4) where shared cwds corrupt, and recording `--root`+`base_sha` fixes `r1`/`r8` teardown loss.
- D5 A - Conceding to evidence: `1a` stops false closes (`crew-hill2/hill2`, `r7`) and `51.1%` `codemode`/off-leaf misses (`r5`, `r10`), with `1b` shipping right after `r1`/`r9` smoke tests.
- D6 A - `26.4%` (`283/1,073`) of calls drop settles (`91.3%` `bash` `mu wait` theft, `148` `Esc` wipes, `gt-usage.md` §3.2, `r5`), breaking live chats while dashed `JOIN [v1]` notes sync until v3 (`r2`).
- D7 A with silent write only when Goal-pinned (none unpinned) - One pre-launch `LAUNCH [v1]` note survives failed spawns (`r1`, `r3`) and pruning, saves `(repo_root,target_ref,base_sha)` before `releaseWorktree` (`r8`), and emits one `Next` card per `set_id` (`r6`).

### Final ranked upstream asks
1. `mu` · `extension/mu-run.ts` `MU_ACTOR_SESSION`+`MU_ACTOR_ANCHOR` · fixes `75.0%` (`261/348`) of post-v7 `NULL` provenance groups (`gt-usage.md` §4).
2. `mu` · `agents/close.ts`+`tasks/lifecycle.ts` `(repo_root,target_ref,base_sha,head_sha,preserved_ref)` + rejected-blocker `--if-ready` gate + stdin `-` `--why`/`--evidence` · stops `1,510`-close repo/base loss (`r8`) and false-`done` closes (`r7`).
3. `pi` · `pi --fork <src> [--at-entry|--before-entry <id>]`+`originEntryId`+prompt-1 flush · unlocks turn-level `f`/`F` (`at`/`before`) and `/tree` revival (`r4`).
4. `mu` · `wait-item.ts`+`nudge.ts`+`delegate.ts` split settle cursors from `bash` `mu wait` + keep `owed` on `Esc` · fixes `26.4%` lost settles (`r5`).
5. `mu` · `{initiator:"mural",onBehalfOf,origin,actionId}` on `spawn`/`register`/`note` · turn provenance without `pi:` spoofing (`r9`).
6. `mu` · sync v3 `DecisionSet` (`kept|dropped|deferred`, `supersedes`, `source_sha->landed_sha`) + prune-safe waves · upgrades dashed `[v1]` notes to synced edges (`r2`, `r8`, `graph-spec.md` Q4).

### Final slice plan
- **Slice 1a:** Env scrub (`r9`), `pi-jsonl.ts`/`WriteModals` fixes (`activeLeafId`, `codemode`, wakes, `custom_message`, `answered ●`, `--mule`/`--host`, `r5`), 2-preview Join (`v`/`a` → dirty check + dashed `JOIN`/`LANDED [v1]`), `LAUNCH [v1]`, `r8` ladder, `D3` Close guard (`C`).
- **Slice 1b:** On `r1`/`r9` smoke pass, ship leaf-guarded `f` (`pi --fork --session-id`, Context shelf/`LAUNCH [v1]`, opt-in capped worktrees, `≤60s` `/tree` folds), `p`, `s` (SDK `mural:<id>` waves + diamond-wired `--worktree --root` subtasks), `R` (`⇠ relayed` vs `⇠`, `r5`).
- **Slice 2:** Ship `mu` Asks 1, 2, 4 + parallel `pi` Ask 3—fixing teardown/close/settle bugs and unlocking turn-fork (`f`/`F`) + `/tree` revival (`r4`).
- **Slice 3:** Ship `mu` Asks 5–6 (sync v3 `DecisionSet`, action context, prune-safe waves), upgrading dashed `[v1]` notes (`graph-spec.md` Q4).

### Blocking objection
Requiring a pinned Goal (or `mu` tasks/`blocks`/worktrees) before `f` forks a chat (`D2` B): human forks sit at `1/4,683` (`0.021%`, `gt-usage.md` §1.2), `73.7%` of sessions are 1-turn (§1.1), and `92.2%` of abandoned arms live `≤60s` (`p50 5.9s`, §1.3)—Goal ceremony kills exploration (`r6`) when `graph-spec.md` Q2's Context shelf holds unbound forks honestly until **Promote (`p`)** (`r3`).

---

<!-- member: Work-graph steward (gpt-6.2-sol) -->
## The Work-Graph Steward - Round 3 (final)

### Votes: D1..D7

D1 A - Startup flags let us fork standalone or closed sessions without switching the parent pane, and pi must persist `originEntryId` even for before-first-prompt forks (`refutations.md` r4/r5; `gt-capabilities.md` §1).  
D2 B - Keep native handoff and local `/tree` available, but require an existing pinned Goal for managed forks: Context visibility is not durable membership (`refutations.md` r3).  
D3 B - Only 4 of 20 known landings retained source-tip ancestry, so allow a reasoned, recorded `user-attested` close, verifying any named `landed_sha` on the target and never letting attestation or a drop label waive a rejected required blocker, running wave, or detached merger (`refutations.md` r7/r8).  
D4 B - Require capped isolation for concurrent edits and queue at the cap; otherwise opt in, showing and recording `--root` and base SHA whenever a worktree is used (`refutations.md` r6/r8; `results.md` 3v5).  
D5 A - Ship review of available evidence and the close guard without waiting for the unverified fork and wave launch paths (`refutations.md` r1/r7/r9/r10).  
D6 A - `JOIN [v1]` can preserve decisions now, but 26.4% of observed calls never returned to the caller transcript (`gt-usage.md` §3.2; `refutations.md` r2/r5).  
D7 A - One pre-launch `LAUNCH [v1]` note records set ID, source, intended slots and checkout intent even if no child starts; confirm each slot separately and never silently relaunch an unknown (`refutations.md` r1/r3/r8).

### Final ranked upstream asks

1. mu · `extension/mu-run.ts`: propagate `MU_ACTOR_SESSION` / `MU_ACTOR_ANCHOR` · attributable delegate operations.
2. mu · `agent.close` / `task.close`: persist `repo_root`, `target_ref`, `base_sha`, `head_sha`, `preserved_ref` before teardown · landing checks after cleanup.
3. mu · `task close --if-ready`: reject failed required blockers; support stdin for `--why` / `--evidence` · enforce blocker integrity outside mural.
4. mu · separate transcript-settle acknowledgments from shell `mu wait` cursors; retain `owed` across Esc · recover missed delivery.
5. mu · typed `DecisionSet` via CLI/SDK and sync v3, with supersession, per-unit source→landed SHA and `{initiator,onBehalfOf,origin,actionId}` · validated, syncable decisions and attribution.
6. pi · `--fork <src> --at-entry <id>` / `--before-entry <id>` plus persisted `originEntryId` · exact parallel forks without a live parent.

### Final slice plan

**Slice 1a:** Zero-upstream: fix readers and actor-env scrub; ship paged two-up Join Review, dashed `JOIN [v1]` with frozen evidence, launch-note support, landing ladder and mural-only close guard.  
**Slice 1b:** Zero-upstream after r1/r9 smoke tests: tail-guarded whole-session Fork, bounded `mural:` waves, and transcript-checked Return; wire subtask diamonds before explicit `--task`/`--attempt` dispatch. Only Promote turns a speculative arm into a prerequisite; Next shows one card per set and resurfaces it when new evidence arrives.  
**Slice 2:** Capture provenance and landing metadata; enforce the mu close gate.  
**Slice 3:** Fix settle delivery without making review depend on it.  
**Slice 4:** Ship typed decisions and sync v3.  
**Slice 5:** Enable exact entry forks when pi ships the flags.

### Blocking objection: Any mural-managed launch before its Goal-scoped intent is durable

A failed launch can leave no child to discover, and a successful taskless fork can still disappear from the Goal (`refutations.md` r1/r3).

---

<!-- member: Integrity auditor (claude-opus-5-5) -->
## Integrity Auditor - Round 3 (final)

### Votes
- **D1 A, with amendment.** The child header must record `originEntryId` and `position`, and prompt-1 forks must flush to a file. I concede the ctl surface: 0/81 callers have `MU_CTL_SOCK` and `ctx.fork` hijacks the parent pane (r5; pragmatist R2 #2).
- **D2 A, with amendment.** Unpinned forks get no note and no Goal edge. If one is promoted later, its `FORK [v1]` is labelled "recorded after launch". A convention must not invent a Goal (my R2 #4), and the native handoff covers the steward's case.
- **D3 B, with amendment.** This is the attest rung I proposed in R2: human names a `landed_sha`, mural checks it with `--is-ancestor` and writes `LANDED [v1]`, labelled "attested source→landed". Three limits:
  - "no code" is refused when `base..tip` is non-empty.
  - An unverified attestation is never drawn solid.
  - A rejected *required* merger cannot be waved through by listing it as DROPPED (steward R2 #4).

  Only 4 of 20 real landings pass `--is-ancestor` (r8), so option A would push users to the CLI.
- **D4 A.** Write `--root` and `base_sha` into `LAUNCH [v1]`, sourced `mural:observed`. Diamond cones share blockers (gt-usage §2.4), and a shared cwd corrupts work (results 1v5).
- **D5 A.** 1a fixes the false closes that are happening now (r7 hill2). 1b waits on the r1 and r9 smoke tests.
- **D6 A.** I moved this in R2: 26.4% of settles go missing (r5), while `JOIN [v1]` notes are durable and can be migrated later.
- **D7 A, with amendment.**
  - Each slot carries `repo_root`, `target_ref` and `base_sha`.
  - A failed slot is recorded as "launch failed" and never deleted.
  - A child is confirmed by an appended line that cites its `parentSession`.

  The steward's r1/r3 point stands: a failed launch leaves no child to find.

### Final ranked upstream asks
1. **mu · `mu-run.ts` sets `MU_ACTOR_SESSION` and `MU_ACTOR_ANCHOR`.** Closes the 261/348 `NULL` provenance groups (gt-usage §4).
2. **mu · `agent.close`/`task.close` persist `(repo_root, target_ref, base_sha, head_sha, preserved_ref)` before `forgetWorktree`/`deleteAgent`.** Stops a loss that cannot be undone (r8).
3. **mu · `task close --if-ready` fails on a rejected required blocker, and `--why`/`--evidence` read from stdin.** Turns mural's client-side guard into a real gate (r7).
4. **mu · `mu wait` in bash stops consuming `wait_cursors`, and `owed` survives Esc.** Makes `⇠` trustworthy.
5. **mu · per-unit `(source_ref, source_sha→landed_sha, repo_root, target_ref)` receipt.** Upgrades `LANDED [v1]` to a synced record (r8 §2).
6. **mu · typed `{initiator, onBehalfOf, origin, actionId}` on register, spawn and note.** Gives mural its own identity (r9).
7. **mu · typed DecisionSet + sync v3.** Validates `kept ∪ dropped ∪ deferred = candidates` and supports `supersedes`. Existing `JOIN [v1]` notes migrate with their labels kept.
8. **pi · `--fork <src> --at-entry|--before-entry <id>` + `originEntryId`.** Unlocks turn-level `f` (r4).

### Final slice plan
- **1a:**
  - Env scrub, the `mural:<id>` caller, and the reader fixes.
  - Join Review with a dashed `JOIN [v1]`, using r7 ordering (preview, abort if dirty, then JOIN) and idempotent retries.
  - The landing ladder plus the attest rung.
  - A close guard labelled "client-side", and mu's `CLOSED/done` shown as "closed (mu) · landing unverified".
- **1b:**
  - `LAUNCH [v1]`.
  - Whole-session `f`, smoke-gated (r1) and refusing a leaf mismatch.
  - `s` for waves (r9 smoke) and for subtasks with worktrees.
  - `R` with two separate glyphs: `⇠` for a real settle, "relayed by mural" for mural's own relay.
  - `p` Promote.
- **2:** Asks 1–4. The guard moves server-side.
- **3:** Ask 8, entry fork.
- **4:** Asks 5–7, with the notes migrated.

### Blocking objection
I would reject a spec that draws anything solid "landed" or closes a Goal as landed without `merge-base --is-ancestor` on a named target ref. That covers:
- a user attestation whose `landed_sha` failed verification;
- "no code" when `base..tip` has commits;
- a merger's `CLOSE:` SHA;
- `--if-ready` alone.

r7 found a parent closed `done` over a rejected merge (crew-hill2/hill2), and r8 shows that ancestry is the only exact fact available. Anything less is a convention drawn as a fact.

---

<!-- member: Ship-it pragmatist (gemini-4-neon) -->
## The Ship-It Pragmatist - Round 3 (final)

### Votes
- D1 A - `0/81` real delegate callers and `0/3,322` spawns have `$MU_CTL_SOCK`, closed sessions have no pane, and `ctx.fork` hijacks the live parent, whereas CLI flags let `mu agent spawn` launch parallel siblings and flush prompt-1 forks (`refutations.md` r4, r5).
- D2 A - `73.7%` of sessions are 1-turn explorations (`gt-usage.md` §1.1), so unpinned forks should stay zero-ceremony on the Context shelf via `parentSession` without fabricating a Goal, writing `LAUNCH [v1]` only when Goal-pinned or Promoted (`r3`).
- D3 B with `LANDED [v1]` and merger lock - Only `4/20` landed `mu/*` branches pass `--is-ancestor` and `6/20` fail `git cherry` (`r8`), so hard-block rejected mergers (never bypassable via `DROPPED`), running waves, and detached `merge_*` tips, verify named `landed_sha` via `--is-ancestor`, allow `"no code"`, and never paint unverified `CLOSED/done` solid `"landed"` (`r7`, `r8`).
- D4 A - Diamond cones run concurrent builders (`gt-usage.md` §2.4) that clobber shared cwds (`results.md` 1v5), and recording `--root` + `base_sha` upfront prevents `releaseWorktree` data loss (`r8`), while chat-fork worktrees stay opt-in and capped (`r6`).
- D5 A - Two zero-upstream PRs ship immediate value this week (ending false parent closes and fixing 20-call triage) in 1a without gating on the unverified r1/r9 launch smoke tests (`r1`, `r7`, `r9`, `r10`).
- D6 A - `26.4%` of settles fail daily (`91.3%` via `bash` `mu wait` cursor theft + `Esc`), whereas dashed versioned `JOIN [v1]` notes are already durable and migrate cleanly to `DecisionSet` later (`gt-usage.md` §3.2; `r2`, `r5`).
- D7 A with note-free unpinned forks per D2 - One pre-launch Goal note avoids N-note churn, keys one Next card per set, tracks failed spawns, and captures `(repo_root, target_ref, base_sha)` before teardown erases them (`r3`, `r6`, `r8`).

### Final ranked upstream asks
1. `mu` · `mu-run.ts` (`MU_ACTOR_SESSION`/`MU_ACTOR_ANCHOR` env) · closes `261/348` (`75%`) post-v7 `NULL` delegate provenance (`gt-usage.md` §4).
2. `mu` · `agents/close.ts`, `worktree.ts`, `tasks/lifecycle.ts` (persist `repo_root, target_ref, base_sha, head_sha, preserved_ref` on close; reject `--if-ready` on rejected blockers/mergers; stdin `-` for `task close --why/--evidence`) · stops daily metadata loss and shell-bypass false closes (`r7`, `r8`).
3. `mu` · `wait-item.ts`, `extension/nudge.ts`, `extension/delegate.ts` (decouple transcript settle tracking from `bash` `mu wait` `wait_cursors`; preserve `owed` across `Esc`) · fixes `26.4%` lost settles (`r5`).
4. `pi` · CLI `pi --fork <src> [--at-entry <id> | --before-entry <id>] --session-id <uuid>` + `originEntryId` (flushing prompt-1 via `createBranchedSession`) · unlocks turn-level branching after diagnosis and `/tree` revival in parallel panes (independent external repo; `r4`).
5. `mu` · typed action context `{initiator, onBehalfOf, origin, actionId}` across register/spawn/note · replaces `--author mural` prose without spoofing `pi:` callers (`r9`).
6. `mu` · typed `DecisionSet` (`kept∪dropped∪deferred`, `supersedes`, per-unit `source_sha->landed_sha`) + segment sync v3 · upgrades dashed `JOIN [v1]`/`LANDED [v1]` notes to validated synced receipts (`r2`, `r8`).

### Final slice plan
- Slice 1a (this week, 0 upstream): Env scrub (`PI_*`/`MU_ACTOR_*`); `pi-jsonl.ts` fixes (active-leaf `⇠`, distinct `relayed by mural`, `codemode` `call_id`s, `custom_message`, `answered ●`); paged 2-up Join Review (`v`/`J`), dirty-tree pre-flight + retry-idempotent dashed `JOIN [v1]`, r8 landing ladder + `LANDED [v1]`, client-side Close guard (`C`), and `LAUNCH [v1]` indexing in `goals.ts`.
- Slice 1b (this week, 0 upstream, after r1/r9 smoke tests pass): Tail-guarded whole-session `f` (`LAUNCH [v1]` when pinned, Context shelf unpinned), `s` (diamond-wired subtasks with default-on `--root` worktrees + bounded `--caller mural:<id>` waves + separate "Ask orchestrator"), fixed `p` (`--mule`/`--host`), and transcript-verified `R`.
- Slice 2 (`mu` asks #1–#3): Tighten provenance, landing/close durability, and settle reliability with zero UI rewrite.
- Slice 3 (`pi` ask #4, parallel track): Enable Prompt Rail `at-entry`/`before-entry` forks and historical `/tree` revival.
- Slice 4 (`mu` asks #5–#6): Migrate dashed notes onto synced `DecisionSet` + typed action context (defer taskless `spawn_receipts` unless measured need warrants schema cost).

### Blocking objection
Refusing `Close (C)` whenever `git merge-base --is-ancestor` fails without a human-attested `landed_sha` / `"no code"` rung (D3 A) — `refutations.md` r8 measured only `4/20` (`20%`) of actually-landed `mu/*` branches passing `--is-ancestor` (`6/20` fail even `git cherry` on context shifts), so strict refusal blocks up to `80%` of real code Goals plus every research Goal, pushing users back to CLI `mu task close --if-ready` where rejected merges silently pass (`r7`).
