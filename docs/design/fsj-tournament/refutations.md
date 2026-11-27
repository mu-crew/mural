# Fork / Split / Join: Stage 2 refutations (2026-11-27)

10 refuters, one per load-bearing claim of the three finalists (4 boring-minimal, 1 chat-first, 2 task-first) plus four cross-cutting claims, each from a model family other than the claim's author. **9 REFUTED, 1 CONFIRMED.**

| Claim | Verdict | One line |
|---|---|---|
| r1-minimal-today | REFUTED | r1-minimal-today REFUTED — The verbs exist, but the exact Slice 1 loop can fork in the wrong repo and close the Goal while the tested merge tip is still detached. |
| r2-minimal-typed-join | REFUTED | r2-minimal-typed-join REFUTED. The `kind='review'` tag does not type anything. mu uses that kind for "a reviewer's finding" and stores the body verbatim without validating it. So `KEPT:`/`DROPPED:` is a grammar mural inv |
| r3-fork-goal-membership | REFUTED | r3-fork-goal-membership REFUTED. A fork child launched the way attempt 4 does it (`mu agent spawn … --command "pi --fork <id>"`, no `--task`) does not show up in the Goal's ⑂ Forks list. It lands on the "Context — not at |
| r4-chat-fork-at-prompt | REFUTED | r4-chat-fork-at-prompt REFUTED Stock pi RPC `fork {entryId}` only cuts before a user message inside the calling headless RPC process, writes no file on first-prompt forks before a message is sent, cannot cheaply launch a |
| r5-chat-return-honesty | REFUTED | r5-chat-return-honesty REFUTED Neither `delegate_wave` nor `ctl return` fixes the 26.4% lost settles (caused by `bash` `mu wait` stealing `wait_cursors` + `Esc` drops, while 100% of real callers lack `MU_CTL_SOCK`), and  |
| r6-task-first-pollution | REFUTED | r6-task-first-pollution REFUTED — The default fork path turns short parallel experiments into durable prerequisites and eagerly launches workers; folding cards after Join does not undo either cost. |
| r7-task-first-one-key-join | REFUTED | r7-task-first-one-key-join REFUTED. The one-key join can close the parent before the code lands. Its stdin-based close notes record a literal `-`. And `--if-ready` treats a rejected merge as a pass. |
| r8-landing-receipt | REFUTED | r8-landing-receipt REFUTED — Attempt 4 closes the Goal on a detached merger task's `CLOSE:` SHA before `<base>` is fast-forwarded, assumes `mural` can run `git cherry <base> <sha>` after `mu agent close` deletes `root` a |
| r9-mural-actor-identity | CONFIRMED | r9-mural-actor-identity CONFIRMED — Attempt 1 is right not to stamp the selected thread as actor. Today mu can label some writes as mural, but cannot record the full “mural on behalf of user, from thread X turn Y” receip |
| r10-scale-compare | REFUTED | r10-scale-compare REFUTED as written: attempt 1 specifies a bounded review; attempt 4 bounds the text but its mock fails keyboard traversal; attempt 2 does not specify a bounded per-call review. |


## r1-minimal-today: REFUTED

VERDICT: r1-minimal-today REFUTED — The verbs exist, but the exact Slice 1 loop can fork in the wrong repo and close the Goal while the tested merge tip is still detached.

EVIDENCE:
- **Fork argv:** `mu agent spawn --help:6–63` and `pi.real --help:29` support the override and `--send -`. But `--command` is a shell string inside mu, not a second argv array. Without `--root`, worktree spawn uses mural’s process cwd, not the source session’s repo (`mural/src/server/actions.ts:22–46`, `mu/src/agents/spawn.ts:1224–1230`).
- **Fork ctl:** mu injects `MU_CTL_SOCK`; the loaded pi extension binds it on `session_start`. A live pane can survive a failed handshake, but `--send` then fails. Fork startup through the installed launcher is **UNVERIFIED** (`mu/src/agents/spawn.ts:683–697,1016–1058`, `mu/extension/mu-pi.ts:1024–1037`, `mu/src/cli/agents.ts:654–678`).
- **Waves:** `register --text -` and `run <id> --json` exist. `--caller` is stored verbatim and defaults only from `$PI_SESSION_ID`: use an explicit mural-owned key for manual return, not a borrowed `pi:<uuid>` that makes the call eligible for that session’s settle. `mu sql` found 281 live calls, all `pi:` callers (`mu/src/cli/delegates.ts:60–63,153–191,430–497`, `mu/src/wait.ts:1047–1055`).
- **Return:** Both stdin argv shapes already exist in mural. A send receipt is not a transcript receipt; mark `⇠` only after finding the digest in the intended session (`mural/src/server/actions.ts:289–309`, `mu/src/cli/agent-send.ts:128–148`, `murmur/src/steer.ts:97–111`).
- **Task writes:** Batch `add` needs one `--title` per ID and supports `--note -`; `note --review|--report … -` stores text under that kind, not validated decision fields. `close --as superseded --why` exists, but `--why` and `--evidence` take argv text, not stdin (`mu/src/cli/tasks/wire.ts:49–105,195–246,405–446`).
- **Compare/merge:** `git cherry` can show patch equivalence without ancestry; a live mural ref gave `-` while `merge-base --is-ancestor` exited 1. `collect` fetches, not merges. The recipe requires the orchestrator to land the tested tip, a step walkthrough (c) omits (`mu/src/cli/agent-collect.ts:35–51`, `mu/skills/mu/recipes/merge.md:14–26`, `attempt-4-boring-minimal.md:104–106`).
- **Close:** `--if-ready` checks only direct blockers’ `CLOSED` status and unanswered native checks. It can exit 0 with `skipped: not_ready`; it checks neither acceptance nor landing. A read-only `mu sql` query found three nonclosed parents passing that predicate with a non-`done` blocker (`mu/src/tasks/lifecycle.ts:227–252,340–363`, `mu/src/cli/tasks/lifecycle.ts:79–86`).

CONSEQUENCE:
- Pass the selected repo explicitly (`--root` for worktrees, `--cwd` for delegates); quote the resolved session path inside the trusted launch command. Keep mural-owned waves separate from pi-issued waves.
- Require transcript evidence for Return and target-ref evidence for landing. Keep prose in stdin notes; pass compact evidence references to Close and handle `skipped` explicitly.
- **UNVERIFIED smoke test:** On a disposable repo/workstream using mural’s server environment, pipe a unique prompt into `mu agent spawn fsj-smoke -w scratch --cli pi --command "pi --fork '$SRC'" --worktree --root "$REPO" --from main --send - --json`. Require `ctl=ok`, `send.delivered=true`, and a new JSONL with `parentSession=$SRC` and the prompt exactly once. Then register/run one `--caller mural:smoke` delegate against a disposable Goal and verify its report precedes the `[mural-return]` entry written by `R`.

## r2-minimal-typed-join: REFUTED

VERDICT: r2-minimal-typed-join REFUTED. The `kind='review'` tag does not type anything. mu uses that kind for "a reviewer's finding" and stores the body verbatim without validating it. So `KEPT:`/`DROPPED:` is a grammar mural invents inside untyped prose, the same kind of record attempt 3 was penalised for (in 3v1; the 3v4 judge's FATAL was a different issue). Drawing it as a solid, exact "accepted" breaks hard rule 2 as written. It can be an honest interim, but only if it is relabelled.

EVIDENCE:
- `mu/src/cli/tasks/wire.ts:~209-211`: `--review` means "file the note as a review of the task (kind review: a reviewer's finding, never edited)". mu stores stdin verbatim and has no fields or checks. `db-schema.ts:167,660` only constrains the kind enum. gt-capabilities §3 says "Review prose doesn't mark acceptance."
- mural already writes `kind='review'` notes for something else. `src/client/lib/outbox.ts:503` (`review: true`, `renderTaskReviewNote`, `src/shared/feedback.ts:129`) writes reviewer feedback. `mu sql "SELECT … WHERE n.kind='review'"` returns all 4 rows. All are outbox feedback ("# Review feedback…", "Re: note #4 > …"), and none is a join. So the kind does not mark a join. The `KEPT:` header is the only thing that does.
- `results.md:73` (1v3 FATAL): attempt 3 was penalised for "writing a custom BRANCH/MERGE/DROP DSL into untyped `mu task note` prose and projecting it back as accepted (⊕)". Attempt 4 §3 row "Accepted" does the same thing and labels the receipt `mu:task_notes/review-header · entity · durable`. §4/§5 then draw it as solid emerald "accepted". Moving from `kind='note'` to `kind='review'` changes nothing that matters here.
- Attempt 3 at least claimed a strict header, showed unparsable notes raw, and showed author/actor on every parsed record (`attempt-3-git-model.md:73,161,188`). Attempt 4 specifies none of these, and has no version sentinel, no anchoring rule and no rule for which of several review notes wins.
- `docs/design/graph-spec.md` Q4 (the "Non-Papering Rule") puts "separate return / accept records" into the upstream mu v2→v3 migration that gates the v0.4.0 Accept write. Q3 needs an explicit record naming (source, targetGoal, decisionNote). A human-written review note arguably satisfies Q3 but not Q4's typed record.
- The judges are inconsistent: `results.md:347` (2v5) accepted attempt 2's `JOIN [v1]` review grammar as "an honest fallback". `results.md:238,321,377` mark attempt 4's solid "accepted" from a parsed prose header as an overclaim in three separate judgements.

CONSEQUENCE:
- Keep the Slice-1 review note, but call it what it is: a mural convention inside an unvalidated note. Receipt source should be `mural-convention:review-note`. Draw the kept/dropped edges dashed and labelled "accepted (note, unvalidated)" until Ask 3 lands. Name Ask 3 as the gap it covers, a typed accept record shaped like attempt 5's DecisionSet.
- Make parsing strict:
  - Only honour notes that start, at line 1, with a versioned sentinel such as `JOIN [v1]` written by mural's `a` gesture.
  - Check every `KEPT:`/`DROPPED:` ref against the Goal's cone or candidate set.
  - Show author and `actor_session`, and show unparsable or quoted notes raw.
- Set append-only semantics: the latest valid sentinel note wins, and it must name the note it supersedes.
- Smoke test (UNVERIFIED parser side): on a scratch task, write an outbox feedback note quoting an earlier join note, then check the projector does not mark anything accepted from it.

## r3-fork-goal-membership: REFUTED

VERDICT: r3-fork-goal-membership REFUTED. A fork child launched the way attempt 4 does it (`mu agent spawn … --command "pi --fork <id>"`, no `--task`) does not show up in the Goal's ⑂ Forks list. It lands on the "Context — not attributed" shelf, and only if it runs in the Goal's own workstream. Even a child bound to a task is listed only while its agent row exists.

EVIDENCE:
- `src/server/goals.ts:256-266`: `buildGoal` calls `forkOf(child)` only for sessions that are already linked to the Goal: callers of delegates recorded to the cone, wave callers, `n.sessionBindings` of cone nodes, and agents whose `taskKey` is in the cone. Nothing looks up children from a parent, so a parent bound to the Goal does not bring its children in. `provenance` (line 291) is passed through to the client but never added to this candidate set.
- `src/server/projector.ts:603,632`: bindings come only from live mu agents (whose `taskKey` is the task the agent owns) and murmur panes (whose `taskKey` is `null`). `src/server/adapters/mu.ts:216` takes `taskKey` from `a.task`, i.e. task ownership. `--task` claims a task, and the `agents` table has no task column (`mu sql` schema). So three forks can't all be bound to the Goal itself, and the binding disappears when the agent closes or is reaped.
- `src/client/views/GoalView.tsx:527-532,979-985`: agents in the workstream with no cone `taskKey` are listed under "Context — not attributed … Never part of its provenance". Attempt 4 step 3 spawns with `-w <ws>` and no `--task`, and its "unbound threads default `-w scratch`" rule means such forks would not even appear on that shelf.
- `mu sql` on ops with `intent='agent.spawn'`: `key` is the workstream, the payload is prose (`agent spawn X (cli=pi, pane=%138…)`), `actor_session` is null, and there is no child session or task. `worktrees` stores `(path, agent, workstream, root, base)` with no task, on this machine only. `agents.spawner` is also machine-local, and no mural code reads it (grep finds no `spawner` in `src/`).
- `mu/src/agents/spawn.ts:1292-1296` with `mural/src/server/actions.ts:58`: mural's env scrub does not remove `PI_SESSION_ID`. If mural was started from a pi shell, `spawner` (and the `actor_session` fallback) would name that unrelated session, so neither spawner nor provenance from mural's own writes identifies the parent.
- `/usr/local/bin/pi_cli/docs/cli.md:94-109`: `--session-id` combined with `--fork` sets the new session's ID. mural can therefore choose the child's UUID before launching it, which is the one exact handle available today.

CONSEQUENCE:
- The spec must drop "the 3 ⑂ forks appear under the Goal's Forks section" for taskless forks. Today's honest attachment, using only existing verbs:
  1. Pre-mint the child ID with `--command "pi --fork <parent> --session-id <uuid>"`.
  2. Record the fork with `mu task note <goal> -w <ws> -` in a fixed form, e.g. `FORK: pi:<child> OF pi:<parent>`. This is durable and synced, and a mural-authored claim with `entity` precision.
  3. Show it solid only once mural reads the child's header and confirms `parentSession` matches; until then show it dashed as "launch requested".
- For a fork that does work, use the Promote path: `task add <goal>-alt-N --blocks <goal>`, then `agent spawn --task <id>`. Label the owner link `live_only`. The durable link is the child's own later ops (claim/close), which carry its `actor_session`.
- mural-only fix in `goals.ts`: add `provenance` sessions and sessions named in fork notes to the candidate set passed to `forkOf`. Also scrub `PI_SESSION_ID`/`PI_SESSION_FILE` from the action env so mural's own writes aren't attributed to whichever pi session launched mural.
- Attempt 1 is less exposed: it already shows unattributed sessions as "Context — not attributed" and adds sources by hand until upstream asks #1 and #4 land. But its "⑂ 3 under the pinned Goal" row still needs those asks or the fork note above.

## r4-chat-fork-at-prompt: REFUTED

VERDICT: r4-chat-fork-at-prompt REFUTED Stock pi RPC `fork {entryId}` only cuts before a user message inside the calling headless RPC process, writes no file on first-prompt forks before a message is sent, cannot cheaply launch a `ctl`-managed TUI pane in `mu`, and discards the investigation turn Walkthrough A depends on.

EVIDENCE:
- `/usr/local/bin/pi_cli/docs/rpc-commands.md:160-184,610-636` & `/Users/mtrojer/hacking/pi/packages/coding-agent/src/modes/rpc/rpc-mode.ts:611-616`, `core/agent-session-runtime.ts:262-287`: stock RPC `fork {entryId}` hardcodes `position: "before"`, throws `"Invalid entry ID for forking"` on any non-`user` entry, switches the RPC process itself onto the child, and returns only `{text, cancelled}` (requiring `get_state` for `sessionFile`/`sessionId`).
- `/Users/mtrojer/hacking/pi/packages/coding-agent/src/core/session-manager.ts:1069-1102,1166-1185,1632-1725` & `/usr/local/bin/pi_cli/CHANGELOG.md:3919`: `createBranchedSession(USER.parentId)` keeps root-to-`parentId` entries and rewrites immediately only when `_hasConversation()` sees a prior `user`/`assistant` message (prompt $k \\ge 2$); on prompt #1 (`73.7%` = `3,204/4,345` pi sessions, `mural/docs/design/fsj-tournament/gt-usage.md:27`), `flushed` stays `false` and **no child `.jsonl` file is created**, so an isolated opener exiting before `--send` loses the child (`pi --session <childPath>` then hits `!existsSync` and calls `newSession()` without `parentSession` or setup entries, refuting `"created · not started"` at `attempt-1-chat-first.md:128`).
- `/usr/local/bin/pi_cli/docs/session-format.md:78-111` & read-only header scan of the 5 newest `~/.pi/agent/sessions/*/*.jsonl`: entries preceding user prompt #1 are `[model_change, thinking_level_change, message(role:"system")]`, so `USER.parentId` is the `system` entry ID, refuting *"The cut before the first prompt is `null`"* (`attempt-1-chat-first.md:79`).
- `mu/package.json:82-98`, `mu/extension/mu-pi.ts:1-8` & `file /usr/local/bin/pi_cli/pi` → `Mach-O universal binary`: `mu` has no runtime `@earendil-works/pi-coding-agent` dependency and `pi` is a 184 MB standalone executable, so Ask #1's *"or the equivalent pi SDK fork"* (`attempt-1-chat-first.md:135`) cannot be called from `mu`.
- `mu/src/agents/spawn.ts:721-915`, `mu/src/delegate-process.ts:11-12,347-372`, `/usr/local/bin/pi_cli/docs/cli.md:32-51,88-109` (`pi --help`) & `mu/src/db-receipts.ts:36-55`: `ctl` crew agents are interactive TUI panes whereas `--mode rpc` is headless stdio; `mu` has no pi RPC client, `pi` CLI has no entry-fork flag (`--fork` copies all branches and conflicts with `--session`), and `spawn_receipts` requires `task_id NOT NULL`—turning Ask #1 into $2N$ `pi` cold starts per $N$-way fork plus a new RPC client, transcript validator, and taskless receipt table.
- `mural/docs/design/fsj-tournament/attempt-1-chat-first.md:30,107` vs `/usr/local/bin/pi_cli/docs/extensions.md:1383-1407`: Walkthrough A forks `--before-entry` on `"Why does the cursor jump on restore?"`, which **drops both that prompt and the assistant's investigation reply/tool results** so `replay`/`clamp`/`order` start without the bug investigation; branching 3 approaches *after* an investigation reply $A_k$ (when no $U_{k+1}$ exists yet, or mid-thread) requires `position: "at"` on an assistant entry, which is extension/SDK-only (`ctx.fork(id, {position: "at"})`), not in stock RPC `fork`.

CONSEQUENCE:
- Replace Ask #1's isolated-RPC-opener hack with an honest upstream `pi` CLI ask (`pi --fork <src> [--at-entry <id> | --before-entry <id>]` directly in the TUI pane) or an explicit `mu-pi.ts` extension `ctl` command wrapping `ctx.fork(entryId, { position, withSession })` that sends/persists before any process boundary so prompt-1 forks flush to disk.
- Support both `at_entry` (`position: "at"` on assistant/arbitrary entries to branch *after* an investigation turn, as Walkthrough A needs) and `before_prompt` (`position: "before"` to rewrite a user prompt), and do not assume prompt-1's `originEntryId` is `null` in v3 sessions with leading `model_change`/`thinking_level_change`/`system` entries.
- Account for `mu`'s `spawn_receipts.task_id NOT NULL` constraint explicitly: either price a new taskless fork-attempt table + RPC/extension plumbing as a medium/large ask, or ship whole-session `pi --fork` / `mu_delegate` waves before entry-level fork lands upstream in `pi`.

## r5-chat-return-honesty: REFUTED

VERDICT: r5-chat-return-honesty REFUTED Neither `delegate_wave` nor `ctl return` fixes the 26.4% lost settles (caused by `bash` `mu wait` stealing `wait_cursors` + `Esc` drops, while 100% of real callers lack `MU_CTL_SOCK`), and `pi-jsonl.ts` still marks off-branch and unrendered `custom_message` entries as returned.

EVIDENCE:
- `docs/design/fsj-tournament/attempt-1-chat-first.md:137` — Ask #3 (`delegate_wave`) reuses `mu_delegate`'s runner/settle path ("not guaranteed settlement") yet requires persisted report text on `kind: answer`, contradicting `../mu/extension/settle-events.ts:73-83` where `answerBlock` omits report text whenever `record` and `verdict` are set (`81.7%` of live calls have `record_task`, `gt-usage.md` §2.1).
- `../mu/src/wait-item.ts:164` + `../mu/extension/nudge.ts:378-387` — Settles are lost because orchestrators run `mu wait` in `bash` (with `PI_SESSION_ID`), consuming `DELEGATE_TOKEN` in `wait_cursors` before turn end; `nudge.ts` then gets `WaitNothingError`/`drained: true`, clears `owed`, and emits no `mu-keep-driving` entry (`262/287 = 91.3%` of unreturned calls and all `39` wake-only calls hit `bash` `mu wait`, including `142` after `Esc`).
- `../mu/extension/delegate.ts:743-761,1459-1495,1528-1536` + `../mu/extension/nudge.ts:342-343` — On `Esc`, `dropWakes` clears `owed` into `"Interrupted … the next settle shows them"`, while `nudge.ts` skips `outcome !== "completed"` and `hold(ctx)` (`withQueuedInput`), stranding answers whenever `wait_cursors` was already consumed or no completed turn follows.
- `../mu/extension/mu-pi.ts:465-470` + `../mu/extension/delegate.ts:161-164` — Ask #2 (`mu agent return NAME -w WS`, `attempt-1-chat-first.md:51,136`) and Ask #3 (`mu agent delegate-wave NAME -w WS`, `:42,137`) require `$MU_CTL_SOCK`, which `serveCtl` leaves unbound outside `mu`-spawned panes while `delegateEnabled` disables `mu_delegate` on every managed pane except `mu orchestrate`.
- `mu sql --all "SELECT DISTINCT caller FROM wait_cursors WHERE caller NOT LIKE 'pi:%'"` + `mu sql --all "SELECT DISTINCT o.actor_session, o.actor FROM ops o WHERE o.seq >= 127741 AND o.actor_session IN (SELECT DISTINCT actor FROM ops WHERE intent='delegate.register') AND o.intent IN ('task.add','task.note','agent.spawn','agent.send')"` — `0` managed orchestrators in `3,322` spawns and `0/81` (`0%`) delegate callers have a `mu` agent/`ctl` socket (`actor="mtrojer"`, `src/server/projector.ts:625` `target: { kind: "murmur" }`), forcing 100% of real parents onto manual copy/paste.
- `src/server/adapters/session/pi-jsonl.ts:79-110,162-171,487` — `extractCallLinks` scans all JSONL lines in file order (`first delivery wins`) instead of the `activeLeafId` branch, marking entries on abandoned `/tree` arms as `⇠ returned` when absent from live model context; it also counts `mu-delegate` wakes (`39` calls) while missing `waveSummary` lines without `"Delegate answer"`/`"done"` (`../mu/extension/settle-events.ts:97-109`, `4` calls).
- `src/server/adapters/session/pi-jsonl.ts:130-159,396-397` + `src/server/goals.ts:207,246` — `buildTree` drops all `custom_message` entries (`other entry types never become nodes`), so `⇠` (`attempt-1-chat-first.md:86`) jumps via `turnOf` to the *preceding* assistant/user node where neither settle nor `mu-return` text is rendered, and `toolName === "mu_delegate"` misses `51.1%` (`548/1,073`) of calls (`100%` of fan-outs ≥ 4) launched via `codemode`.

CONSEQUENCE:
- Key any `pi` control socket for `return` / `delegate_wave` by `sessionId` (`pi:<uuid>`) in standalone `pi` sessions too—not only `mu`-spawned `<ws>/<agent>` panes—or treat unmanaged orchestrators as permanently degraded without claiming `ctl` recovery covers real callers.
- Decouple transcript-settle delivery tracking in `mu` from shell `mu wait` `wait_cursors` (and `Esc` `owed` wipes) so `bash` waits cannot silently suppress `mu-keep-driving` entries, and match `settle-events.ts` header-only recorded verdicts rather than requiring inline report bodies.
- Scope `pi-jsonl.ts` `⇠ returned` checks to the active `activeLeafId` ancestor chain (or label off-branch deliveries separately), render `custom_message` (`mu-keep-driving` / `mu-return`) as addressable `buildTree` nodes, and extract `codemode`-issued `call_id`s alongside durable receipts.

## r6-task-first-pollution: REFUTED

VERDICT: r6-task-first-pollution REFUTED — The default fork path turns short parallel experiments into durable prerequisites and eagerly launches workers; folding cards after Join does not undo either cost.

EVIDENCE:
- `attempt-2-task-first.md:30–44,170–174` — G1 creates one `work` task, `blocks` edge and worker per arm, with worktrees on by default in Git repos. G2’s zero-task path is an in-place `/tree` rewind, not a parallel alternative. The eight-worker cap applies only to delegate waves.
- `gt-usage.md:48–54,85–97` — Abandoned arms lasted p50 **5.9 s**; **92.2%** lasted ≤60 s. One 20-arm G1 batch adds 20 tasks, versus today’s p50/p90 **3/9** `task.add` calls per active orchestrator session-hour and **3/15** work-task rows per active workstream-hour. That is a load comparison, not a forecast.
- `gt-usage.md:110–125`; `mural/src/server/goals.ts:51–97,128–142` — Fifteen 20-arm batches under one Goal leave **300 blockers and 300 edges**, versus today’s composite cone p50 **5** / p90 **87** and max **315** crew spawns per workstream. The cone includes closed blockers. A live `mu sql` join counted **842** closed rejected/superseded work tasks still carrying **1,296** outgoing edges.
- `attempt-2-task-first.md:132,147` — The proposed Mural Next predicate can stay true after a `combine` Join: keep two completed siblings and leave the parent open, and `join_ready` still matches. It tests for completed siblings, not an unjoined fork set.
- `mu next --help`; `mu task auto --help`; `mu/src/task-auto.ts:134–180,221–225`; `mu/src/db-schema.ts:395–407` — G1 does **not** auto-authorise its arms. But unclaimed arms enter `ready`, and a subsequent `task auto --blockers-of` can authorise them as ordinary work. Meanwhile, any forgotten open arm keeps its parent out of `ready`.
- `gt-usage.md:173–177`; live `du -sk ~/.local/state/mu5/worktrees/*/*`; `mu/src/worktree.ts:681–688` — The baseline had only **3** on-disk trees. Two live samples measured **1,308 and 28,212 KiB**: 20 similar checkouts would occupy roughly **26–551 MiB** before additional build output. Clean close removes trees; dirty close can refuse, and G1 has no checkout or disk cap.
- **UNVERIFIED at runtime:** In a disposable workstream, run fifteen 20-arm G1 batches against one open Goal, inject one pre-send failure and leave one dropped tree dirty per batch. Record peak and retained disk, cone and Mural Next counts before/after Join, and `mu next --dry` before/after authorising the Goal’s blockers.

CONSEQUENCE:
Keep speculative parallel forks out of `blocks`, `ready`, and auto-dispatch until explicit promotion; make worktrees opt-in and cap concurrent checkouts.
Group alternatives by fork-set ID, show one Next item per undecided set, and make abandonment release clean resources while surfacing dirty trees for an explicit decision.

## r7-task-first-one-key-join: REFUTED

VERDICT: r7-task-first-one-key-join REFUTED. The one-key join can close the parent before the code lands. Its stdin-based close notes record a literal `-`. And `--if-ready` treats a rejected merge as a pass.

EVIDENCE:
- `mu/src/cli/tasks/lifecycle.ts:31-75` (`cmdTaskClose`) passes `opts.why` and `opts.evidence` through unchanged. Only `task add --note`, `task note`, check/verdict, `agent send` and `delegates` call `readStdinText` (grep for `STDIN_ARG`). So `--why -` stores `SUPERSEDED: -` (`lifecycle.ts:456`), and the parent's `--evidence -` stores `CLOSE: -`. That `-` is non-empty, so it also satisfies the rule that a `done` close needs evidence (`lifecycle.ts:339,361`). The rationale is lost on every closed task.
- The `--if-ready` gate is `closeReadiness` at `lifecycle.ts:231-252`, which uses the `blockers` view at `db-schema.ts:431-441` (`WHERE b.status <> 'CLOSED'`). Any closed blocker counts, including rejected ones. `mu/skills/mu/recipes/merge.md` tells the merge worker to close `--as rejected` on any conflict that isn't append-only. So a failed `merge_<parent>` still lets the parent close as `CLOSED/done`.
- The data shows this already happens: `mu sql` finds `crew-hill2/hill2` and `c2_close_apply` (blocked by `merge_5`, rejected) and `tsesh-qol/umbrella` (`merge-mule-hints`, rejected), all closed `done`.
- `pendingChecks` reads only the `checks` table, on blockers only (`checks.ts:130-139`). A delegate wave's `delegate_calls` and `judges` edges never block `--if-ready`, so `[x] Close <parent>` can pass while wave calls are still running.
- Walkthrough (a) is a premature join:
  - It has no `merge_` task.
  - Landing commit `a41b9c` is only an async `mu agent send`.
  - Step 5 runs `close --if-ready` in the same submit. All blockers are closed by then, so the parent becomes `CLOSED/done` before the commit is on base.
  - Walkthrough (c) does the same with "Send FF push to orchestrator" plus close, but `merge.md` says the orchestrator checks GATE and alone pushes, afterwards.
- `mu agent close --help`: `--keep-branch` applies only to a remote worktree that was never collected. For local agents, unmerged commits are kept on a branch automatically, and a dirty tree refuses even with `--keep-branch`. So the claim that `--keep-branch` preserves unmerged commits is wrong for local agents.
- A live "still refactoring" arm (`fix-actor`) is almost certainly dirty, so its agent close refuses. Step 1 has already closed its task as superseded, which leaves a live worker on a superseded task and an incomplete join. Nothing is lost here: a dirty tree refuses, and commits keep a branch. The opt-in `--discard` toggle does lose uncommitted work.
- Partial failure: the join is 5 or more separate `execFile` calls with no transaction. `task close` is idempotent, but `task note --review` appends a new note each time, so "Retry remaining steps" can write a second `JOIN [v1]` note unless the retry checks first.

CONSEQUENCE:
1. Pass the prose with `--why=<text>` and `--evidence=<text>` as argv, or file an upstream ask for stdin on `task close`. Never send `-`.
2. The parent close needs its own gate on landed code, not just `--if-ready`:
   - `merge_<parent>` is `CLOSED/done`, not rejected.
   - The tip SHA is on base, checked with `git merge-base --is-ancestor` or `git cherry`.
   - Every wave call has finished.
   - Never close in the same submit as an async send. Until then, mark the parent "accepted, landing pending".
3. Reorder the join:
   1. Preview all agent closes and abort on any dirty or refusing tree before writing anything.
   2. Write the `JOIN` note.
   3. Close the losing tasks.
   4. Close the parent.
   
   Make retries skip a `JOIN` note that already exists.
4. Drop the `--keep-branch` claim for local agents.

## r8-landing-receipt: REFUTED

VERDICT: r8-landing-receipt REFUTED — Attempt 4 closes the Goal on a detached merger task's `CLOSE:` SHA before `<base>` is fast-forwarded, assumes `mural` can run `git cherry <base> <sha>` after `mu agent close` deletes `root` and `base`, and misses 30% of actually-landed `mu/*` branches where context shifts break `git cherry`.

EVIDENCE:
- `mural/docs/design/fsj-tournament/attempt-4-boring-minimal.md:57,104-106` lights `C Close ready` and runs `mu task close <goal> --if-ready` once `--worktree` merger `merge-feat` closes with `commit:<tip>`, but `mu/skills/mu/recipes/merge.md:17-24` forbids the merger from pushing (`Never push... You alone push <base>`) so `<tip>` is still detached; if `merge-feat` hits a conflict and runs `close --as rejected` (`merge.md:17`, e.g. `tsesh-qol/merge-mule-hints` `CLOSED/rejected`), `closeReadiness` (`mu/src/tasks/lifecycle.ts:231-252,273`) still treats `CLOSED/*` as ready.
- `attempt-4-boring-minimal.md:48,59,119` relies on `CLOSE:` SHAs + `mu` `worktrees` for read-only `git cherry <base> <sha>`, but `releaseWorktree` (`mu/src/worktree.ts:743,755,772`) deletes `worktrees(root, base)` and `deleteAgent` (`mu/src/agents/close.ts:711`; `tasks.owner_id ON DELETE SET NULL` at `mu/src/db-schema.ts:624`) deletes `agents(cwd, base, repo)`, while `agent.close` ops (`close.ts:881-903`; `1,510` worktree closes in `mu.db` vs `4` dirs in `~/.local/state/mu5/worktrees`) never log `root` or `base`.
- `workstreams` (`mu/src/db-schema.ts:541-549`) stores no repo path and single workstreams span multiple repos (`mu sql` + `git for-each-ref` on `crew-rex` shows closed tasks and `refs/heads/mu/crew-rex/*` branches across `mural`, `mu`, `murmur`, and `rex` dotfiles), so `mural` cannot determine which repo or `<base>` ref to query once the worker closes.
- Immutable `CLOSE:` notes (`mu/src/db-schema.ts:655`) omit SHAs in `38.0%` of `close` notes (`gt-usage.md` §3.3) and go stale after review-fix commits recorded in `report` notes + `mu/<ws>/<agent>-<sha12>` tips (`crew-rex`: `murmur-rex-collector` `CLOSE:` `b8043ff` vs tip `d4262bd`; `mural-rex-wireup` `cc9527d`→`7567e64`; `mu-tag-write-visible` `7a8d8be2`→`67639418`), while `--host` SHAs do not exist locally until `mu agent collect` pins `refs/mu/collect/<ws>/<agent>` (`mu/src/remote-collect.ts:296-308`).
- Read-only check across all `21` `refs/heads/mu/*` branches in `mural`, `mu`, and `murmur` (`20` landed on `main`, `1` dropped `8823ebf3`): only `4/20` (`20%`) pass `git merge-base --is-ancestor <sha> main`, `10/20` (`50%`) pass all-`-` `git cherry main <sha>`, and `6/20` (`30%`: `2` mixed `-/+`, `4` all-`+`) report `+` unmerged—including `mu` `7a8d8be2→ac638e43` and `6f16bc91→6e64c7f1` with `100%` identical `+/-` lines where an append-only `CHANGELOG.md` shift (`merge.md:16`) changed 3-line diff context and `git patch-id` (not just "squashed or heavily edited", `attempt-4-boring-minimal.md:161`).
- `attempt-4-boring-minimal.md:48` marks `git:ancestor` `durable`, but git ref checks are checkout-local (`live_only`, absent on synced peers, vacuously `0` if `<sha> == <base>`), and local `main` differs from pushed upstream (`git -C ../mu rev-list --left-right --count origin/main...main` → `0 16`; `../murmur` → `0 17`; `mural` has no `origin/main`).

CONSEQUENCE:
- **Honest read-only landing ladder in `mural`** (computable only when `(repo, targetRef)` is known, resolving worker tip from live `worktrees` → `refs/heads/mu/<ws>/<agent>-*` / `refs/mu/collect/<ws>/<agent>` → latest `report`/`close` SHA): render **`landed (<targetRef>)`** (`git:ancestor`, `exact`, `live_only`, plus separate `pushed (<upstream>)` when `<targetRef>@{upstream}` contains it) iff `merge-base --is-ancestor <sha> <targetRef>` and `<sha> != <base>`; **`patch-matched`** (`git:cherry`, `inferred`, dashed, `live_only`) iff `<base>..<tip>` is non-empty and every commit is `-` in `git cherry <targetRef> <tip> [<base>]`; else **`landing unverified / unmerged`**.
- **Do not equate merger `CLOSED` with landed**: `FocusBar` `Close ready` and `C` must reject `CLOSED/rejected` blockers (unless explicitly in `DROPPED:`) and, after a `merge-*` task closes with `<tip>`, keep the Goal in **`gated · awaiting fast-forward on <targetRef>`** until `merge-base --is-ancestor <tip> <targetRef>` holds (`recipes/merge.md:24`) or a reviewer-attested `landed_sha` on `<targetRef>` is verified.
- **Add the missing upstream records in `mu`**: (1) persist `(repo_root, target_ref, base_sha, head_sha, preserved_ref)` durably on `agent.close` / `task.close` before `forgetWorktree`/`deleteAgent` drop them, and (2) expand Ask 3 (`attempt-4-boring-minimal.md:132-134`) from a single `--commit <sha>` to per-unit `(source_ref, source_sha -> landed_sha, repo_root, target_ref)` so context-shifted cherry-picks (`30%` of landed `mu/*` branches) carry a synced receipt verifiable via `merge-base --is-ancestor <landed_sha> <target_ref>`.

## r9-mural-actor-identity: CONFIRMED

VERDICT: r9-mural-actor-identity CONFIRMED — Attempt 1 is right not to stamp the selected thread as actor. Today mu can label some writes as mural, but cannot record the full “mural on behalf of user, from thread X turn Y” receipt.

EVIDENCE:
- `mu delegates register --help`; `mu/src/cli/delegates.ts:60–63,153–193`; `mu/src/delegates.ts:304–374` — Pass `--caller mural:<installation-id>` for a direct wave. The CLI accepts it as text; mu stores it as the call owner, registration `ops.actor`, and brief author—not `actor_session`.
- `mu/src/wait-callers.ts:14–20`; `mu/src/wait.ts:1031–1054`; `mural/src/server/goals.ts:156–180` — A mural-owned wave can appear in the Goal, but a pi thread does not own or settle it. Attempt 1’s **Ask caller to delegate** path is different: pi really does issue those calls.
- `mu/src/provenance.ts:77–101,159–184`; `mural/src/server/actions.ts:58–65,276–285` — `MU_ACTOR_SESSION` and `MU_ACTOR_ANCHOR` override the pi fallbacks independently, and mural currently inherits all four variables. A fake mural session is not a fix: it can even classify a spawn as a session’s `orchestrator` action.
- `mu agent spawn --help`; `mu/src/agents/spawn.ts:1111–1120,1286–1297`; `mu/src/logs.ts:392–427` — With a clean non-pi environment, spawn logs the OS-user label (or `orchestrator` if unset) and leaves `agents.spawner` null. There is no spawn actor/origin flag.
- `mu task note --help`; `mu/src/cli/tasks/edit.ts:471–482`; `mu/src/tasks/edit.ts:346–384` — `--author mural` writes both the note author and `ops.actor`; it does not bind a user or turn. `murmur prompt --help` and `murmur/src/steer.ts:74–110` expose only pane delivery, not provenance.
- `mu sql` over pinned ops `127741..128687` — 44/44 registration groups had `actor=pi:…`, 0/44 had a session or anchor. The live `delegate_calls` query found 281 pi callers and no non-pi callers.
- UNVERIFIED on the installed CLI: in a disposable mu state/DB with a fake pi and `PI_SESSION_*` / `MU_ACTOR_*` unset, run `mu delegates register r9-smoke -w scratch --caller mural:smoke --text 'Reply OK' --json`, then `mu delegates run r9-smoke --json`; verify a completed report, `caller=actor=mural:smoke` on registration, and null actor session/anchor.

CONSEQUENCE:
- Now: scrub inherited pi/actor provenance on mural CLI calls. Use `mural:<installation-id>` for direct-wave ownership and `--author mural` for notes; leave spawn attribution as the actual CLI user. Show selected thread/turn as context, not an actor or a return.
- Upstream: add one typed action context shared by register/spawn/note and the proposed ctl wave path: `{initiator: "mural", onBehalfOf: <server-resolved local user>, origin?: {sessionKey, entryId}, actionId}`. Bind it to the recorded effect; keep the real pi dispatcher and caller routing separate.
- Expose it on mu’s receipt read surface and sync the receipt if peers need it. Segment v2 omits session/anchor provenance, and the raw spawn event is machine-local (`mu/src/segment-line.ts:7–29`; `mu/src/logs.ts:654–657`).

## r10-scale-compare: REFUTED

VERDICT: r10-scale-compare REFUTED as written: attempt 1 specifies a bounded review; attempt 4 bounds the text but its mock fails keyboard traversal; attempt 2 does not specify a bounded per-call review.

EVIDENCE:
- `gt-usage.md:70`: p90 wave size 8, max 77, nine waves of 20+. Read-only `mu sql` joining delegate adds to finish-report notes found one 20-call wave with 32,300 report characters.
- `mu/src/delegates.ts:66–99,337–343,539–569`; `mu delegates show --help:3`; `mu task notes --help:16`: verdict is nullable, label is optional and names the assignment, and the answer is a task report note. Length is computable from the note; there is no stored per-call summary field.
- `mu sql` (`delegate_calls` joined to `task_notes` of kind `report`, state `done`): 258 completed calls, all with labels and reports in this snapshot; 130 had no verdict, and the longest report was 28,254 characters.
- `mural/src/server/goals.ts:192–200,239–250`; `mural/src/server/adapters/mu.ts:367–380`; `mural/src/server/adapters/session/pi-jsonl.ts:114–117`: the current wave rows omit label and report metadata. `TaskDetail.verdicts[].summary` is just the request label; `ReturnPort.summary` is a clipped transcript line, not an answer digest.
- `attempt-1-chat-first.md:89`: 10 rows per page, two previews, and explicit keep/drop/defer work on paper for 20 calls or 3–5 forks without requiring a digest field.
- `attempt-2-task-first.md:167–173`; `attempt-2-task-first.html:699–702,941–960`: the three-line digests have no defined source, the 25-row budget applies to the *outline*, and the mock combines eight calls into four decision cards.
- `attempt-4-boring-minimal.md:70–74`; `attempt-4-boring-minimal.html:584–607`: two panes prevent 20 full reports from rendering together, but the mock routes `j/k` to the task outline. In-memory replay with 20 calls and again with three forks left the Compare cursor at `0` after `j` (expected `1`).

CONSEQUENCE:
- Require one compact, keyboard-reachable row per call or fork: stable ID, label or title fallback, state, optional verdict, report length when readable, and separate return/decision receipts. “No verdict” is not `UNVERIFIED`.
- Page or virtualize the review roster itself. Show at most a bounded, source-linked **excerpt** per row and at most two full previews on demand. Keep pins by ID across filters; never turn hidden, unread, or pruned items into implicit drops.
- End-to-end scale is **UNVERIFIED**. Smoke-test each implemented UI against read-only fixtures of 20 mixed results (half without verdicts, one 28K report, one missing source), 77 roster entries, and five forks. Using only the keyboard, reach every ID, pin two across a filter change, and verify that no third full body renders and no untouched item is marked dropped.
