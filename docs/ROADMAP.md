# mural roadmap (living)

## v0.3.0
- Discussion / Fork graph (pi /tree + /fork, Claude /fork, Codex forked_from_id, mu_delegate fan-outs) correlated with the mu task DAG.
- Clipboard: copy any text block, code block, diff hunk, image, artifact, or turn (as Markdown / raw / image) with one key; paste images and text into the composer and comments.
- Commenting everywhere (see below), with a decision on where task comments are delivered.

### Commenting decisions (user-approved 2026-11-26)
1. **Task comments go to both places:** always recorded as a `mu` task note (the durable record), and also sent to the task's owning agent when it is live.
2. **Storage:** drafts stay in `localStorage`; **sent batches persist in `mu`** as a note on the bound task, marked as a review. `mu task note` has no `--kind review` today (only plain notes and `--report`), so add a `review` note kind upstream in `mu` (non-papering rule) and expose it via the SDK for mural to read back.
3. **One global Review Outbox ("Comment Closet")** across all threads, tasks, and artifacts (surfaced as an amber badge in `TopBar` whenever undelivered drafts/failed comments exist):
   - Groups undelivered comments by intended destination, flagging dead/closed/missing agents clearly instead of letting comments die inside a closed session's `localStorage`.
   - Any undelivered group can be **redirected to any live agent** (e.g. orchestrator or replacement worker), **filed as a `mu task note`** (durable even with 0 live agents), **copied as `# Review feedback` Markdown** (clipboard fallback), or (in `v0.4.0`) used to **spawn/fork** a fresh agent seeded with those comments.
   - **Explicit delivery state machine & failure-mode handling** (`draft | sending | sent | indeterminate | failed` — never mark `sent` unless confirmed):
     - *Agent gone/closed* (`not_found`): flag destination dead → one-click Redirect / File as task note / Copy.
     - *Agent busy or blocked on permission* (`undelivered` / gate error): offer Queue-after-turn (`--steer` on pi) or Keep in Outbox.
     - *Agent ran `--fresh` or switched tasks*: warn that context changed before sending, include frozen quote + source task/turn ref.
     - *Timed out / `ack: unknown`* (`indeterminate`): **never auto-resend** (prevents duplicate reviews); surface `mu agent check` status and require explicit human retry.
     - *Remote SSH down / oversized payload*: keep in Outbox; for large batches, offer filing as a `mu task note` and sending a short pointer.

### Thread rendering layout (v0.3.0)
The current layout nests tool calls inside work-run cards inside turn cards. It reads as boxes in boxes and is hard to scan. Redesign it:
- **Spike first:** study how t3code, the Codex app, Claude.ai, Cursor and Zed render agent turns and tool activity, and capture screenshots and the patterns they share.
- **Direction to evaluate:** one flat timeline column with no card chrome per turn. Tool calls become single quiet lines (icon · verb · target · duration) that expand in place. Edits show a compact `+n −m` chip that opens the diff, and errors stand out. Assistant prose gets the most space.
- Keep everything the current view does: work-run collapsing, inline diffs, artifacts, comments, live streaming, `/tree` branches.
- **User-input anchors (t3code pattern):** a slim rail beside the scrollback with one marker per user prompt. Hover shows a preview, click jumps there, and keys step to the previous/next prompt. Markers show existing `/tree` branches at that prompt (`⎇ 2`) and the current path.
- **Every user input is a fork point.** pi's `/tree` branches by re-asking from an earlier user message, and Claude/Codex `/fork` start from a turn. So the anchor is where fork lives in the UI: `⋯ → Fork from here` (`v0.4.0+` write action), while `v0.3.0` already shows the anchors and existing branches read-only.
- ~~**Bug:** delegates in `scratch` that judge tasks in another workstream are dropped from that workstream's graph (`src/server/adapters/mu.ts`).~~ Fixed in v0.2.1.
- ✅ **Done — Thread identity:** switch `sessionKey` from pane-based to `<harness>:<sessionId>`; resolve closed sessions from disk.
- **Upstream `mu` provenance:** `actor_session` / `actor_anchor` on every op (see `docs/design/thread-task-graph.md`, "Revised v0.3.0 plan").

### Visual distinction: tasks vs agent threads (v0.3.0)
In `Next` (and anywhere both appear: Agents, Cmd+K, Graph side panels), task items and agent-thread items look the same. Give each its own consistent visual language, used everywhere:
- **Tasks:** square-cornered card, left status bar in the task-status colour, a task glyph (☐ / ◆), `ws/id` in mono, verbs like *needs a human*, *blocked*, *refused*.
- **Agent threads:** rounded "chat" card, harness avatar (pi / claude / codex …) with a live state dot (busy pulsing, needs input, idle), the last line of output as a preview, and placement badge.
- **Combined items** (a live agent bound to a task): thread card with a small linked task chip, so it reads as "this agent, on this task".
- Same shapes and glyphs in Graph cards, the thread-graph view and the command palette, so the eye learns one vocabulary.
- **Prerequisite for the thread↔task graph.** The overlay only reads if a glance tells a task from a thread, so this vocabulary is designed *for the graph first* and then applied to lists. It must cover every node type the graph will show: **task**, **delegate check**, **thread (session)**, **branch / fork point** (on a user prompt), **wave** (collapsed fan-out with verdict tally), and **actor kinds** (you, agent, daemon). Each gets a distinct shape, plus colour for state and icons for harness/verb. Shape must carry the type on its own, so it stays readable when colour is used for status, in focus-dimmed states, and for colour-blind users.

### murmur 3.0 + OSC 7501/7577 alignment (done)
- `mural` targets `murmur 3.0` (vtmux/Rex OSC 7501 program status + OSC 7577 `resume_command`).
- ✅ Done: the `harness_states` table is removed in murmur 3.0 and `mural` no longer depends on `store.listHarnessStates()` / `readHarnessStates()`; `resolve.ts` uses `mu ctl sessionFile → OSC 7577 resume_command → cwd+newest .jsonl`.
- ✅ Done: stable `<harness>:<uuid>` session identity and OSC 7577 resolution.

### Native Thread Telemetry Strip (v0.3.1)
- Surface structured telemetry directly on `AgentSummary` and as a clean native status strip in `ThreadView`: `cwd` (from `mu` / transcript header / `murmur`), `model`, `provider`, `effort`, `context_pct` / `context_tokens` / `context_window`, `usage.cache_read` / `cache_write` / `cost_total` (no fragile terminal scraping — uses structured fields directly, and strips the redundant cwd + usage footer lines from `AnsiText`).

### Keyboard Navigation & Cross-Tab Workflow Audit (v0.3.1)
- End-to-end audit of every workflow in and between tabs (`Next`, `Agents`, `Graph`, `Goal`, `Thread`, `TaskDetail`, `ArtifactPreview`, `ThreadDrawer`, `WorktreeDiffPanel`, `CommandPalette`, `Composer`):
  - Direct keyboard tab switching (e.g. `1`/`2`/`3`/`4` or `g n`/`g a`/`g g`/`g o` when not typing).
  - Consistent `j`/`k`/`Enter`/`Space`/`Esc`/`/`/`?` across every list, canvas, outline, drawer, and modal (no focus traps, no key collisions, deterministic `Esc` peel-off order).
  - Every keybinding shown in `?` (`ShortcutHelp`) verified against real handlers, and every handler documented in `?`.

## v0.4.0
- **Task & Note Humanizer + `Beautify` button**:
  - **Best-effort heuristic humanizer (instant, default on, with `Formatted | Raw` toggle)**: turns terse agent-written `mu` task briefs, verdicts, and close evidence (`GOAL:`, `INTERFACES:`, `FILES:`, `DONE WHEN:`, `VERIFY:`, `VERDICT:`, `EVIDENCE:`, `CLOSE:`, semicolon-packed evidence lines) into readable sections, bullet lists, file-path chips, and key-value tables without mutating the underlying note.
  - **On-demand `Beautify` button (agent-powered)**: runs a fast agent pass over the whole task + all its notes, verdicts, and comments to produce a clean, human-readable report (summary, decision/verdict table, timeline, clickable file/turn links), cached per `(taskKey, latestNoteSeq)` with a `Beautified | Formatted | Raw` toggle.
- **Harness / Model / Effort selector in Composer & Spawn/Fork modals**:
  - **Mid-stream (Composer footer bar)**: read-only harness badge + interactive **model & effort selector** (populated from cached harness model list, e.g. `pi --list-models`, switching live via `pi` ctl / harness command where supported; read-only where a harness doesn't support mid-session switching).
  - **New agent / Fork / Split modals**: full **harness + model + effort + 3-axis placement** (`local` / `remote workspace` / `remote loop`) selector.
- **Global / Optional Workstream Filter across views**:
  - Do *not* force a TUI-style "pick a workstream first" gate (default stays `All workstreams` so global `Next` triage and cross-machine fleet visibility remain instant).
  - Add a lightweight, persistent **Workstream Filter** pill/selector (reachable via `TopBar` + `Cmd+K`) that optionally scopes `Next`, `Agents`, `Graph`, `Goal` picker, and the **Review Outbox** to one workstream while you're heads-down on a project — and clears back to `All` in one click/key.

### Resizable & Expandable Sidepanel (v0.3.1)
- Every right-hand sidepanel (`ArtifactPreview`, `ThreadDrawer`, `WorktreeDiffPanel`, and Goal's docked Split Peek) gets:
  - A smooth **drag-to-resize left handle** (width persisted in `localStorage`, clamped to sensible min/max).
  - An **Expand / Restore** button (and hotkey) toggling between saved width and full/wide reading mode for wide diffs and HTML reports, plus clean **Collapse** (`✕` / `Esc`).

## v0.4.5 (dogfood release, 2026-11-27)

Shipped from dogfooding v0.4.0 on the `mural-demo` playground and live crews.

- **One keyboard model everywhere**: `j`/`k` (and arrows) move an active box with a blue ring
  in Next, Agents, Goal list, Goal board, Task notes and Thread turns; the page scrolls to follow.
  `0`/`Home` and `G`/`End` jump to top / bottom, `Enter` opens (Thread: expands a work run),
  `r` replies to the active note / turn, `c` comments on the task / turn. Graph: `h`/`j`/`k`/`l`
  spatial navigation with a camera that follows and a visible selection ring.
- **Back remembers where you were**: the active box and scroll position are restored per view.
- **Side-panel history**: `←` / `Backspace` in the right panel (artifact → linked artifact, drawer
  tab → artifact) and in the Goal peek (thread → thread, thread → artifact).
- **Artifacts**: relative links and images inside an artifact resolve against the artifact's own
  directory first (then the session cwd; allowed roots still enforced). File-backed HTML loads
  from its sandboxed `/artifact/…` URL so relative CSS / images / links work.
- **Agent roles**: orchestrator / worker / delegate / standalone on every agent, with a receipt
  (recorded by mu / murmur, or inferred from mu ops; inferred = dashed badge). One colour scheme
  for agent boxes across Agents, Next, Goal and thread headers; workers sort last and can be
  hidden. The Goal board shows the orchestrator next to its workers.
- **Goal**: `← All goals` back to a keyboard-driven goal list (replaces the dropdown); stale or
  out-of-filter pins fall back to the list; the peek is steerable, artifacts take over the peek
  panel, and you can comment from it; a `? Legend` in the topology strip explains glyphs,
  colours, lines and roles.
- **Comments**: `⌘↵` posts / sends immediately and only lands in the Outbox on failure; `+ Outbox`
  batches. Task review notes are filed as concise Markdown (no thread boilerplate). `c` / `r`
  open an auto-focused comment box; task notes live-refresh without a reload.
- **Thread**: diffs collapse smartly (latest run's small diffs open, older / large collapsed;
  repeated edits to one file deduped), the working spinner and status toasts no longer take
  layout space, popups dismiss on outside click, and a clearer "no steerable agent" banner.
- **Beautify**: fast default model (`anthropic/claude-haiku-5-5:low`, override with
  `MURAL_BEAUTIFY_MODEL`), formatting-only prompt, review comments kept out of the main note.
- **Fonts**: Nerd Font / Apple Symbols fallbacks so TUI glyphs never render as tofu.
- **Perf**: the Graph tab (React Flow + d3) is lazy-loaded; main bundle 870 kB → 671 kB.
- **Tests**: happy-dom click-through tests for the side-panel history and the Goal peek; fixed a
  stream race (a write landing before the first stat-poll baseline was missed).
- **Hardening from a two-model adversarial review (2 rounds)**:
  - Goal pin only clears on a confirmed 404 for that goal; `useJson` results are tied to their URL.
  - murmur is polled via `murmur status --json --cached` with a read-only SDK store (no
    in-process writes, no peer fetch on the poll path).
  - `⌘↵` send-now persists to the outbox before delivery and never double-sends
    (`indeterminate` items need Outbox confirmation).
  - One Esc stack (topmost layer first) that views respect; the Goal peek owns the keyboard;
    `Enter` never swallowed on focused controls; StrictMode-safe restore.
  - A `null` JSONL line no longer drops a transcript; Beautify via stdin (bounded, no implicit
    context, no EPIPE crash, cache keyed by prompt + model); no file-existence oracle via `base`.
  - Delivery invariant (`src/client/lib/outbox.ts`): an item id is POSTed at most once, except a
    retry after a definite failure or an explicitly confirmed `indeterminate`, and never unless
    its `sending` state was durably saved; claims check the durable store across tabs. Known
    limit: `localStorage` has no lock, so two tabs clicking within the same instant can still race.
  - Includes crew-rex's Rex pane support (jump / prompt / stop / glance).
  - Abort smoke-tested live: `mu agent abort` works (busy → idle in ~36 ms); `murmur stop` only
    delivers an Escape that pi ignores mid-tool, so mural reports it as unconfirmed
    (upstream ask #7).

## v0.5 (planned): fork / split / join

Approved design: [`docs/design/fork-split-join-spec.md`](design/fork-split-join-spec.md) (tournament, refutations and council in [`design/fsj-tournament/`](design/fsj-tournament/)).

- **Slice 1a (mural only, done 2026-11-28):** actor env scrub; transcript-reader fixes (`⇠` only on the active branch and only from structured delivery records; code-mode call ids unattributed until pi #16; `answered ●`); Join Review (paged roster, 2 previews, `JOIN [v1]` with a server-side dirty check, idempotent, `supersedes`); landing ladder on mu 6's `agent.close` landing record + `L` attest; client-side close guard (also re-run on the server for every close); `LAUNCH [v1]` slots matched exactly. Six adversarial review rounds: highs went 11 → 11 → ~5 → 4 → 3 → 3, then the user chose to ship with these **known issues (fix in Slice 2)**:
  - ✅ **Fixed in Slice 2.** ~~JOIN can miss a dirty worktree of a fork arm or subtask worker after a ghost-reap or `mu task release`.~~ JOIN now also probes the registered worktree at a fork arm's session cwd (`getWorktreeAt`) and the checkouts of every agent that claimed a subtask (`task.claim` ops; upstream #20 for the reaped-claimant workstream). Round-6 client review 2.2; `test/slice2-join.test.ts`.
  - ✅ **Fixed in Slice 2.** ~~`goalRevision` (GoalView) leaves out `ownerWorkstream` / `ownerIncarnation` / `setsUnreadable` / `slot.unknown`.~~ All four are in the key now. Round-6 client review 2.3; `test/slice2-revision.test.ts`.
  - **Upstream residuals:** a namesake `agent.close` is told apart by its incarnation (mu #17 resolved in `bdf34628` and adopted; only pre-#17 closes use the conservative fallback); some delegate transitions move no `latestSeq` (mu #18); code-mode call ids (pi #16).
- **Slice 1b (done 2026-11-29):** smoke-gated on Rex and tmux; Next set cards + `J`; `L` inside Join Review; `f` whole-session fork (N arms, `LAUNCH [v1]`, idempotent retry, Context shelf); `s` waves (`mural:<id>`, per-part `delegate:` slots, bounded runner) and subtasks (diamond-wired, worktrees default-on, capped); `p` Promote (never auto-dispatched); `R` relay (`RELAY [v1]`).
- **Slice 2 (done 2026-11-28):** Close runs `mu task close --if-ready` (U3; mu's `skipped: not_ready` is shown as refused); mural's guard keeps waves, launched slots and merge landing, re-run on the server for every close; the Slice 1a known issues are fixed; U2 close landing is read by the ladder; U4/#15 settles are read structurally. U1's op-level `actor_session` needed no mural deletion: mural reads each call's caller turn from transcripts, and the op session adds to that.
- **Slice 3 (done 2026-11-29, no pi change):** built on `mu agent navigate` (pi's own `navigateTree` over mu's ctl socket) instead of pi ask #12. Entry-level fork: an arm at any entry other than the active leaf, or before a user prompt, is spawned without `--send` and moved with `mu agent navigate --entry <id> --send -`; the child's fork point is read off its own branch (`forkedFrom.nodeId`, or `atRoot` for prompt 1), the Goal observes the arm "at" or "before" the LAUNCH entry, and inherited answers never count as the arm's. Prompt Rail ⋯ → Fork from here and `f` on any selected turn; a historical `/tree` branch offers Continue here (live idle pi agent) and Fork from here. Spec Amendments 2026-11-29; `test/s3-*.test.ts*`.
- **Slice 4 (built 2026-11-30, pending a coordinated merge):** mu sync v3 ([`design/sync-v3-slice4-spec.md`](design/sync-v3-slice4-spec.md)) is built on mu branch `feat/sync-v3` (schema 15, capture revision 10, segment writer v3) and adopted on mural branch `feat/slice4`. Neither is merged: mu's schema bump has to be coordinated with the `hooks-channel-on-osc` Stop-recorder table first (one combined bump, or the next free number), and mural follows mu. What mural adopts:
  - S4a: the SDK/CLI adapter for typed records, declared action context and #20 claimant scope.
  - S4b: tagged LAUNCH / register / spawn actions; Retry reuses the same action id and consults mu's receipt journal (also for unpinned forks); no replay promise across a mural restart.
  - S4c: typed decisions in Goal, Join and Next, with legacy JOIN notes dashed.
  - S4d: typed landing receipts in the ladder, `L` and Close (R2-2).
  - S4e: `mural migrate-receipts --goal <ws>/<id> [--origin-views <file>] [--repo <path>] [--apply] [--json]`, a dry run by default. It imports a Goal's legacy `JOIN [v1]` chains all or nothing per set (`mu decision record --import-legacy`; a numeric `supersedes` only with the child's retained origin view) and its `LANDED [v1]` notes one receipt at a time (`mu landing record --legacy-note`; only with the writer's retained origin view of the completion it saw, `{ completion }` keyed by the note's put HLC, else the note stays dashed until re-attested with `L`). Stale, ambiguous or unverifiable notes are skipped with reasons. Run it on one upgraded writer after draining legacy writers, before typed writes are enabled. `test/receipt-migration.test.ts`.

## Next: adopt the upstream asks (expected soon)

Each interim workaround in mural is shaped to be deleted, not extended, when its upstream API
lands (see [upstream-asks.md](upstream-asks.md)):

| Ask | When it lands, mural… |
|-----|-----------------------|
| #5 murmur pure status read | ✅ adopted (murmur 3.1): the `murmur status --json --cached` subprocess poll is gone; status is `readStatus` in process on the read-only store (`src/server/adapters/murmur.ts`), proven not to write; `murmur collect` stays on the CLI |
| #3 recorded orchestrator role / #6 actor-intent query | **Done (mu 6):** `readOrchestrators` reads `listSessionRoles`; `ORCHESTRATION_INTENTS` inference deleted; roles are recorded (solid badges); the Goal orchestrator pill counts goal ops mu recorded as `orchestrator` |
| #4 `workstreamName` | **Done (mu 6):** key-prefix parsing deleted; the workstream comes from mu |
| #10 close gate (fsj U3) | **Done (mu 6, Slice 2):** Close is `mu task close --if-ready` with `--evidence -` / `--why -` on stdin; mural's guard drops the rejected-blocker check mu now makes and keeps waves, LAUNCH slots and merge landing; a not-ready no-op is reported as refused |
| #2 ctl model switch | flips `MID_STREAM_SWITCH_SUPPORTED` and wires `ModelSelector` to the new `mu agent` verb |
| #7 confirmed `murmur stop` | maps `stopped: true` to Done, `false` to an error; removes the blanket "unconfirmed" |
| #1 idle panes | removes the `pane_gone` dead end for idle standalone panes; nothing to delete in mural |

## Upstream asks

Work that belongs in `mu` / `murmur` (never papered over in mural) is tracked in
[upstream-asks.md](upstream-asks.md): idle-pane reporting, a non-writing status read and a
confirmed `stop` (murmur); ctl model switching, a recorded orchestrator role,
`LogRow.workstreamName`, and an actor/intent ops query (mu).

