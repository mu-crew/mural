# Spike 4 — `ramble` / `debrief` flow unification

**Status:** done (discovery, read-only). **Inspected:** `/Users/mtrojer/hacking/ramble`, `/Users/mtrojer/hacking/debrief`.

**Files read**
- ramble: `README.md`, `docs/guide.md` (Comments), `docs/design.md` (Review comments), `src/app/comment.rs` (Draft, anchoring, box).
- debrief: `README.md`, `docs/guide.md` (Comments, Review sessions, Sending a review, Sharing comments with ramble), `docs/design.md` (Comments and export, Sessions, Data flow, Out of scope), `crates/debrief-review/src/{comment,export,handback,store}.rs`, `crates/debrief/src/app/comment.rs` (side/line/excerpt freezing), `crates/debrief/src/session.rs`, `scripts/debrief-send`, `crates/debrief/config.default.toml` (`[review]`, `[send]`).

## TL;DR

- Neither tool captures *agent conversation output*. They review **artifacts the agent left on disk**: ramble reads a markdown file (plans, notes), debrief reads git/jj commits and the working copy. Anchors are `path + line range (+ side + revision)` plus a frozen text excerpt. Anchors are **never re-anchored**.
- Both share one review library, `debrief-review`: one JSON batch per repo root, one markdown export, one hand-back (pipe to a command on stdin, else clipboard).
- Agent routing lives outside the Rust code in `scripts/debrief-send`, which ends in `mu agent send <agent> -w <ws> -`. mural's v1 feedback action is the same call, made through `cli-actions`.
- mural's new problem is anchoring in a **transcript** (turn → block → line/hunk/artifact), where there is no file path. We keep debrief's data shape and kinds, and replace `path/rev` with a transcript-native anchor union that exports to the same markdown.

## 1. Problems each solves in the current TUI flow

| | ramble | debrief |
|---|---|---|
| Problem | Reading markdown (plans, specs, notes) in a terminal, following links, and sending review comments on it to a person or agent. | Catching up on what agents *committed* (new-since-seen `●`, jj-rewritten `◐`), reading each commit as one diff, and answering back. |
| Input | A file, folder, or stdin; mdroots index for links. | A repo (git or jj), a revset/range, plus the working copy as its own row. |
| Comment entry | `cc` on a line, visual `c` on a range, Tab cycles kind. | `cc` on a diff line, `v`/`V` … `c` on a range (one file only), Tab cycles kind. |
| Review loop | `]r`/`[r` jump between comments, `K` shows them, `<leader>rl` lists, `C-d` removes, `C-e` edits. `<leader>rr` sends. | Same keys, plus saved *sessions* (`<leader>ss`/`rs`) and a seen/unseen state per commit. |
| Never | Writes your notes or edits. Opens `$EDITOR`. | Writes your repo (reviews live in the cache and state dirs). |

The shared TUI flow is **select → type a short note → tag a kind → keep going → send everything as one markdown message**. The user reads in one pane and gives feedback in a batch, so the agent is not interrupted per comment. mural should preserve this.

## 2. Data model (as implemented)

Source: `debrief-review/src/comment.rs`. ramble uses the same type.

```rust
struct Comment {
  id: u64,                    // unique per root, never reused
  path: String,               // repo-relative, '/' separators
  rev: Option<Rev>,           // None = working copy
  side: Option<Side>,         // Old|New, diff comments only
  lines: (u32, u32),          // 1-based, inclusive
  excerpt: String,            // frozen at creation; debrief caps at 40 diff lines
  body: String,
  created: u64,               // unix seconds
  kind: Option<String>,       // issue | suggestion | question | nit | None (untyped)
}
struct Rev { commit, change /*jj*/, summary, branch }
```

**Anchoring rules**
- **ramble (prose/file):** a rendered row maps to a *source line* (the renderer keeps rendered-row → 1-based source-line). A comment stores `lines` and the raw source text of those lines as `excerpt`. No `side`, no `rev` (working copy). Rows with no source line (e.g. a rule or a decorative row) are refused: "No source line here".
- **debrief (diff):** lines are taken from the parsed diff. New-side line numbers are used, or old-side if only removed lines are selected. A mixed selection uses the new side, and the excerpt carries both with `+`/`-`/space prefixes. Side-by-side takes the cursor's side. A selection spanning files is refused. Excerpt is the first 40 lines. A renamed file's old-side comments use the old path.
- **Hunk anchors:** there are none. A hunk comment is just a line range over the hunk's lines.
- **Block / artifact anchors:** none. Neither tool has images, HTML, or diagrams. ramble explicitly says "No images, diagrams".
- **Staleness:** never re-anchored (debrief out-of-scope list). After a jj rewrite a comment is listed but no longer shows in the new commit's gutter. Comments are short-lived hand-backs.

**Storage and state**
- *Batch* (live working set): `<cache>/reviews/<blake3(root)[..16]>.json` with `{version:1, root, comments[]}` plus a `.lock`. Every mutation takes an exclusive `flock`, re-reads, applies and renames, so ramble and debrief can write concurrently. Ids are `max(existing, last_issued, now_ms) + 1`. Comments are sorted by path, first line, id.
- *Session* (debrief only): `<state>/sessions/<root-hash>/<commit>.json` holds comments (each with a `sent` mark) and the view. Written only on explicit save. Sent comments are never restored.
- *Draft UX:* the comment box is an overlay beside the selected rows, so the code stays visible. Enter saves, `C-j`/Alt-Enter adds a newline, Esc cancels, `C-e` moves it to `$EDITOR`, Tab cycles the kind. Empty comments are not saved ("Empty comment not saved").
- *Tray:* the batch is the tray. Gutter `●` on commented rows, `● N` per file in the tree, `]r`/`[r`, `K` popup, and `<leader>rl` as filterable list with jump/edit/remove. There is a quit warning when comments are unsent. ramble re-reads the batch every second.

## 3. Exact feedback prompt sent to the agent

From `export.rs::render` (default preamble; `[send] preamble` replaces it, `""` drops it). Empty batch → empty string (nothing is sent).

```markdown
# Review feedback

The reviewer left these comments on your work in {root}.
Address each item, and reference its number in your reply.

Items are tagged with a type:
- ISSUE: Something is wrong. Fix it.
- SUGGESTION: A better way to do it. Apply it, or say in your reply why not.
- QUESTION: The reviewer wants an answer. Answer in your reply; change code only if the answer shows a problem.
- NIT: Minor or cosmetic. Fix it if it's cheap.

## Item 1 [ISSUE]
- File: src/foo.rs (new side)
- Lines: 12-18
- Revision: qpvuntsm 1a2b3c4d "fix parser"
- Branch: feature-x
```diff
 context
-old
+new
```
Body text of the comment.

## Item 2
- File: docs/plan.md
- Line: 40
- Revision: (working copy)
```
the quoted source line
```
Body text.
```

Details that matter for a faithful port:
- The legend lists only kinds that are *used*, in config order, and only kinds that have a definition. The `[KIND]` label is the uppercased id.
- `(old side)` / `(new side)` is appended to `File:` only for diff comments. `Line:` for a single line, `Lines: a-b` otherwise.
- `Revision:` is `(working copy)` or `[change] <commit[..8]> "summary"`. `Branch:` is printed only when present, with control characters escaped (`\n`), so a branch name can't forge a heading.
- Excerpt fence is backticks, one longer than the longest backtick run in the excerpt (minimum 3). It is tagged `diff` for diff comments, else untagged. Trailing newlines are trimmed. Items are numbered from 1 in sorted order.
- Hand-back (`handback.rs`): run `[send] command`, markdown on **stdin**, `DEBRIEF_ROOT` in env. A spawn failure, non-zero exit, stdin write failure, or 10 s timeout falls back to the clipboard (OSC 52). A command that exits 0 without reading stdin counts as sent. The batch is cleared **only after** success.
- Routing to a mu agent (`scripts/debrief-send`): `mu workspace list --all --json`, select the workspace whose path equals `$DEBRIEF_ROOT`, require exactly one match, then `mu agent send <agent> -w <workstream> -` with the markdown on stdin. Zero or several matches → exit 1 → clipboard.

## 4. Unified design for mural

### 4.1 Principles
1. **Same mental model:** select → quick note → optional kind → collect in a tray → send *one* structured message. No per-comment interrupts.
2. **Same export:** keep debrief's markdown, kinds and legend verbatim, so agents already prompted by debrief/ramble feedback behave identically. Extend it only with a transcript anchor line.
3. **Anchors point at what the user *saw*, and freeze a quote.** Never re-anchor. A quote is what makes a comment survive transcript growth, branch switching or a file change.
4. **mural owns its own tray** (in-memory + `localStorage`, scoped by `sessionKey`). It does *not* read or write debrief's `reviews/*.json` in v1 (see 4.6).
5. **v1 destination is only the active thread.** Phase 2 adds fork and delegate as additional destinations, using the same payload.

### 4.2 Anchor model

A mural comment targets one *output unit* of the rendered `ConversationTree`/diff. `TurnNode.id` is the stable root of every anchor.

```ts
type Anchor =
  | { type: "prose";    turnId: string; blockIndex: number;           // Nth top-level Markdown block of TurnNode.text
      range?: { startLine: number; endLine: number } }                // 1-based source lines inside the turn's markdown
  | { type: "code";     turnId: string; blockIndex: number;           // fenced code block
      lang?: string; range?: { startLine: number; endLine: number } } // lines within the block (1-based)
  | { type: "diff";     turnId: string; toolCallIndex?: number;       // TurnNode.toolCalls[i].diff, or a fenced ```diff block
      path: string; side: "old" | "new";
      lines: { start: number; end: number };                          // hunk-file line numbers on `side`
      hunk?: { header: string } }                                     // whole-hunk comment: lines = hunk span
  | { type: "artifact"; turnId: string; kind: "image" | "html";
      index: number;                                                  // index in images[] / htmlArtifacts[]
      title?: string; src?: string }                                  // no line range
  | { type: "turn";     turnId: string };                             // fallback: whole turn (pane_only/unparsed sessions have none)

interface InlineComment {
  id: string;                  // uuid, client-generated
  sessionKey: string;
  branchHeadId?: string;       // leaf viewed when written, for display only
  anchor: Anchor;
  quote: string;               // frozen excerpt (see 4.3); the durable part of the anchor
  body: string;
  kind: "issue" | "suggestion" | "question" | "nit" | null;
  createdAt: string;           // ISO
  state: "draft" | "sent";     // sent comments stay visible, dimmed, with the send timestamp
  sentAt?: string;
}
```

Anchoring by surface (what the user does → what is stored):

| Surface | Select | Anchor | Quote |
|---|---|---|---|
| **Prose** (Markdown) | Click a block, or drag-select text → snaps to whole source lines (as ramble: comments are by source line, not by character). | `prose` + `blockIndex` + source-line `range`. Mural keeps a render-row→source-line map per block (via the Markdown AST position info), like ramble's renderer does. | Raw Markdown source of the lines, not rendered text. |
| **Code block** | Click the line-number gutter, shift-click for a range. | `code` + `blockIndex` + `range` + `lang`. | The lines, verbatim. |
| **Diff line / range** | Click gutter line, shift-click range, in the same Shiki diff viewer for inline tool-call diffs and (Milestone 2) the worktree inspector. | `diff` + `path` + `side` + `lines`. Side rule copied from debrief: new side unless every selected line is removed; split view uses the clicked column; range cannot span files. | Diff lines with `+`/`-`/space prefixes, capped at 40 lines (debrief's cap) with a `… N more lines` marker. |
| **Diff hunk** | A button on the hunk header. | `diff` + `hunk.header`, `lines` = hunk span. Convenience only: stored as a line range like debrief. | The hunk header and capped body. |
| **Image / HTML artifact** | Click the artifact's "Comment" affordance (a corner button, because the sandboxed iframe must not receive clicks for this). | `artifact` + `index`. No pixel/DOM anchors in v1. | `![alt](src)` for images; for HTML, the artifact title plus the first ~20 lines of source. The image itself is **not** inlined into the prompt. |
| **Whole turn** | `c` on a focused turn. | `turn`. | First ~3 lines of the turn text. |

Notes:
- **No stale re-anchoring.** If a turn disappears (e.g. on branch switch), the comment stays in the tray as "detached" showing its quote, and can still be sent (the quote is the content). This matches debrief's "listed but not in gutter".
- **Historical branches are read-only in v1** (spec §8), so the composer is disabled there. Commenting follows the same rule: comments may be *drafted* on historical branch text, but **Send is disabled** with the same banner. Drafts are keyed to `branchHeadId` for display.
- **Iframe isolation:** artifact comments are created from host-page chrome, never from inside the iframe. mural does not add `postMessage` or `allow-same-origin` for this.
- **Terminal-only fallback:** `pane_only` sessions (glance text) allow only `prose` anchors on the glance text, with line numbers over that snapshot. Their quote makes them valid after the pane scrolls.

### 4.3 Excerpt/quote rules (copied where it matters)
- Cap 40 lines; truncate with an explicit marker, never silently.
- Fence length = longest backtick run in the quote + 1, minimum 3 (prevents quote text from breaking out of the fence — an injection hazard that debrief already handled).
- Single-line fields (`path`, `branch`, artifact `title`) escape control characters, so a title cannot start its own `## Item` line.
- Trim trailing newlines from quote and body.

### 4.4 Feedback contract (v1: active thread)

**Export (pure function, shared by server and tests):**
`renderFeedback(comments: InlineComment[], ctx: { sessionKey, workstream?, taskKey?, preamble?, kinds? }): string`
Returns `""` for an empty list. Order = transcript order (turn order on the active branch, then block/line), not creation order. Numbering starts at 1.

```markdown
# Review feedback

The reviewer left these comments on your output in this thread (task {taskKey}).
Address each item, and reference its number in your reply.

Items are tagged with a type:
- ISSUE: Something is wrong. Fix it.
- QUESTION: The reviewer wants an answer. Answer in your reply; change code only if the answer shows a problem.

## Item 1 [ISSUE]
- File: src/server/projector.ts (new side)      <- diff anchors only
- Lines: 42-47                                   <- or "Line: N"
- Turn: assistant message "Implemented projector" (turn t_8f3a)
- Anchor: diff hunk @@ -40,6 +40,9 @@
```diff
 ctx
-removed
+added
```
Why is the dedupe key not including host?

## Item 2 [SUGGESTION]
- Turn: assistant message "Plan" (turn t_21bc)
- Anchor: prose, lines 3-4 of block 2
```
- step one
- step two
```
Reorder these so tests come first.

## Item 3
- Turn: assistant message "Chart" (turn t_90de)
- Anchor: html artifact #1 "Latency chart"
```
<artifact title and first lines of source>
```
The y axis is unlabeled.
```

Differences from debrief's export, each deliberate:
- The `Revision:`/`Branch:` lines are replaced by `Turn:` and `Anchor:`. `File:`/`Line(s):` stay verbatim for `diff` anchors on a worktree path, because that part of the agent's vocabulary is unchanged. For `prose`/`code` anchors that sit inside an agent's own message there is no file, so the lines are omitted. When the prose/code is an excerpt of a real file (path known from a Read/Edit tool call), include `- File:`.
- Header, preamble sentence, kinds legend, and the `## Item N [KIND]` heading are unchanged, so any prompt tuning for debrief output still holds.
- `Turn:` gives a human-readable handle (role + first heading or ~6 words + id), not just an opaque id, so the agent can find it in its own context.

**Send path (v1):**
1. User opens the tray (above the composer), reviews, optionally adds an overall note (a free-text `body` prepended after the preamble; this is just the existing composer text).
2. `POST /api/actions/feedback` `{ target: ActionTarget, comments: InlineComment[], note?: string }` → the server renders with `renderFeedback` (single source of truth, so the UI preview and the sent text are identical) and calls `cli-actions`:
   - `mu`-managed agent: `execFile("mu", ["agent","send", agent, "-w", workstream, "-"])` with the markdown on **stdin** (no argv size limit, no shell). If the agent is blocked on a permission/input prompt, use `answer` instead, as with the composer.
   - Standalone `murmur` agent: not steerable in the MVP (spec §8). Return `{ ok:false, code:"not_steerable" }`; the UI offers **Copy markdown** instead (clipboard fallback, the same degradation as debrief's OSC 52).
3. Only on `ok:true`: mark comments `sent` (dim, with timestamp), keep them in the tray's "Sent" section; never auto-resend. On `ok:false`: leave every comment as a draft and show the CLI stderr next to the tray, as spec §7 requires. This matches debrief's "batch is cleared only after success".
4. Use the same 10 s bounded timeout as debrief's hand-back, and exact agent identity from the `ActionTarget` (not workspace-path matching). `debrief-send`'s "exactly one workspace at this path" heuristic is not needed because mural already knows the `(agent, workstream)` from the `SessionBinding`.

**Tray UX (keyboard-first, consistent with the addendum):**
- Create: `c` on the focused unit or visual range (`v` + `j`/`k`, then `c`), or click. A small box opens anchored beside the unit, never covering it (debrief's rule). `Enter` saves, `Shift+Enter` newline, `Esc` cancels, `Tab`/`Shift+Tab` cycles kind through untyped → issue → suggestion → question → nit.
- Mark: a gutter dot `●` on commented lines/blocks, a count badge `● N` on the turn, and on the Graph card (`💬 N` unsent) so the user cannot forget unsent feedback.
- Tray (`Review (N)` drawer above the composer, collapsed when 0): rows = kind chip, anchor label, quote's first line, body's first line. `j`/`k` move, `Enter` jumps to the anchor (detached ones just show the quote), `e` edit, `d` remove, `Shift+S` / `Cmd+Enter` send, `y` copy markdown. A preview toggle shows the exact markdown.
- `/` fuzzy search in Thread includes comments; `Cmd+K` indexes them (spec addendum).
- `?` help lists these keys.
- Quit/navigation guard: leaving a thread with draft comments shows a toast, not a modal. Drafts persist in `localStorage` keyed by `sessionKey`, which also covers debrief's "quit warning" intent. There are no server-side sessions in v1.

### 4.5 Phase 2: fork / delegate destinations (same payload)
The tray's Send gets a destination picker. The rendered markdown is identical, so only the action differs:
- **Active thread** (v1): `mu agent send`.
- **Branch in-session** (micro layer): start a new `/tree` / `/fork` branch from the commented turn (`branchHeadId` = the anchor's `turnId`) and send the markdown there. The anchor's `turnId` is the natural fork point; for multi-turn batches use the earliest.
- **Promote to `mu` task / `mu_delegate`** (macro layer): the markdown becomes the delegate's brief; a `spawned` edge appears on the Graph.
- Per-comment routing (some to thread, some to a delegate) is deferred; v2 groups by destination, one message each.

### 4.6 Interop with the existing TUI tools (v1 stance)
- **Do not share `reviews/<hash>.json`** in v1. It is keyed by repo root and file path (a git-shaped model with `rev`), which doesn't describe transcript anchors, and it would let mural clear or send comments that the TUIs own. This is a seam, not a decision against it.
- **Worktree diff inspector (Milestone 2)** is the one place where a shared store makes sense: it is a debrief-like view of a mu agent's worktree, with `path`/`side`/`lines`. If mural writes these as debrief-compatible `Comment`s (`rev: None` or the commit, `side`, `lines`, `excerpt`, `kind`) into the same locked batch, debrief and ramble would see them in `<leader>rl`. That requires implementing `flock` + rename-by-write, the id rule and the version field in Node. Defer until dogfooding shows it matters. The `Anchor.diff` type is deliberately a superset (`path`, `side`, `lines`, `excerpt` = `quote`, `kind`) so the mapping is mechanical.
- **Do not shell out to `debrief`/`ramble`** from mural. Their value is the model and the export format, both of which are small enough to reimplement and test (golden tests below).
- Markdown files (plans/specs) the agent wrote: if a `Read`/`Edit`/`Write` tool call shows a `.md` path, a later milestone can open it in a mural file viewer and use `prose` anchors with `File:` + `Lines:` — exactly ramble's case.

### 4.7 Where it lives in the architecture
- `src/shared/feedback.ts`: `Anchor`, `InlineComment` types, `renderFeedback`, `quoteFor`, `fenceFor`, `oneLine`. Pure, used by server and client.
- `src/server/actions.ts`: new `feedback` verb (renders, then `send`/`answer` through the same `execFile` wrapper, stdin = markdown).
- `src/client/review/`: `useReviewTray(sessionKey)` store + `localStorage` persistence, `CommentBox`, `ReviewTray`, and anchor adapters for Markdown (AST positions), Shiki code/diff (line gutters), and artifact chrome.
- Spec impact: add `POST /api/actions/feedback` to §5. Add `not_steerable` to `ActionResult.code`. Add `InlineComment`/`Anchor` to the core types. No other spec changes.

### 4.8 Tests (to put in the implementation checklist)
- `renderFeedback` golden tests derived from debrief's `tests/export.rs`: empty → `""`, numbering and order, legend only for used kinds, fence escalation on backticks in the quote, single vs range lines, control characters in titles, preamble override/drop, and the 40-line cap marker.
- Side selection: only removed lines → `old`, mixed → `new`, spanning files → refused.
- Send: success marks comments sent; non-zero exit or timeout leaves drafts and surfaces stderr; `not_steerable` for murmur-only agents; no clearing before success (mocked `execFile`).
- Detached anchor: comment survives a branch switch and still exports with its quote.

## 5. Open questions
1. Should mural's feedback also offer `debrief-send`-style auto-routing for comments created in the worktree inspector on a path with no active thread? (Probably yes via `SessionBinding`; revisit in Milestone 2.)
2. Is a `blockIndex` + source-line range robust enough for streaming assistant messages whose text is still growing? Appending is fine; edits to earlier text are rare. The quote is the safety net, so confirm in dogfooding.
3. Kinds: use debrief's four built-ins in v1 (no config). Add a `mural` config only if the defaults prove wrong.
4. `mu agent send ... -` with stdin: confirm in Spike 3 that it works from a detached server. If it does not, fall back to passing the text as a positional argument (check argv limits for long reviews).
