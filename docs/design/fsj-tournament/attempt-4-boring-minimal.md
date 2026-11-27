# Attempt 4 — Boring Minimal: Four Verbs Over Today's Primitives

**Philosophy:** Fewest new gestures over mural's existing verbs (`Promote` / `Split` / `Accept` + `pi --fork`), honest degradation, nothing upstream that isn't essential.

---

## 1. Thesis & What This Attempt Rejects

**Thesis.** Keep `mural`'s two native nouns (`◖` thread, `▭` task) and **four core verbs**—**Fork (`f`)**, **Promote (`p`)**, **Split (`s`)**, and **Join (`a` Accept / `C` Close)**—plus a docked **Compare drawer (`v`)** and explicit **Return (`R`)**. Every gesture shells out via `execFile` to commands that exist today (`pi --fork`, `mu agent spawn`, `mu task add`, `mu delegates register|run`, `mu task note --review`, `mu task close --if-ready`). We add zero new database entities, zero raw SQL, zero fake git-for-chats merges, and zero murmur asks. Where upstream lacks turn-level fork or typed joins, we degrade visibly and ask for only **four surgical upstream changes**. The full goal loop ships on day one, then sharpens incrementally.

**What this attempt rejects:**
- **Chat-first (1):** Ground truth shows 98.9% of `/tree` branches are 5.9 s prompt-typo rewinds (`gt-usage.md` §1.3) and human cross-session forks are 0.023% (§1.2), while multi-day feature builds live in diamond task DAGs up to 677 blockers (§2.4). Treating tasks as secondary "promoted branches" slows worktree-heavy feature builds and depends on chat-return plumbing no harness has (`gt-capabilities.md` §1–2).
- **Task-first (2):** Forcing every exploratory chat fork to allocate a `mu` task pollutes `mu.db` with throwaway sub-minute branches (`gt-usage.md` §1.3) and breaks standalone sessions. Let a chat fork stay a plain session until the human presses `p` to promote it.
- **Git model (3):** Three-way branch/merge semantics for conversations is a false metaphor. Even *actual code joins* in crew repos are 99.8% linear cherry-picks/fast-forwards (0% merge commits in `vtmux`, 1.2% in `mu`; `gt-usage.md` §3.4), and no harness merges chats (`gt-capabilities.md` §1–2).
- **Question-first (5):** Adding a third top-level noun (`Question` / `Hypothesis` / `Decision`) violates `graph-spec.md` Q2 ("No new `track` entity or DB table"), blocks Slice 1 behind a schema/sync rewrite, and duplicates what a Goal task + structured `--review` note already represent.

---

## 2. Gestures (Complete Set)

All gestures share mural's existing `WriteModal` shell (`Esc` peels layers per `src/client/lib/keys.ts`) and run through `src/server/actions.ts` (`execFile`, stdin for prose, serialized per target key).

| Key | Gesture | UI locations | Exact command(s) called | Records written |
|---|---|---|---|---|
| `f` | **Fork** (chat or task; 1..N prompts) | Thread (`f`, Prompt Rail `⋯`, historical `/tree` banner), Goal Outline/Graph (`f` on `▭`) | **Chat (Slice 1, whole session):** per prompt line, `mu agent spawn <name> -w <ws> --next-free --cli pi --command "pi --fork <sessionPath\|id>" [--cwd <d> \| --worktree [--from <ref>]] [--model <m>] [--send -] --json` (Claude: `"claude --resume <id> --fork-session"`; Codex: `"codex fork <id>"`; unbound threads default `-w scratch`). **After Ask 1:** adds `--at <entryId>`. **Task fork:** `mu task add <id>-alt-N --title=… -w <ws> --blocks <goal> --note - --json` (copies brief + `FORK-OF: <ws/orig>`) + optional `mu agent spawn --task … --worktree`. | Child JSONL `parentSession` (+ `originEntryId` after Ask 1); `agent.spawn` op; `task.add` + `blocks` edge for task forks. |
| `p` | **Promote** (branch → task) | Thread (`p`, Prompt Rail `⋯`), Goal toolbar (`p`), Merge handoff (`p`) | Existing `actions.ts:promote`, upgraded: `mu task add <id> --title=… -w <ws> --blocks <goal> --note - --json` (stdin prefixed `ORIGIN: <sessionKey>[@<entryId>]`), then optional `mu agent spawn <agent> -w <ws> --next-free --task <id> --attempt <id> [--worktree [--from <ref>]] [--mule <h> \| --host <h>] [--model <m[:e]>] --json`. Works on unbound threads (user picks/keeps Goal `ws`). | Synced `task`, `blocks` edge, `brief` note with `ORIGIN:`, `agent.spawn` log + journaled `spawn_receipts`. Partial spawn failure shows `taskCreated: true` + 1-key Retry. |
| `s` | **Split** (2 tabs: `1` Subtasks \| `2` Delegate wave) | Goal toolbar/Outline (`s`), Thread (`s`, Prompt Rail `⋯`), Graph (`s`) | **Tab 1 (Subtasks):** atomic `mu task add <id1> … --title=… -w <ws> --blocks <parent> [--note -] --json`; if `Spawn worktree workers` checked, sequential `mu agent spawn <id_i> -w <ws> --next-free --task <id_i> --attempt <id_i> --worktree [--from <ref>] [--mule \| --host] [--model <m>] --json` with per-row receipts. **Tab 2 (Delegate wave, pi only):** per line `i`, `mu delegates register <callId> --caller <caller> --wave <label> --record <ws/target> --label <slug_i> -w <delWs> --text - [--model <m>] [--workspace] [--timeout <s>] --json`, then server-bounded (`min(N,8)`) `mu delegates run <callId> --json` (`SIGINT` cancels). | **Subtasks:** synced tasks, `blocks` edges, optional workers. **Wave:** `kind=delegate` tasks (`tasks.wave`), `brief` notes, local `delegate_calls` rows; on finish, verdict note on `--record` + report + closed delegate task. |
| `v` | **Compare** (`x` marks rows; `v` opens drawer) | Goal Outline (`x` + `v`), Wave header (`v`), Fork group (`v`), Next (`Enter` on ready wave) | Read-only (no write). Loads selected tasks/calls/sessions (`GET /api/sessions/:key`, task notes/reports, and read-only `git cherry <base> <sha>` for closed tasks citing commit SHAs). | None. |
| `R` | **Return (`⇠`)** to live thread | Wave header (`R`), delegate row (`R`), Compare drawer (`R`) | `mu agent send --json -w <ws> <agent> -` (or `murmur prompt <jumpTarget> - --json` for standalone panes) with editable digest prefixed `[mural-return] wave:<w> calls:<id1,id2,…>`. | `agent.send` log + durable user entry in target transcript (recognized as an explicit manual return receipt). |
| `a` | **Accept / Decide** | Compare drawer (`a`), Goal toolbar/row (`a`), Thread (`a`, Prompt Rail `⋯`), Next (`a`) | 1) `mu task note <goal> -w <ws> --review --json -` (using `kind='review'`, shipped in `mu 5.7.0`, `gt-usage.md` §3.3) with structured header (`DECISION:` / `KEPT:` / `DROPPED:` / `COMMIT:` / `RATIONALE:`). 2) If optional `Close dropped tasks` checked: `mu task close <id> -w <ws> --as superseded --why "Superseded by <kept> (<goal> review)" --json`. *(Never calls `mu task accept`, which only moves triage→todo; `gt-capabilities.md` §3.)* | Synced `task_notes` (`kind='review'`) on Goal; optional `CLOSED/superseded` + close notes on dropped tasks. |
| `m` | **Merge handoff** | Goal Outline (`m` on worker task with worktree/SHA), Compare drawer (`m`) | Read-only git check (`git cherry <base> <sha>`, worktree HEAD/dirty state). Offers 3 boring actions: **(c)** copy `mu agent collect <agent> -w <ws>` / `git cherry-pick <sha>`; **(p)** open Promote prefilled as `merge-<slug>` (`--blocks <goal>`, `--worktree`, `recipes/merge.md` brief + SHAs); **(a)** open Accept prefilled with `COMMIT: <verified-sha>`. | None until user invokes `p` or `a`. `mural` never runs `git merge`/`cherry-pick`. |
| `C` | **Close parent** | Goal FocusBar (`C`), Goal Outline (`C` on any umbrella) | Optional multiline report via `mu task note <id> -w <ws> --report --json -`, then `mu task close <id> -w <ws> --if-ready --evidence=<summary> --json` (prefilled with closed blockers' `CLOSE:` SHAs and `--review` decision summaries; argv via `execFile`, no shell). | `CLOSED/done` + durable `kind='close'` note (or honest no-op listing unclosed blockers / unanswered `checks`). |

---

## 3. Data Model (Today vs Upstream)

We store **zero** fork/split/join state in a private mural DB. Everything projects from `mu` SDK reads, harness JSONLs, and read-only `git`.

| Concept | Record read/written today (Slice 1) | Precision / Durability (`Receipt`) | After Upstream Asks |
|---|---|---|---|
| **Goal & task split** | `tasks`, synced `task_edges(blocks)`, `task_notes(brief)` (`mu` SDK `listWorkstreamEdges`, `loadDashboard`). | `mu:task_edges` · `entity` · `durable` | Unchanged. |
| **Chat fork lineage** | pi JSONL `parentSession` + shared-entry boundary (`pi-jsonl.ts:184`); Claude `forkedFrom`/`fork-context-ref`; Codex `forked_from_id` (`fork point unknown`). | `pi-jsonl:parentSession` · `entry` (derived) / `entity` (Codex) · `durable` | **Ask 1:** exact `originEntryId` in pi header (no parent-file scan). |
| **Branch/task origin** | `ORIGIN: <sessionKey>[@<entryId>]` or `FORK-OF: <ws/task>` line in `brief` note + `ops.actor_session`/`actor_anchor` (post-v7 `seq >= 127741` for bash ops; `gt-usage.md` §4). | `mu:task_notes/origin-header` · `entry` · `durable` (dashed/inferred until Ask 2); `mu:ops` exact for post-v7 bash ops. | **Ask 2:** exact `actor_session`/`actor_anchor` on `mu_delegate` (`mu-run.ts`) & `--origin` on `task add`/`agent spawn`. |
| **Delegate wave** | Local `delegate_calls` + synced `tasks(kind='delegate', wave=...)`; caller turn from pi JSONL `mu_delegate` `toolCall`/`toolResult` (+ `codemode` result `call_id` scan, mural-only fix for 51.1% of calls in `gt-usage.md` §2.2). | `mu:delegate_calls` (`live_only`) upgraded to `pi-jsonl:mu_delegate` (`tool_call`, `durable`) when matched. | **Ask 2:** `actor_session` on `delegate.register`. **Ask 4:** durable `wave_summaries` survive `mu delegates prune`. |
| **Return (`⇠`)** | 1) `pi-jsonl` `mu-keep-driving` settle lines (`Delegate answer:`/`done`) or legacy `mu-delegate` singular `details.call_id` (fixing `pi-jsonl.ts:154` wake-pointer false positive; `gt-capabilities.md` §5). 2) `branch_summary` naming `call_id`. 3) `[mural-return]` user entry sent via `R`. | `pi-jsonl:mu-keep-driving` / `pi-jsonl:mural-return` · `entry` · `durable`. Idle wakes (`mu-delegate` `details.calls`) downgrade to `wake_only` (NOT returned). | Unchanged (honest at source). |
| **Accepted (join)** | Parsed structured header inside `task_notes(kind='review')`: `DECISION: accept\|reject`, `KEPT: [...]`, `DROPPED: [...]`, `COMMIT: <sha>`, `RATIONALE: ...`. Legacy `ACCEPT:` notes display as prose (`unstructured note`), never fabricated as typed joins. | `mu:task_notes/review-header` · `entity` · `durable`. | **Ask 3:** validated fields on `--review` + sync v3 carrying `actor_session`/`actor_anchor`. |
| **Code merge** | Worker `CLOSE:` note commit SHA (83.6% of `CLOSE:` notes; `gt-usage.md` §3.3) + live worktree row (`mu` `worktrees`) + read-only `git cherry <base> <sha>` (`-` patch-equivalent, `+` unmerged) or `merge-base --is-ancestor`. | `git:ancestor` (`exact`, `durable`) vs `git:cherry` (`inferred` patch-match, dashed, `live_only`) vs `mu:close-note` (`entity`, `durable`). | Unchanged (`mu` never merges). |

---

## 4. Views & The Join Review Screen

All surfaces keep `graph-spec.md` Q5 verbatim: `▭` task, `◇` check, `◖` thread, `⎇ n` `/tree` only, `⑂` fork, `❐ ×N` wave, `⇠` return; colour = state; dashed = inferred only; 6-kind actor taxonomy (`◌ $USER?`, never "you").

- **Goal page (`GoalView.tsx`):**
  - *FocusBar*: pinned Goal, progress, and **`C` Close** pill (lights emerald when all direct blockers are `CLOSED` and checks answered; shows `blocked (N)` otherwise).
  - *Toolbar*: existing `Promote` / `Split` / `Accept` bar adds `Fork (f)` and `Compare (v)` (enabled when ≥2 rows marked with `x`, or a wave/fork group is selected).
  - *Outline*: adds `x` multi-select mark; `⑂ N` fork badge on tasks/sessions with forks; `git cherry` chip (`merged` solid emerald if ancestor, `patch-matched` dashed emerald if `git cherry -`, `unmerged +N` amber if `+`) next to closed tasks citing a SHA; `m` opens Merge handoff. Closed tasks listed in `DROPPED:` of a Goal `--review` note fold into a collapsed `dropped (N)` row (expandable, never deleted).
  - *Wave Roster*: adds **`answered` (`●`)** count for `done` delegates without a verdict (47.4% of live delegates; `gt-usage.md` §3.1) so research waves never look empty. Each wave header gets `v` **Compare** and `R` **Return (`⇠`)**. Each call row shows the exact 3-state ladder: `available` (`done`/`CLOSED`) → `returned ⇠` (with entry receipt, or `return not recorded`) → **`accepted`** (solid emerald when named in a Goal `--review` `KEPT:` header, else `acceptance not recorded`).
  - *Topology Strip*: unchanged budget (`≤16/24`, `z` → `≤25/40`); accepted nodes get a solid emerald check badge, dropped nodes dim with muted solid border.
- **Thread view (`ThreadView.tsx` + `PromptRail.tsx`):**
  - `Fork…` (`f`) is enabled on Thread actions and Prompt Rail (no longer hard-disabled). On Slice 1, tooltip/banner states `Whole-session fork (pi --fork); turn-level fork awaits pi --fork-at`.
  - `Promote (p)`, `Split (s)`, `Accept (a)` unlock on unbound threads by opening the modal with editable workstream (prefilled from pinned Goal or `scratch`).
  - Historical `/tree` branches remain read-only for chat sends; inactive 1-turn/≤60 s arms (92.2% of inactive arms; `gt-usage.md` §1.3) collapse into `⎇ N inactive (≤60s)` on the Prompt Rail. The historical banner adds `Jump to pane for /tree` (`murmur jump`) today, plus `Fork from this leaf (f)` after Ask 1.
- **Graph (`GraphView.tsx`):** Pressing `f`, `p`, `s`, `a`, `m`, `C` on any selected node opens the same modal prefilled with that node. No new layout engine; inferred `ORIGIN:`/`git cherry` links render dashed.
- **Next (`NextView.tsx`):** Adds two actionable join cards (sorted with existing `needs-input`/blocked items):
  1. `Wave ready` (all calls terminal, no Goal `--review` decision yet): `Enter` → Goal + Compare drawer (`v`); `a` → Accept.
  2. `Goal ready to close` / `Unmerged worker SHA`: `Enter` → Goal; `m` → Merge handoff; `C` → Close (`--if-ready`).
- **Join Review Screen — Docked Compare Drawer (`v`):**
  Opens inside GoalView's existing right-hand Peek pane (so the FocusBar and Outline stay live; `Esc` closes).
  - *Top bar*: group title (`Wave arch-q · 8 calls` or `Forks of fix-auth · 3` or `4 selected tasks`), filter chips (`Refuted`, `Confirmed`, `Answered`, `Failed/Refused`, `Unmerged`), and 3 action keys: **`a` Accept / Decide**, **`R` Return digest (`⇠`)**, **`m` Merge handoff**.
  - *Left index rail* (shown whenever N > 2, handling waves of 5–77 cleanly): `j`/`k` scans rows, `1`/`2` pins into Left/Right comparison columns, `Space` toggles `Keep` star.
  - *2-up comparison body*: fixed metadata header per column (state, verdict/answered, harness + model, elapsed, commit SHA + `git cherry` badge, return receipt `⇠` or `return not recorded`), followed by scrollable report / `CLOSE:` evidence / last assistant turn and hoisted file-diff summary. Pressing `a` opens the Accept modal with starred items prefilled in `KEPT:` and unstarred peers prefilled in `DROPPED:`.

---

## 5. Three Walkthroughs (Exact Keystrokes)

### (a) "Try 3 approaches to this bug": fork a conversation 3 ways, compare, keep one
1. In Thread view on the bug-diagnosis session (at the diagnostic turn), press **`f`**.
2. Fork modal opens (`source: pi:<uuid>`, Slice 1 banner: `Whole-session fork via pi --fork`; after Ask 1: `Fork at turn <entryId>`). Check **`Worktree`** (`--from main`), type 3 lines in the prompt box (`fix-cache: Try TTL cache`, `fix-lock: Try mutex guard`, `fix-queue: Try serialized queue`), press **`Ctrl+Enter`**.
3. mural runs 3× `mu agent spawn <name> -w <ws> --next-free --cli pi --command "pi --fork <id>" --worktree --from main --send - --json`.
4. Press **`g o`** (Goal page). The 3 `⑂` forks appear under the Goal's Forks section with live agent pills (`sky` active → `zinc` idle as each finishes).
5. When done, move to the fork group (`j`/`k`), press **`v`** to open the Compare drawer. Use **`1`** / **`2`** to compare `fix-cache` vs `fix-lock` vs `fix-queue` side by side (final answer, hoisted diffs, test output).
6. Press **`Space`** on `fix-queue` to star it as winner, then **`m`** → **`c`** to copy `git cherry-pick <sha>` (or **`p`** to spawn a `merge-fix-queue` worker).
7. Press **`a`** → Accept modal prefills `KEPT: pi:<fix-queue-uuid> commit:<sha>`, `DROPPED: pi:<fix-cache>, pi:<fix-lock>`. Type rationale (`Lowest contention, passes stress test`), **`Ctrl+Enter`** → writes `mu task note <goal> --review`. The two dropped forks fold into `dropped (2)`; `fix-queue` shows solid **`accepted`**.

### (b) "Research this question": split into 8 delegates, return, synthesise, accept
1. On the pinned Goal (`g o`), press **`s`** → **`Tab`** (switches to **Delegate wave** tab).
2. Enter wave label `auth-options`, keep `--record <ws>/<goal>` and `-w scratch`, paste 8 questions (1 per line), press **`Ctrl+Enter`**.
3. mural registers 8 calls via `mu delegates register` and launches up to 8 concurrent `mu delegates run <callId> --json` children.
4. Goal Wave Roster shows `❐ ×8 auth-options · 0✓ 0✗ 3● 5…` updating live (`●` = answered without verdict). When all 8 finish (`2✓ 1✗ 5●`), a `Wave ready` card also appears in Next (`g n`).
5. Press **`v`** on `auth-options`. Compare drawer opens with the 8-row index rail on the left (`/` filters, failure/refuted bucket sorts first). Walk items with **`j`/`k`**, pin pairs with **`1`/`2`**, star the 3 strongest answers with **`Space`**.
6. Press **`R`** → Return modal prefills a concise digest of the 8 answers (citing `call_id`s) targeted at the Goal's live orchestrator pane → **`Ctrl+Enter`** sends via `mu agent send`, creating a durable `⇠` return receipt.
7. Press **`a`** → Accept modal prefills `KEPT:` (the 3 starred calls) and `DROPPED:` (the refuted/superseded 5). Write synthesis rationale → **`Ctrl+Enter`** writes `mu task note <goal> --review`. Wave flips from `returned · acceptance not recorded` to **`accepted`**.

### (c) "Build this feature": split into 4 worktree subtasks, review, merge, close parent
1. On the feature Goal (`g o`), press **`s`** (default **Subtasks** tab).
2. Enter 4 lines (`schema: Add columns`, `api: Wire routes`, `ui: Render table`, `e2e: Smoke tests`), check **`Spawn worktree workers`**, set `--from main`, press **`Ctrl+Enter`**.
3. mural runs 1 atomic `mu task add schema api ui e2e --title=… -w <ws> --blocks <goal> --json`, then 4 sequential `mu agent spawn <id> -w <ws> --next-free --task <id> --attempt <id> --worktree --from main --json`, reporting per-row receipts.
4. Monitor progress on Goal Outline (`g o`) and Next (`g n` surfaces any worker needing input; `Enter` peeks and answers via Composer).
5. As all 4 subtasks close with `CLOSE:` commit SHAs, mark them with **`x`** × 4 and press **`v`** to review reports, diffs, and `git cherry main <sha>` badges (`+ unmerged`).
6. Press **`m`** (Merge handoff) → **`p`** ("Spawn merger task"): Promote opens prefilled as `merge-feat` (`--blocks <goal>`, `--worktree`, brief listing the 4 SHAs + `recipes/merge.md` cherry-pick & gate steps) → **`Ctrl+Enter`**.
7. `merge-feat` cherry-picks the 4 commits, runs tests, and closes with the verified tip SHA. On the Goal page, all 5 blockers show `CLOSED` and the FocusBar lights **`C Close ready`**.
8. Press **`a`** to record the final `--review` decision (`KEPT: <ws>/merge-feat commit:<tip>`), then **`C`** → Close modal prefills evidence from `merge-feat`'s SHA + gate output → **`Ctrl+Enter`** runs `mu task close <goal> -w <ws> --if-ready --evidence=<summary> --json`. Parent closes.

---

## 6. Honesty & Degradation Matrix

| Capability / State | Slice 1 (mural-only, today) | After Upstream Ask(s) |
|---|---|---|
| **Fork at turn** (`f`) | Whole-session fork via `pi --fork` / `claude --fork-session` / `codex fork` (local/`--mule` only); banner states `"copies full history; turn-level fork awaits pi --fork-at"`. `--host` remote loop disabled with explicit reason. | **Ask 1:** exact `pi --fork <path> --at <entryId>` from any user or assistant entry; `originEntryId` in header. |
| **Historical `/tree` branch** | Read-only chat; banner offers `Jump to pane for /tree` (`murmur jump`). Inactive ≤60 s arms collapsed (`active \| inactive`, never `abandoned`). | **Ask 1:** `Fork from this leaf (f)` continues any historical or closed `/tree` leaf in a new session without mutating the original. |
| **Delegate wave split** (`s`) | Works today for `pi` via `mu delegates register` + bounded `mu delegates run`. Non-pi disabled with tooltip. Caller turn on `codemode` waves matched where `call_id` appears in result, else `caller turn not recorded`. | **Ask 2:** `actor_session` + `actor_anchor` stamped on `delegate.register` (`mu-run.ts` fix, closing the 0/44 gap in `gt-usage.md` §4). |
| **Return (`⇠`)** | Fixes `pi-jsonl.ts:154` so idle wake pointers (`mu-delegate` `details.calls`) render `wake only · not returned`, never `⇠`. Real returns require `mu-keep-driving` settle, singular `details.call_id`, `branch_summary`, or explicit `R` (`[mural-return]`). | Unchanged; 100% honest on day one. |
| **Accepted (join)** (`a`) | Structured `DECISION:`/`KEPT:`/`DROPPED:` header inside `mu task note --review` (`kind='review'`, `receipt: mu:task_notes/review-header`). Legacy prose `ACCEPT:` notes stay unpromoted prose. | **Ask 3:** validated CLI flags/fields on `--review` + sync v3 carrying `actor_session`/`actor_anchor` across machines. |
| **Worktree merge** (`m`) | `git merge-base --is-ancestor` (solid `merged`) vs `git cherry` (dashed `patch-matched`, `live_only`) vs `unmerged`. Never fabricates merge commits; delegates actual git work to user clipboard or a `merge-*` worker. | Unchanged (`mu` never merges). |
| **Pruned waves** | Recovered only when local pi caller JSONL still names `call_id` + target (`pruned` badge); mural-launched waves lose rows after `mu delegates prune`. | **Ask 4:** durable `wave_summaries` row preserves counts/targets/verdicts after prune. |

---

## 7. Upstream Asks (4 Small, Surgical Changes)

1. **`pi` — `--fork-at <entryId>` CLI flag + `originEntryId` header.**
   *Surface:* `pi --fork <path|id> --at <entryId>` invoking existing `SessionManager.createBranchedSession(entryId)` (`gt-capabilities.md` §1) and writing `originEntryId` next to `parentSession` in the new session header.
   *Unlocks:* True turn-level **Fork (`f`)**, reviving historical `/tree` branches as new sessions, and exact fork-point display without scanning parent JSONLs.
2. **`mu` — Propagate provenance in `mu-run.ts` + `--origin <session[@entry]>` on `task add` / `agent spawn`.**
   *Surface:* Pass `MU_ACTOR_SESSION`/`MU_ACTOR_ANCHOR` from `mu/extension/mu-run.ts` (`gt-usage.md` §4: eliminates 261/348 post-v7 `NULL` groups), plus optional `--origin` recorded on `ops` (and child session path/ID logged on `agent.spawn` once ctl handshakes).
   *Unlocks:* 100% exact provenance on `mu_delegate` waves, Promote (`p`), and Fork (`f`) spawns; replaces dashed `ORIGIN:` note headers with solid exact edges.
3. **`mu` — Structured join metadata on `task note --review` + sync segment v2→v3.**
   *Surface:* Optional `--decision accept|reject`, `--kept <ref...>`, `--dropped <ref...>`, `--commit <sha>` on `mu task note --review` (storing structured JSON alongside readable body), bundled with the already-planned sync v2→v3 (`graph-spec.md` Q4) carrying `actor_session`/`actor_anchor`.
   *Unlocks:* Cross-machine provenance and typed join receipts enforceable by both `mu` CLI and `mural`.
4. **`mu` — Prune-retained `wave_summaries`.**
   *Surface:* When `mu delegates prune --yes` deletes closed delegate tasks, write one summary row (`caller, workstream, wave, target, counts_json, pruned_at`) readable via SDK `listWaveSummaries(workstream)`.
   *Unlocks:* Durable wave history on multi-day goals (p90 goal lifetime 5.7 d; `gt-usage.md` §3.5) and mural-launched waves.

*(Zero asks to `murmur` for FSJ; existing `docs/upstream-asks.md` #1–#7 remain independent.)*

---

## 8. Incremental Shipping Plan

- **Slice 1 (mural-only, ships today, 0 upstream asks):**
  1. Fix `pi-jsonl.ts` (`extractCallLinks`: separate wake pointers from settles, recognize singular `details.call_id`, scan `codemode` toolResults for returned `call_id`s) and add `answered` bucket to `GoalWave["tally"]`.
  2. Fix `WriteModals.tsx` + `actions.ts`: add `--worktree`/`--from`/`--attempt` + `ORIGIN:` header to `Promote`; unlock unbound threads; add Subtasks worker-spawn & Delegate Wave (`mu delegates register|run`) tabs to `Split`; upgrade `Accept` to structured `mu task note --review` + optional `close --as superseded`; add `Fork` (`pi --fork`), `Return` (`mu agent send`), and `Close` (`mu task close --if-ready`) routes.
  3. Add read-only `git cherry` / worktree status endpoint, docked **Compare drawer (`v`)**, **Merge handoff (`m`)**, Next join cards, and Goal projection of `--review` `KEPT:`/`DROPPED:` decisions + `≤60s` inactive `/tree` folding.
- **Slice 2 (lands with Ask 1 — `pi --fork-at`):** Enable exact turn-level Fork on every Prompt Rail anchor and `Fork from this leaf` on historical `/tree` banners; remove the whole-session degradation warning.
- **Slice 3 (lands with Ask 2 — `mu` provenance):** Drop `ORIGIN:` prose inference in favor of solid `ops` provenance; light up exact `callerTurnId` on extension-launched `mu_delegate` waves.
- **Slice 4 (lands with Asks 3 & 4 — `mu` sync v3 + `wave_summaries`):** Read native `--review` structured fields across synced machines and render durable post-prune wave tallies.

---

## 9. Risks & Strongest Argument Against This Attempt

**Operational risks:**
1. **Whole-session fork noise in Slice 1:** `pi --fork` copies all branches through the last entry (`gt-capabilities.md` §1). If a user tries Approach A for 5 turns and then presses `f` before Ask 1 lands, Approach B inherits Approach A's dead turns—polluting context until the user manually `/tree`s or waits for Ask 1.
2. **Mural-hosted delegate runners:** Running `mu delegates run` as child processes of the localhost `mural` server ties in-flight mural-launched waves to `mural`'s process lifetime (restarting `mural` sends `SIGINT`, cancelling running calls—honestly recorded as `cancelled`, not lost, but disruptive).
3. **Structured `--review` prose parsing:** Until Ask 3 lands, hand-edited `mu task note --review` notes that omit `KEPT:` stay unstructured prose rather than flipping Goal items to `accepted`.
4. **`git cherry` ambiguity:** Squashed or heavily edited cherry-picks do not match `git cherry` (`-`), so Merge handoff can show `unmerged` even after manual landing until the user records the landed SHA in Accept (`a`).

**Strongest argument against Boring Minimal:**
Because Boring Minimal refuses to invent a first-class unifying entity (like a Git branch/merge object or a Question/Decision record) and stays thin over `mu`'s separate primitives, **the seam between chat forks and task splits stays visible**. In Walkthrough (a), 3 chat forks live in the Goal's *Forks* list as sessions (`◖`), whereas in Walkthrough (c), 4 subtasks live in the *Outline* as tasks (`▭`), and in Walkthrough (b), 8 delegates live in the *Wave Roster* (`❐ ×8`). The Compare drawer (`v`) and `--review` Accept (`a`) unify the *join* side, and the 4-verb grammar (`f`/`p`/`s`/`a`) unifies the *keyboard*, yet a power user doing heavy multi-day exploration across mixed chat forks and tasks still has to mentally track three lists on the Goal page—and before `pi --fork-at` lands, `f` cannot truly branch from an *earlier* turn of a conversation, which is the signature chat-forking moment. If the tournament judges value an idealized unified abstraction over shipping a real, honest loop immediately with minimal upstream surface, a richer model (especially Question-first or Chat-first) will feel more cohesive on paper—at the cost of much larger upstream bets.
