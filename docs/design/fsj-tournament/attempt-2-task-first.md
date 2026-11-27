# Attempt 2 — Task-First: Conversations Are Views onto Tasks

**Philosophy:** `#2 Task-first` · **Target:** `mural` `v0.4` · **Ground truth:** `gt-capabilities.md`, `gt-usage.md` (`ops.seq <= 128687`), `graph-spec.md`

---

## 1. Thesis & What This Attempt Rejects

**Thesis**
1. Every consequential unit of exploration, fan-out, and integration in `mural` is a **`mu` task** (`kind = work | delegate`), and every conversation (`◖`) is a live or historical **view onto a task** (or unattributed context until its first write).
2. **Fork (`f`)** creates `1..N` sibling `work` tasks blocking a Goal — each with its own session, optional `--worktree`, and transcript fork `⑂` when supported — keeping 6-second `/tree` prompt edits (`⎇ n`) inside the thread's local Prompt Rail where `98.9%` of them belong (`gt-usage.md` §1.3).
3. **Split (`s` / `w`)** decomposes a task in one gesture into either **parallel `work` subtasks** (with optional one-shot worker + `--worktree` dispatch and diamond chains) or a **labelled `delegate` wave** (`❐ ×N` `kind=delegate` tasks judging the parent via `mu delegates register` + `run`).
4. **Join (`J` / `m`)** happens at the **task layer** in a unified **Join Review** surface: comparing sibling task forks, delegate wave reports, or worker worktrees (`merge_<id>` task per `mu`'s merge recipe), recording **what was kept, what was dropped (`CLOSED/superseded|rejected`), and why**, then closing the parent (`--if-ready`).
5. Anchoring availability in `mu.db` (`1.4m` p50 delegate finish) instead of fragile chat-turn settles (`5.6m` p50, `26.4%` lost on `Esc`, `gt-usage.md` §3.2, §3.5) makes the Goal loop fast and reliable **today with zero upstream changes**, while 4 small `mu` asks unlock exact entry forks and atomic join ops.

**What this attempt rejects**
- **Rejects #1 (Chat-first):** Treating user-prompt branches as the primary fork/join graph mistakes local prompt editing for project exploration. Empirically, `98.9%` (`445/450`) of `/tree` branch points are rewind-and-replace corrections (`92.2%` live `≤60s`, `77.6%` of 1-turn initial arms aborted on `Esc`, `gt-usage.md` §1.3). Pure chat forks share one `cwd` (so 3 parallel code attempts clobber each other's files), and chat-settle joins drop `26.4%` (`283/1,073`) of delegate returns and lag DB completion by `3.9×` (`gt-usage.md` §3.2, §3.5).
- **Rejects #3 (Git model):** Forcing branch/base/merge-commit semantics onto tasks and chats contradicts how work actually lands: `99.8%` of crew integrations are linear (`cherry-pick` `47.2%`, fast-forward `34.4%`, `rebase` `10.8%`; `0%` merge commits in `vtmux`, `64.3%` of `mu/*` refs patch-equivalent non-ancestors, `gt-usage.md` §3.4), worktrees are detached and deleted on close, `mu` never runs `git merge`, and chats have no 3-way merge-base.
- **Rejects #4 (Boring minimal):** Keeping `Promote`, `Split`, and `Accept` as disconnected forms leaves `Split` inert (`"Spawn workers from each task afterwards"`, `WriteModals.tsx:399`) and `Accept` as an untyped `ACCEPT:` prose note ignored by `GoalView` (`gt-capabilities.md` §5). That preserves manual pane-switching drudgery instead of compressing the goal loop.
- **Rejects #5 (Question-first):** Inventing separate question/hypothesis/decision entities duplicates `mu`'s existing DAG, which already models open questions (`OPEN` umbrella tasks), refuters/researchers (`kind=delegate` + `judges` edges), and ruled-out angles (`CLOSED/superseded|rejected`).

**Unifying chats and tasks without forcing ceremony:** Standalone chats stay usable in `ThreadView` and the Goal page's **"Context — not attributed"** shelf (`graph-spec.md` Q2), and `/tree` rewinds stay in `PromptRail`. Today's dead-end `"This thread is not bound to a workstream"` (`thread-actions.ts:33`) is removed: pressing `f`, `s`, `w`, or `J` on an unbound thread **auto-seeds (or picks) the root Goal task in the same modal submit**, binding the chat into `mu` only at the moment parallel work or a durable decision begins.

---

## 2. Gestures

`Promote` and `Fork` unify into **Fork (`f`)**: `N=1` replaces Promote ("turn this angle into a task + session"); `N≥2` launches competing sibling task-forks. All writes execute strictly via `execFile("mu" | "murmur", argv)` with stdin `-` for prose (`actions.ts`).

### G1 · Fork (`f`) — Try `1..N` task alternatives (from turn, session, or task)
- **Where:** `ThreadView` turn menu & `PromptRail` anchor, `GoalView` task row/toolbar, `GraphView` node, `TaskDetailView`.
- **Keyboard:** Focus turn or task (`j`/`k`) → `f` → modal pre-fills `workstream` (from task, else repo slug or `scratch`), `goal` (existing Goal ID or new auto-seeded slug), `1..N` attempt rows (`id: title — prompt delta`; `Alt+Enter` adds an arm), `--worktree` (default **on** in git repos), placement (`local` | `remote_workspace` → `--mule` | `remote_loop` → `--host`, fixing `WriteModals.tsx:332`), per-arm `model:effort` → `Cmd+Enter`.
- **Calls today (Slice 1):**
  1. *(If unbound thread has no Goal task yet)*: `mu task add <goal> --title=<goalTitle> -w <ws> --json`
  2. Atomic sibling batch: `mu task add <id_1> ... <id_N> --title=<t_1> ... --title=<t_N> -w <ws> --blocks <goal> --note - --json` (stdin = shared Fork Brief citing `FORK-ORIGIN: <sessionKey>[@<turnId>]` + selected user/assistant context).
  3. Per-arm worker dispatch (journaled `--attempt <id_i>`): `mu agent spawn <agent_i> --next-free -w <ws> --task <id_i> [--worktree] [--mule <p> | --host <p>] [--model <m:effort>] --send - --json` (stdin = arm-specific prompt delta + brief).
- **Calls with Ask #1:** Adds `--fork-from <sessionKey> [--at-entry <turnId>]` to `mu agent spawn`, copying the exact conversation prefix up to `<turnId>` into each new task's session before sending the arm delta.
- **Records:** `N` `work` tasks + `blocks` edges → `<goal>`, `spawn_receipts`, `agents`, `worktrees`; `FORK-ORIGIN:` brief note today (`brief-seeded`), upgrading to `parentSession` + durable `agent.fork` op (`⑂` exact) with Ask #1.

### G2 · Switch / Continue `/tree` Arm (`Shift+F`) — Local prompt rewind without task creation
- **Where:** `ThreadView` historical `/tree` banner & `PromptRail` `⎇ n` branch popover.
- **Keyboard:** Pick inactive `/tree` leaf in `PromptRail` → `f` forks it into a parallel `mu` task (G1); `Shift+F` switches the live pane to continue that leaf in-place.
- **Calls:** Today (degraded): `murmur jump <jumpTarget> --json` + banner hint `"Run /tree in pane (mu ctl leaf navigation pending Ask #1)"`. With **Ask #1**: `mu agent navigate -w <ws> <agent> --entry <leafId> [--summarize] --json`.
- **Records:** Optional pi `branch_summary` entry in JSONL (`gt-capabilities.md` §1); **zero** `mu` tasks created, keeping sub-minute prompt fixes out of `mu.db`.

### G3 · Split into Work Subtasks (`s`) — Decompose DAG + batch-dispatch workers
- **Where:** `GoalView` row/toolbar, `ThreadView` turn/`PromptRail`, `GraphView` node, `TaskDetailView`.
- **Keyboard:** `s` (opens Split on **Work subtasks** tab; `Tab` switches to **Delegate wave**) → enter ≥2 lines `id: title [-> blocker_id] [@model]`, shared brief, toggle `Spawn ready workers now` (`--worktree` default on, placement, or `Authorise mu next` queue) → `Cmd+Enter`.
- **Calls today:**
  1. `mu task add <id_1> ... <id_N> --title=<t_1> ... -w <ws> --blocks <parent> [--note -] --json`
  2. For inline `->` chains (preventing file-edit conflicts per `merge.md`): `mu task block <id_k> --by <id_j> -w <ws> --json`
  3. For ready tasks when `Spawn now` checked: `mu agent spawn worker-1 --next-free -w <ws> --task <id_i> [--worktree] [--mule <p> | --host <p>] [--model <m>] --json`; for blocked/overflow tasks when `auto` checked: `mu task auto <ids...> -w <ws> --worktree --json`.
- **Records:** Atomic `task.add` group + `task_edges(blocks)` (supporting trees and diamonds alike), `agents` + `task.claim` + `worktrees`.

### G4 · Split into Delegate Wave (`w`, or `s` → `Wave`) — Fan out `N` checks / research prompts
- **Where:** Same surfaces as G3; `w` opens directly on **Delegate wave**.
- **Keyboard:** `w` → `wave` label, target `--record <ws>/<parent>`, shared context + `N` angle lines (or 1 prompt × `N` selected models for cross-family checks), optional `--workspace` → `Cmd+Enter`.
- **Calls today (Slice 1, 100% existing `mu` CLI):**
  1. Register `i = 1..N` (`callId = mural-<wave>-<ts>-<i>`): `mu delegates register <callId> -w scratch --caller mural:<ws>/<parent> --wave <wave> --record <ws>/<parent> --label <label_i> [--model <m_i>] [--cwd <repo>] [--workspace] --text - --json`
  2. `mural` server drains a bounded FIFO (`≤8` concurrent `execFile` children): `mu delegates run <callId> -w scratch --no-keep --json` *(pi-only mux-free RPC runner, `gt-capabilities.md` §3; non-pi models enable `Send wave to live orchestrator` via `mu agent send` or `mu task check`).*
  - **With Ask #4:** Collapses into one `mu delegates wave <wave> -w scratch --record <ws>/<parent> --run --spec - --json`.
- **Records:** `N` `kind=delegate` tasks in `scratch`, `N` `delegate_calls` rows (`judges` edges → `<ws>/<parent>`), report notes on each delegate task, `verdict` notes on `<ws>/<parent>`. UI-launched calls never spoof `MU_ACTOR_SESSION`.

### G5 · Propose / Run Worktree Merge (`m`) — Code integration as a `merge_<id>` task
- **Where:** `GoalView` parent/worker row, `Join Review` screen, `WorktreeDiffPanel` header.
- **Keyboard:** `m` → **Merge Proposal** lists completed unit tasks in DAG order with commit SHAs (parsed from `CLOSE:` notes + read-only `git log` on live worktrees / `refs/mu/collect/<ws>/<agent>` / `mu/<ws>/*` branches), `Alt+j`/`Alt+k` reorders picks, `[c]` collects remote worktrees first, choose **Spawn `merge_<parent>` worker** (default for ≥2 units, `mu/skills/mu/recipes/merge.md`) or **Send cherry-pick to orchestrator** → `Cmd+Enter`.
- **Calls today (mural never runs `git merge`/`cherry-pick`/`push`):**
  1. *(If remote uncollected)*: `mu agent collect <agent_i> -w <ws> --json`
  2. `mu task add merge_<parent> -w <ws> --title="merge: <parent> (<u1..uN>)" --blocked-by <u1> ... <uN> --blocks <parent> --note - --json` (stdin = ordered cherry-pick SHAs, append-only conflict rule, gate command, `"record GATE: + tip SHA; never push"`).
  3. `mu agent spawn merge-<parent> --next-free -w <ws> --worktree --task merge_<parent> --json`
- **Records:** `merge_<parent>` task (`blocked-by` units, `blocks` `<parent>`), merge worker transcript/diff, `GATE:` + `CLOSE: <tip-sha>` notes.

### G6 · Join / Decide (`J`) — Compare, record kept vs dropped + rationale, close parent
- **Where:** `GoalView` row/toolbar/`FocusBar`, `ThreadView` header/`PromptRail`, `NextView` `join_ready`/`wave_ready` card, `TaskDetailView`.
- **Keyboard:** `J` opens **Join Review** → `j`/`k` navigates candidates → `k` toggles **Keep**, `x` marks **Drop (`superseded`)**, `X` marks **Reject (`rejected`)**, `d` previews diff/report, `p` promotes a refuter finding into a new blocker task, `S` requests orchestrator synthesis → `Tab` to Rationale + `[x] Close <parent> if ready` → `Cmd+Enter`.
- **Calls today (Slice 1):**
  1. Each dropped/rejected `work` task `<d_i>` *(works even on `CLOSED/done` → `CLOSED/superseded`, `mu/src/tasks/lifecycle.ts:331`)*: `mu task close <d_i> -w <ws> --as superseded --why - --json`
  2. Optional live worker cleanup on dropped tasks: `mu agent close <a_i> -w <ws> --json` → `mu agent close <a_i> -w <ws> --if <rev> --keep-branch --json` *(preserves unmerged commits on `mu/<ws>/<agent>-<sha12>`; refuses dirty trees safely unless user confirms `--discard`).*
  3. Structured review receipt on `<parent>`: `mu task note <parent> -w <ws> --review --json -` writing canonical `JOIN [v1]` header (`target`, `mode`, `kept` tasks/calls/SHAs, `dropped` tasks+substates, `rationale`). *(Replaced in Slice 3 by atomic **Ask #3** `mu task join`.)*
  4. Optional notify live caller/orchestrator thread: `mu agent send -w <ws> <orch> - --json`
  5. If `Close <parent>` checked: `mu task close <parent> -w <ws> --if-ready --evidence - --json`.
- **Records:** `CLOSED/superseded|rejected` + `kind='close'` notes on dropped tasks, `mu/<ws>/*` preserved branches, `kind='review'` `JOIN [v1]` receipt on `<parent>` (`task.join` op with Ask #3), `CLOSED/done` on `<parent>`.

---

## 3. Data Model

`mural` adds **zero** shadow databases: every entity lives in `mu.db` or harness JSONL, projected into `GoalData` with explicit `Receipt { source, precision, durability }`.

```ts
export type JoinMode = "pick" | "combine" | "wave" | "merge";

export interface JoinReceipt {
  id: string;                              // note seq today; task_joins.id with Ask #3
  targetTaskKey: string;                   // e.g. "mural-040/fix-race"
  mode: JoinMode;
  kept: { ref: string; sha?: string; sessionKey?: string; turnId?: string }[];
  dropped: { taskKey: string; substate: "superseded" | "rejected" | "duplicate" | "wontfix" }[];
  wave?: string;                           // wave label when joining a delegate fan-out
  rationale: string;
  actor: ActorBadgeInfo;                   // literal_user `○ user` or session `π`
  at: string;
  receipt: Receipt;                        // Slice 1: mu:task_notes/review (entity, durable)
}                                          // Slice 3: mu:task_joins (entry, durable)

export interface TaskForkOrigin {
  taskKey: string;
  parentSessionKey: string;
  originEntryId?: string;                  // real parent entryId (separate from displayPromptId)
  lineage: "transcript_fork" | "brief_seeded";
  receipt: Receipt;                        // pi/claude/codex header + Ask #1 op vs brief note
}
```

| Concept | Exists in `mu` / harness today (Slice 1) | Added by Upstream Asks (Slices 2–4) |
|---|---|---|
| **Task fork (`▭` + `◖`)** | `tasks(kind='work')` + `task_edges(blocks)` + `agents` + `worktrees`; `FORK-ORIGIN:` in `task_notes(kind='brief')` (`lineage: "brief_seeded"`). | **Ask #1:** `--fork-from <session> [--at-entry <id>]` creates branched harness JSONL (`parentSession`/`forkedFrom`/`forked_from_id`) + `agent.fork` op (`lineage: "transcript_fork"`, `⑂`). |
| **Local `/tree` (`⎇ n`)** | Pi JSONL `id`/`parentId` tree + `activeLeafId` + `branch_summary` (`2/196` files, `gt-usage.md` §1.1). Read-only on inactive leaves. | **Ask #1:** `mu agent navigate --entry <id> [--summarize]` moves live pi leaf over `ctl`. |
| **Task / Wave split** | `task.add` batch (`--blocks`); `delegate_calls` + `tasks(kind='delegate', wave)` + `judges` projection (`goals.ts:116`). | **Ask #4:** Atomic `mu delegates wave` op group + `wave.pruned_summary` surviving `mu delegates prune`. |
| **Provenance & origin** | Capture v7 `ops.actor_session` / `actor_anchor` (`100%` on bash crew `work` ops; `0%` on `mu-run.ts` delegate ops; `98.9%` pre-v7 `NULL`, `gt-usage.md` §4). | **Ask #2:** `mu-run.ts` sets `MU_ACTOR_SESSION`/`ANCHOR`; `--origin-session`/`--origin-anchor` on UI writes; sync segment v3 + `listActorOps`. |
| **Return (`⇠`)** | Caller JSONL `mu-keep-driving` settle + `branch_summary` (`pi-jsonl.ts`). Slice 1 fixes wake-pointer false positive & singular `call_id` miss. | **Ask #2:** Exact `toolCallId` on `delegate.register` links `codemode`-launched waves (`51.1%` of calls, `gt-usage.md` §2.2) to exact caller turn. |
| **Join / Acceptance** | Dropped tasks `CLOSED/superseded|rejected` (`kind='close'`); structured `JOIN [v1]` in `task_notes(kind='review')` (never `mu task accept`, which is triage!). | **Ask #3:** `mu task join` verb + `task_joins` table (`listTaskJoins` SDK), atomic across drop-closes + receipt + `--if-ready` parent close. |
| **Worktree merge** | Detached `worktrees`, `refs/mu/collect/<ws>/<agent>`, `mu/<ws>/<agent>-<sha12>` kept branches, `merge_<n>` task + `GATE:` / `CLOSE: <sha>` notes + read-only `git cherry HEAD` patch-equivalence check. | None needed (`mu` recipe + read-only `git` check in `mural` already cover linear cherry-pick/FF workflows). |

**Slice 1 `JOIN [v1]` `kind='review'` note grammar** (written on `<target>` via `mu task note --review -`, validated against existing cone task/call keys on read; append-only `joins: JoinReceipt[]` on `GoalData` supports iterative waves and `combine` joins):
```text
JOIN [v1] target=mural-040/fix-race mode=pick
KEPT: mural-040/fix-chan sha=a41b9c2 session=pi:01a2…@e91f
DROPPED: mural-040/fix-mutex (superseded), mural-040/fix-actor (superseded)
RATIONALE: Channel eliminates lock-order inversion (+14/-6, 42/42 tests); mutex deadlocked under c2.
```
Pressing `k` on `≥2` candidates switches `mode=combine` (co-winners stay `CLOSED/done`, or `m` spawns `merge_<target>` to integrate both). Joining a wave with `refused`/`pending` calls requires explicit confirmation (`"Record partial wave (6/8)"`) or `[r] Reissue` first.

---

## 4. Views & Join Review Screen

- **Goal Page (`GoalView`):**
  - **`FocusBar`:** Shows pinned `ws/id`, blocker progress, and a live **Join-ready pill** (`[J · 3/3 forks ready]` or `[J · wave 8/8 available]`) whenever an open node's sibling blockers or wave calls all have results available.
  - **`TopologyStrip` (`≤16n/24e`, `z` → `≤25n/40e`):** Renders diamond splits (`u1..u4 → merge_parent → parent`), `❐ ×N` wave nodes (`judges` solid violet), and `⑂` fork badges. After Join, `CLOSED/superseded|rejected` siblings fold into a single `+2 superseded` pill on the parent edge (`l` expands).
  - **Outline & Gutter:** Tasks display 3-state badges strictly separately: **`available`** (`CLOSED/done` or delegate `done`, muted emerald) · **`⇠ returned`** (settled in caller transcript; wake-only pointers show `… wake queued · not settled`) · **`✓ accepted`** (valid `JoinReceipt` naming kept/dropped).
  - **Docked Peek (`Space`/`Enter`):** Opens the bound task's `ThreadView` (`◖`) or `WorktreeDiffPanel` (`d`) beside the outline without losing `j`/`k` outline scan.
- **Thread View (`ThreadView` + `PromptRail`):**
  - **Task Lens Bar** pinned above the transcript: `▭ ws/fix-chan · IN_PROGRESS · ±2 files (+14/−6) · Siblings: 2 [Compare (J)]` (or `◌ Unbound context — press f / s / w to start Goal`). Conversations are explicitly experienced as views onto their task.
  - **`PromptRail`:** `⎇ n` marks local `/tree` prompt rewinds (`active | inactive` only). Turns that originated a task fork or wave display `⑂ ws/fix-chan` or `❐ ×8` jump chips.
- **Graph (`GraphView`):** Spatial `h`/`j`/`k`/`l` node navigation now supports `f`, `s`, `w`, `m`, `J` directly on the selected `▭` card. Superseded sibling forks collapse by default (`c` toggles closed/superseded). `merge_<id>` tasks appear naturally as diamond integrators before the umbrella.
- **Next (`NextView`):** Adds two task-first `NextKind`s computed from `mu` state: **`wave_ready`** (all calls in a wave terminal, zero `JoinReceipt` on target — rescues the `26.4%` unreturned waves!) and **`join_ready`** (≥2 sibling tasks or `merge_<id>` completed under an open parent). Pressing `J` opens Join Review directly.

### Join Review Screen (`J` — docked comparison modal, `Esc` closes)
One keyboard-first layout (`j`/`k` rows, `k` Keep, `x` Superseded, `X` Rejected, `d` inline diff/report, `Tab` rationale, `Cmd+Enter` commit) adapting across 3 modes:

```text
┌─ JOIN REVIEW · Goal: mural-040/fix-race ─────────────────── Mode: Pick / Combine ─┐
│ Candidates (3 sibling task-forks)                Receipt target: mural-040/fix-race│
│ ▸ [KEEP k] ▭ fix-chan   CLOSED/done  ◇1✓  ±2 (+14/-6)  ⑂ pi:01a2@e91f  CLOSE: a41b9c│
│     "Replaced shared lock with bounded channel; vitest 42/42 pass (1.8s)"   [d Diff]│
│   [DROP x] ▭ fix-mutex  CLOSED/done  ◇1✗  ±4 (+39/-12) ⑂ pi:01a2@e91f  CLOSE: 77c01e│
│     "Deadlocks under re-entrant abort; refuter c2 reproduced hang"   → superseded  │
│   [DROP x] ▭ fix-actor  IN_PROGRESS  —    ±7 (+112/-8) ⑂ pi:01a2@e91f  live worker │
│     "Still refactoring mailbox types…"  (will close agent --keep-branch) → superseded│
├───────────────────────────────────────────────────────────────────────────────────┤
│ Rationale: Channel eliminates lock-order inversion (+14/-6); mutex refuted by c2. │
│ [x] Close dropped agents (--keep-branch)  [x] Propose/send cherry-pick a41b9c (m) │
│ [x] Close mural-040/fix-race --if-ready                            [Cancel] [Join]│
└───────────────────────────────────────────────────────────────────────────────────┘
```
- **Wave mode (`❐ ×N`):** Groups calls failure-first (`✗ Refuted`, `⊘ Refused` with `[r] Reissue`, `○ Research / No verdict` covering the `47.4%` open-ended runs, `✓ Confirmed`), shows 3-line report digests + honest `⇠ settled` vs `return not recorded`, `[p]` promotes any finding to a blocker task, and `[S]` sends all `N` task keys to an orchestrator to draft the synthesis.
- **Merge mode (`merge_<id>` / worker subtasks):** Lists worker tasks in DAG order, shows `CLOSE:` SHA + worktree diff + `git cherry HEAD` patch-equivalence status (`merged` / `clean-unmerged` / `dirty`), `[m]` spawns `merge_<id>`, and once `GATE:` passes, offers `[Copy / Send git merge --ff-only <tip>]` + parent close.

**Scale & performance budgets (`gt-usage.md` §1–§4):**
- *Short abandoned forks (`498` `/tree` arms, `92.2% ≤ 60s`):* **0** task rows or graph nodes; confined to `PromptRail` (`⎇ n`).
- *Many task-forks (`5–20+` alternatives):* On Join, `CLOSED/superseded|rejected` siblings collapse into one `+k superseded` bundle pill, keeping `TopologyStrip` strictly inside `≤16 nodes / ≤24 edges` (`z` → `≤25 / ≤40`, `graph-spec.md` Q4).
- *Wide delegate waves (`5–77` calls, `p90=8`, `max=77`):* One `❐ ×N` node in strip, `ROSTER_PAGE = 25` virtualized/paged outline roster, failure-first buckets in Join Review, and `≤8` concurrent `mu delegates run` workers (`queued` in `mu.db`, never dropped).
- *Hundreds of sessions/ws (`max 315` spawns, `4,345` pi files):* `buildGoal` indexes by cone task keys first and lazily opens only referenced transcripts (`O(cone)`, zero fleet scans).

---

## 5. Three Walkthroughs

### (a) "Try 3 approaches to this bug" — Fork conversation 3 ways, compare, keep one
1. **Select fork point:** In `ThreadView` (`pi:01a2…`), press `k` twice to focus the user turn right after reproducing the race bug. Press **`f`**.
2. **Fork 3 task-arms:** Modal opens (if unbound, pre-fills new Goal `fix-race`). Press `Alt+Enter` twice for 3 arms: `fix-mutex: Try coarse mutex`, `fix-chan: Try bounded channel`, `fix-actor: Try actor loop`. `--worktree` is **on**. Press **`Cmd+Enter`**.
   - *Runs:* `mu task add fix-race …` (if needed), `mu task add fix-mutex fix-chan fix-actor --blocks fix-race --note -`, and 3× `mu agent spawn worker-1 --next-free --worktree --task <id> [--fork-from pi:01a2 --at-entry e91f] --send -`.
3. **Watch in parallel:** Press `g o` (`GoalView`). Three `▭` rows run concurrently (`sky`) in isolated worktrees without clobbering files; `j`/`k` + `Space` peeks each live conversation (`◖`), `d` inspects live worktree diffs.
4. **Compare & decide:** `fix-chan` and `fix-mutex` finish; `FocusBar` shows `[J · 2/3 done]`. Press **`J`** → Join Review opens. `j` to `fix-chan`, press **`k`** (marks `fix-chan` **Keep**; auto-marks `fix-mutex` and running `fix-actor` **Drop: `superseded`**). Press `d` to verify `+14/-6` diff.
5. **Join & integrate:** Check `Send cherry-pick a41b9c to orchestrator` (or `m` for `merge_fix-race`), `Tab` → type `"Channel fixes lock inversion; 42/42 tests green; mutex refuted"`, press **`Cmd+Enter`**.
   - *Runs:* `mu task close fix-mutex --as superseded --why -`, `mu task close fix-actor --as superseded --why -`, `mu agent close` on live `fix-actor` (`--if <rev> --keep-branch`, saving `mu/<ws>/worker-3-<sha>`), `mu task note fix-race --review -` (`JOIN [v1]`), and `mu agent send` to land `a41b9c`, followed by `mu task close fix-race --if-ready --evidence -`.

### (b) "Research this question" — Split into 8 delegates, results return, synthesise, accept
1. **Open Wave Split:** On Goal `mural-040/q-sync` (`g o`, or from orchestrator `ThreadView`), press **`w`**.
2. **Fan out 8 angles:** Wave label defaults to `q-sync-audit`, target `--record mural-040/q-sync`. Paste 8 research lines (segment format, HLC drift, WAL lock, FTS rebuild, prune safety, lease recovery, heap window, migration v3) → **`Cmd+Enter`**.
   - *Runs:* 8× `mu delegates register … -w scratch --wave q-sync-audit --record mural-040/q-sync --text -` + bounded `mu delegates run` pool (`≤8` mux-free `pi --mode rpc` processes).
3. **Watch & survive missing settles:** `GoalView` renders `❐ ×8 q-sync-audit`. Within ~4.4 min (`gt-usage.md` §3.5), all 8 `kind=delegate` tasks close (`available` in `mu.db` immediately, even with zero caller-transcript settles). `Next` and `FocusBar` light up `wave_ready: J · 8/8 available`.
4. **Synthesise & accept:** Press **`J`**. Join Review (Wave mode) groups 2 `REFUTED` assumptions at top, 2 `CONFIRMED`, and 4 open-ended research briefs (`verdict: null`). Press `p` on a `REFUTED` row to spawn follow-up blocker `fix-hlc-tiebreak` (`mu task add --blocks q-sync`). Press **`S`** (`Synthesize via orchestrator` — sends the 8 delegate task IDs to orchestrator `pi` pane, or edit digest directly), review rationale in editor, uncheck `Close q-sync` (since `fix-hlc-tiebreak` is still open), press **`Cmd+Enter`**.
   - *Runs:* `mu task note q-sync -w mural-040 --review -` recording `JOIN [v1] mode=wave wave=q-sync-audit` + synthesis. Wave badge flips from `available · acceptance not recorded` → `✓ accepted`.

### (c) "Build this feature" — Split into 4 worktree subtasks, review, merge, close parent
1. **Split DAG + spawn:** On Goal `mural-040/fsj-ui` (`g o`), press **`s`**. Enter 4 lines:
   `fsj-types: Shared JoinReceipt types`
   `fsj-api: Server CLI routes -> fsj-types`
   `fsj-modal: JoinReview UI -> fsj-types`
   `fsj-e2e: Playwright suite -> fsj-api, fsj-modal`
   Keep `Spawn ready + auto-queue blocked` and `--worktree` checked → **`Cmd+Enter`**.
   - *Runs:* `mu task add` (4 tasks `--blocks fsj-ui`), `mu task block` (diamond edges!), `mu agent spawn --worktree --task fsj-types`, and `mu task auto` on the 3 dependents.
2. **Watch & review diffs:** As `fsj-types` closes, `fsj-api` and `fsj-modal` run in parallel worktrees, converging into `fsj-e2e` (`TopologyStrip` renders the exact 6-node diamond). Press `j`/`k` → `Space` → `d` to review each worker's `WorktreeDiffPanel`; press `c` on a hunk to send inline review comments via `mu agent send` before the worker closes.
3. **Propose merge task:** All 4 close `done` with `CLOSE: <sha>` notes. Press **`m`** on `fsj-ui` → Merge Proposal lists the 4 SHAs in topological order → **`Cmd+Enter`**.
   - *Runs:* `mu task add merge_fsj-ui --blocked-by fsj-types fsj-api fsj-modal fsj-e2e --blocks fsj-ui --note -` + `mu agent spawn merge-fsj-ui --worktree --task merge_fsj-ui`.
4. **Gate, FF-land, and close parent:** `merge-fsj-ui` cherry-picks all 4 commits linearly, runs `pnpm check && pnpm test`, and closes `done` with `GATE: pass · tip 4d82e19`. Press **`J`** on `fsj-ui` → verify gate + `git cherry` status, click `Send FF push to orchestrator` (`git merge --ff-only 4d82e19`), keep `[x] Close fsj-ui (--if-ready)` checked, enter summary → **`Cmd+Enter`**. `fsj-ui` transitions to `CLOSED/done` with durable `JOIN [v1]` + `CLOSE: 4d82e19` receipts.

---

## 6. Honesty & Degradation

`mural` immediately fixes 3 honesty bugs found in Stage 0 (`gt-capabilities.md` §5, `gt-usage.md` §2.2): (1) `pi-jsonl.ts` stops marking an idle wake (`mu-delegate` `details.calls`) as `⇠ returned` before `mu-keep-driving` settles (`… wake queued` instead); (2) `pi-jsonl.ts` matches singular `details.call_id` fallback deliveries and scans `codemode` tool results for `call_id`s; (3) `WriteModals.tsx` fixes the swapped `--mule`/`--host` host-field label.

| State / Gesture | Today (Slice 1 — zero upstream asks) | After Upstream Asks (Slices 2–4) |
|---|---|---|
| **G1 Fork from turn** | Creates task + worker with editable `FORK-ORIGIN:` brief note. Rendered as `▭` + `◖` (`brief-seeded · no transcript lineage`), **never** a fake `⑂` fork glyph. | **Ask #1:** Exact prefix copied (`pi`/`claude` entry-level; `codex` whole-session until `app-server` verified, showing `fork point unknown`). Solid `⑂` (`precision: "entry"`). |
| **G2 Historical `/tree`** | Read-only banner kept; `f` forks into a new task; `Shift+F` runs `murmur jump` to pane with `/tree` hint. | **Ask #1:** `Shift+F` calls `mu agent navigate` over `ctl`; `Composer` unlocks once active leaf switches. |
| **Wave caller attribution** | Direct `mu_delegate` + `codemode` `call_id` JSONL scan (`pi-jsonl.ts`); UI-launched waves show `caller: ○ user` (`caller turn not recorded`). | **Ask #2:** `mu-run.ts` stamps exact `actor_session` + `actor_anchor` on 100% of extension delegate ops; `--origin-anchor` links UI writes without spoofing actor. |
| **Result available vs `⇠` vs Accepted** | `available` = `CLOSED` / `delegate_calls.state='done'`; `⇠` = verified settle entry only; `accepted` = validated `JOIN [v1]` `kind='review'` note (`mu:task_notes/review`, `precision: "entity"`). Free-text `ACCEPT:` stays `untyped note`. | **Ask #3:** `mu task join` emits native `task.join` op (`mu:task_joins`, `precision: "entry"`), atomic with sibling closes and `--if-ready`. |
| **Pruned waves (`9:1`)** | Recovered only when caller JSONL survives on disk; otherwise absent (never fabricated). | **Ask #4:** `wave.pruned_summary` preserves exact counts, targets, and verdicts after `mu delegates prune`. |
| **Worktree integration** | `mural` checks `git cherry HEAD <sha>` (catching `64.3%` cherry-picked patches that `merge-base --is-ancestor` misses!) vs `CLOSE:` SHA notes, labelling `patch-equivalent on HEAD` vs `note-attested only`. | Unchanged (exact read-only `git` + `mu` notes). |

**Harness × placement honesty (`gt-capabilities.md` §1–§3):**
- **`pi` (`π`):** Full `PromptRail` `⎇ n`, `mu_delegate` waves, mux-free `mu delegates run`, and entry-level `--fork-from … --at-entry` + `navigate` with Ask #1. Works across `local`, `remote workspace` (`--mule`, implies `--worktree`, worker-only), and `remote loop` (`--host`, requires non-empty brief — always supplied by G1/G3).
- **`Claude Code` (`✻`) & `Codex` (`◈`):** Linear transcript view; Slice 1 task-forks via `brief_seeded` + `--cli claude|codex`. With Ask #1: Claude entry-level fork via Agent SDK `forkSession(id, {upToMessageId})` (falling back to CLI `--resume <id> --fork-session` if SDK unavailable); Codex whole-session fork via `codex exec fork <id>` displaying `fork point unknown` (upstream `app-server` `thread/fork` `lastTurnId` gated until locally verified). Native Claude/Codex subagents never fabricate `mu` waves unless recorded via `mu task check`/`verdict`.
- **Remote `pane_only` (`▤`) & `--host` worktrees:** No fake turn anchors; session-level correlation via `actor_session` once Ask #2 sync v3 lands; **G5** runs `mu agent collect <name> -w <ws>` to pin `refs/mu/collect/<ws>/<name>` before spawning `merge_<id>`.

---

## 7. Upstream Asks

All 4 asks target **`mu`** (using already-installed `pi` / Claude SDKs internally; zero asks to external harness vendors, zero new `murmur` verbs):

1. **Ask 1 (`mu` spawn/ctl): `--fork-from` & `agent navigate`**
   - *Surface:* `mu agent spawn <name> --fork-from <sessionKey> [--at-entry <entryId>]` (calls pi SDK `SessionManager.open(p).createBranchedSession(entryId)` or CLI `--fork`; Claude SDK `forkSession(id, {upToMessageId})` or `--fork-session`; Codex `exec fork <id>`; logs `agent.fork` op `{parentSession, originEntryId, childSession}`) + ctl `navigate` exposed as `mu agent navigate -w <ws> <agent> --entry <entryId> [--summarize]`.
   - *Unlocks:* Exact `⑂` conversation-prefix forks at any turn in **G1**; live leaf switching in **G2**.
2. **Ask 2 (`mu` provenance & sync): Extension `actor_session` + `--origin-anchor` + sync v3**
   - *Surface:* Inject `MU_ACTOR_SESSION` / `MU_ACTOR_ANCHOR` in `mu/extension/mu-run.ts` (fixing `0/44` `delegate.register` provenance, `gt-usage.md` §4); add `--origin-session <key> --origin-anchor <id>` on `mu task` / `mu delegates` CLIs; carry provenance columns in segment v3 (`segment-line.ts`) + narrow SDK `listActorOps(db, { workstream?, intents?, since? })` (`docs/upstream-asks.md` #4, #6).
   - *Unlocks:* Exact turn attribution for `codemode` waves and human UI writes; cross-machine sync.
3. **Ask 3 (`mu` tasks): Atomic `mu task join` verb & `listTaskJoins` SDK**
   - *Surface:* `mu task join <target> -w <ws> --keep <ref...> [--drop <id:substate>...] [--wave <label>] [--sha <sha>] [--close-if-ready] --why - --json` + SDK `listTaskJoins(db, { workstream })`. Runs drop-closes, `task_joins` insert, and `--if-ready` close in one SQLite transaction (leaving `mu task accept` untouched for triage).
   - *Unlocks:* Single-transaction **G6** Join execution and `precision: "entry"` native `JoinReceipt`s.
4. **Ask 4 (`mu` delegates): `mu delegates wave` batch + prune-retained summary**
   - *Surface:* `mu delegates wave <label> -w scratch --record <ws>/<task> --caller <id> [--run --concurrency <k>] --spec - --json` + `wave.pruned_summary` record written by `mu delegates prune` before deleting closed delegate tasks.
   - *Unlocks:* Single-call wave launch in **G4** and lossless post-prune wave rosters on `GoalView`.

---

## 8. Incremental Plan

- **Slice 1 — `mural`-only (ships today, zero upstream changes):**
  - Unblock unbound threads (auto-seed Goal task on write); fix `pi-jsonl.ts` wake/singular-`call_id`/`codemode` readers + `WriteModals.tsx` placement bug.
  - Ship **G1** (brief-seeded `1..N` task-forks + `--worktree` worker spawn), **G3** (Split + DAG chains + worker/`auto` dispatch), **G4** (`mu delegates register` + bounded `run` pool), **G5** (`merge_<id>` task generator + `git cherry` check), **G6** (**Join Review** screen writing `task close --as superseded`, `agent close --keep-branch`, `JOIN [v1]` `--review` note, `task close --if-ready`), and `Next` `wave_ready` / `join_ready` cards.
- **Slice 2 — after Ask #1 (`--fork-from` & `navigate`):** Upgrade **G1** from `brief-seeded` to exact entry-level transcript forks (`⑂` solid receipt) and enable **G2** (`Shift+F` in-place `/tree` continuation).
- **Slice 3 — after Ask #3 (`mu task join`):** Replace **G6**'s sequential CLI sequence + `JOIN [v1]` `--review` note with one atomic `mu task join` transaction and `listTaskJoins` (`precision: "entry"`).
- **Slice 4 — after Asks #2 & #4 (Provenance/Sync v3 & `delegates wave`):** Stamp exact `mu-run.ts` + `--origin-anchor` provenance across machines (`listActorOps` drops the 20k log window) and swap **G4**'s loop for `mu delegates wave` + prune-retained wave summaries.

---

## 9. Risks & Strongest Argument Against This Attempt

**The strongest argument against Task-First ("Task Weight & Speculative Pollution"):**
Not every "what if?" deserves durable project state. When a user is 40 turns deep in a debugging chat and wants a 2-turn throwaway check (*"what if I swap the regex for a parser?"*), Task-First mints `mu` tasks and `blocks` edges in `mu.db` — synced into the append-only `ops` log across machines forever — whereas a Chat-first `/fork` keeps failed experiments as disposable local JSONL files. If `f` makes speculative branching 10× cheaper, workstreams risk accumulating hundreds of `CLOSED/superseded` micro-tasks. Worse, in **Slice 1** (before Ask #1 `--fork-from` lands), forking a task from turn 40 starts a fresh worker with a summary brief rather than the parent's full 40-turn implicit model context, risking lost conversational nuance until Ask #1 ships.

**Operational risks & concrete mitigations**
- **Speculative clutter in lists/graphs:** Sub-minute rewinds stay in `/tree` (`⎇ n`, zero tasks); `mu task list` already hides `CLOSED` by default; `GoalView` and `GraphView` fold `CLOSED/superseded|rejected` siblings into one collapsed `+k superseded` badge on Join.
- **Partial failure across multi-CLI writes (Slice 1 G1/G6):** Before Ask #3, G1 (`task add` → `agent spawn`) and G6 (`task close` × K → `task note` → `close --if-ready`) span sequential `execFile` calls. Mitigated via journaled `--attempt` keys on `spawn`, idempotent `task close`, and stateful `[Retry remaining steps]` recovery inside the modal.
- **`mural` restart during server-hosted `mu delegates run` (Slice 1 G4):** Restarting `mural` mid-wave sends SIGTERM to active `delegate-process` children, marking in-flight calls `cancelled` or `unknown` (`delegate-process.ts:13-16`). Mitigated by keeping `delegate_calls` in `mu.db` as source of truth and surfacing `[r] Reissue` at the top of the Wave Roster.
- **Worktree disk & dirty-close refusals:** Parallel `--worktree` forks multiply repo checkouts, and `mu agent close` refuses dirty trees (`agent-close.ts:183`). Join Review explicitly flags `dirty` dropped worktrees with an opt-in `[Discard uncommitted (--discard)]` toggle vs leaving the worktree intact.
