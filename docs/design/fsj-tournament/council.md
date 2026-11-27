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
