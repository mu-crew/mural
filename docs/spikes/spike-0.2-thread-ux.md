# Spike 0.2-A — Thread UX, WorkRun grouping, DAG strip, drawer, worktree diff

**Status:** done (design contract). **Feeds:** `v02_thread_ux_overhaul`, `v02_track_nav_graph`.
**Inspected:** `src/shared/types.ts`, `src/client/views/ThreadView.tsx` (482 lines, flat `TurnCard` list, `DEFAULT_VISIBLE_TURNS=12`, `↓ Latest (G)` pill already present), `src/client/lib/{thread,nav}.ts`, `components/DiffViewer.tsx`, `docs/spikes/spike-4-ramble-debrief.md`, and structural shapes only (no content copied) of local pi sessions.

## 0. Evidence from real sessions

Largest local pi session (8.5k JSONL lines), assistant messages by `stopReason`:

| stopReason | count | meaning for grouping |
|---|---|---|
| `toolUse` | 2855 | intermediate tool turn (no final text) |
| `stop` | 447 | final answer |
| `error` | 50 | must stay prominent |
| `aborted` | 23 | must stay prominent |

Tool mix: `bash` 2843, `mu_delegate` 36, `read` 11, `codemode` 9, `write` 8, `edit` 6, `web_search` 4. Other sessions: `read`-heavy with `toolResult` carrying `image` blocks.

Consequences:
1. **~6.4 tool turns per final answer**; a naive flat list is mostly noise. Collapsing is the single biggest win.
2. **`bash` dominates**, and it also does reads, greps and edits. Do NOT try to parse shell commands into read/edit; count it as `bash`. Only the dedicated tools `read`/`edit`/`write` get those buckets.
3. Assistant turns can be tool-only with empty text, or text + tools (narration). Narration between tools is part of the run, not a standalone message (see 1.3).
4. Tool results are already folded into `ToolCall` by the reader (`call.isError`, `call.output`); there is no `toolResult` TurnNode.
5. Sessions end mid-run (live) and with `aborted`/`error`.

## 1. Contracts (`src/shared/types.ts` additions + `src/client/lib/thread-items.ts`)

```ts
/** Identity carried by every item; the v0.4.0+ Fork/Split seam (see §6). Pure data, no behaviour. */
export interface ThreadAnchor {
  sessionKey: string;
  turnId: string;              // first turn of the item (WorkRun) or the turn itself
  branchHeadId: string | null; // viewLeaf at render time
  workstream: string | null;
  taskKey: string | null;
}

export type ToolBucket = "read" | "edit" | "bash" | "delegate" | "other";

export interface WorkRunStats {
  durationMs: number | null;   // see 1.4
  counts: Record<ToolBucket, number>;
  toolCount: number;           // sum(counts)
  diffCount: number;           // number of ToolCallDiff across the run (files touched, deduped by path in diffPaths)
  diffPaths: string[];         // unique, first-seen order
  errorCount: number;          // ToolCall.isError
  turnCount: number;
}

export interface WorkRun {
  kind: "work_run";
  id: string;                  // `wr:${firstTurnId}` — stable while the run grows live
  turnIds: string[];           // contiguous, in path order
  turns: TurnNode[];
  stats: WorkRunStats;
  live: boolean;               // trailing run of a session that is still active (see 1.5)
  anchor: ThreadAnchor;
}

export type ThreadItem =
  | { kind: "turn"; id: string; turn: TurnNode; prominence: Prominence; anchor: ThreadAnchor }
  | WorkRun;

export type Prominence =
  | "user"       // user prompt
  | "final"      // closing assistant answer
  | "error"      // stopReason error/aborted or run-terminating failed tool
  | "artifact"   // hoisted image/html/diff turn (see 1.2) — rendered as a lifted child
  | "meta";      // system / compaction / branch_summary / retracted

export interface GroupOptions {
  live?: boolean;              // session active → trailing run gets live=true
  nowMs?: number;              // for live duration; injected for tests
  /** turn ids that must never collapse (search hit, deep link, pending comment). */
  pinned?: ReadonlySet<string>;
}

/** Pure; no React, no DOM. Input is the already-filtered linear path (pathTo + retracted/search filter). */
export function groupTurns(turns: TurnNode[], anchorBase: Omit<ThreadAnchor, "turnId">, opts?: GroupOptions): ThreadItem[];

export function bucketOf(toolName: string): ToolBucket;
export function formatRunSummary(s: WorkRunStats): string; // "Worked 14s · 6 reads, 2 edits, 3 bash · 2 diffs"
```

`TurnNode` needs one additive optional field so `error`/`aborted` survive the reader (pi `stopReason`; Claude/Codex readers map their equivalents). It is optional so v0.1 fixtures stay valid:

```ts
// TurnNode (add)
stopReason?: "stop" | "toolUse" | "error" | "aborted" | "length";
```

### 1.1 `bucketOf`

```
read | grep | find | ls | glob | web_search | web_fetch | codemode*   -> "read"   (*codemode: see note)
edit | write | apply_patch | multi_edit | notebook_edit             -> "edit"
bash | shell | exec | exec_command                                  -> "bash"
mu_delegate | mu_delegate_cancel | mu_*  (prefix "mu_")             -> "delegate"
anything else                                                        -> "other"
```
Case-insensitive; strip MCP prefix `mcp__server__` before matching. `codemode` → `other` (it orchestrates arbitrary tools; do not mislabel). Final table: `codemode` is **other**. Summary text lists non-zero buckets in fixed order: reads, edits, bash, delegates, other (`other` rendered as `tools`).
Pluralisation: `1 read`, `2 reads`, `1 edit`, `1 bash`, `2 bash` (bash invariant), `1 delegate`, `3 tools`.

### 1.2 Grouping algorithm (exact)

Input `turns` = linear path root→leaf after retracted/search filtering. Output preserves order and covers every input turn exactly once (property test: `flatten(items).map(id) == turns.map(id)` with each WorkRun expanded).

Definitions:
- `isTool(t)`: `t.role==="assistant" && t.toolCalls.length>0`.
- `isFinal(t)`: `t.role==="assistant" && t.toolCalls.length===0 && t.stopReason!=="error" && t.stopReason!=="aborted" && t.text.trim()!==""`.
- `isTerminalFailure(t)`: `t.role==="assistant" && (t.stopReason==="error"||t.stopReason==="aborted")`.
- `hasArtifact(t)`: `(t.images?.length||0)+(t.htmlArtifacts?.length||0)>0`.
- `isMeta(t)`: `t.role==="system"||t.role==="summary"||t.kind!==undefined`.
- `isCollapsible(t)`: `t.role==="assistant" && !isFinal(t) && !isTerminalFailure(t) && !pinned.has(t.id) && (isTool(t) || (t.toolCalls.length===0 && t.text.trim()==="" ) )` — i.e. tool turns plus empty assistant shells (pi emits ~12 per 100 lines).

Algorithm (single pass, O(n)):

```
items = []; run = []
flush():
  if run.length === 0: return
  stats = computeStats(run)
  // Rule R1: a run is only worth a card if it has >= 2 tool calls total OR any diff/error.
  if stats.toolCount < 2 && stats.diffCount === 0 && stats.errorCount === 0 && run.length === 1 && !run[0].text.trim():
      emit run[0] as plain {kind:"turn", prominence:"meta"}   // 1 lone tool call: show inline row, no card
  else emit WorkRun{...}
  run = []
for t in turns:
  if t.role === "user":            flush(); emit turn(prominence "user")
  elif isMeta(t):                  flush(); emit turn(prominence "meta")
  elif isTerminalFailure(t):       flush(); emit turn(prominence "error")   // run above stays its own card
  elif isFinal(t):                 flush(); emit turn(prominence "final")
  elif isCollapsible(t):           run.push(t)
  else:  // pinned or otherwise unclassified assistant turn
                                   flush(); emit turn(prominence "final" if text else "meta")
flush()   // trailing run; run.live = opts.live
```

Notes (normative):
- **A run never spans a user prompt or any non-collapsible turn.** Multiple runs may sit between two user prompts only when a `final`/`error`/pinned turn splits them.
- **Narration stays inside** the run (text on a tool turn is shown in the expanded body, and the *last* non-empty narration line, ≤120 chars, appears as the card's subtitle: `run.subtitle` computed in the component, not in `WorkRunStats`).
- **Hoisting (artifacts/diffs stay prominent):** within a WorkRun, *after the card*, render a `ProminentChildren` strip containing, in order: each `images[]` and `htmlArtifacts[]` of run turns, and for each unique `diffPath` the **last** diff for that path (latest state of that file). They render with the same components as today (`HtmlArtifactFrame`, `<img>`, `DiffViewer` collapsed by default to 12 lines + "Expand"). Hoisted items are *copies for reading*; the expanded run still contains them in situ. Comment anchors always use the in-situ `{turnId, toolCallIndex}` (so comments are identical whether expanded or hoisted) — hoisted copies call the same `startComment` with the original ids.
- **Errors:** failed tool calls (`isError`) inside a run turn the card border red and show `N failed` chip (`stats.errorCount`); the first failed call's `summary` is the card subtitle suffix. A `stopReason:"error"|"aborted"` turn is *outside* any run, rendered as a red banner turn (`prominence:"error"`) with its `text`.
- **Pending comment / search hit / deep link** ⇒ add turn id to `pinned`; a pinned turn splits runs (never hidden). Search filter: when `query` is non-empty groupTurns receives only matching turns and every WorkRun is auto-expanded.
- **Settled delegate** (`settledDelegate`) on a tool turn: counts under `delegate` and is hoisted as a one-line verdict chip beside the card (`delegate refuted: …`).
- **Unbounded `bash` output** is already `truncated` by the reader; the card never renders output when collapsed.

### 1.3 Duration, live, stats

```
computeStats(turns):
  start = Date.parse(turns[0].timestamp) ; end = Date.parse(next-boundary.timestamp ?? last(turns).timestamp)
```
- `durationMs` = (timestamp of the item that follows the run, i.e. the final/user/error turn) − (timestamp of run's first turn); if the run is trailing & `live`, `nowMs − start`; if there is no following item and not live, `last.timestamp − first.timestamp`. Summing `ToolCall.durationMs` is wrong (parallel + model latency). `null` if timestamps unparseable → text omits "Worked …".
- Format: `<1s` → `<1s`; `<60s` → `14s`; `<60m` → `3m 05s`; else `1h 12m`.
- `diffCount` = unique `diffPaths.length`; text `2 diffs` / `1 diff`; omitted when 0.
- Full text: `Worked 14s · 6 reads, 2 edits, 3 bash · 2 diffs`; `live` variant: `Working 14s · …` + spinner + running tool pill (§5).
- Empty-bucket parts are dropped; if toolCount 0 (only empty shells): `Worked 4s`.

### 1.4 Expanded state

- Component `WorkRunCard` (`src/client/components/WorkRunCard.tsx`), keyed by `WorkRun.id`.
- **Default:** collapsed, except (a) `live` trailing run → expanded to a *tail view* (last 3 tool calls + running-tool bar), (b) contains pinned/search/deep-link turn → expanded, (c) otherwise collapsed.
- Expansion state `Map<runId, boolean>` held in `ThreadBody` (kept across live updates because id is stable; stored in nav-history entry, §4.4).
- Expanded body = the existing tool rows, one line each (`bucket icon · name — summary · 120 ms · ✓/✗`), click row → existing `<details>` content (input/output/diffs). Narration text between them in muted markdown.
- Keys (when focus in thread, not typing): `o` toggle run under cursor, `O` expand/collapse all runs, `j/k` move item cursor (items, not turns), `Enter` = `o`.
- ARIA: card is `<button aria-expanded aria-controls>`; summary string is the accessible name.

### 1.5 Live interaction

On a session SSE tree update, `groupTurns` is re-run on the new path. Run id is `wr:<firstTurnId>`, so growth does not remount. When the final answer arrives the trailing run flips `live=false`, and auto-collapses **only if the user never toggled it** (track `userToggled` set).

Windowing: replace the "latest 12 *turns*" slice with "latest N *items*" (`DEFAULT_VISIBLE_ITEMS = 12`, `LOAD_MORE_STEP = 20`) applied *after* grouping, so a 200-tool run costs one item. Search disables windowing (as today).

### 1.6 Test vectors (vitest, `thread-items.test.ts`)

1. `U, A(tool), A(tool), A(final)` → `[turn user, WorkRun(2 turns), turn final]`.
2. `U, A(tool)` with `live` → `[user, WorkRun live]`; R1 does not apply because live runs always emit a card (add to R1: `&& !opts.live`).
3. `U, A(tool×1 call, no text), A(final)` → lone inline `meta` row, no card.
4. `U, A(tool), A(error)` → `[user, WorkRun, turn error]`.
5. Empty assistant shell between tool turns joins the run; between `U` and `final` alone → collapsed into nothing? **No:** a run of only empty shells (toolCount 0, no diffs/errors) is *dropped from output visually* but retained in item list as WorkRun with `stats.toolCount===0` and `hidden:true`… to keep the coverage property simple, emit as `meta` rows that `ThreadBody` renders as `null`. (Implementer: add `prominence:"meta"` + empty text ⇒ render nothing.)
6. Pinned id in the middle splits into `[WorkRun, turn, WorkRun]`.
7. Coverage property over fixtures in `docs/spikes/fixtures/`.
8. `formatRunSummary` pluralisation/format table of §1.1–1.3.

## 2. DAG Context Strip

Sits directly under `BreadcrumbBar`, above the degraded/forked banners; **omitted entirely** when `binding.taskKey` is null and no `forkedFrom` (standalone sessions → zero chrome). One row (`h-8`), wraps to two on narrow widths, `overflow-hidden` with a `+N` overflow pill (never horizontal scroll).

### 2.1 Data contract

```ts
export interface DagContext {
  workstream: string | null;
  task: { key: string; id: string; title: string; status: string; substate: string; role: "worker" | "delegate" | "standalone" } | null;
  blockedBy: DagLink[];     // upstream, edges kind "blocks" where to === task
  unblocks: DagLink[];      // downstream, edges kind "blocks" where from === task
  delegates: DagLink[];     // edges kind "judges" from task, plus spawned delegates (kind "spawned")
  attempts: DagLink[];      // sibling worker bindings on the SAME task (WorkNode.sessionBindings minus current), plus prior attempts
  forkedFrom?: ConversationTree["forkedFrom"];
}
export interface DagLink {
  key: string;              // WorkNode.key
  label: string;            // short id
  title: string;            // tooltip
  status: string;           // for pill tone
  sessionKey?: string;      // preferred open target if a thread exists
  kind: "task" | "delegate" | "attempt";
  verdict?: "confirmed" | "refuted" | "refused" | "pending";
}
export function buildDagContext(graph: WorkGraph | undefined, binding: SessionBinding | undefined): DagContext; // pure, client
```
Source: `GET /api/graph/:ws` (already used by `GraphView`; fetch only when `binding.taskKey`; share the `useJson` cache with Graph so no extra request after a Graph→Thread jump). `buildDagContext` walks `graph.edges` once. A missing graph (loading/error) renders the strip with just the task pill from `binding`, no errors.

### 2.2 Layout (left → right)

```
[⌂ ws-name] [● running  mural-020/spike_thread_ux ▾] ← blocked by: [a ✓][b ●] · unblocks 3: [c][d][e] · ⎇ checks: [✓ refuter][✗ judge] · ↺ attempts: [#1 ✗]
```

| Segment | Content | Click | Hidden when |
|---|---|---|---|
| Workstream | `⌂ <ws>` | `onOpenGraph(ws, {focus: task.key})` → Graph restores viewport and highlights node (§4) | no workstream |
| Task pill | status dot+`status/substate` tone, `id` | opens **Task & Verdicts** drawer tab (`t`) ; ⌘/ctrl-click → `onOpenTask(key)` full page | no task |
| `← blocked by` | up to 3 pills `id` + status dot, `+N` | pill → open that task's thread (`sessionKey` if bound else `onOpenTask`) | `blockedBy` empty |
| `unblocks N` | count button + up to 3 pills inline (≥1100px) ; below that only the count | count → popover list (all N, with status) ; pill → open | N = 0 |
| Delegates / checks | pill per delegate with verdict glyph (✓ confirmed, ✗ refuted, ∅ refused, … pending) | opens delegate's thread | none |
| Attempts | `#k` siblings/prior attempts, glyph by outcome | opens that session | none |

Tone mapping reuses `Badges.tsx` status tones. A `blocked` current task shows the blockers segment first and in amber. Pills are `<button>`s with `title`=full title; keyboard: `]` / `[` is taken by branch nav elsewhere, so strip focus is via `Alt+d` (focus strip), then `←/→` between pills, `Enter` open.

### 2.3 Inline `<task_id>` auto-linking (in `MarkdownBody`, prose and list text only)

Known-id set = `{ id, key }` of nodes in the current graph (and `blockedBy`/`unblocks` already included). Linkify **only** exact known ids; never guess.

- Pattern (after tokenizing, skipping `code`, `pre`, links, headings' anchors, and diff/tool output): `(?<![\w/.-])((?:[A-Za-z0-9_-]+/)?([a-z][a-z0-9_]{2,}))(?![\w-])` filtered by membership: bare `id` OR `<ws>/<id>` where `<ws>/<id>` matches a `WorkNode.key` of this or a loaded workstream.
- Bare ids resolve in the current workstream only; if two nodes share an id across workstreams, only the qualified form links.
- Backticked ``` `task_id` ``` (inline code) **is** linked when the whole code span equals a known id (agents write ids in backticks constantly); rendered as `<a><code>`.
- Click → `onOpenTask`/thread nav like a strip pill: plain click = thread if bound else task page; ⌘-click = task page; hover card = title + status.
- Mind cost: build one `Map` per tree, one regex pass per text node, skip when map is empty or text > 20 KB.
- File paths: a prose/backticked token matching a path present in any diff of the loaded path (`diffPaths` set, exact or suffix match at a `/` boundary) becomes a link that opens the **Worktree Diff / Diff drawer** (§5.2) scrolled to that file; unknown paths stay plain (no FS probing).

## 3. Right drawer: Outline | Task & Verdicts | Lineage

### 3.1 Shell
```ts
export type DrawerTab = "outline" | "task" | "lineage";
export interface DrawerState { open: boolean; tab: DrawerTab; width: number /* px, 320 default, 280–560 */ }
```
- Closed by default, **zero DOM/zero data fetching when closed** (no placeholder rail, no empty gutter; the only affordance is the `…`/toolbar toggle icon and the hotkey). Lazily mounted per tab; `task` and `lineage` fetch on first open.
- Layout: `ThreadBody` becomes a flex row; drawer is `aside` `w-[320px] border-l`, thread column keeps `min-w-0`. Below 900px viewport the drawer overlays (`absolute inset-y-0 right-0`, with scrim, `Esc` closes).
- Persist `{open,tab,width}` in `localStorage["mural.thread.drawer"]` (global, not per session); open state is NOT persisted across reloads if you prefer zero clutter → decision: persist `tab` & `width`, always start `open:false`.
- Hotkeys (thread focus, not typing): `]`-free set: **`\` toggle drawer** (last tab), **`1` Outline, `2` Task, `3` Lineage** (open + switch; same key again closes), `Esc` closes if open. (`b` is BranchSwitcher, `/` search, `g/G` scroll, `o/O` runs — no conflicts; `Alt+[`/`Alt+]` reserved for history.)

### 3.2 Outline

```ts
export interface OutlineEntry {
  id: string;                 // item id (turn id, WorkRun id, or `${turnId}#h${i}`)
  kind: "prompt" | "run" | "heading" | "final" | "error";
  depth: 0 | 1 | 2;           // prompt=0, run/final/error=1, heading=2
  label: string;              // prompt: first line ≤80 chars; run: formatRunSummary; heading: text; final: "Answer"
  turnId: string;
  ts: string;
  badge?: string;             // "2 diffs", "failed"
}
export function buildOutline(items: ThreadItem[]): OutlineEntry[];
```
Rules: each user prompt → depth 0; each WorkRun → depth 1; `final` turn → depth 1 `Answer` + its `headings[]` → depth 2 (only `#`/`##`/`###`, max 8 per turn); `error` → depth 1 red. Meta/compaction → depth 1 muted. Windowed-out items are still in the outline (built from all items, not the rendered slice); clicking one expands the window (`loadOlder(items.length)`) then scrolls. Click = `scrollIntoView({block:"start"})` + 1.2s highlight ring. Scroll-spy marks the current entry (IntersectionObserver on `[data-item-id]`). `j/k` + `Enter` within the drawer. Filter box (`/` within drawer) fuzzy-filters labels using `lib/fuzzy`.

### 3.3 Task & Verdicts

Uses `TaskDetail` (`GET /api/tasks/:ws/:id`, existing). Sections, in order:
1. Header: `id`, title, status/substate pill, owner, "Open full page" link.
2. **Verdicts**: `verdicts[]` rows — `delegate`, glyph+verdict, `summary` (clamped 4 lines, expandable); click opens delegate thread via `delegates[].callId→agent`.
3. **Notes**: `notes[]` newest first, kind badge (`brief|close|evidence|...`), author, relative time, text rendered with `MarkdownBody` (task links active); evidence notes expanded, others clamped 6 lines.
4. **Delegates**: `delegates[]` status list.
5. **Hints**: `hints[]` each a `<code>` row with a **Copy** button (copy-only; mural never runs these in v0.2.0).
Empty/no task: tab disabled with tooltip "Not bound to a task".

### 3.4 Lineage

```ts
export interface LineageModel {
  focus: string;                      // WorkNode.key
  ancestors: LineageNode[];           // transitive blockers, BFS depth ≤ 3, depth-annotated
  siblings: LineageNode[];            // other children of the same blockers
  children: LineageNode[];            // direct unblocks, then transitively ≤ 2 more levels
  session: { forkedFrom?: ConversationTree["forkedFrom"]; branchCount: number };
}
export interface LineageNode { key: string; id: string; title: string; status: string; depth: number; sessionKey?: string; verdict?: DagLink["verdict"] }
export function buildLineage(graph: WorkGraph, taskKey: string): LineageModel;
```
Render a compact layered mini-DAG (columns: ancestors → focus → children; rows = siblings), pure SVG/CSS reusing `lib/graph-layout.ts` (spike-2) on the sub-graph (≤ ~25 nodes; cap with `+N more`). Node = status dot + id; click → open thread/task (same rules as strip); focus node ringed. Below: session lineage — `forkedFrom` link and `branchCount` ("3 branches" → opens BranchSwitcher). No pan/zoom; fixed to drawer width.

## 4. Track navigation & history (`v02_track_nav_graph`)

### 4.1 Routes (hash)
`#/next`, `#/agents`, `#/graph/<ws>`, `#/graph/<ws>?focus=<taskKey>`, `#/thread/<sessionKey>[?leaf=<id>&item=<itemId>]`, `#/task/<ws>/<id>`; all components URL-encoded.

### 4.2 Entries
```ts
export interface NavEntry {
  route: string;                       // hash without '#'
  scroll?: { itemId: string; offset: number };   // thread: top-visible item + px offset (id-based; survives regrouping)
  viewport?: { x: number; y: number; k: number }; // graph pan/zoom
  selectedNode?: string;               // graph selection / returned-from highlight
  expandedRuns?: string[];             // thread WorkRun ids the user toggled open
  branchLeafId?: string;
  drawer?: Pick<DrawerState, "open" | "tab">;
}
export interface NavHistory { entries: NavEntry[]; index: number /* cap 50, drop oldest */ }
export interface NavApi {
  push(e: NavEntry): void;       // truncates forward entries
  replace(patch: Partial<NavEntry>): void;  // called on scroll end (debounce 150ms), pan/zoom end, run toggle
  back(): void; forward(): void; canBack: boolean; canForward: boolean;
}
```
- Store: in-memory (`useRef`) mirrored into `history.state` (`{muralIdx, entry}`) with `history.pushState/replaceState`, so browser Back/Forward and `Alt+[` / `Alt+]` share one mechanism: `Alt+[` = `history.back()`, `Alt+]` = `history.forward()`; `popstate` restores the entry from `history.state` (fallback: parse hash only).
- Graph keeps viewport in a **module-level `Map<workstream, {x,y,k}>`** (not React state) so unmounting `GraphView` never loses it; written on pan/zoom end. Return from a Thread: restore `viewport`, set `selectedNode = task.key`, and pulse the node 1.2s ("highlighting the node you just returned from"). Default zoom is applied only when no stored viewport exists.
- Thread restore: after tree load, `scrollTo` item `scroll.itemId` + offset; if id gone (compaction), fall back to bottom.
- Back/forward buttons in `TopBar` (`←`/`→`, disabled via `canBack/canForward`), tooltips with `Alt+[`/`Alt+]`.
- Existing `onBack` in ThreadView → `nav.back()` (falls back to `#/agents` when `index===0`).
- macOS: `Alt+[` yields `“` on US layout; match on `e.code === "BracketLeft"` with `e.altKey`.

## 5. Worktree Diff Inspector and live UX

### 5.1 Live SSE UX (ThreadBody)

```ts
export interface LiveState { connected: boolean; runningTool?: { name: string; elapsedMs: number; startedAt: number }; lastEventAt: number }
```
- `useSessionStream(sessionKey)` subscribes to `GET /api/sessions/:key/events`, merges `ConversationTree` updates (replace `tree`; keep scroll), exposes `LiveState`. Reconnect with backoff 1s→10s; banner `Reconnecting…` after 3s disconnected; **EventSource closed on unmount / `document.hidden` for >60s** (ref-count requirement).
- **Auto-stick:** `stick = atBottom` evaluated *before* applying the update using `scrollHeight - scrollTop - clientHeight < 64` (existing constant). After render (`useLayoutEffect`), if `stick` → `scrollTop = scrollHeight` (no smooth). If not stuck: leave scrollTop untouched; use CSS `overflow-anchor:auto` plus manual compensation only when content is inserted *above* (load older).
- **New output pill:** when `!stick` and an update appended items, `unseen += appendedItemCount`; the existing pill text becomes `↓ New output · N (G)` (when `unseen==0`: `↓ Latest (G)`). `G` / click → smooth scroll bottom, `unseen=0`. Pill is `aria-live="polite"`.
- **Running-tool bar:** sticky bottom of the feed (above Composer), only when `runningTool` set: `⟳ bash · 12s` (timer ticks locally each 1s from `startedAt = now - elapsedMs`; resynced on each event), plus truncated command preview if `ToolCall.summary` of the trailing in-progress call. Collapses to nothing when idle. It is also what the trailing live WorkRun shows in its header.
- `pane_only` sessions: the same hook delivers `fallbackGlance` replacements; render `AnsiText` with the same stick/pill logic.
- Pending comment boxes or open text selection must not be torn down by an update: tree replace is keyed by `item.id` / `turn.id`, never remounts.

### 5.2 Worktree Diff Inspector

```ts
export interface WorktreeDiff {              // GET /api/worktrees/:ws/:agent/diff
  base: string;                              // "HEAD"
  files: WorktreeFileDiff[];
  untracked: string[];                       // names only; no content
  truncated?: { reason: "bytes" | "files"; shown: number; total: number };
  generatedAt: string;
}
export interface WorktreeFileDiff {
  path: string; oldPath?: string;
  status: "added" | "modified" | "deleted" | "renamed";
  binary?: boolean;
  additions: number; deletions: number;
  language?: string;
  hunks: string;                              // unified, compatible with DiffViewer `hunks`
}
```
- **Pill:** in the Composer bar, left of Send: `± 5 files` (green `+A` / red `−D` counts in tooltip). Visible only when the binding is a `mu --worktree` agent. Count fetched with a cheap `?summary=1` (numstat only) on thread open and refreshed on each SSE tree update (debounced 2s) and when `runningTool` ends; `0` files → pill hidden. Failure → pill hidden (not an error toast).
- **Surface:** click or `d` opens the diff in the **right drawer as a 4th, ephemeral tab** `Diff` on ≥1100px (width 560 default), or a full-height modal below that. It is not in the three-tab list (keeps drawer spec stable); it replaces the tab content and `Esc` returns to the previous tab.
- **Body:** file list (left, 220px: status glyph, path, `+a −d`, `● n` comment count) + selected-file `DiffViewer` (reuse unchanged: `path`, `hunks`, `language`, `initialMode`, `onComment`); `Unified | Split` toggle (persist `localStorage["mural.diff.mode"]`); `Collapse all`; `Refresh`; binary → "binary file"; truncated → banner using `truncated`. Untracked list under files, names only, labelled "untracked (not in diff)".
- **Commenting (debrief-review semantics, Spike 4):** `DiffViewer.onComment` yields `{path, side, lines, hunk, quote}`. Extend `CommentAnchor` with a worktree anchor so it never collides with transcript turn anchors:
```ts
| { type: "worktree"; agent: string; workstream: string; path: string; side: "old" | "new";
    lines: { start: number; end: number }; hunk?: { header: string }; base: string; diffGeneratedAt: string }
```
  Stored via the same `useComments(sessionKey, branchHeadId)` tray, `quote` frozen (first 40 diff lines, as debrief), never re-anchored; if the live diff changed, comments show a `stale` chip when `diffGeneratedAt` older than the current diff and the quoted lines no longer exist. Sending uses the existing tray export; worktree items render as `File: <path> (new side)`, `Lines: a-b`, `Revision: worktree vs HEAD`.
- **Pill vs transcript diffs:** transcript diffs (per tool call) remain as-is and show what the agent *did*; the worktree inspector shows the *net* tree. Do not merge the two.
- Server caps (spec): 2MB / 200 files, `execFile git -C <verified worktree> diff HEAD --numstat/-M --no-color` read-only; path must be verified to be a mu-registered worktree (no user-supplied paths).

## 6. `…` Thread Actions and v0.4.0+ Fork/Split seams

```ts
export interface ThreadActionContext extends ThreadAnchor {   // exactly the fields §2 of spec reserves
  item: { kind: "turn" | "work_run" | "branch_point"; id: string };
  capability: ConversationTree["capability"];
  harness: string;
  branchPointNodeId?: string;
}
export type ThreadActionId = "copy_link" | "copy_session_key" | "open_in_tui" | "fork_branch" | "split_to_task";
export interface ThreadAction {
  id: ThreadActionId;
  label: string;
  /** v0.2.0: copy_link/copy_session_key/open_in_tui enabled; fork_branch/split_to_task registered `disabled` with reason. */
  enabled: (c: ThreadActionContext) => { ok: true } | { ok: false; reason: string };
  run?: (c: ThreadActionContext) => void | Promise<void>;
}
export const THREAD_ACTIONS: ThreadAction[]; // single registry; ThreadActionsMenu renders it
```
- **Slots (all render the same `ThreadActionsMenu` fed a `ThreadActionContext`):** (1) thread header `…` after BranchSwitcher; (2) per-item hover `…` in the item header of `TurnCard` and `WorkRunCard`, next to existing `Comment`; (3) per-`BranchPoint` row in `BranchSwitcher`.
- v0.2.0 ships the menu with `copy_link` (hash route incl. `item`), `copy_session_key`, and the two future entries visibly **disabled** with `reason: "Fork/Split arrive in v0.4.0"` — or hidden behind `window.__MURAL_FUTURE` is NOT used; disabled-with-reason is the decision (discoverable, no flag).
- **No write paths:** v0.2.0 adds no endpoint, no `execFile` and no mutation for fork/split. v0.4.0 adds only: `fork_branch.run` → in-session branch (harness-native; for pi: new leaf from `branchHeadId`/`turnId`), `split_to_task.run` → opens a Fork modal (placement selector: new task / delegate / sibling attempt on `taskKey`, in `workstream`) that POSTs to a *new* action route. These need nothing from the view layer beyond `ThreadActionContext`, which is why `ThreadAnchor` is on every `ThreadItem` and `WorkRun`.
- Because `WorkRun.id` is `wr:<firstTurnId>` and `WorkRun.turnIds` is contiguous, "fork from here" on a run resolves to `turnIds.at(-1)` (the state after the run) and a prompt/final turn resolves to its own `turnId`; define `forkPointOf(item): string` in `thread-items.ts` now (pure, tested) so v0.4.0 only consumes it.
- `branchHeadId` in the anchor is the *viewed* leaf, which is what `InlineComment.branchHeadId` already records; fork/split from a historical leaf is therefore unambiguous.

## 7. Keyboard summary (thread focus, not in input; no conflicts with existing `/`, `g`, `G`, `b`)

| Key | Action |
|---|---|
| `j` / `k` | next / previous item (cursor ring) |
| `o` / `Enter` | toggle WorkRun under cursor |
| `O` | expand / collapse all runs |
| `G` / `g` | latest (clears unseen) / top |
| `/` | search (auto-expands matching runs) |
| `\` | toggle drawer (last tab) |
| `1` `2` `3` | Outline / Task & Verdicts / Lineage (toggle if already active) |
| `d` | worktree diff (when pill visible) |
| `Alt+d` | focus DAG strip (`←/→`, `Enter`) |
| `Alt+[` / `Alt+]` | history back / forward (`e.code` based) |
| `Esc` | close drawer/diff, else blur |
All are registered in `ShortcutHelp.tsx`.

## 8. Implementation checklist / file map

| File | Change |
|---|---|
| `src/shared/types.ts` | `TurnNode.stopReason`, `CommentAnchor` worktree variant, `DagLink`, `DagContext`, `WorktreeDiff*` |
| `src/client/lib/thread-items.ts` (+`.test.ts`) | `groupTurns`, `bucketOf`, `formatRunSummary`, `forkPointOf`, `buildOutline` |
| `src/client/lib/dag-context.ts` (+test) | `buildDagContext`, `buildLineage`, id linkify map |
| `src/client/lib/nav-history.ts` (+test) | `NavHistory`, viewport map |
| `src/client/components/{WorkRunCard,DagStrip,ThreadDrawer,OutlinePanel,TaskPanel,LineagePanel,WorktreeDiffPanel,ThreadActionsMenu}.tsx` | new |
| `src/client/hooks/useSessionStream.ts` | SSE merge, stick/unseen, `LiveState` |
| `src/client/views/ThreadView.tsx` | items instead of turns, flex row for drawer, strip, pill, running-tool bar |
| Readers (`pi-jsonl`, later claude/codex) | set `TurnNode.stopReason` |

## 9. Open questions / explicit calls

- `bash`-heavy sessions show `N bash` only; accepted — smarter classification would need command parsing and is out of scope (doc §0.2).
- Decision (resolves §1.2 vector 5 wording): empty-shell-only runs emit `meta` turns with empty text that render `null`; they are never cards.
- Decision: `codemode` counts as `other`/`tools`.
- Drawer never auto-opens, including on live events.
