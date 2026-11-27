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

## Round 2: swapped-order re-judges of the close pairs (all `claude-opus-5-5`)

| Pair | Round 1 | Round 2 (swapped) | Aggregate |
|---|---|---|---|
| 1v2 | 1 chat-first 45–43 | 2 task-first 46–45 | 1 +1 (tie) |
| 1v4 | 4 boring-minimal 50–47 | 4 boring-minimal 48–47 | 4 wins both |
| 2v5 | 2 task-first 48–45 | 2 task-first 46–43 | 2 wins both |
| 4v5 | 4 boring-minimal 48–47 | 5 question-first 50–46 | 5 +3 (split) |

**Final ranking:** 1st **attempt 4 boring-minimal** (clear wins over 1, 2, 3; split with 5), 2nd **attempt 1 chat-first** (clear wins over 3, 5; tie with 2; loss to 4), 3rd **attempt 2 task-first** (clear win over 5; tie with 1; losses to 3, 4), 4th attempt 3 git-model (2 wins; one FATAL for parsing a prose grammar out of untyped notes), 5th attempt 5 question-first (no clear win, but its typed `DecisionSet` join record is the judges' consistent top "steal" for join quality).

**Finalists for Stage 2 refutation:** attempts 4, 1 and 2. Carried as steals into the council: attempt 5's `DecisionSet` (typed candidates thread / task / delegate / wave, kept ∪ dropped = candidates, required rationale, `supersedes`), attempt 3's durable closed-worker branches (`mu agent close` keeps unmerged commits on `mu/<ws>/<agent>-<sha12>`).

**Cross-cutting defects the judges found (apply to every finalist):** a merger's `CLOSE:` SHA is not proof of landing (merge recipe forbids the merger from pushing); a wave counts as returned only for the answers actually in the delivered entry; mural-launched waves must not claim `--caller pi:<uuid>`; fork children need explicit Goal membership; `mu task close --why -` / `--evidence -` do not read stdin; `mu task auto` needs `--cli` and only authorises a later `mu next`.

## Round 2 judge reports

### 1v2 swapped (X = attempt 2, Y = attempt 1)

SCORES X: c1=4 c2=3 c3=4 c4=4 c5=4 c6=4 weighted=46
SCORES Y: c1=3 c2=4 c3=5 c4=3 c5=4 c6=4 weighted=45
WINNER: X (attempt-2-task-first.md) margin=1
CLOSE: yes
WHY:
- **Goal-loop speed (c1).** X gives a fast path for the whole loop before any upstream change. You fork with `f` into N task arms running in worktrees (§2 G1), launch a wave with `w` (G4), then use `J` for Join Review, `m` for a `merge_<parent>` task, and close with `--if-ready`. The CLI surfaces I checked exist. `mu agent spawn` has `--next-free`, `--worktree`, `--task`, `--attempt` and `--send` (`mu/src/cli/agents.ts:1174-1233`). `mu delegates register` takes `--caller` as free text plus `--wave`, `--record`, `--label`, `--workspace` and `--text -`, and `run` is a mux-free runner (`mu/src/cli/delegates.ts:430-512`, `:159`). Y's no-upstream path makes you repeat `/fork` by hand in the pane, ask the caller to delegate, and paste returns as packets (§2, §5A/B). That path is honest but slow. Y only becomes fast after asks #1–#3 land.
- **X's "works today" claims have real but fixable defects.** X pipes `--why -` and `--evidence -` through stdin, but `mu task close` does not read stdin for those flags (`mu/src/cli/tasks/lifecycle.ts:31-67`, `wire.ts:358-361`), so it would store a literal "-". Y gets this right with a compact `--evidence=review:REF,tip:SHA`. `--keep-branch` only applies to remote worktrees (`agent-close.ts:289-292`). `mu task auto` needs `--cli` and only authorises a later `mu next` (`wire.ts:511-518`), and nothing in X runs `mu next`. Join Review uses `k` for both move-up and Keep, which breaks hard rule 4's `j`/`k`. Reissue from mural is also wrong: `mu delegates reissue` refuses outside the pi session (`delegates.ts:518-521`). None of these is fatal, but they cost X on c3.
- **Chats and tasks unified (c2).** X makes conversations "views onto tasks". It auto-seeds a Goal task on unbound threads (§1), and every fork mints `mu` tasks. X keeps `/tree` corrections local, which matches the 98.9% rewind fact, but this still pushes chats into task shape, which the brief says not to do. Y keeps forks taskless and uses Promote only when work becomes an obligation (§1, §2). One review sheet covers prompts, waves and task fan-ins (§4), so Y has the better single mental model.
- **Honesty (c3).** Both keep available, returned (`⇠`) and accepted separate, and both fix the wake-pointer and singular `call_id` reader bugs (GT capabilities §5). X labels slice-1 forks `brief_seeded`, never as a fake `⑂` (§6). Y is stricter. A `branch_summary` that only names a call ID in its text counts as inferred, not a `⇠`. A requested wave size N is "intent, not proof". Y also refuses to rebuild typed joins by regex (§3, §6). Neither attempt contradicts the ground truth.
- **Upstream realism (c4).** X's slice 1 is already useful: worktree task-forks, waves launched from mural, Join Review with superseded-closes, and merge tasks. Its asks are fewer, but Ask #1 is large (a fork bridge across pi, Claude and Codex, plus ctl navigate) and Ask #2 bundles sync v3. Y's asks #1–#3 are small, scoped to pi and independently shippable, but Ask #4 (workflow receipts plus sync v3) is broad. Y's slice 1 is thin for chats and only solid for task split and worker dispatch.
- **Join quality (c6) is a tie at 4, for different reasons.** X records the drops as lifecycle changes: `close --as superseded` works on a task that is already CLOSED/done (`mu/src/tasks/lifecycle.ts:336-340`). It adds a structured `JOIN [v1]` review note with kept and dropped items, SHAs and rationale, and keeps the branches of dropped worktrees. Y records a reason for every keep, drop or defer, freezes the excerpts it cites, marks results "new since review", supersedes decisions instead of overwriting them, and records merge plans and results as source→landed SHAs "reviewer-attested" rather than derived from ancestry. But until Ask #4 lands, Y's record is only a prose review note.
STEAL:
1. X §2 G4 + §4 Next: launch delegate waves straight from mural with `mu delegates register --wave --record` and a bounded `mu delegates run` pool, and add `wave_ready` / `join_ready` Next cards driven by availability in `mu.db`. This works today and stays separate from return.
2. X §2 G5/G6: Join Review closes dropped arms with `task close --as superseded|rejected --why` (passed as argv, not stdin), writes a structured review note on the parent, closes the parent with `--if-ready`, and creates a `merge_<parent>` task per mu's merge recipe, plus a read-only `git cherry` check of patch equivalence.
3. Y §4 review sheet + §7 Ask #2: keep, drop or defer per row with a reason for each, pinned excerpts, "new since review", decisions superseded rather than overwritten, and a checked `agent return` that validates the expected leaf. Also keep investigation forks taskless so the DAG holds only obligations.
FATAL: none

### 1v4 swapped (X = attempt 4, Y = attempt 1)

SCORES X: c1=4 c2=4 c3=4 c4=4 c5=4 c6=4 weighted=48
SCORES Y: c1=3 c2=4 c3=5 c4=3 c5=4 c6=5 weighted=47
WINNER: X (attempt-4-boring-minimal.md) margin=1
CLOSE: yes
WHY:
- **Loop speed.** X wins c1 because its whole loop runs in slice 1 with single-key verbs: `f` with N prompt lines, `s` with a Delegate-wave tab, `v` Compare, `a` Accept, `m` merge handoff, `C` close (X §2, §5a–c). I checked that its "today" commands exist:
  - `mu delegates register` takes `--caller/--text -/--label/--model/--workspace/--timeout/--wave/--record`, and `run` exists (`mu/src/cli/delegates.ts:430-494`).
  - `task close` takes `--as/--why/--if-ready` (`mu/src/cli/tasks/wire.ts:405-430`).
  - `agent spawn` takes `--command/--worktree/--from/--next-free/--send/--attempt` (`mu/src/cli/agents.ts:1182-1226`).
  - `--command "pi --fork <id>"` still counts as a ctl-speaking pi spawn, because `speaksMuCtl` is true when `cli === "pi"` (`mu/src/harnesses.ts:527-531`).
  - `pi --fork <path|id>` forks into the launch cwd (`pi-docs/cli.md`, Sessions).

  Y's day-one paths are manual: a pane jump plus a human `/fork` three times, and "Ask caller to delegate" by prose (Y §2, §5A–B). Its fast path also routes through `;` plus typing an action label.
- **Upstream realism.** X has four narrow asks (X §7): a pi `--fork --at` flag, `MU_ACTOR_*` env in `mu-run.ts` (which directly closes the 0/44 `delegate.register` gap in GT usage fact 8), `--review` structured fields bundled into the already-approved sync v3 (graph-spec Q4), and `wave_summaries`. Y's #2 (new ctl `return` op), #3 (new ctl `delegate_wave` plus a CLI verb) and #4 (`mu workflow record` with eight typed record kinds) are each bigger contracts. Y's #1 has a real strength: it reuses pi's shipped RPC `fork {entryId}`, so pi itself needs no change (GT capability fact 1).
- **Honesty.** Y wins c3. It keeps "8 issued · 8 results · 6 returned · decision not recorded" separate (Y §4). It refuses to count a generic send or pasted prose as a receipt (Y §6, #2). It treats a call ID found in `branch_summary` free text as inferred, which matches gt-capabilities §5 ("matched by call-ID text"). It refuses to rebuild typed joins by regex (Y §3). X has several soft spots:
  - It counts a `branch_summary` call-ID text match as a durable return (X §3).
  - It shows a prefix-recognised `[mural-return]` `mu agent send` as a durable `⇠`.
  - It promotes a parsed `KEPT:` header in a review note to a solid "accepted" badge.
  - It calls returns "100% honest on day one" (X §6).
  - Walkthrough (a) has the taskless forks appear on the Goal page, but the Goal only scans delegate callers, node bindings and assigned agents (gt-capabilities §5 ⑂), and X doesn't name the mural index this would need.

  X does label whole-session fork degradation clearly ("copies full history") and fixes the wake-pointer false positive at `pi-jsonl.ts:162-165`.
- **Join quality.** Y's review sheet records keep/drop/defer per row, each drop or defer with a reason. A later decision supersedes the earlier one rather than overwriting it. "New since review" rows must get a disposition. Merges get separate `Plan`/`Landed` records with original→landed SHAs, attested by the reviewer (Y §3, §4). X's `--review` header (`DECISION/KEPT/DROPPED/COMMIT/RATIONALE`) plus optional `close --as superseded --why` is durable and matches today's linear notes-based joins (GT usage fact 6). It has one shared rationale and no per-item reasons.
- **Unification.** It's a tie. X uses the same verbs on `◖` and `▭` (a task fork is an alt task with `FORK-OF:`), plus one Compare drawer. It honestly admits the three-list seam (Forks / Outline / Wave Roster, X §9). Y anchors one review sheet on either the asking prompt or the parent task key, and keeps the task DAG for real obligations only. Neither forces chats into task shape or tasks into chat shape.
- **Scale.** Both handle it about equally. X has a filterable index rail for 5–77 rows, folds inactive `/tree` arms that lived ≤60 s, and adds `dropped (N)`. Y pages 10 rows at a time, pins two previews, shows one Next item per fan-in, and avoids per-render session scans.
STEAL:
1. X §4/§2 "Compare drawer + Delegate-wave tab": a docked, failure-first index rail with 2-up pinning, starring that pre-fills `KEPT:`/`DROPPED:`, and `mu delegates register` + bounded `run` so mural can launch a wave today.
2. Y §4 "Join review" + §3 `Decision`: a disposition and reason for every row (keep/drop/defer), "new since review" rows that must be decided, a supersede-don't-overwrite rule, and separate `Plan`/`Landed` merge receipts marked reviewer-attested.
3. Y §7 #1: `mu agent spawn --fork-session SID --before-entry USER` built on pi's existing RPC `fork {entryId}` in an isolated opener, with a journaled idempotent request ID, so turn-level forks need no pi change. Ship it alongside X Ask 2's one-line `mu-run.ts` provenance fix.
FATAL: none

### 2v5 swapped (X = attempt 5, Y = attempt 2)

SCORES X: c1=3 c2=4 c3=4 c4=3 c5=4 c6=4 weighted=43
SCORES Y: c1=4 c2=3 c3=4 c4=4 c5=4 c6=4 weighted=46
WINNER: Y (attempt-2-task-first.md) margin=3
CLOSE: yes
WHY:
- **Goal-loop speed today.** In X, most of the loop only works after upstream changes. Walkthrough A step 3 needs F1, and step 6 needs D1. §3 says that "before D1, candidate selection lives only in the open modal and is lost on reload". So in slice 1 X can compare but cannot record a decision. Y's slice 1 (§8) covers the whole loop with CLIs that exist today:
  - G1 forks with `task add --blocks` plus per-arm `agent spawn --task --worktree --send -`. `--next-free` and `--task` exist (`mu agent spawn --help`).
  - G6 does the join in one `Cmd+Enter`: losers closed as superseded, agents closed, a JOIN note written, then `--if-ready`.
  - Next gets `join_ready`/`wave_ready` cards.
  This is the main reason Y wins c1 and c4.
- **Join quality: X's design is better, Y's ships sooner.** X's D1 (§7) is append-only, validates that kept plus dropped equals the full candidate set, requires a rationale, and supports `supersedes` for reopening. That beats Y's `JOIN [v1]` grammar inside a `--review` note (§3). But Y's record exists in slice 1 and names the kept SHAs and sessions, the dropped tasks with their substates, and the rationale. Y also has Ask #3 for an atomic typed version. Y labels its slice-1 receipt `entity` precision and keeps free-text `ACCEPT:` notes marked untyped. That is an honest fallback, not a false acceptance; ground truth only says ordinary `ACCEPT:` prose is untyped (gt-capabilities §5).
- **Chats and tasks unified: X is better.** X's `CandidateRef` (§3) covers threads, tasks, delegates and waves in one decision model, and conversation forks stay real session forks. Y makes every fork from a chat into a task with a worker (G1), which is the "forcing one into the other's shape" the brief warns against. Y admits this in §9 ("speculative pollution"). It does keep sub-minute `/tree` rewinds out of mu, which matches the measured usage of 98.9% newest-arm rewinds (gt-usage §1.3).
- **Honesty: both are careful, each has a defect.**
  - Both keep available, returned (`⇠`) and accepted apart, and both fix the wake-pointer and singular `call_id` reader bugs in `pi-jsonl.ts:133,164`.
  - X: §2 Split registers delegates with `--caller pi:UUID`. The mural UI's write would then be attributed to that session as actor (`mu/src/delegates.ts:311`). That session's settle (`mu wait --ready` as its caller identity, `mu/extension/nudge.ts:231-265`) would also adopt the calls. gt-capabilities §5 says not to attribute a UI write to a thread just because the action was opened there. Y explicitly uses `--caller mural:<ws>/<parent>` and never spoofs.
  - Y: it passes `--why -` and `--evidence -` to `mu task close`, but that command does not read stdin (`mu/src/cli/tasks/lifecycle.ts:31-71`). Each loser's close reason would be stored as a literal "-".
  - Y has two smaller CLI slips: `mu delegates run -w` is not a valid flag, and `task auto` without its required `--cli`.
- **Upstream realism.**
  - X: three asks. F1 is pi-only spawn flags. W1 is batch registration. D1 is a new synced entity with an SDK, and it gates the central join.
  - Y: four asks, and they are bigger. Ask #1 bundles pi, Claude and Codex forks plus ctl navigate. Ask #2 bundles provenance with a sync v3 format change.
  - Y still scores higher because more of its value lands before any ask.
  - X's "today" whole-session fork via `--command 'pi --fork SESSION'` checks out: `--command` is passed straight through (`mu/src/agents/spawn.ts:543-566`; gt-capabilities matrix: PARTIAL). But it spawns with no `--worktree`, so walkthrough A's three code attempts would edit the same files in one cwd. Y fixes this with worktrees on by default.

STEAL:
1. X §3/§7 D1: an append-only Decision Set with candidate refs of every kind, pick/combine/reject, kept ∪ dropped validated against the candidates, a required rationale, and `supersedes` for reopening. Use it as the typed target for Y's Ask #3.
2. Y §3/§6: a slice-1 `JOIN [v1]` `--review` note grammar, plus loser closes as `superseded`/`rejected` and `agent close` that keeps unmerged branches. It gives a durable kept/dropped/why record before any upstream change lands.
3. Y §4 Next cards `wave_ready`/`join_ready` and the FocusBar Join-ready pill, combined with X §4's three columns (available, `⇠` returned, accepted-by-decision) and its strict wording that integration is "proposed/reported", never "Git verified".

FATAL: none. Closest: X's `--caller pi:UUID` on UI-launched delegate registrations attributes mural's write to a session it didn't come from (`mu/src/delegates.ts:311`; gt-capabilities §5). It is a CLI flag, not a store write, so I counted it under c3 rather than as a hard-rule violation.

### 4v5 swapped (X = attempt 5, Y = attempt 4)

SCORES X: c1=4 c2=4 c3=5 c4=3 c5=4 c6=5 weighted=50
SCORES Y: c1=4 c2=3 c3=4 c4=4 c5=4 c6=4 weighted=46
WINNER: X (attempt-5-question-first.md) margin=4
CLOSE: yes
WHY:
- **The CLI calls in both are real; I checked them in the code.** Both fall back to a whole-session fork with `mu agent spawn … --command 'pi --fork …' --send -`. The flags `--command`, `--next-free`, `--send`, `--task`, `--attempt`, `--worktree` and `--from` all exist (`mu/src/cli/agents.ts:1174-1230`). `pi --fork <path|id>` takes no entry selector (`pi_cli/docs/cli.md` "Sessions"). Both run waves with `mu delegates register … --caller --text - --wave --record --label` and then `mu delegates run` (`mu/src/cli/delegates.ts:427-446,476-487`). Both use `task close --as … --why` and `--if-ready` (`mu/src/cli/tasks/wire.ts:405-428`). Neither attempt has a fatal "works today" claim, so the result rests on how good each design is.
- **Join quality (c6) and unification (c2) favour X.** X §3/§7 D1 adds a `DecisionSet`. Its candidates can be a thread, a task, a delegate or a wave, `kept ∪ dropped = candidates` is enforced, a rationale is required, and a reopened decision gets a `supersedes` chain. That gives forks, task splits and delegate waves one join record, and it keeps join separate from close and merge (C §3: `task accept` is triage; the existing `ACCEPT:` note is untyped prose). Y §2/§4 records the join as a structured `--review` note (`KEPT:`/`DROPPED:`/`COMMIT:`/`RATIONALE:`). That record is durable and usable today, but nothing validates it until Ask 3. Y's own §9 admits chat forks, tasks and waves stay in three separate lists.
- **Upstream realism (c4) favours Y.** Before D1 lands, X §3 has no durable record of a decision: selections are "lost on reload". X also drops today's Accept write instead of upgrading it. D1 itself is a new synced `mu` entity with its own CLI and SDK, which is not a small ask. X's F1 puts fork-at-entry into `mu agent spawn`. Y Slice 1 runs the whole loop today. Its Ask 1 is a single pi flag, `--fork <id> --at <entryId>`, over the existing `createBranchedSession` (C §1), and it plugs straight into the existing `--command` passthrough with no `mu` change.
- **Honesty (c3).** Both fix the same false return that the code really has: an idle wake pointer counted as a return (`mural/src/server/adapters/session/pi-jsonl.ts:161-165`). That is the fact GT capability 5 / C §5 describes. X keeps every state separate: available, returned and accepted are three columns, and integration moves through proposed, reviewed and reported. X shows legacy `ACCEPT:` notes as untyped and labels integration "integration reported", not "Git verified". Y is mostly sound: `git cherry` matches are drawn dashed and pointer-only wakes show as `wake only`. But Y's `R` digest marks every cited call as `⇠` returned even though a summary written in mural is what gets delivered. Y also shows a parsed prose header as solid "accepted". Y's argument that Question-first violates graph-spec Q2 misreads it: Q4 itself plans separate return and accept records upstream.
- **Goal-loop speed (c1) is a tie at the target.** X goes `J`, `1`, `Space`, rationale, `Ctrl+Enter`, and its single dense Join Review table compares 8 delegates better than Y's 2-up pin drawer (§4). X's "Questions needing a decision" section in Next is a strong way into the join. Y adds a Return gesture (`R`), a Merge handoff menu (`m`) and a close-ready `C` pill, and works today. X adds ceremony: a Decision Set opens on every fork or split.
- **Scale (c5) is even.** Y collapses `⎇ N inactive (≤60s)` arms and adds an `answered` bucket, which matters because 47% of done delegates have no verdict (U §3.1). Y's Ask 4 adds wave summaries that survive pruning. X collapses dropped candidates by default, virtualises rosters and adds W1, an atomic batch registration of waves.
STEAL:
1. X §4 "Join Review": a dense N-row comparison table with separate available, `⇠ returned`, evidence and integration columns, and a footer that previews exactly what will be written.
2. Y §2/§3 "Accept": the structured `mu task note --review` header (`KEPT:`/`DROPPED:`/`COMMIT:`/`RATIONALE:`) as the Slice-1 join record, later upgraded to X §7 D1-style validation (`kept ∪ dropped = candidates`, rationale required, `supersedes`).
3. Y §7 Ask 1: a single pi `--fork <id> --at <entryId>` flag that writes `originEntryId`. It gives exact turn forks through the existing `mu agent spawn --command` with no `mu` change. Pair it with X §2 "Propose / Record / Finish integration" (merge task → `--review` note → close with `MERGED:<sha>` → `--if-ready` parent) so integration states stay separate.
FATAL: none
