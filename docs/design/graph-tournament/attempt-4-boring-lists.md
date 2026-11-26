# Attempt 4: boring lists, breadcrumbs, deep links

## Summary
- No new canvas. A goal is a pinned task, shown as a **Goal page** outline (subtree → threads → forks → waves) at `#/goal/<ws>/<task>`.
- Every row is a deep link (`#/thread/<harness>:<id>?turn=<id>`); the loop is `Enter`, `Enter`, `u`. History already exists.
- Tiny inline glyphs carry type, state, harness and verb. The existing Graph stays untouched.
- Exact links are solid. Inferred links live in their own dashed "Probably" group and never mix with facts.
- Ships useful before upstream provenance: task subtree, delegate waves and the one pi fork are exact today.

**Why no canvas.** Goal subtrees are small: longest path p50 5, p90 14, and 229 of 232 work goals have no blockers (ground truth §4, §6). Canvases fail on exactly the hubs (in-degree 357, waves up to 77, 18 branch points); lists page, sort, group and take keys. The loop asks "where did X come from?", which is a path, and a breadcrumb shows a path.

## Data model (TS types)
```ts
type ThreadId = `${"pi" | "claude" | "codex" | "cursor"}:${string}`;  // uuid, never title/pane
interface Link {
  prov: "exact" | "inferred";
  source: "blocks" | "delegate_call" | "jsonl_fork" | "spawner" | "ops_session" | "worktree_window";
  why?: string;                                   // required when inferred
}
interface GoalPage { goal: TaskRef; crumbs: Crumb[]; rows: Row[] }   // goal pin = localStorage
type Row = (TaskRow | ThreadRow | TurnRow | ForkRow | WaveRow | GroupRow) & {
  id: string; depth: number; link: Link; collapsed: boolean; count?: number };
type TaskRow   = { t: "task"; key: string; status: string; alsoUnder?: string[]; checks?: Tally };
type ThreadRow = { t: "thread"; thread: ThreadId; actor: "you" | "agent" | "daemon"; live: boolean;
                   cap: "tree" | "linear" | "pane_only"; remote?: string };
type TurnRow   = { t: "turn"; thread: ThreadId; turnId: string; preview: string };
type ForkRow   = { t: "fork"; thread: ThreadId; atTurn: string; heads: number;
                   state: "path" | "joined" | "abandoned"; parent?: ThreadId };
type WaveRow   = { t: "wave"; caller: ThreadId; label: string; size: number; tally: Tally; pruned: number };
type GroupRow  = { t: "group"; title: string; n: number };            // "294 closed", "Probably"
type Tally = { ok: number; bad: number; pending: number; refused: number };
```
`Row.link` is mandatory: honesty is a field, not a style.

## Views & layout
One screen, three columns, no canvas:
1. **Rail (left):** pinned goals, then recent. `g` cycles.
2. **Outline (centre):** the Goal page, 24px rows, indent capped at 4 (deeper rows get "re-root here", which pushes a crumb). Threads nest under the task they work; then *Waves*, then *Probably*.
3. **Peek (right):** the selected row (`TaskDetailView` reused for tasks; last turns and the anchored turn for threads). `Enter` opens `ThreadView` at `?turn=`.

Keys: `j/k` rows, `l/h` expand/collapse, `Enter` open, `f` re-root on a thread's fork tree, `u` back to goal, `Alt+[`/`]` history. The Graph tab gets "Open as goal" on a node. The picker lists only tasks with subtrees, per §6.

## Visual vocabulary
Shape = type, colour = state, icon = harness/verb. All glyphs are 12px inline.

| Entity | Shape (type) | Colour (state) | Icon |
|---|---|---|---|
| Task | ▭ square, left status bar | open grey, claimed blue, blocked amber, closed green-dim, refused red | `ws/id` mono |
| Delegate check | ◇ diamond chip after the task | ✓ green, ✗ red, … grey, ⊘ refused | verdict glyph |
| Thread | ◖ rounded pill | busy pulsing, input amber, idle grey, closed hollow | harness letter: π c x ⌖ |
| Branch / fork point | ⎇ dot on a user-prompt row | path solid, joined green, abandoned grey strikethrough | `⎇ n` heads |
| Wave | ▤ stacked bar | tally `8✓ 1✗ 3…` | `×20`, `pruned 14` |
| Actor | ring: you ○, agent ◎, daemon · | daemons muted | verbs: + created, ▶ claimed, ⇢ dispatched, ✎ noted, ⚖ judged, ✔ closed |

Type survives greyscale. The same glyphs are used in Next, Agents and Cmd+K.

## The goal loop walkthrough
Real example: workstream `mural-graph`, goal `graph_design`. Today it has 6 blockers. Orchestrator is pi `01a216a7…`, and all its adds are attributed to `mtrojer`.
1. **Goal → working thread (1 key).** The rail opens `#/goal/mural-graph/graph_design`. Row `▭ attempt_4 ▶ ◖π 01a2…` shows the live owner (`sessionFile`, exact). `Enter` opens it.
2. **Thread → decision turn (1 click).** The thread row expands to anchored `TurnRow`s. Today: fork points and settled delegates (`settledDelegate`); after provenance, `✎`/`✔` rows from `actorAnchor`. `Enter` → `#/thread/pi:01a216a7…?turn=<id>`.
3. **Turn → fork (1 key).** A `⎇ 2` row sits at the turn. `l` expands the two heads: `path` and `abandoned`. Real case: `aiv` pi fork `01a1e95c → 01a1e942` at entry `12a6fb3c` (found by shared ids, 51 shared) renders as a `ForkRow` with `parent` link. `Enter` opens the child.
4. **Fork → task it produced.** Where a `Link` exists (delegate call, spawner, later `ops_session`), the row shows `⇢ ▭ task`. The crumb reads `goal › attempt_4 › π 01a2… › turn 12a6 › ⎇ child`.
5. **Back to goal.** `u` is one key. `Alt+[` retraces. Each step keeps scroll and selection (nav history, v0.2.0).


## Fork / split / join
- **Fork:** `ForkRow` at the user turn; heads are children, not drawn. The `path` head is bold; abandoned heads collapse into "2 abandoned ▸", one `l` away.
- **Split:** a `WaveRow` (`×N`, label, tally). It expands to a sortable table (failed first) with verdict, judged task and duration.
- **Join:** a result is a `⚖`/`✔` glyph on the *asking* row with a back-link, e.g. `⇠ wave "docs-refute" 8✓ 1✗`. The join shows where the question was asked.
- **v0.4 writes** (Fork / Promote / Split) append the same `Row`s.

## Scale strategy
- **300 sessions per workstream:** threads group under tasks. Closed groups collapse to `294 closed ▸`. The row list is virtualised (24px rows, ~40 DOM nodes). Indexes are built once per snapshot; no fleet scans; a thread file is read only when its row expands.
- **Waves of 20 (max 77):** one row until expanded; the table pages at 25 and filters with `/`.
- **Bushy forks (18 branch points, 4 heads max):** path to the active head plus `⎇ n` counters; `f` re-roots on one fork tree.
- **Hubs (in-degree 357, out-degree 147):** a hub's children group by status with counts (`147 → 12 open · 135 closed ▸`). A diamond's task appears once, and other parents get `alsoUnder`.
- **Pruned history (~89%):** `WaveRow.pruned` renders "14 pruned", not missing nodes.

## Honesty & degradation
- `Link.prov` is rendered everywhere: exact = solid glyph; inferred = dashed glyph, `~` prefix, tooltip showing `why`. Inferred rows are listed **only** in the *Probably* group, collapsed by default, never counted in tallies.
- The only inferred source today: closed-owner sessions by worktree cwd + time window (28–41% coverage), labelled "local disk only". Deleted once `ops_session` lands.
- **Remote:** rows show `@8cf4e600`, `cap: pane_only`, no turn or fork rows; a missing file reads `session unavailable`, not an empty thread.
- **`pane_only` / `linear`:** no `⎇` glyph is drawn, because absence of forks is unknown, not zero. The peek shows the `glance`.
- Work-task actor `mtrojer` shows as `you ○` with no thread link; we don't guess the orchestrator.

## Incremental plan
**Before upstream provenance:**
1. Session id → `<harness>:<uuid>`; closed sessions resolved from disk.
2. Goal page: task subtree, live owners, delegate waves (caller → wave → delegate → judged task), exact forks (pi shared ids, Codex id, Claude uuid).
3. `ThreadView?turn=` deep link and the crumb.
4. Optional *Probably* group.

**After upstream** (`actor_session`/`actor_anchor`):
5. Turn rows for `+ ▶ ✎ ✔` from exact anchors; delete *Probably*.
6. v0.4 write actions.

## Rubric self-score
| Criterion | W | Score | Note |
|---|---|---|---|
| Goal-loop speed | 2 | 4 | Sparse turn rows until provenance |
| Readability at scale | 2 | 4 | Lists page and group; no spatial overview |
| Fork/split/join legibility | 1 | 3 | Fork shape is weaker in a list |
| Honesty | 1 | 5 | `Link.prov` mandatory |
| Incremental | 1 | 5 | Subtree, waves, forks exact today |
| Fits mural | 1 | 5 | Reuses routes, history, detail views |

## What I rejected and why
- **Linked dual view (B):** two layouts to maintain, and 357-in-degree hubs and 77-wide waves are unreadable as pictures. Outline selection highlighting gives the same brushing.
- **Overlay canvas (C):** the design note says it turns to spaghetti beyond ~10 × 30.
- **Timeline / swimlanes (D):** answers "what happened today", not "how did we get here". Crew-ladder alone would need 376 lanes. Later, maybe.
- **New `track` entity:** new mu state and sync change; a pinned task's subtree already is the track.
- **Inferred worker×time edges inline:** 28–41% coverage, local disk only; mixed in, it reads as fact.
