# `mural` Thread ↔ Task Graph & Visual Vocabulary — Hardened Design Spec

**Status:** Draft for user review (2026-11-26)  
**Target:** `v0.3.0` (exact read-only slice + visual vocabulary + stable identity) → `v0.4.0` (upstream `mu` provenance + fork/split/accept writes)  
**Process:** Stage 0 Ground Truth (`ground-truth.md`) → Stage 1 Tournament (5 attempts, 13 cross-family pairwise judges in `results.md`) → Stage 2 Refutation (10 refuters on finalists in `refutations.md`) → Stage 3 Council (3 rounds, 4 members in `council.md`) → Stage 4 Synthesis.

---

## 1. Guiding Idea

The human holds **one goal** in mind and gets there by **weaving through tasks and agent threads**: dipping into a thread, forking it to try an angle, splitting a question into parallel delegates, joining results back, dropping dead ends, and moving on. `mural` is designed for the **target workflow** (cheap fork/split/promote → wide fan-outs of 20+ and bushy fork trees), not as a TUI replica — while staying 100% honest about what today's data records.

---

## 2. Core Decisions (Converged Across Tournament, Refutations & Council)

### Q1 — Primary Surface: Outline-First Hybrid + Bounded Focus Topology Strip
Neither raw finalist survived refutation unchanged (Attempt 3's 4-zone canvas overflowed on real hubs; Attempt 4's pure outline broke on deep diamond DAGs and multi-target waves). All 4 council members converged on an **outline-first hybrid**:

- **Persistent `FocusBar`** (from Attempt 3): always shows the pinned Goal (`ws/id`), status, progress, and one-key return (`u` / `g`).
- **Virtualized Goal Outline** (from Attempt 4):
  - Display-only transitive reduction (full recorded edges remain inspectable in drill-down).
  - Compressed depth rails + `blocks downstream` badges (so hubs like `m1_root` show `147 dependants`, never 147 nested rows).
  - Fixed-width Git-log-style inline lane gutter (`│ ├─╮ │ ╯`) for arbitrary `/tree` & cross-session fork depth without an indent cap.
  - Failure-first, sortable, `/` filterable, paged **Wave Roster** (showing `Confirmed / Refuted / Pending / Refused / Pruned`).
- **Docked Split Peek + Prompt Rail** (from Attempt 3):
  - `Space` / `Enter` opens `ThreadView` docked beside the outline at `?turn=<id>`, with a slim Prompt Rail marking every user prompt and its `⎇ n` branches.
  - One selection model: `j`/`k` scans rows and brushes highlights **without** replacing an open Peek until `Enter` or explicit focus.
  - Fix `?turn=` restoration in `src/client/lib/history.ts` so `Alt+[` / `Alt+]` restores turn, branch, selection, and scroll cleanly.
- **Focus-Scoped Topology Strip** (reusing existing `layoutGraph` + dagre, NO second layout engine, NO pan/zoom):
  - Deterministic layout (stable rank order keyed on task id after transitive reduction — no stale persisted coordinates).
  - Shows three things: the selected row's path to the Goal, convergence points (diamonds), and fork/wave siblings.
  - Overflow collapses into counted, named bundles; opening a bundle drills into its outline rows.
  - *(Open call for user — see Section 6: default strip budget `12/16` vs `16/24` vs `25/40` + `z` expand.)*
  - **Acceptance replays before freezing strip budget**: `crew-ladder/vocab` (7-dependant diamond), `vtmux-upstream/review` (12 calls → 8 targets, 6 failures), and `vtmux 01a1aaf6` (18-deep tree, 21 leaves).

### Q2 — What a Goal Is in Data
- A **Goal** is a pinned `mu` task (`{ kind: "task", workstream, id }`) plus its transitive `blocks` **dependency cone** (a DAG, not a tree).
- Stored in URL hash (`#/goal/<ws>/<id>`) + `localStorage`. **No new `track` entity or DB table.**
- Goal picker ranks umbrellas / tasks with subtrees first, excludes parked triage findings by default, and allows isolated or newly created "question" tasks.
- Unattributed session bookmarks live in an explicit **"Context — not attributed"** shelf (never mixed into provenance).

### Q3 — Three-State Join & Return Semantics (Zero Fabrication)
Every relation carries a typed **`Receipt { source, precision: "entity" | "entry" | "tool_call", durability: "durable" | "live_only" }`**. Three states stay strictly separate:

1. **Result available**: task `CLOSED`, delegate `done`, or `judges` verdict (`CONFIRMED`/`REFUTED`). Does **not** prove the result returned to a conversation or was accepted.
2. **Returned (delivery)**: proven by an exact `call_id` settlement in a caller's transcript (recovered even when the delegate row was pruned) or an attributable pi `branch_summary` entry. Rendered as paired, labelled `⇠` jump ports (never global back-arcs).
3. **Accepted (join)**: requires an explicit record naming `(source, targetGoal, decisionNote)`.

- When unrecorded, print **`return not recorded`** or **`returned · acceptance not recorded`** — never infer `joined` or `abandoned`.
- Branch heads are strictly **`active | inactive`** (never `abandoned` unless explicitly recorded).
- Fork anchor stores the real `originEntryId` (e.g. pi's last shared assistant entry `12a6fb3c`) separately from the user prompt used for display; Codex forks with only `forked_from_id` display **`fork point unknown`**.

### Q4 — Phased Rollout & Upstream `mu` Gate (Non-Papering Rule)
- **`v0.3.0a` (Exact Read-Only Slice — zero `mu` sync-format bump):**
  1. **Stable thread identity**: decouple `sessionKey` from pane (`<harness>:<uuid>`, resolving closed and `delegate-sessions/...` files on disk by UUID/path; reserve `pane:<host>:<server>:<pane>` strictly for `pane_only` remotes).
  2. **Exact Goal outline + Topology Strip + Prompt Rail + docked Peek** + `?turn=` history restoration.
  3. **Exact links available today**: task `blocks` DAG, cross-workstream `judges` & waves (already fixed in `v0.2.1`), wave → caller turn via `mu_delegate` `call_id` matching in `pi-jsonl.ts`, native forks (pi shared-id fork point, Claude `messageUuid`, Codex parent-only), live-only owners & `spawner` (labelled `live_only`), and the unlinked **Context shelf** + remote/unattributed **actor placeholders** (no timestamp×regex heuristics).
- **One Bundled `mu` `v2 → v3` Reader-Before-Writer Sync Migration (gating `v0.4.0` writes):**
  1. `actor_session` + truthful nullable `{ entryId?, toolCallId? }` on **every** session-invoked op (including bash `$USER`, `edges.ts`, `edit.ts`), exposed on `listLogs` with verbatim `key`.
  2. Durable session IDs on `agent.spawn` and old/new session IDs on `agent.send --fresh`.
  3. Explicit fork records (`parent`, `originEntryId`, `child`) and separate return / accept records.
  4. Prune-retained wave summaries (membership count, targets, verdicts) so 9:1 delegate pruning leaves honest wave tallies instead of missing nodes.
- **`v0.4.0` (Write Loop):** `Fork from here` on Prompt Rail anchors, `Split` into delegate waves, `Promote branch → task`, `Accept / Join` with decision note, and thread bands in the Topology Strip.

### Q5 — Canonical Visual Vocabulary (Applied Uniformly Across Goal, Graph, Thread, Next, Agents, Cmd+K)
**Shape encodes type; colour reinforces state (never carries it alone); dashed means inferred ONLY (closed items use muted solid borders).**

| Entity | Shape & Canonical Mark | Details |
| --- | --- | --- |
| **Task** | `▭` sharp-cornered card, left status bar | `ws/id` in mono; `unblocks N` pill |
| **Delegate check** | `◇` diamond chip | Always prints `✓` `✗` `…` `⊘` + separate failure label. **Fix `Breadcrumb.tsx:183`**: `⎇ checks:` → `◇ checks:` |
| **Thread (session)** | `◖` rounded chat-style card | Harness mark: `π` pi · `✻` Claude · `◈` Codex · `↗` cursor · `▤` `pane_only` / remote |
| **Branch point (`/tree`)** | Prompt-rail dot + `⎇ n` | **`⎇` reserved exclusively for `/tree` branches** |
| **Cross-session fork** | `⑂` | Shows origin entry or `fork point unknown` (Codex) |
| **Wave (fan-out)** | `❐ ×N` stacked card | Verdict tally (`n✓ m✗ k…`) + `p pruned` when pruned |
| **Return / Join port** | `⇠` paired jump port | Carries `Receipt` tooltip (`source`, `precision`, `durability`) |

**Actors (6 kinds — `$USER` is NEVER labelled "you"):**
- `os_user`: `◌ $USER?` (ambiguous: human shell or unattributed bash agent)
- `agent`: `▢` (worker/reviewer slot)
- `session`: harness ring (`π` / `✻` / `◈`)
- `daemon`: `⚙` muted (`reaper`, `mu delegates prune`, `system`)
- `literal_user`: labelled `○ user`
- `unknown` (`NULL`): dotted `◌ unknown`

**State colours:** zinc = neutral/open · sky = active/running · amber = blocked/needs-input/stalled · muted emerald = closed/confirmed · red = refuted/dead/error · solid violet = `judges` edge.

---

## 3. Decision Log (What Won, What Was Refuted, What Was Stolen)

| Stage | Outcome | Key Evidence |
| --- | --- | --- |
| **Ground Truth** | 4,226 pi sessions (191 with `/tree`, 1 `parentSession` whose fork point is exact via shared entry ID `12a6fb3c`), 85k ops (0% of work `add`/`claim`/`close`/`block` have exact session today; 5.7k `NULL` actors), 380 waves (p90 8, max 77), DAGs up to 787 tasks / depth 22 / in-degree 357. | `ground-truth.md` |
| **Tournament (13 judges)** | **1st Attempt 3** (focus-track-first) > **2nd Attempt 4** (boring-lists) > **3rd Attempt 5** (notebook) > **4th Attempt 2** (timeline) > **5th Attempt 1** (graph-first). Round 2 swapped-order broke the 3/4/5 cycle cleanly (`3>4 +1`, `3>5 +4`, `4>5 +1`). | `results.md` |
| **Refutations (10 calls)** | **9/10 REFUTED**, **1/10 CONFIRMED** (`c3e-build`). Killed: unfiltered rings/4-zone canvas on hubs (`c3a`), pure outline without topology on diamonds (`c4a`), unanchored wave tables (`c4c`), `$USER`="you" (`c3d`/`c4e`), `⎇` collision (`c4d`), fabricated joins (`c4e`), timestamp heuristics (`c3b`/`c3d`). | `refutations.md` |
| **Stolen from losers** | From **Attempt 5**: `Receipt { source, precision, durability }`, completion ≠ return ≠ acceptance, Context shelf, `originEntryId` separate from display prompt. From **Attempt 2**: 6-kind `Actor` taxonomy, `refused` wave filter, torn-down target preservation. From **Attempt 1**: closed-task cluster collapsing, unlinked diagnostics tray, `g` goal-return key. | `results.md` |
| **Council (3 rounds)** | Full 4-way convergence on Q1–Q5: outline-first hybrid + bounded strip, task dependency cone, 3-state join, exact `v0.3.0a` then one bundled `mu` v2→v3 bump, canonical glyph table. | `council.md` |

---

## 4. One Open Decision for the User

❓ **Topology strip default size & expansion policy** (the sole remaining disagreement in Council Round 3):
- **(a) Compact ribbon (Tomás):** `≤12 nodes / ≤16 edges`, stateless, selection-scoped only; grow only if the 3 acceptance replays prove it's too tight.
- **(b) Balanced + expandable (Ilse / Priya / Ken — Recommended):** default `≤16 nodes / ≤24 edges` (stateless, comparison-scoped on `layoutGraph`), with **`z` to expand to `≤25 nodes / ≤40 edges`** (overflow into named bundles), and frozen only after replaying `vocab`, `vtmux-upstream/review` (12→8), and `01a1aaf6` (18-deep).

➡️ **Recommendation: (b)** — stays compact by default (doesn't eat the outline), gives `vtmux-upstream/review`'s 12→8 wave room to stay legible when you press `z`, and lets the 3 real-data replays settle the final default empirically.
