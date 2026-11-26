# Spike 0.3.1-A — Flat thread timeline layout

**Status:** done (design contract). **Feeds:** the v0.3.1 thread-layout implementation task.
**Inspected:** `src/client/views/ThreadView.tsx` (`TurnCard`, `renderRun`, scroller `space-y-3 p-3`), `components/WorkRunCard.tsx`, `components/PromptRail.tsx`, `components/ThreadDrawer.tsx` (`ThreadActionsMenu`), `lib/work-runs.ts` (`Prominence`, `formatRunSummary`), `src/shared/types.ts` (`ToolCall`, `TurnNode`), `docs/ROADMAP.md`, `test/ui-thread.test.tsx` (selectors).
**Reference feel:** t3code / Codex app / Claude.ai (prose-first column, quiet tool rows), Cursor / Zed (inline diffs, dense monospace rows).

## 0. Problem (current state)

Every turn is `<article class="rounded border p-3">` with an uppercase `role · timestamp · …` header. Tool calls are a second bordered `<details>` inside it. A WorkRun is a third bordered `<section>` containing those articles. Result: up to four nested borders per tool call, the answer prose is indistinguishable from a tool turn, and a role label repeats on every row.

## 1. Principles

1. **One surface, zero nesting.** The timeline is a single column on `bg-zinc-950`. No item has an outer border or card background, except: error callouts, diffs/artifact frames (they are content), and the composer.
2. **Hierarchy by typography and weight, not boxes.** Prose is large and bright. Tool rows are small, dim, and monospace. Expansion is the only time anything gets a container.
3. **Left gutter does the grouping.** A thin vertical rule (`border-l`) is used only for user prompts, expanded runs and error callouts. Everything else sits flush.
4. **Nothing is lost.** Every v0.3.0 capability (§8) keeps its trigger and DOM hook. Only chrome changes.
5. **Scannable at a glance.** Reading down the column you should see: prompt → (quiet "Worked …" bar) → answer prose, with diffs/errors/images popping out.

## 2. Column and rhythm

```
scroller   : h-full overflow-y-auto overflow-x-hidden             (unchanged; keeps ref/scroll logic)
  column   : mx-auto w-full max-w-[46rem] px-4 pt-6 pb-24          (reading column, ~72ch at 15px)
  item gap : each top-level item has its own margin, no space-y-*:
             prompt      mt-8 first:mt-0 mb-3
             prose       mt-4
             run bar     mt-2
             error       mt-4
             diff/image  mt-3
```

- Column is centred inside the area left of `PromptRail`; the drawer/preview sidepanels shrink the scroller as today, the column simply narrows (`max-w` only caps it, `w-full` below that).
- Wide content (diffs, HTML frames, images) may break out to `max-w-[60rem]` via `-mx-6` when space allows (`@container`-free: `lg:-mx-10`), never beyond the scroller width. Prose never exceeds 46rem.
- Tokens (Tailwind, existing zinc/blue palette; no new deps):
  - Prose: `text-[15px] leading-7 text-zinc-100`. Headings in `MarkdownBody` keep current sizes minus one step; paragraph spacing `my-3`.
  - Meta text: `text-xs text-zinc-500`. Tool row: `text-[12px] leading-5 font-mono text-zinc-400`.
  - Accent: `blue-400` (user), `red-500` (error), `purple-400` (summary). Nothing else gets colour.

## 3. Common item wrapper

Every top-level item keeps the existing wrapper `<div data-item-id={it.id}>` (used by outline jump + highlight ring). The `<article data-turn data-role>` stays but loses its classes except spacing; the **header row is removed** from default view:

- No uppercase role label. Role is implied by shape (§4, §5).
- Timestamp moves into the hover/focus affordance: a `time` element in the item's right-margin action cluster, `opacity-0 group-hover:opacity-100 group-focus-within:opacity-100`, plus `title` with full ISO timestamp. The cluster is `absolute -right-1 top-0` inside a `group relative` article and holds `<time>` + the `…` `ThreadActionsMenu`. Focus-within keeps it keyboard-reachable; the `…` button is always in tab order.
- `retracted`: `opacity-40` stays and a `retracted` text chip is inline in the cluster (always visible, not hover-only).
- `kind=compaction|branch_summary` / `role=system|summary`: rendered as a **divider row** (§3.1), not a card.

### 3.1 Divider rows (system / summary / compaction / branch summary)

```
── Compaction summary ───────────────────────  ▸
```
`flex items-center gap-3 text-xs text-zinc-500` with `border-t border-zinc-800` rules either side of a label, and a `<details>` disclosure for the body (`MarkdownBody`, `text-sm text-zinc-400`, `border-l border-purple-400/40 pl-3` when open). Summary kind gets `text-purple-300` label.

## 4. User prompt block

Soft pill, **not** a card: right-aligned is rejected (wastes the reading column and fights the left gutter); left accent is chosen.

```html
<article data-turn=… data-role="user" class="group relative mt-8 first:mt-0">
  <div class="border-l-2 border-blue-400/60 pl-4 py-0.5 text-[15px] leading-7 text-zinc-50
              whitespace-pre-wrap">
    …MarkdownBody text…
  </div>
  <!-- images (§7.2) sit under the text, same left padding (pl-4) -->
  <div class="absolute -right-1 top-0 …cluster (§3)"/>
</article>
```

- No background fill, no border other than the 2px left accent. Text weight is `font-medium` at most; colour `zinc-50` (one step brighter than prose) so prompts anchor the scan.
- Long prompts (> 12 lines / ~900 chars): clamp with `max-h-60 overflow-hidden` + gradient fade and a `Show more` text button (`aria-expanded`); search-match or `?turn=` jump forces open. Prevents a pasted log from owning the screen.
- Branch affordance: if the prompt has siblings (`promptMarkers().branches > 0`), a small `⎇ n` chip sits at the end of the cluster and opens the same fork popover as `PromptRail` (reuse; see §6). Optional for the first implementation pass, rail remains canonical.
- Current-turn highlight (`?turn=` / rail `aria-current`): the left rule turns `border-sky-400` and the existing `ring-2 ring-blue-400/60` flash is kept on the article.

## 5. Assistant prose

```html
<article data-turn=… data-role="assistant" class="group relative mt-4">
  <div class="text-[15px] leading-7 text-zinc-100"> <MarkdownBody/> </div>
  …tool rows (§6) / images / html / diffs…
</article>
```

- Zero border, zero background, zero padding beyond the column. Full reading column width (46rem).
- `MarkdownBody` typography tweaks: `p` `my-3`, lists `pl-5 space-y-1`, inline code `rounded bg-zinc-800/70 px-1 text-[0.9em]`, fenced `CodeBlock` keeps its own bordered surface (it is content), `h1-h3` `font-semibold text-zinc-50 mt-6 mb-2`.
- **Narration vs final answer.** Assistant text on a tool-using turn (inside a WorkRun) is *narration*: rendered `text-[14px] leading-6 text-zinc-400` (dimmer, smaller) between tool rows when the run is expanded. A `Prominence==="final"` turn is full-size `zinc-100`. This is the main visual cue that separates "thinking out loud" from the answer.
- Order inside one assistant turn: text → images → html artifacts → tool rows (as today), but each tool row's diff (§6.3) renders directly under its row.
- Settled delegate (`node.settledDelegate`): a single tool-row-styled line `⑂ delegate pass|fail · summary` (keeps `data-settled-delegate`), `text-xs text-zinc-400`, with a `border-l border-zinc-700 pl-3`. Not a filled pill.

## 6. Quiet tool rows

### 6.1 Collapsed row anatomy (one line, always)

```
 ▸  ✎  edit   src/client/views/ThreadView.tsx   +12 −3   140 ms
 │   │   │         │                              │        └ duration  (right-aligned, tabular-nums)
 │   │   │         │                              └ diff chip (only if tc.diffs; green +n, red −m)
 │   │   │         └ target (path / command / query), truncate, min-w-0 flex-1
 │   │   └ verb (tc.name mapped, §6.2), text-zinc-300
 │   └ icon (14px inline SVG / unicode, text-zinc-500)
 └ disclosure caret (hidden until hover/focus unless expanded)
```

- DOM: `<details data-tool-call={tc.name}>` is **kept** (native a11y, `open` state, existing selectors). `<summary>` is the row: `flex h-6 items-center gap-2 rounded px-1 -mx-1 font-mono text-[12px] text-zinc-400 hover:bg-zinc-900 cursor-pointer list-none [&::-webkit-details-marker]:hidden`. The `<details>` itself has **no border**.
- Failed call (`tc.isError`): icon and verb `text-red-400`, a trailing `failed` chip `rounded bg-red-500/15 px-1 text-red-300`. Row still one line. Output auto-opens (§6.4) only if it is the sole call in the turn.
- Running call (live; `runningTool.name` matches the last call): icon replaced by a 12px spinner, duration slot shows live elapsed `3s` (blue-300). Replaces `RunningToolPill` inline; the bottom `data-running-bar` stays (§8).
- Target extraction (`toolTarget(tc)`, new pure fn in `lib/work-runs.ts`): `tc.summary` if present, else `toolPath(tc)`, else first line of `input` truncated to 120 chars. Never parse shell into read/edit (spike 0.2 rule).
- Duration: `formatDuration(durationMs)` (`140 ms`, `2.1 s`, `1m 04s`); omitted when undefined. Right-aligned `tabular-nums text-zinc-500`.
- Diff chip: sum added/removed lines across `tc.diffs` hunks (`+` / `-` line counts; helper `diffStats(diffs)`), rendered `+12` `text-emerald-400`, `−3` `text-red-400`, `text-[11px]`. Omitted when no diffs.

### 6.2 Verb and icon map

| `tc.name` (+ bucket) | verb | icon |
|---|---|---|
| `read` | `read` | file-text |
| `edit` | `edit` | pencil |
| `write` | `write` | file-plus |
| `bash` | `ran` (target = command) | terminal `>_` |
| `web_search` / `web_fetch` | `search` / `fetch` | globe |
| `mu_delegate` | `delegate` | fork `⑂` |
| `codemode` | `script` | braces |
| other / unknown | the raw `tc.name` | wrench |

Unknown names fall through to raw name so no tool is ever hidden.

### 6.3 Expansion in place (click or Enter/Space on the summary)

The row stays where it is; a body slides in under it, indented to the target column:

```html
<div class="ml-5 mt-1 mb-2 border-l border-zinc-800 pl-3 space-y-2">
  <FileLinkButton/>                          <!-- when files context + toolPath -->
  <ToolDiff …/>                              <!-- tc.diffs, each (see §7.1) -->
  <CodeBlock code={tc.input} lang="json"/>   <!-- only when no diffs; label "input" text-[11px] text-zinc-500 -->
  <CodeBlock code={tc.output}/>              <!-- label "output"; max-h-80 overflow-auto -->
  <p>output truncated</p>
</div>
```

- Default `open`: **diffs only** (`open={!!tc.diffs?.length}`, as today) so edits show a diff immediately; everything else collapsed. Because a diff-bearing row is open, its summary row still reads as one line followed by the diff.
- `A` ANSI/long output: `CodeBlock` gets `max-h-80 overflow-auto`; "Show full" is not needed because scroll is in place.
- Keyboard: rows are focusable by `summary` default; `j/k` is NOT claimed (reserved for the global audit); arrow-up/down moving between rows is out of scope.

### 6.4 Consecutive rows

Rows in a turn stack with no gap (`space-y-0`); `hover:bg-zinc-900` row highlight gives separation. Between turns inside an expanded run the narration line (§5) provides the break.

## 7. Content blocks

### 7.1 Diffs

- `DiffViewer` keeps its own bordered surface (`rounded border border-zinc-800 bg-zinc-900/40`), as it is content with line gutters and comment affordances. It is the only bordered thing allowed inside a run.
- Inline diff directly under a tool row (when open) is indented `ml-5` (§6.3). **Hoisted diffs** (`hoistedDiffs(run)`, shown while the run is collapsed) render *under the run bar* at column width with a one-line caption `path  +n −m` above (`text-[12px] font-mono text-zinc-400`, caption is the DiffViewer header; no extra wrapper).
- Comment flow unchanged: `ToolDiff` anchors `{turnId, toolCallIndex}`; `CommentBox` opens directly below the diff within the same indented block.
- Wide-breakout allowed (§2).

### 7.2 Images

`<img data-turn-image>` loses the border: `my-3 max-h-96 rounded-md` with `ring-1 ring-zinc-800`; user-turn images sit under the accent text with `ml-4`. Click opens the existing preview path where one exists; no new behaviour. Multiple images: `flex flex-wrap gap-2`.

### 7.3 HTML artifacts

`HtmlArtifactFrame` keeps its own frame (content surface), column width, `my-3`. Its header strip is the only chrome: title left, `Open full` and `Comment` right, same handlers (`onOpenFull`, `onComment` → `{type:"artifact", kind:"html", index}`).

### 7.4 `…` menu (with Comment)

- One `ThreadActionsMenu` per item, placed in the hover cluster (§3), `absolute -right-1 top-0`. Trigger restyled borderless: `h-6 w-6 rounded text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200`, glyph `…`, `aria-label="Thread actions"`, still always in the DOM and tab order (visible on `:focus-visible`).
- `onComment` wiring is unchanged: turn item → `{type:"turn", turnId}`; work-run bar → no Comment (as today); diff/artifact comments stay on their own hover buttons inside the frames. The menu renders the single `THREAD_ACTIONS` registry (Fork/Split seam intact). Menu panel unchanged (`data-thread-actions [role=menu]`, capture-phase Esc).
- Menu panel opens leftwards (`right-0`) and is clipped by nothing: the cluster sits inside the column, the scroller has `overflow-x-hidden`, so the cluster uses `right-0` inside `px-4` padding when the column is narrower than `max-w` (use `right-0` rather than a negative offset below the `lg` breakpoint).
- Thread-level `…` (breadcrumb bar) is unchanged.

## 8. Collapsed WorkRun summary row

Replaces the bordered `<section>` card with an inline disclosure bar.

### 8.1 Collapsed

```
 ▸  Worked 2m 14s · 6 read, 3 edit, 12 bash · 2 diffs   [2 failed]   last narration line…          …
```

```html
<section data-work-run={run.id} data-expanded="false" data-live? class="group relative mt-2">
  <button aria-expanded aria-controls
          class="flex w-full min-w-0 items-center gap-2 rounded px-1 py-1 text-left text-xs text-zinc-500
                 hover:bg-zinc-900 hover:text-zinc-300">
    <span aria-hidden>▸</span>
    <span class="shrink-0 font-medium text-zinc-400">{formatRunSummary()}</span>
    {failed && <span data-run-failed class="rounded bg-red-500/15 px-1.5 text-red-300">{n} failed</span>}
    {live && runningTool && inline spinner + "name · 3s" (keeps data-running-tool)}
    <span class="min-w-0 flex-1 truncate text-zinc-600">{runSubtitle}</span>
  </button>
  <actions cluster/>
  <!-- prominent (hoisted images/html/diffs/settled delegate) at column width, mt-2 -->
</section>
```

- No border, no fill. A single hairline `border-t border-zinc-900` above is **not** used; spacing alone separates. The bar is visually a footnote under the prompt and above the answer.
- A failed run: no red border; the `N failed` chip plus `text-red-400` caret is the signal. A real error turn is its own callout (§9).
- `data-live`: the caret is replaced by a 10px spinner and summary text uses `Working …` (existing `formatRunSummary(live)`).

### 8.2 Expanded

Caret `▾`; bar stays as the header. Body replaces the old `border-t p-2` box with a left rule:

```html
<div id={bodyId} class="ml-2 mt-1 border-l border-zinc-800 pl-4 space-y-1">
  {hidden>0 && <p data-run-hidden class="text-xs text-zinc-600">n earlier turns hidden while live — expand to show all</p>}
  …per turn: narration line (§5, dim) then its tool rows (§6)…
</div>
```

Inside an expanded run turns are **not** `TurnCard` articles with headers; they use the same `<article data-turn data-role>` (kept for jump/search/`?turn=`) but headerless and borderless, containing narration + tool rows only. Prominent items are not duplicated when expanded (existing behaviour: `!expanded && prominent`).

- Expand-all (`O`), per-run toggle, live tail (`LIVE_TAIL_TURNS = 3`), search auto-expand, jump-to-turn auto-expand: all unchanged state logic in `ThreadBody`.

## 9. Error callouts

Applies to `Prominence==="error"` turns (`stopReason` `error`|`aborted`) and to the sole-failure case. These are the **only** boxed assistant items, so they stand out against the flat column.

```html
<article data-turn=… data-role="assistant" role="alert"? class="group relative mt-4
         rounded-md border border-red-500/40 border-l-4 border-l-red-500 bg-red-500/[0.06] px-4 py-3">
  <div class="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-red-300">
    <icon alert/> {stopReason === "aborted" ? "Aborted" : "Error"}
  </div>
  <div class="text-[14px] leading-6 text-red-100"><MarkdownBody/></div>
  <!-- failed tool rows of that turn follow, inside, as §6 rows with output auto-open -->
</article>
```

- `aborted` uses amber (`border-amber-500/40 border-l-amber-500 bg-amber-500/[0.06]`, `text-amber-200`) so a user stop does not read as a crash; `error` is red.
- Failed tool calls in the **middle** of a normal turn stay as quiet rows with the red verb + `failed` chip (§6.1); only whole-turn errors get the callout. A failed call's output is auto-opened when it is the last call of the turn.
- Outline keeps `kind:"error"` entries (unchanged); the callout keeps `data-turn` so jump works.
- Degraded banners (`data-banner="degraded"`) and `data-forked-from` strip are above the scroller and unchanged.

## 10. PromptRail in the flat timeline

- `PromptRail` stays the right-edge `nav` (`w-10`, `border-l border-zinc-800`), outside the scroller and outside the centred column. It is already flat; changes are cosmetic only: drop `border-l`, use `bg-transparent`, marker dots `h-1.5 w-1.5 rounded-full` expand on hover to the numbered/`⎇ n` chip. Hit area stays ≥ 24px.
- Marker ↔ prompt-block link: the rail's current marker (`aria-current`) matches the prompt block's sky-400 left accent (§4), so the rail and the timeline agree on position.
- Behaviour unchanged: `[` / `]` step, click → `pickTurn` → `jumpToTurn`, `⎇ n` fork popover (`data-fork-popover`), right-click menu, `data-prompt-anchor`.
- Below `md` width the rail collapses into the thread header (out of scope; keep rail as is).

## 11. Remaining chrome (unchanged but aligned)

- `data-load-earlier` bar: drop the box → text row `text-xs text-zinc-500` with inline `Load +20` / `Show all` text buttons, centred in the column.
- `retracted` toggle, `data-empty`, `pane_only` `AnsiText` fallback: unchanged except to sit inside the column wrapper (pane_only stays full width).
- `↓ Latest (G)` / `data-new-output` pill, `data-running-bar`, `Composer`: unchanged; composer aligns to the same `max-w-[46rem]` column (`mx-auto`) so input and reading column share edges.
- `ThreadDrawer`, `ArtifactPreview`, `WorktreeDiffPanel`: unchanged.

## 12. v0.3.0 capability preservation checklist

| Capability | Where it lives after the change |
|---|---|
| Role distinction | shape: accent pill (user) / flat prose (assistant) / divider (system, summary) / callout (error) |
| Timestamp | hover cluster `<time>` + `title` |
| Retracted turns | `data-retracted`, `opacity-40`, always-visible chip, show/hide toggle |
| Turn comment | `…` menu → Comment → `CommentBox` under the turn |
| Diff comment / artifact comment | inside `DiffViewer` / `HtmlArtifactFrame` (unchanged anchors) |
| Tool input/output/diff/file link | in-place expanded body (§6.3) |
| Truncated output notice | in expanded body |
| WorkRun collapse, `O`, live tail, auto-expand on search/jump | same state, new bar skin |
| Hoisted diffs/images/html/delegate while collapsed | `prominent` slot under the bar |
| Running tool pill + bottom bar | inline spinner in bar/row + `data-running-bar` kept |
| Error / aborted prominence | callout (§9) |
| Settled delegate | one-line row (`data-settled-delegate`) |
| Images / HTML artifacts | §7.2 / §7.3 |
| Thread / item `…` actions + Fork/Split seam | §7.4 |
| Branch switcher, search, drawer (`1-4`, `\`), `g`/`G`, `/` | unchanged |
| PromptRail `[` `]`, fork popover | §10 |
| Outline jump (`data-item-id`), `?turn=` jump (`data-turn`), ring flash | wrappers kept |

**Stable DOM hooks that must not change** (used by `test/ui-thread.test.tsx` and jump logic): `data-thread-view`, `data-item-id`, `data-turn`, `data-role`, `data-retracted`, `data-tool-call`, `data-work-run`, `data-expanded`, `data-live`, `data-run-failed`, `data-run-hidden`, `data-running-tool`, `data-running-bar`, `data-turn-image`, `data-turn-fallback`, `data-settled-delegate`, `data-load-earlier`, `data-new-output`, `data-prompt-rail`, `data-prompt-anchor`, `data-fork-popover`, `data-thread-actions`. Text content of the WorkRun summary (`Worked … · …`) is unchanged. Tests asserting border classes (if any) are updated; behavioural asserts are not.

## 13. Implementation notes (for the build task)

1. New small components in `src/client/components/`: `ToolRow` (replaces the inline `<details>` in `TurnCard`), `UserPrompt`, `ErrorCallout`, `DividerRow`. `TurnCard` becomes a dispatcher by `role`/`prominence`/`kind`; `ROLE_TONE` is deleted.
2. New pure helpers in `lib/work-runs.ts` with unit tests: `toolTarget(tc)`, `diffStats(diffs)`, `toolVerb(name)`, `formatDuration` reuse. No SDK/DB changes.
3. Narration styling needs to know "is this turn inside a run": `renderRun` passes `variant="narration"` to `turnCard`.
4. `WorkRunCard` is restyled in place (same props); `RunningToolPill` keeps export, styled borderless.
5. Scroller: replace `space-y-3 p-3` with the centred column wrapper; keep `ref`, `onScroll`, and all scroll maths on the outer element.
6. Group hover cluster: `group relative` on the article; cluster is `pointer-events-auto`, `focus-within` reveals it; touch devices (`@media (hover:none)`) show it always.
7. Accessibility: contrast ≥ 4.5:1 for meta text on `zinc-950` (`zinc-500` = 4.6:1, ok; `zinc-600` only for non-essential subtitle, ellipsized and duplicated in the expanded view). Disclosure rows keep native `details`/`aria-expanded`. `prefers-reduced-motion`: no slide, spinner becomes static `⟳`.
8. Verify: `npm run check`; add a Playwright/vitest snapshot only for DOM-hook presence (§12), not for classes.

## 14. Non-goals

Resizing the column by the user, themes/light mode, virtualised list, markdown renderer swap, changing grouping rules (`groupTurns`), any server/SDK change, and the v0.4.0 Fork/Split UI itself.
