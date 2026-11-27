# Fork / Split / Join tournament results (2026-11-27)

Round 1: 10 pairwise judges, each from a model family that wrote neither attempt (authors: 1 & 5 openai, 2 & 4 google, 3 anthropic). Presentation order alternated. Close pairs were re-judged with the order swapped (see Round 2 below).

| Pair | Winner (weighted / 60) | Close | Judge |
|---|---|---|---|
| 1v2 | 1 chat-first 45–43 | yes | opus-5-5 |
| 1v3 | 1 chat-first 49–37 | no | gemini-4-carbon |
| 1v4 | 4 boring-minimal 50–47 | yes | opus-5-5 |
| 1v5 | 1 chat-first 55–38 | no | gemini-4-carbon |
| 2v3 | 3 git-model 38–31 | no | gpt-6.2-sol |
| 2v4 | 4 boring-minimal 37–30 | no | gpt-6.2-sol |
| 2v5 | 2 task-first 48–45 | yes | opus-5-5 |
| 3v4 | 4 boring-minimal 40–36 | no | gpt-6.2-sol |
| 3v5 | 3 git-model 52–38 | no | gemini-4-carbon |
| 4v5 | 4 boring-minimal 48–47 | yes | opus-5-5 |

Round 1 wins: 4 boring-minimal 4, 1 chat-first 3, 3 git-model 2, 2 task-first 1, 5 question-first 0.

## Round 1 judge reports

### 1v2 (X = attempt 1, Y = attempt 2)

SCORES X: c1=3 c2=4 c3=5 c4=3 c5=4 c6=4 weighted=45
SCORES Y: c1=4 c2=3 c3=3 c4=4 c5=3 c6=4 weighted=43
WINNER: X (attempt-1-chat-first.md) margin=2
CLOSE: yes
WHY:
- **c1, goal-loop speed (Y wins).** Y's G1, G4 and G6 cut "alternatives → decided" to two gestures: `f` with N arms, then `J` with keep/drop, rationale and a single `Cmd+Enter`.
  - Y's G4 wave launch works from mural today. The code confirms `mu delegates register --caller/--wave/--record/--text -` (`mu/src/cli/delegates.ts:430-454`) and a mux-free `run <call-id>` (`:483-492`).
  - X's slice 1 is slower. Fork is a manual `murmur jump` plus a human `/fork` repeated per arm. A wave means asking the caller in prose to delegate. Return and Accept are separate steps.
  - For code, X sends exploration down a longer chain: Promote → Start workers → Propose integration → Record outcome → Close.
- **c3, honesty (X wins clearly).** X keeps every state separate:
  - The progress line reads `8 issued · 8 results · 6 returned · decision not recorded`.
  - A manual source counts as "selected for comparison, not lineage", and a `⇠` appears only after the entry is observed (§6).
  - It shows "accepted · return not recorded" where that is true, and merge receipts say "reviewer-attested".
  - Y walkthrough (a) step 5 closes `fix-race --if-ready` in the same submit that only *sends* a cherry-pick request. The parent closes as done before any code lands, which is a premature join.
  - Y also passes `--why -` and `--evidence -` to `mu task close`. Those options do not read stdin (`mu/src/cli/tasks/lifecycle.ts:31-55`; stdin is only handled in `edit.ts`, `checks.ts`, `delegates.ts` and `agent-send.ts`), so a literal `-` would be stored as close evidence.
- **c2, chats and tasks unified (X wins).** X uses one review sheet for prompt forks, waves and task fan-ins while leaving chats taskless ("experiments shouldn't claim slots").
  - Y treats every fork as a work task with its own worktree, and auto-seeds a Goal on unbound threads. That forces chats into task shape.
  - Y's slice-1 "fork a conversation" is honestly labelled `brief_seeded`, never `⑂`, but it is really a fresh worker. Y names this context loss itself (§9).
- **c4, upstream realism (Y wins).** Y's slice 1 does much more with existing verbs: `delegates register`/`run`, re-closing `CLOSED/done` → `superseded`, which works (`mu/src/tasks/lifecycle.ts:336-339`), `--next-free`, and `agent close --keep-branch`.
  - Y has small CLI slips. `task auto` needs `--cli` (`wire.ts:516`), which Y omits. `[r] Reissue` cannot be driven from the CLI (`delegates.ts:511-515`, "only that runtime can start or drain it").
  - Y's Ask 1 (pi, Claude and Codex fork plus navigate) and Ask 2 (provenance plus sync v3) are large bundles.
  - X scopes its asks pi-first and defers Claude/Codex until verified, which is more precise. But its Ask 4, a generic workflow-receipt store plus sync v3, is also big.
- **c6, join quality (tie).** Y's `JOIN [v1]` review note, superseded closes with `--why`, a `merge_<id>` task carrying `GATE:`, and a `git cherry` patch-equivalence check fit real linear integration: 99.8% cherry-pick/FF, and 64.3% of `mu/*` refs are patch-equivalent (gt-usage §3.4).
  - X's Decision records require a reason for each drop/defer, and its Plan/Landed records map source → landed SHAs.
  - But X explicitly leaves dropped promoted tasks open, and in slice 1 its decision is only a prose review note.
- **c5, scale (X wins).** X never turns forks into tasks, pages its roster and compares by pinning two previews. That suits many short abandoned forks.
  - Y keeps `/tree` corrections out of the database, but a task plus a worktree per alternative gets heavy at 5–20 alternatives. Its `+k superseded` folding only partly offsets that.
STEAL:
1. **Y G4: mural-launched delegate wave.** Use `mu delegates register` plus a bounded pool of `mu delegates run` children, with an honest `caller turn not recorded`. Pair it with Y's Next `wave_ready`/`join_ready` cards, which key off availability in `mu.db` rather than the unreliable caller settle (26.4% of returns lost).
2. **X §4 review sheet with dispositions.** One join review everywhere: failure-first paged roster, pinned evidence, keep/drop/defer via `1/2/3` with a reason required for each drop. A "new since review" marker, supersede instead of overwrite, and the honest `N issued · N results · M returned · decision not recorded` header.
3. **Y G5/G6 code join.** Drop-close losing tasks as `superseded --why` (the DAG itself records what was dropped). Use a `merge_<parent>` task from mu's merge recipe with `GATE:`/tip SHA, plus a read-only `git cherry HEAD` patch-equivalence label. Add X's "Landed" source→landed SHA record, and close the parent only after integration is attested.
FATAL: none. Y's premature `--if-ready` parent close in walkthrough (a) and its literal `-` evidence on `task close` are serious defects, but they don't violate a hard rule and are fixable.

### 1v3 (X = attempt 3, Y = attempt 1)

SCORES X: c1=4 c2=3 c3=2 c4=2 c5=3 c6=4 weighted=37
SCORES Y: c1=3 c2=4 c3=5 c4=4 c5=4 c6=5 weighted=49
WINNER: Y (attempt-1-chat-first.md) margin=12
CLOSE: no
WHY:
- **Honesty and non-papering (`c3`) decisively favour Y:** Y (`attempt-1-chat-first.md` §§2–3, §6) strictly separates `available`, `returned` (`⇠`), `accepted`, and reviewer-attested `integrated`/`blocked`, refuses to regex-parse prose `--review` notes (`mu/src/cli/tasks/wire.ts:211`) into typed joins or mint `⇠` from pasted text, and catches every ground-truth edge case: 3.6% wake-only `mu-delegate` pointers and 26.4% unreturned/Esc-dropped wakes (`gt-usage.md` §3.2; `mural/src/server/adapters/session/pi-jsonl.ts:163-167`), direct `details.call_id` fallbacks (`gt-capabilities.md` §5), free-text `branch_summary` false positives (`pi-jsonl.ts:174-176`), 47.4% verdictless research delegates (`gt-usage.md` §3.1), Codex `source.subagent` non-human forks (`gt-usage.md` §1.2), and not stamping UI source as `MU_ACTOR_SESSION` (`gt-capabilities.md` §5). X (`attempt-3-git-model.md` §2 G1/G10/G11, §3, §6) papers over Slice 1 gaps by parsing a custom `BRANCH`/`MERGE`/`DROP` prose grammar out of ordinary `kind='note'` notes into projected `accepted` (`⊕`) joins, minting `returned` (`⇠`) from leaf-unverified `murmur prompt` user messages, and interpolating paths into `--command` shell strings.
- **Upstream realism (`c4`) is far tighter in Y:** Y (§7 #1–#4) needs zero changes to `pi` or `murmur`—its `#1` uses pi's already-shipped RPC `fork {entryId}` / SDK in an isolated opener (`gt-capabilities.md` §1; `/usr/local/bin/pi_cli/docs/rpc-commands.md`) so the live parent never switches, `#3` reuses `mu`'s live pi-extension admission queue (`MU_DELEGATE_MAX=16`), and `#4` rides `graph-spec.md` Q4's approved single v2→v3 sync migration. X (§7 U1–U6) blocks older-turn forks (`G2`) on an external `pi --fork-at` CLI release, promises `--fork-of <harness:session>[@<entryId>]` (`U2`) across Claude/Codex CLIs that have no entry selector (`gt-capabilities.md` §2), and proposes `mu delegates run --detach` (`U6`) against `mu`'s runtime-held queue design (`mu/src/cli/delegates.ts:380-385`, `mu/src/delegate-process.ts:226-349`).
- **Goal-loop speed (`c1`) is the one criterion X wins:** X (§2 G1/G3/G4/G10, §5a, §5c) gives single-key gestures (`b/B/s/S/m/w/C`), isolates 3 bug-fix chat forks in per-branch git worktrees (`pi --fork` copies into launch `cwd`, `/usr/local/bin/pi_cli/docs/sessions.md:21`), pairs task `Split` with worker spawn, and automates code landing via `mu`'s canonical `merge_<g>` task + merger worker recipe (`gt-capabilities.md` §3; `mu/src/cli/tasks/edit.ts:323-324`). Y (§2, §5A, §5C, §9) taxes every gesture with `; <label> Enter`, has only manual 3× TUI `/fork` + URL pasting in Slice 1, shares one mutable `cwd` across forks ("investigate, no edits") so code experiments require a fresh-context Promote + Start workers hop, and splits build integration into two manual modals (`Propose integration` → terminal jump → `Record integration outcome`).
- **Unification and vocabulary fidelity (`c2`) favour Y:** Y (§1, §§3–4) lets prompts explore without tasks/worktrees and lets tasks split/integrate without chats, unified by one Compare Results sheet and 100% compliant with `graph-spec.md` Q5 glyphs (`▭`, `◇`, `◖`, `⎇ n`, `⑂`, `❐ ×N`, `⇠`) and `r/c` comment keys (`mural/src/client/views/ThreadView.tsx:957`, `TaskDetailView.tsx:131`). X (§1, §2 G1, §4, `attempt-3-git-model.html:49-56`) forces every chat fork to attach to a Goal task `BRANCH` note + git worktree (unbound threads cannot fork), stretches "merge" over non-mergeable chat histories (`gt-usage.md` §3.4: 99.8% linear code integration), drops `◖` on branch rows, invents `⊕`/`≠` + strikethrough `~~dropped~~`, and rebinds `r` in Merge review.
- **Scale and join durability (`c5`, `c6`) favour Y:** For 5–20 delegate waves and short-lived forks (92.2% of inactive `/tree` arms live ≤60 s, waves reach 77, `gt-usage.md` §§1.3, 2.1), Y (§3, §4, §7 #4, §8) avoids worktree/note creation on chat forks, compares 20 items via a 10-row paged failure-first roster + 2 pinned previews + shared drop/defer reason, and freezes quoted excerpts inside `Decision` records (with `keep|drop|defer` and `supersedes`) so joins remain readable after `mu delegates prune` deletes delegate tasks/JSONLs (`mu/src/cli/delegates.ts:487`) or across synced machines (`gt-capabilities.md` §3); X (§3, §4, §6) spawns a pane + worktree per chat fork, requires individual `x` reasons per non-empty drop, and stores bare `Ref` pointers that degrade to `unresolved` once pruned.
STEAL:
1. **Isolated-opener pi entry fork + checked idle-ctl custom-entry return (`attempt-1-chat-first.md` §2, §7 #1–#2), paired with opt-in `--worktree --from <sha>` (`attempt-3-git-model.md` §2 G1/G3):** Forking at any user prompt via pi's existing RPC/SDK in an isolated opener needs no upstream `pi` CLI change, checked `ctl` `return` (`expectedSession`, `expectedLeaf`, active-path `anchor`) delivers quoted evidence without triggering an LLM run or hitting the wrong `/tree` arm, and adding X's opt-in worktree toggle lets parallel bug-fix forks edit/test code without a lossy fresh-session Promote hop.
2. **Paged failure-first Review Sheet with 2 pinned previews, `keep | drop | defer`, frozen excerpts, and `supersedes` (`attempt-1-chat-first.md` §§3–4, §7 #4), plus pairwise `conflicts` and dashed file-overlap warnings (`attempt-3-git-model.md` §§3–4, §5c):** Y's review layout scales cleanly from 3 forks to 20+ wave calls and survives `mu delegates prune` / sync via frozen excerpts, while X's explicit conflict resolution (`between`, `about`, `resolution`) and read-only `git diff --name-only base..head` dashed overlap badge (offering `mu task block`) catch code and root-cause clashes before integration.
3. **One-flow subtask split + journaled worker spawn and `merge_<g>` merger-worker dispatch with `git cherry` verification (`attempt-3-git-model.md` §2 G4/G10, §3, §5c + `attempt-1-chat-first.md` §2 `Start workers` `--attempt`):** Turning an approved code join directly into `mu`'s `merge_<g>` task (`--blocks GOAL --blocked-by <kept...>`) + worktree merger spawn + read-only `git cherry <target> <sha>` patch-equivalence check (matching `gt-usage.md` §3.4's 64.3% cherry-picked refs) eliminates Y's manual two-modal terminal round-trip without violating `mu`'s "mu never merges" rule.
FATAL: X (`attempt-3-git-model.md`) violates Hard Rules 1 & 2 and contradicts capability/code ground truth in Slice 1: (1) §2 G1/G7/G10, §3 & §6 paper over missing `mu` fork/join records by writing a custom `BRANCH`/`MERGE`/`DROP` DSL into untyped `mu task note` prose and projecting it back as `accepted` (`⊕`) joins and `dropped` branches, contradicting `gt-capabilities.md` §5 ("no typed accept record and no Goal projection interpreting the note as accepted") and `graph-spec.md` Q4; (2) §2 G11 fabricates a `returned` (`⇠`) receipt from `[mural merge m-<ulid>]` appearing in a base user message after `murmur prompt` / `mu agent send`, which checks neither `/tree` leaf nor entry (`gt-capabilities.md` §§3–4; `murmur/src/cli/steer.ts:31-37`) and triggers an LLM turn; (3) §2 G1 & §3 paper over missing fork spawn via shell-interpolated `--command "pi --fork <parent.jsonl> --session-id <uuid>"`, claim `forkOf` works via shared IDs today while admitting `--fork` `parentSession` is UNVERIFIED even though `mural/src/server/adapters/session/pi-jsonl.ts:494-496,529-538` gates `forkOriginEntryId` on `header.parentSession`, and claim Claude `--worktree` + `--command "claude --resume <id> --fork-session"` works today even though `--worktree` switches `paneCwd` (`mu/src/agents/spawn.ts:624`) outside the parent repo's directory-scoped Claude project (`gt-capabilities.md` §2, `gt-usage.md` §1.1).

### 1v4 (X = attempt 1, Y = attempt 4)

SCORES X: c1=3 c2=4 c3=5 c4=3 c5=4 c6=5 weighted=47
SCORES Y: c1=4 c2=4 c3=4 c4=5 c5=4 c6=4 weighted=50
WINNER: Y (attempt-4-boring-minimal.md) margin=3
CLOSE: yes
WHY:
- **Goal-loop speed today (c1).** Y's Slice 1 (§8, §5) runs the whole loop with commands that exist now. Fork is `mu agent spawn --command "pi --fork …"` (`mu/src/cli/agents.ts:1182`). Waves use `mu delegates register` + `run` (`mu/src/cli/delegates.ts:430-444,489-492`, a real mux-free runner). Then Compare `v` → Return `R` → Accept `a` (`--review`) → Close `C` (`close --if-ready`). X's Slice 1 (§2, §5A/B) is much slower. Fork means jumping to a pane and typing `/fork` three times by hand. A wave means asking the caller in prose to make delegate calls. A return means copy and paste. X's fast path needs asks #1–#3.
- **Upstream realism (c4).** Y's four asks (§7) are small: a pi `--fork-at` flag that uses the existing `createBranchedSession` (gt-cap §1), a `mu-run.ts` env propagation fix (gt-usage fact 8: 0/44 `delegate.register` carry provenance), structured `--review` fields bundled with the sync v3 change that graph-spec Q4 already plans, and `wave_summaries` that survive pruning. X's asks (§7) are all in mu but larger. They include two new ctl ops (`return`, `delegate_wave`) with leaf and anchor checks, and a new `mu workflow record` family of typed receipts plus a sync bump. Each is defensible, but together they are a big upstream bet.
- **Honesty (c3).** X is the more rigorous. It counts a pasted packet as having no return receipt, treats a call ID found only in `branch_summary` text as inferred, marks merges "reviewer-attested", and says "decision in review note · typed acceptance not recorded" (§6). Y fixes the wake-pointer false positive (real; the loop is at `mural/src/server/adapters/session/pi-jsonl.ts:163-167`, not `:154`). But Y also overclaims:
  - It says Return is "100% honest on day one" (§6).
  - It counts `branch_summary` call-ID text as an exact return.
  - It upgrades call IDs scraped from `codemode` results to `tool_call` precision.
  - It leaves `--caller` unspecified for mural-launched waves. The register default is `pi:$PI_SESSION_ID` (`delegates.ts:434`), so mural could misattribute a wave to some session.
- **Join quality (c6).** X wins. Its Decision record (§3) holds a disposition (keep/drop/defer) and a reason for every item, plus supersession. Its merge `Plan`/`Landed` records list source and landed SHAs, the gate and who attested. That is a strong match to gt-usage fact 6: code lands by linear cherry-pick, and evidence lives in notes. Y's header (`DECISION:`/`KEPT:`/`DROPPED:`/`COMMIT:`/`RATIONALE:`) is durable and reviewable, and it optionally closes dropped tasks with `--as superseded --why`, which exists (`mu/src/cli/tasks/wire.ts:408-416`). But it has only one shared rationale and no per-item reason for drops.
- **Unification (c2) and scale (c5).** Roughly even. X uses one review sheet everywhere, indexed by asking prompt or parent task, and adds "new since review" at save time. Y uses one grammar (`f`/`p`/`s`/`a`) for both chats and tasks and one Compare drawer, but admits the Goal page still has three lists (§9). Both page or rail-index large rosters. Y adds folding of ≤60 s `/tree` arms (gt-usage fact 2) and an `answered` bucket for waves without verdicts (fact 5: 47% carry none). Y's mural-hosted `delegates run` children die with the mural server, which is a scale and reliability risk; Y discloses it.
- Neither attempt breaks a hard rule. Both write only through the CLIs. X's surfaces check out: `murmur jump --json --client` (`murmur/src/cli/jump.ts:12-13`) and `prompt --json` (`steer.ts:33`).

STEAL:
1. Attempt 4, §2/§8 Slice 1: launch delegate waves from mural today with `mu delegates register --wave --record` + bounded `mu delegates run`, and name `mural` explicitly as the caller.
2. Attempt 1, §3 Decision/Plan/Landed and §4 join review: per-item keep/drop/defer, each with a reason. Pin exact entries or SHAs, not moving leaves. Mark results that arrive mid-review "new since review", and make supersession explicit. Record a merge result as reviewer-attested, with original→landed SHAs and the gate.
3. Attempt 4, §4/§7: the `answered` (●) bucket, the `git merge-base` solid vs `git cherry` dashed merge chips, folding of ≤60 s inactive `/tree` arms, and the tiny `mu-run.ts` provenance ask. From Attempt 1 §6, add the rule that wake pointers, `Interrupted` notices and call IDs found only in text never draw `⇠`.

FATAL: none. The closest call is Y leaving `--caller` unspecified on `mu delegates register` (default `pi:$PI_SESSION_ID`, `mu/src/cli/delegates.ts:434`). That could attribute a mural-launched wave to a session that never issued it. It is fixable by naming mural as the caller and is not a stated fabrication.

### 1v5 (X = attempt 5, Y = attempt 1)

SCORES X: c1=3 c2=3 c3=4 c4=2 c5=3 c6=4 weighted=38
SCORES Y: c1=4 c2=5 c3=5 c4=4 c5=5 c6=5 weighted=55
WINNER: Y (docs/design/fsj-tournament/attempt-1-chat-first.md) margin=17
CLOSE: no
WHY:
- **Upstream realism and Slice 1 correctness (`c4`, `c3`):** Y §§2, 7–8 uses CLI flags that all match shipped code (`mu/src/cli/agents.ts:1174-1235`, `mu/src/cli/agent-collect.ts:27-61`, `murmur/src/cli/jump.ts:7-17`) and scopes Ask #1 to `--before-entry USER`, which stock `pi --mode rpc` `fork {entryId}` already supports (`gt-capabilities.md` §1; `/usr/local/bin/pi_cli/docs/rpc-commands.md:613-635`). By contrast, X §2's Slice 1 whole-session fork (`mu agent spawn NAME -w WS --command 'claude --resume ID --fork-session' --send - --json`, and `codex fork ID`) omits `--cli`, so `cli` defaults to `"pi"` (`mu/src/agents/spawn.ts:519`), `speaksMuCtl("pi", command)` returns `true` (`mu/src/harnesses.ts:527-531`), ctl handshake times out, and `spawnSend` fails with `AgentCtlUnreachableError` (`mu/src/cli/agents.ts:654`); X's `pi --fork` also omits `--cwd` (`gt-capabilities.md` §1), and X §7 `F1`'s `--fork-position <before|at>` has no stock `pi --mode rpc` `at` primitive (`gt-capabilities.md` §1) while `@earendil-works/pi-coding-agent` is only an optional peer in `mu/package.json:92-97`.
- **Delegate wave execution and return reliability (`c1`, `c3`, `c4`):** Y §§2, 5.B, 7 #2–#3 dispatches anchored waves over `ctl` inside the live pi caller extension—reusing its bounded queue, `owed` map, `wakeIfIdle`, and settle summaries (`gt-capabilities.md` §3)—and adds `#2` `mu agent return` to recover the `26.4%` unreturned / `Esc`-dropped delegate calls measured in `gt-usage.md` §3.2. X §§2, 5.B, 7 `W1` instead runs `mu delegates register` + mural-supervised `mu delegates run` externally without `--cwd` (defaulting child `pi` to mural's `process.cwd()` at `mu/src/delegate-process.ts:352`), requires `--caller` even on sessionless Goal/Next questions (`mu/src/cli/delegates.ts:161` vs `gt-usage.md` §2.4's `82.9%` standalone sinks), leaves `callerTurnId` unrecorded (`mural/src/server/adapters/session/pi-jsonl.ts:132-136`), cannot use CLI `reissue` (`mu/src/cli/delegates.ts:384-390`), and never triggers `wakeIfIdle` on an idle caller (`mu/extension/delegate.ts:328,741`).
- **End-to-end goal loop and workspace safety (`c1`):** Y §§2, 5.A completes the full exploration loop—taskless prompt fork (`"investigate, no edits"` default warning on shared mutable `cwd`) → `localStorage`-persisted Compare → checked `Return` (`#2`) to parent prompt → Goal `Decision` → `Promote branch → task` for the winner only—while keeping `98.9%` `/tree` prompt rewinds (`gt-usage.md` §1.3) out of review queues. X §§2, 3, 5.A has faster single-key entry points (`f`, `s`, `J`, `m`), yet drops both conversational `Return` and `Promote branch → task`, loses Join Review drafts on reload before `D1`, collides `f` with Graph's `Fit & recenter` (`mural/src/client/components/ShortcutHelp.tsx:31`), and in X §5.A step 5 has three non-worktree prompt forks simultaneously write patches and run tests in the same working directory; Y loses one `c1` point only for routing every action through `; <label> Enter` and requiring a multi-step composer round-trip for synthesis (Y §§2, 5.B).
- **Unification without forcing tasks into hypotheses (`c2`):** Y §§1, 3, 4 unifies chats, waves, and tasks under one Join Review sheet, one `Ref` grammar, and `graph-spec.md`'s 3-state `Receipt` while letting tasks split and integrate directly without creating a fake chat, bridging cleanly in both directions (`Promote branch → task`, `Start approach thread`), and fixing `WriteModals.tsx`'s reversed `--mule`/`--host` placement mapping noted in `gt-capabilities.md` §§3, 5. X §§1, 4, 7 `D1` renames `FocusBar` to `Question · WS/GOAL` and opens a `DecisionSet` on every fork/split, imposing epistemic-choice ceremony onto routine conjunctive build DAGs (`gt-usage.md` §§2.4, 5.4: wide shallow splits, `50%` composite goals are diamonds).
- **Join quality, prune durability, and scale (`c5`, `c6`):** Y §§3, 4, 5.C, 6, 8 ships durable join records in Slice 1 via `--review` notes, freezes reviewed `excerpt` snapshots so decisions survive `mu delegates prune` (`gt-capabilities.md` §3), records per-row `keep | drop | defer` + `why` with `"new since review"` race guards, scales to 20–77 delegate waves (`gt-usage.md` §2.1) via `10 rows/page` + 2 pinned previews + offset-cached session indexing, maps `sourceCommits → landedSha` + gate attestation (including `blocked` outcomes) for `gt-usage.md` §3.4's `99.8%` linear cherry-pick/ff integrations (`64.3%` rewritten SHAs), and catches that free-text `branch_summary` call-ID matches (`mural/src/server/adapters/session/pi-jsonl.ts:174-176`) are inferred rather than exact delegate `⇠`. X §§3, 4, 5.C, 8 leaves Join Review read-only in Slice 1, stores bare `CandidateRef` pointers that dangle after pruning, lacks `defer` or per-row drop reasons, and records only a final SHA rather than per-unit cherry-pick provenance.
STEAL:
1. **Checked conversational return + prune-safe paged Join Review sheet (`attempt-1-chat-first.md` §§2, 3, 4, 7 #2):** Keep the single Join Review sheet (`10 rows/page` failure-first roster + 2 pinned previews, per-item `keep | drop | defer` with `why`, frozen `excerpt` snapshots that survive `mu delegates prune`, and `"new since review"` arrival guards) paired with `mu agent return` (`ctl` `return` appending a model-visible `triggerTurn: false` quoted-evidence entry after checking session, leaf, and live-path user anchor) to close both fork returns and dropped delegate wakes.
2. **Linear cherry-pick integration plan/outcome + optional merger-task handoff (`attempt-1-chat-first.md` §§2, 3, 5.C + `attempt-5-question-first.md` §§2, 5.C):** Keep `attempt-1`'s `Plan` (`baseSha`, `targetRef`, `gate`, ordered per-unit `sourceCommits`) and reviewer-attested `Landed` (`integrated | blocked`, `source → landedSha` + `why`, `finalTip`, `gateRef`) for linear Git integrations, while offering `attempt-5`'s one-step `mu task add JOIN --blocked-by … --blocks PARENT` + `--worktree` merger spawn when batches grow large (`mu/skills/mu/recipes/merge.md:9-23`).
3. **Direct contextual shortcuts + inline worker-spawn toggle + explicit `pick | combine | reject` summary (`attempt-5-question-first.md` §§2, 3, 4):** Replace `attempt-1`'s repetitive `; <type label> Enter` palette path with direct contextual shortcuts (`J` to open Join Review from any row/badge/`⇠` port, inline per-row worker toggles inside the Split-to-Tasks modal, and non-colliding Fork/Split keys that respect Graph's `f` = Fit) and surface `attempt-5`'s `pick | combine | reject` summary badge atop `attempt-1`'s per-item `keep | drop | defer` dispositions.
FATAL: none

### 2v3 (X = attempt 2, Y = attempt 3)

SCORES X: c1=3 c2=2 c3=2 c4=2 c5=4 c6=3 weighted=31
SCORES Y: c1=3 c2=4 c3=2 c4=3 c5=3 c6=4 weighted=38
WINNER: Y (attempt-3-git-model.md) margin=7
CLOSE: no
WHY:
- Y §2 G1–G4 compares real chat forks and task workers without making every exploratory chat a Goal blocker. X §2 G1 makes every alternative a blocker and, in Slice 1, supplies a brief rather than inherited history. Y’s guarded pi HEAD fork is the stronger starting point, but `--fork` copies the whole tree, not a selected entry; keep the smoke gate and verify the child’s actual starting leaf (`gt-capabilities.md` §1; `/usr/local/bin/pi_cli/docs/cli.md:94–109`).
- X §2 G4/§4 gets research review moving as soon as reports exist, with a bounded runner pool. Y §2 G5/§5b preserves a real caller for synthesis and return, but prompting an orchestrator only requests the wave. Both need the wake/fallback reader fixes: 26.4% never settled, and the current reader can mistake wake pointers for delivery (`gt-usage.md` §3.2; `mural/src/server/adapters/session/pi-jsonl.ts:161–179`; `mu/src/cli/delegates.ts:154–198,499–512`).
- Y §2 G10/§3 records the chosen artifact, each dropped branch’s reason, and resolved conflicts before attempting side effects. X §2 G6/§3 has a useful `--review` receipt, but closes dropped tasks before storing the decision and relies on a shared rationale. Y leaves the better audit trail when an effect fails or a source disappears; neither should treat legacy `ACCEPT:` or task closure as acceptance (`gt-usage.md` §§3.3–3.4; `gt-capabilities.md` §§3, 5).
- X §4 wins on scale: bounded topology, collapsed superseded siblings, and a paged roster. Y §4 pages branch lanes and switches wide comparisons to a list, but leaves Graph fan-in unbounded. Both correctly keep `/tree` rewinds out of review by default: 92.2% of inactive arms last at most a minute, and all ten largest Goal cones contain shared blockers (`gt-usage.md` §§1.3, 2.1, 2.4).
- X §2 G3/§5c expresses dependency chains better than Y §5c’s suggestion to add a blocker after both workers have started. But X’s `task auto` only authorizes dispatch; it does not start `mu next` or carry prerequisite patches into a dependent worktree. Neither walkthrough fully wires the dependent-worker loop (`gt-capabilities.md` §3; `mu/src/cli/tasks/wire.ts:511–524`; `mu/docs/guide/dispatch.md:256–275`).

STEAL:
1. Y §3–4: Compare explicit artifacts against their recorded bases, with per-drop reasons and conflict resolutions.
2. X §4: Put review readiness on the pinned Goal and in Next as soon as results are available, independently of transcript return.
3. Y §2, “Routes and write order”: Record the decision before side effects, then show failed or retryable effects separately from acceptance.

FATAL: Both fail as written. Y §2 G10/§3/§6 treats a merger’s `CLOSE:` SHA as exact landing evidence; X §5a/§5c closes the Goal after sending an integration request, without confirming it landed. The merger explicitly never pushes, and `--if-ready` checks blockers and their checks, not the target ref (`mu/skills/mu/recipes/merge.md:15–24`; `mu/src/tasks/lifecycle.ts:335–349`). X §2 G6 also assumes stdin support that does not exist: `--why -` and `--evidence -` pass literal dashes through (`mu/src/cli/tasks/lifecycle.ts:46–65`). Y §2 G7/G12 instead passes prose in argv, contrary to brief hard rule 1.

### 2v4 (X = attempt 4, Y = attempt 2)

SCORES X: c1=3 c2=4 c3=2 c4=3 c5=4 c6=3 weighted=37
SCORES Y: c1=2 c2=3 c3=2 c4=2 c5=4 c6=3 weighted=30
WINNER: X (attempt-4-boring-minimal.md) margin=7
CLOSE: no
WHY:
- X §§2, 5(a) gives users a real whole-session fork today without turning each chat experiment into a blocker. Y G1 gives alternatives durable Goal membership, but its first slice starts fresh workers from briefs rather than forking conversations. That trade-off matters when most `/tree` arms are short corrections, not parallel work (`gt-usage.md` §1.3). X still owes an explicit Goal attachment step: its unbound spawns do not enter the current Goal fork index (`mural/src/server/goals.ts:256-266`).
- Y G3/G5 models diamond dependencies and orders the merge picks; X §5(c) only demonstrates four independent workers. Y better fits the largest measured Goals, all ten of which contain diamonds (`gt-usage.md` §2.4), but its walkthrough strands the dependent workers: `task auto` requires `--cli` and authorizes dispatch rather than performing it. A `mu next` executor still has to run (`mu/src/cli/tasks/auto.ts:38-41`; `mu/docs/guide/dispatch.md:259-274`).
- Both correctly make completed research reviewable without waiting for chat delivery and fix the wake-pointer false positive (X §§4–6; Y G4, §§4–6). That matters because 26.4% of issued calls never settled and 47.4% of completed live calls had no verdict (`gt-usage.md` §§3.1–3.2). Y’s synthesis request sends task IDs, not results; X’s digest is more useful, but its receipt claims more than the digest actually delivers. The existing reader already illustrates why that distinction matters (`mural/src/server/adapters/session/pi-jsonl.ts:162-178`).
- Both improve on legacy `ACCEPT:` prose with an explicit kept/dropped/rationale review note (X §§2–4; Y G6, §3; `gt-capabilities.md` §§3, 5). X’s separate Decide and Close actions make partial progress easier to inspect. Y’s bundled close is riskier and its purported stdin flags do not work: `--why -` and `--evidence -` are passed through literally, so the close note can say `CLOSE: -` (`mu/src/cli/tasks/lifecycle.ts:49-65`; `mu/src/tasks/lifecycle.ts:394-403`).
- X §4’s two pinned comparison columns and Y §4’s paged, failure-first roster both suit waves with a p90 of 8 and a maximum of 77 (`gt-usage.md` §2.1). Y’s bounded topology also handles large cones better than relying on sibling lists alone, but its claim that `buildGoal` is already `O(cone)` is false: it filters the input graph and scans delegate rows outside the cone (`mural/src/server/goals.ts:128-154`).
- X §§6–8 asks for a narrower first fork bridge than Y §§6–8, which bundles multi-harness launch and live navigation, then adds a join transaction and a wave-batch API. The missing surface is the launch/control bridge, not entry forking in pi itself: stock RPC already forks before a user entry, and the extension API can fork through an entry or navigate the live tree (`gt-capabilities.md` §1; `/usr/local/bin/pi_cli/docs/rpc-commands.md:610-615`; `/usr/local/bin/pi_cli/docs/extensions.md:1383-1411`).

STEAL:
1. X §4: Keep the docked comparison rail with two pinned candidates and a keyboard path from evidence to decision.
2. Y G3/G5: Keep explicit diamond dependencies and the ordered, SHA-pinned merge proposal. Require observed landing before closing an integration Goal.
3. Y §§3–4: Keep review-note decisions and explicitly partial wave review even when no transcript return exists. Preserve the exact kept and dropped references through pruning.

FATAL: Both have release-blocking receipt defects. X §§2–3 and its mockup (`attempt-4-boring-minimal.html:311-316,516-522`) mark an entire wave returned after sending a digest whose header names four calls and whose body contains only three results. A send log records the message transport, not per-call delivery (`mu/src/agents/transport.ts:38-67`). Y §§5(a), 5(c) closes the parent immediately after sending a landing request; X §5(c) likewise closes after the merge worker gates its own tip, without observing that tip on the target. `--if-ready` checks closed blockers and answered checks, not Git landing (`mu/src/tasks/lifecycle.ts:227-252`); the merge recipe requires the orchestrator to land the gated tip separately (`mu/skills/mu/recipes/merge.md:14-25`). X wins the comparison, but neither should ship those paths as written.

### 2v5 (X = attempt 2, Y = attempt 5)

SCORES X: c1=4 c2=3 c3=4 c4=4 c5=4 c6=5 weighted=48
SCORES Y: c1=3 c2=4 c3=5 c4=3 c5=4 c6=4 weighted=45
WINNER: X (attempt-2-task-first.md) margin=3
CLOSE: yes
WHY:
- **c1, goal-loop speed.** X ships the whole loop in Slice 1 using CLIs that exist today. Fork `f` makes N tasks with workers in worktrees, `J` opens Join Review, and one `Cmd+Enter` writes the superseded closes, the `JOIN [v1]` `--review` receipt and the `--if-ready` parent close (§2 G6, §8). Next gets `join_ready`/`wave_ready` cards, which suit the fact that 26.4% of calls never settle back into the caller (gt-usage §3.2). Y's Join Review is read-only until D1 lands ("draft, not recorded", "lost on reload", §2–3). Its task outcomes are a separate per-action checklist, and its exact prompt fork is disabled until F1. Y has the cleaner end state; X gets there faster today.
- **c2, chats and tasks unified.** Y's `CandidateRef` covers `thread | task | delegate | wave` (§3 D1), so a chat fork never has to become a task. X's thesis turns every fork into `work` tasks, and it admits the "speculative pollution" cost (§9). It does keep `/tree` rewinds out of mu, which fits the 98.9% correction pattern (gt-usage §1.3).
- **c3, honesty.** Both keep available / `⇠` returned / accepted separate and fix the wake-pointer and singular `call_id` reader bugs (gt-capabilities §5). X refuses to draw `⑂` for its brief-seeded fork. Y is stricter: it labels the whole-session fallback "fork point unknown", shows legacy `ACCEPT:` notes as untyped, and separates integration "proposed / reported" from "Git verified". Each has a defect:
  - X passes `--why -` and `--evidence -` to `mu task close`, but those flags don't read stdin (`mu/src/cli/tasks/lifecycle.ts:31-75`, `wire.ts:405-430`), so the note would literally be "-".
  - X calls `mu task auto` without the required `--cli` (`wire.ts:516`).
  - Y registers UI-launched waves with `--caller pi:UUID` without saying whose session that is (walkthrough B starts from the Goal page, not a thread). That misattributes the call. X uses `mural:<ws>/<parent>`, and the free-text caller allows it (`mu/src/cli/delegates.ts:159-160`).
- **c4, upstream realism.** Y's asks are tighter: F1 is pi-only, W1 is a small batch-register, D1 is one new synced entity. But D1 gates all of Y's join value. X's asks are bigger: Ask 1 bundles fork for three harnesses plus a ctl `navigate`, and Ask 2 needs sync v3. However, every X ask only upgrades a gesture that already works, which is what "a useful slice before any land" asks for. Y's whole-session fallback via `--command 'pi --fork …'` is a real passthrough (`mu/src/agents/spawn.ts:543-560`).
- **c6, join quality.** X's `JOIN [v1]` records target, mode, kept refs with SHAs, dropped refs with substates, and rationale. Dropped work is preserved with `agent close --keep-branch` (`agent-close.ts:290`), and an atomic `mu task join` replaces the note later. Y's D1 is the better long-term record: append-only, validates that kept ∪ dropped equals the candidate set, and supports `supersedes`. But Y has no join record at all before D1, despite gt-usage §3.3 (880 prose `ACCEPT:` notes against 4 typed review notes).
- **c5, scale.** Tied. Both fold or collapse dropped candidates, page rosters and keep the 16/24 → 25/40 topology budgets. X also keeps the sub-minute `/tree` arms out of `mu.db` entirely (zero task rows).

STEAL:
1. Y §3 / §7 D1: the typed Decision Set. Its candidates can be thread, task, delegate or wave; it is append-only with `supersedes`, requires a rationale, and validates kept ∪ dropped = candidates. Use it as the final join record, so chats and tasks share one join model.
2. X §2 G6 / §3: the Slice-1 `JOIN [v1]` `kind=review` note grammar (kept, dropped with substate, SHA, rationale), written together with `--as superseded` closes and `--keep-branch` cleanup in one Join Review commit. This is the honest degraded mode before the typed record lands (fix the stdin bug).
3. X §4 Next `wave_ready` / `join_ready` cards and the FocusBar `[J · n/N available]` pill, combined with Y §4's three independent evidence columns (`available` / `⇠ exact` / `accepted by DECISION`) and its "integration proposed / reported" states. Y's pi-only F1 (`--fork-session --fork-entry --fork-position`, returning a receipt) should replace X's broad Ask 1.

FATAL: none. No raw SQL, no harness-file writes, no fabricated joins in either attempt. X's `--why -`/`--evidence -` argv bug and Y's unspecified `--caller pi:UUID` attribution are fixable defects, not hard-rule violations.

### 3v4 (X = attempt 3, Y = attempt 4)

SCORES X: c1=3 c2=4 c3=1 c4=3 c5=3 c6=4 weighted=36
SCORES Y: c1=4 c2=3 c3=3 c4=3 c5=4 c6=3 weighted=40
WINNER: Y (attempt-4-boring-minimal.md) margin=4
CLOSE: no
WHY:
- **Goal-loop speed:** Y §§2, 4–5 keeps comparison docked and makes merge dispatch optional. X §2 G10 saves a confirmation for task-backed work, but its prescribed `--blocked-by <kept…>` cannot take the session or commit refs kept in §5(a). Those edges require existing same-workstream tasks (`gt-capabilities.md` §3; `mu/src/tasks/edit.ts:111-124`).
- **Chats and tasks:** X §§2–4 gives all three workflows a common review model without creating a task for every chat fork. Its `BRANCH` note also gives the group a durable home. Y §§2–3, 5(a) assumes unbound fork children will appear under the pinned Goal, but records neither Goal membership nor the launch group; today's projection only considers sessions already touching the Goal (`gt-capabilities.md` §5; `mural/src/server/goals.ts:256-266`).
- **Return honesty:** Both §6s correctly separate wake pointers from delivery, fixing the existing reader (`mural/src/server/adapters/session/pi-jsonl.ts:153-179`). Y §5(b) offers explicit recovery for missing answers, where X §5(b) disables Return despite partial delivery. That matters with 26.4% never settling (`gt-usage.md` §3.2). Y's mockup still turns a partial digest into a wave-wide receipt; only answers actually included in the observed entry should count (`attempt-4-boring-minimal.html:516-522`).
- **Upstream realism:** X §§7–8 has six asks but smoke-gates its launch passthrough; Y §§6–8 has four but overstates day-one completeness. Stock pi forks a session, not a selected entry, and `mu delegates run` is a foreground runner, not a restart-safe wave service (`gt-capabilities.md` §§1, 3; `/usr/local/bin/pi_cli/docs/cli.md:93-109`; `mu/src/cli/delegates.ts:248-265,489-493`).
- **Scale:** Y §4's fixed two-up comparison, filterable roster, and inactive-arm folding fit eight-call waves, 77-call outliers, and sub-minute rewinds (`gt-usage.md` §§1.3, 2.1). X §4 sensibly pages lanes, but switching from four columns to one Peek makes comparisons harder just as groups get wider.
- **Join quality:** X §§3–4 records a result artifact, a reason for each drop, and conflict resolutions; Y §§3–5 records kept and dropped refs but relies on one overall rationale. Y better distinguishes patch-match evidence from ancestry, but §5(c) still skips the orchestrator's push before closing. A gated worker tip is not a landed tip, and `--if-ready` does not check Git (`gt-capabilities.md` §3; `mu/skills/mu/recipes/merge.md:17-24`; `mu/src/tasks/lifecycle.ts:228-250`).
STEAL:
1. Y §4: Docked two-up Compare drawer with a filterable index and keyboard pinning.
2. X §§2–3: One durable launch-group record naming the base, intended children, and their individual outcomes.
3. X §§3–4: An explicit result artifact, per-drop reasons, and recorded conflict resolutions.
FATAL: X §2 G10 and §§3, 6 treat a merger's `CLOSE:` SHA alone as proof of landing. That fabricates a landing receipt: the recipe explicitly forbids the merger from pushing and requires a separate orchestrator fast-forward (`mu/skills/mu/recipes/merge.md:17-24`; `gt-capabilities.md` §3).

### 3v5 (X = attempt 5, Y = attempt 3)

SCORES X: c1=3 c2=4 c3=3 c4=2 c5=3 c6=4 weighted=38
SCORES Y: c1=4 c2=4 c3=5 c4=4 c5=4 c6=5 weighted=52
WINNER: Y (docs/design/fsj-tournament/attempt-3-git-model.md) margin=14
CLOSE: no
WHY:
- **End-to-end goal-loop speed & workspace isolation (c1):** X (§2, §5.A, §7 F1) spawns 3 parallel bug-fix conversation forks via `mu agent spawn` without `--worktree`, putting all 3 agents into the same `cwd` (`mu/src/agents/spawn.ts:294-296`) where they clobber each other's files and tests—invalidating §5.A step 5's independent patch/test comparison—and collides `f` on Graph with Fit (`mural/src/client/components/ShortcutHelp.tsx:33`). Y (§2 G1/G3, §5a) pairs `pi --fork <parent.jsonl> --session-id <uuid>` (`pi-docs/cli.md:97-107`, `sessions.md:23`) with `--worktree --root <repo> --from <sha>` (`mu/src/cli/agents.ts:1187-1193`), warns on uncommitted parent files, and sequences `MERGE` note + branch drops + `merge_<g>` recipe spawn in one `w` gesture (`G10`), losing a point only because `G5`'s default wave split round-trips prose through a live orchestrator turn (§2 G5, §5b).
- **Slice 1 usability & upstream realism (c4):** X (§3, §7 D1, §8) leaves Join Review **read-only** with modal-only state lost on reload across Slices 1–3 until a new synced `DecisionSet` table/CLI/SDK lands in Slice 4, and asks `mu` CLI (`F1`) to run pi SDK entry surgery even though `@earendil-works/pi-coding-agent` is only an optional peerDependency (`mu/package.json:93`). Y (§3, §7 U1–U6, §8) ships the complete fork → review → merge → close loop in Slice 1 today over `mu task note` (`mural/src/server/actions.ts:320-332`), and targets tight existing seams: `pi --fork-at` (`U1`), `mu task note`'s existing hidden `--kind` option (`mu/src/cli/tasks/wire.ts:212`, `U4`), `releaseWorktree`'s already-computed `keptBranch` (`mu/src/worktree.ts:337,688`, `U3`), and `mu/extension/mu-run.ts` env propagation (`gt-usage.md §4`, `U5`).
- **Forensic honesty against ground truth (c3):** X (§2 row 4) runs `mu delegates register CALL --caller pi:UUID` from Goal, Thread, or Next UI actions—contradicting `gt-capabilities.md §5` ("Do not attribute the UI writer to the thread simply because the action was opened there"), fabricating `ops.actor = 'pi:UUID'` (`mu/src/delegates.ts:311`), and failing on threadless Goal/Next questions (`mu/src/cli/delegates.ts:151-152`)—while overlooking that `pi --fork` reopens the file's last entry rather than a non-tail rendered leaf (`gt-capabilities.md §1`). Y (§3, §6, §8) refuses `G1` on leaf mismatch, marks `--fork` `parentSession` (`pi-docs/session-format.md:72`) and `--caller mural:<host>` UNVERIFIED, fixes all three `mural/src/server/adapters/session/pi-jsonl.ts:130-165` gaps (wake-only pointers, singular `details.call_id`, and `51.1%` `codemode` fan-outs from `gt-usage.md §2.2, §3.2`) plus reversed placement labels (`gt-capabilities.md §5`), and separates `accepted` from `landed` via read-only `git cherry` (`gt-usage.md §3.4`: 64.3% patch-equivalent).
- **Reviewable join quality & preserved code evidence (c6):** X (§3, §4, §7 D1) stores `kept`/`dropped` refs with one shared `rationale` string, leaving no typed pointer to the combined synthesis artifact (§5.B) and no conflict record. Y (§2 G7/G10, §3, §4, mockup) records `base` (`session@entry` + `commit`), `kept` refs, required **per-drop reasons**, typed `conflicts` (`exact | inferred | user`, proactively flagging dashed same-file overlaps via read-only `git diff` matching `mural/src/server/worktree-diff.ts:20-31` and blocking `w` until resolved), an explicit `result` ref (`SYNTHESIS` entry or `merge_<g>` task), and keeps dropped worker commits inspectable on `mu/<ws>/<agent>-<sha12>` via `mu agent close` preview/`--if` (`mu/src/cli/agent-close.ts:95-135`, `mu/src/worktree.ts:688`).
- **Unification & scale trade-offs (c2, c5):** Y (§1.5, §3, §4) handles `gt-usage.md §1.3` scale (`98.9%` 1-turn `/tree` rewinds, `p50 = 5.9s`) by keeping `⎇` in thread reflog, pre-assigning `--session-id` so `mural/src/server/goals.ts:256-266` needs no fleet scan over ~4.7k sessions, and batch-pruning empty arms (`G8`), but stretches git `merge`/`conflict` (`⊕`/`≠` added to `graph-spec.md §2 Q5`) over verdictless research waves (`47.4%`, `gt-usage.md §3.1`) and 99.8% linear repos (`gt-usage.md §3.4`). X (§2, §4) more cleanly separates disjunctive `hypotheses` (`A/B/C`, closed `--as superseded` matching 419 tasks in `gt-usage.md §3.3`) from conjunctive `parts` (`1/2/3`) without adding `⊕` nodes to the `16/24` topology strip budget (`graph-spec.md §2 Q1`).
STEAL:
1. **Worktree-isolated chat forks with pre-assigned `--session-id`, dirty-cwd warning, and leaf-mismatch guard** (Attempt 3 / Y, §2 G1/G3, §5a, §6): Launch chat forks in `--worktree --root <repo> --from <sha>` with `pi --fork <parent.jsonl> --session-id <uuid>` (and `U1`/`U2` for arbitrary entries), giving parallel bug-fix forks isolated code trees, O(1) child lookup without session-fleet scans, and protection against silent wrong-branch forks when the rendered leaf differs from the JSONL tail.
2. **Rich join receipt with per-drop reasons, proactive/typed conflict resolution, explicit result ref, and `landed` (`git cherry`) distinct from `accepted`** (Attempt 3 / Y, §2 G7/G10, §3, §4, §7 U3/U4): Keep `available`, `returned ⇠`, `accepted`, and code-only `landed` (`git cherry` patch-equivalence + `listWorktrees` / `U3` kept `mu/<ws>/<agent>-<sha12>` refs) strictly separate, ship structured note receipts in Slice 1 upgraded via `mu task note --kind` (`U4`), and surface dashed inferred same-file overlaps (`mu task block` offer) before workers collide.
3. **Explicit `hypotheses` (`A/B/C`) vs `parts` (`1/2/3`) split framing and table-first Join Review without git-merge vocabulary overload** (Attempt 5 / X, §2, §4, §5.B/C): Distinguish disjunctive alternatives (`pick` / close losers `--as superseded`) from conjunctive subtask decompositions (`combine` parts) at split time, render Join Review as a dense virtualized comparison table + docked Peek (`e`) at all sizes, and bracket candidate sets on the topology strip without spending node budget on extra `⊕` nodes.
FATAL: none

### 4v5 (X = attempt 4, Y = attempt 5)

SCORES X: c1=4 c2=3 c3=4 c4=5 c5=4 c6=4 weighted=48
SCORES Y: c1=3 c2=4 c3=5 c4=3 c5=4 c6=5 weighted=47
WINNER: X (attempt-4-boring-minimal.md) margin=1
CLOSE: yes
WHY:
- **Goal-loop speed (c1).** X ships the whole loop with no upstream changes (§8 Slice 1): fork, split into subtasks or a wave, compare in the drawer, return with `R`, accept with `a`, merge handoff with `m`, close with `C`. Its accept is a structured `mu task note --review` (kind `review` shipped in mu 5.7.0, gt-usage §3.3). Y's Slice 1 has a read-only Join Review whose selection is "draft, not recorded" and lost on reload (§3, §8). Y cannot record a join until D1 lands, and its walkthrough A assumes both F1 and D1. Y's loop also needs more steps: J, 1/2/3, Space, rationale, apply outcomes, m, r, close.
- **Unifying chats and tasks (c2).** Y's `CandidateRef` (thread / task / delegate / wave) in a Decision Set (§3 D1) gives chats and tasks one join model without forcing chats into tasks. X admits its seam (§9): forks, the Outline and the Wave Roster are three separate lists, unified only at the Compare drawer and the review note.
- **Honesty (c3).** Y is consistently careful:
  - Claude/Codex stay coarse because only their SDK / app-server can fork at a turn (gt-cap §2).
  - It reports partial wave registration as `5/8 registered`.
  - It says "integration reported · mu close receipt", never "merged".
  - It never upgrades a missing return by reading the delegate task directly.

  X has a few overclaims:
  - Walkthrough (a) step 4 says the 3 `⑂` forks appear on the Goal in Slice 1. But `goals.ts:256-262` only collects sessions that touch the cone: delegate callers, node bindings, and agents with a cone `taskKey`. X's fork spawns pass no `--task`, so they would not show up, and Slice 1 lists no indexing fix for this.
  - It marks Return "100% honest on day one".
  - It gives parsed prose `KEPT:` headers an `entity · durable` receipt.

  X's other read-side claims hold. The wake-pointer false positive at `pi-jsonl.ts:~159` is real, and showing `git cherry` patch-matches dashed is correct.
- **Upstream realism (c4).** X's commands check out:
  - `--next-free`, `--attempt`, `--command` and `--send` exist on `agent spawn` (`mu/src/cli/agents.ts:1182-1226`).
  - `delegates register` takes `--caller`, `--wave`, `--record` and `--workspace` (`mu/src/cli/delegates.ts:430-447`).
  - `close` takes `--as` with `--why` (`wire.ts:408-416`).
  - `agent send` reads `-` from stdin (`agents.ts:1258`).

  X's 4 asks are small. Ask 3 bundles the sync v3 that graph-spec Q4 already planned. Y's D1 is a new synced mu entity with its own CLI and SDK, and its F1 is a moderate mu-side bridge to the pi SDK. Y also gates its core join on D1.
- **Join quality (c6).** Y's target record is best:
  - append-only, with `supersedes:` on reopen
  - validates that kept ∪ dropped equals the candidate set
  - requires a rationale
  - keeps proposed / reviewed / reported integration states separate

  It also matches graph-spec Q4's planned "separate return / accept records". X's review header records DECISION / KEPT / DROPPED / COMMIT / RATIONALE today, plus optional `--as superseded` closes, but it is unvalidated prose until Ask 3.
- **Scale (c5) is even.** X has an index rail with filters, folds `/tree` arms of 60 s or less (92.2% of inactive arms, gt-usage §1.3), and adds an `answered ●` bucket for the 47% of delegates with no verdict. Its 2-up compare is slow for waves of 20. Y has a dense comparison table, collapses dropped candidates and adds scale replays, but is vaguer on how it renders.

STEAL:
1. Y §3/§7 (D1): the Decision Set candidate grammar `thread:<s>[@entry] | task:<ws/id> | delegate:<call> | wave:<caller>/<ws>/<label>`, with kept∪dropped = candidates validation, required rationale and `supersedes`. Use it as the target shape for X's Ask 3.
2. X §2/§3/§6 (Accept `a`): today's join as a structured `mu task note --review` (DECISION / KEPT / DROPPED / COMMIT / RATIONALE), plus optional `close --as superseded --why`, with legacy `ACCEPT:` shown as unstructured prose. This gives a durable join in Slice 1 that upgrades in place later.
3. Combine two merge pieces:
   - **From Y §2:** "Propose a worktree integration", meaning a join task created with `--blocked-by <units> --blocks PARENT` and kept proposed / reviewed (`--review`) / reported as separate states.
   - **From X §3/§4 (Merge handoff `m`):** read-only git badges: solid for an ancestor of the target branch, dashed for a `git cherry` patch-match.

FATAL: none. Neither attempt uses raw SQL, writes harness session files or fabricates a join. One minor shared issue: both register mural-launched waves with `--caller pi:<uuid>`. That attributes the calls to a pi session that did not issue them, so it should be labelled or fixed with a mural caller identity.
