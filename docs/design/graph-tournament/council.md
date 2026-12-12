# Stage 3 council transcript

## Round 1

### viz
## Ilse: Round 1 opening position

**Q1: Primary surface is (c), a hybrid led by the canvas.** The primary surface is attempt-3's FocusBar and focus canvas, with Split Peek on the right. Attempt-4's outline becomes the drill-down inspector for bundles, not the map.
- **Budget before layout.** Apply transitive reduction first: crew-ladder has 564 redundant edges, osc75xx 51/116 (refutations c4a). Then cap each ring at **≤25 cards and ≤40 drawn edges**. Overflow folds into counted bundles. That includes per-caller wave groups, which handle swayward's 36 waves of size ≤2 (c3a), and fork-sibling groups. Hub edges become badges, as `UMBRELLA_FAN=8` already does.
- **Semantic zoom is the ring.** Ring 0 draws glyph + tally. Rings 1–2 draw cards. `All` widens what you can reach, not what gets drawn (c3a FIX).
- **Spatial memory.** Node positions persist per goal. Changing ring adds nodes around fixed ranks and never reshuffles them, otherwise people lose their place.
- **Returns are paired, labelled jump ports**, not back-arcs crossing the task zone (c3c FIX).
- When no goal is pinned, the Graph tab stays as it is today (results 1v3 STEAL).
- Opening a bundle shows attempt-4's virtualised rows inside it: failed-first paged wave tables and status-grouped hubs. The keyboard loop (`j/k/Enter/u`) runs over the canvas selection too.

**Q2: A goal is a pinned task subtree.** It is just a URL plus localStorage, with no new entity (ground-truth §6; attempt-3 rejected #3).
- A "question" goal is created as an umbrella task.
- Pinning a session opens a lineage lens. It is not a goal.
- The picker ranks umbrellas that have subtrees and excludes parked findings (228 of 229 "unblocked goals" are parked, c4a).
- Positions are keyed on goal id, so the layout is the same when you come back.

**Q3: A join is a recorded return to a conversation entry.**
- Exact returns today:
  - a delegate result message carrying `call_id`, at its `returnEntryId` (m4-panel `9e19d1cf` / `5dfd1a31`, c3c);
  - a pi `branch_summary` folding a sibling branch back (modelbridge `f2496bcf`, c4c).
- A closed task is completion, not a join (results 5v3 STEAL).
- Branch state is `active | inactive`, never `abandoned` or `joined`, unless a record backs it (c4e FIX).
- With no record, the port is drawn hollow and labelled "return unknown". "Accepted" needs an upstream record.

**Q4: Upstream first.**
- **Ships now (v0.3.0a):**
  - `<harness>:<uuid>` identity, with closed and delegate sessions resolved from disk;
  - `blocks` edges and cross-workstream `delegate_calls`;
  - exact wave→turn links via the `mu_delegate` toolResult `call_id` (c3b FIX);
  - in-session branches, and the shared-id fork in the right direction, `01a1e942→01a1e95c`;
  - an Unlinked tray, with `$USER` shown as an ambiguous `◌`;
  - agent-name claim/close slots, so blog-p0 still reaches a thread with inference off (c3d).
- **v0.3.0b:**
  - (1) `actor_session` and `actor_anchor` stamped in `withOpContext`, including `edges.ts:277,356,424` (no NULLs);
  - (2) `listLogs` returning key, actorSession, anchor and the wave payload, which makes "N pruned" honest.
- **Gates v0.4.0:**
  - (3) session id recorded on `agent.spawn` and `agent.send mode=fresh`. Until then `fresh_next` is not chained (reviewer-1: 0 fresh sends, 90 respawns).
  - (4) an explicit fork record: parent, `originEntryId`, display prompt, goal.
  - (5) a return/accept record.
- mural's Fork/Split/Promote writes emit (4) and (5), so v0.4.0 can't ship without them. Anything else would be papering over the gap.

**Q5: Vocabulary.** Shape = type, colour = state (attempt-3's palette), dashed = inferred only.

| Type | Mark | Notes |
|---|---|---|
| Task | ▭ sharp rect | |
| Delegate check | ◇ | always prints ✓ ✗ … ⊘ (c4d) |
| Thread | ◖ pill | harness glyph π ✻ ◈ ↗ ▤ |
| In-session `/tree` branch point | **⎇ n** | the only use of ⎇ |
| Cross-session fork | **⑂** | parent-only Codex forks show "fork point unknown" |
| Wave | ❐ | tally includes refused and pruned |
| Return port | ⇠ | |
| `judges` edge | violet solid | |

Fix the ⎇ collision by changing `Breadcrumb.tsx:183` from `⎇ checks:` to `◇ checks:`.

Actor kinds: `os_user`/$USER ◌? (ambiguous), `agent` ▢, `session` harness ring, `daemon` ⚙ muted, `literal_user`, `unknown` dotted ◌. None of them may claim "human".

### Why outlines lose topology, and the objection I expect

An outline is a tree projection of a DAG:
- A diamond appears once and carries `alsoUnder` references. `m1_root` would carry 147 parents.
- Convergence, which single task unblocks 7 tracks (79 TR diamonds), can't be seen.
- Comparing 3–4 sibling branches turns into pogo-sticking.

A git-log lane gutter is fine inside a single thread's peek, where there are ≤4 heads per point. Across a wave of 20 it would need 20 lanes, and the gutter is already a spatial layout, just a cramped one.

**Objection I expect:** "attempt-4 beat attempt-3 on scale (3v4: c2 5 vs 3), and every canvas in the tournament turned into spaghetti; your budget is hand-waving."

**Pre-emption:**
1. The canvases that failed (attempt-1's lineage band, 1v4/1v5 FATAL) drew without bounds. They failed on drawing policy, not on spatial layout. c3a's FIX is exactly a budget, and I've given numbers: TR, then ≤25 cards and ≤40 edges, then bundles.
2. c4a's own FIX for attempt-4 adds a "focus-scoped mini-DAG strip". If you accept the strip, you've accepted the canvas. All that's left to decide is which surface is primary.
3. The tournament ranked 3 above 4 after the swapped round (net +1, results header). The judges also said that losing the global view drifts toward a TUI replica (5v3-swap), and mural exists to avoid that.


### purist
## Tomás — Round 1

**Q1 — (c): Attempt 4’s outline, with a small strip and no new canvas.**  
Use one virtualized outline with a fixed-width Git-log gutter, shared-task cross-links, and collapsed waves that open into a failure-first roster. No depth-4 cutoff or mandatory re-root.  
Steal Attempt 3’s persistent goal bar and prompt rail in the existing reader. The topology strip follows the selected row: at most 12 nodes and 16 edges, with counted overflow that opens in the outline. No pan, zoom, rings, or second selection model.  
`Enter` opens the selected exact link, straight to its entry when known; another `Enter` on the fork marker opens the child. `u` restores the goal; `Alt+[`/`Alt+]` restore selection, branch, and scroll. Stop at the last verified hop. (`results.md`, 3v4 STEAL; `refutations.md`, c4a–c4c)

**Q2 — A goal is one pinned `ws/id`, not a new entity.**  
The track is the task plus its transitive `blocks` prerequisites. Threads and forks hang off verified relations; pinning never creates a provenance edge.  
Prefer umbrellas in the picker, but allow any task. For a new question, pin a normal task as soon as it needs tracking; a session bookmark can sit beside it, explicitly unlinked.  
The task DAG is durable; session lineage alone would miss most work. Don’t make the picker subtree-only on the strength of the 229/232 snapshot: 228 of those 229 were parked findings. (`ground-truth.md` §6; `refutations.md`, c4a; `results.md`, 5v4-swap STEAL)

**Q3 — Returned is delivery; joined is explicit acceptance.**  
A return links a specific call or branch result to the receiving session and entry. A call-ID settlement or an attributable `branch_summary` can prove delivery; a `judges` verdict, task close, or active fork head cannot.  
A join records acceptance of that result into the goal, with a decision note. Show paired jump links on the source and receiving rows, not a wire across the screen.  
Without a receipt, show “result available · return not recorded,” or “returned · acceptance not recorded.” Inactive is not abandoned. `m4-panel` has two exact return entries even though both calls were pruned. (`refutations.md`, c3c/c4c; `results.md`, 3v5 STEAL)

**Q4 — Gate the full v0.4.0 loop on durable, SDK-readable records.**  
Require task-keyed ops with `actor_session` and exact `actor_anchor` where the harness supplies one, exposed through `listLogs`. Require old/new session IDs on fresh sends, explicit parent/child IDs plus origin entry for mural-created forks, and distinct return/accept records. Sync those records before promising the same links remotely.  
Before that, ship stable `<harness>:<uuid>` routes, closed-session lookup, the task outline, live owners labelled live-only, exact checks/waves, and verifiable native forks. Jump via matching `call_id` where retained; otherwise say “turn unrecorded.”  
Keep exact fork origin separate from the display prompt. No timestamp joins, guessed fresh chains, or reconstructed verdicts. Show pruned counts only when SDK evidence supports them. (`ground-truth.md` §§2–5; `refutations.md`, c3b–c3e)

**Q5 — Shape is type; glyph or text carries meaning without colour.**  
Task: square row, left state bar, mono `ws/id`. Check: `◇` with `✓` confirmed, `✗` refuted, `…` pending, `⊘` refused; label failures separately. Thread: rounded pill with harness mark (`π`, `✻`, `◈`, `↗`).  
Branch point: prompt dot with `⎇ n` heads; `⑂` distinguishes a cross-session fork. Wave: stacked `❐` with a printed tally. Reserve `⎇` for lineage: replace `⎇ checks:` with `◇ checks:` everywhere.  
Actors: double-ring OS account, square agent, harness-ring session, gear daemon, single-ring literal `user`, dotted `?` unknown. `$USER` does not mean “you.” Colour reinforces state only; closed stays muted, not dashed. (`thread-task-graph.md`, Visual vocabulary; `results.md`, 2v4 STEAL; `refutations.md`, c4d–c4e)

**Strongest objection:** A tiny strip can hide the convergence I need to choose the next branch. Fair: `crew-ladder` has 79 diamonds even after transitive reduction. The strip must show where the selected paths meet, not just their counts; overflow must expose named endpoints in the outline, one key away. Test that on a real diamond and the 18-level fork tree. If either takes open–back–open to compare siblings, fix the scoped strip before reaching for a canvas.


### arch
**Priya (Systems Architect / Non-Papering Guardian) — Round 1**

**Q1 Primary surface: (c) Hybrid anchored on attempt-4’s hardened outline + focus-scoped mini topology strip, with attempt-3’s `FocusBar`, docked Split Peek, and Prompt Rail.**
Today 0% of `kind=work` ops (`task.add/claim/close/block`) carry an exact session id (`ground-truth.md` §2) and only 1/4,226 pi sessions has `parentSession` (§1). Shipping attempt-3’s 4-zone canvas as primary either leaves Zones 1/3 empty or tempts papering with heuristics (`c3d-honesty`) while still overflowing on multi-wave callers (36 waves in `swayward-open`, 26 in `osc75xx`, `c3a-scale`). Start from attempt-4’s virtualized outline upgraded with the `c4a`/`c4c` fixes: transitive reduction (cuts 564 redundant edges on `crew-ladder/ladder`), a fixed-width git-log lane gutter (handles `vtmux 01a1aaf6`’s 18 nested branch points without depth-4 re-rooting), a focus-scoped mini-DAG/fork-join strip (reusing `UMBRELLA_FAN=8` + collapsed wave pills for 79 TR diamonds and many-to-many waves like `vtmux-upstream/review` 12→8 tasks), plus attempt-3’s persistent `FocusBar` + docked Split Peek (`ThreadView`/`TaskDetailView`). Every link must carry attempt-5’s `Receipt { source, precision, durability }` (`results.md` 3v5 STEAL); drop attempt-4’s `Probably` heuristic group in favor of an explicit **Unlinked / Context shelf** (`results.md` 1v4, 5v4-swap STEAL).

**Q2 What a goal is in data: a pinned `mu` task (`{ kind: "task", taskKey }`) whose `blocks` subtree is the track—no new `track` entity.**
Task `blocks` edges (6,156 rows, 0 cross-ws; 47 subtrees, p50=38, p90=154, max=678; `ground-truth.md` §4/§6, `c4a-nocanvas`) are the *only* exact, durable graph today. Session lineage has 1 pi fork, 1 Codex fork, and ephemeral `spawner` rows deleted on close (§1, §5). Persisting a `track` table duplicates `blocks` and adds a premature `mu` schema/sync migration. Pin goals in URL/`localStorage`, filter out the 228/229 parked `aiv-blog` findings in the picker while allowing empty umbrella tasks, and keep manual thread bookmarks in an explicitly unlinked Context shelf (`5v4-swap` STEAL).

**Q3 Join semantics: separate completion, return, and acceptance—never infer a join.**
Exact **returns** today are strictly: (1) live `delegate_calls.record_*` (`judges` onto tasks, 157/186 rows, §3), (2) pi `branch_summary` entries (`modelbridge 019e8c05` `f2496bcf`, `c4c-forks`), and (3) transcript `mu_delegate` `toolResult`/settlement entries matched by exact `call_id` (`c3b-loop`, `c3c-forks`) once `pi-jsonl.ts:buildTree` exposes them. **Acceptance/join** requires an explicit upstream record naming `{ sourceRef, target, returnEntryId?, decision }` (`3v5`/`5v3-swap` STEAL); a closed task or finished wave is merely *result available*. When unrecorded, show `active | inactive` (never `abandoned` or `joined ✔`, `c4e-honesty`), `turn unrecorded` (`c3b-loop`), `N pruned (targets unrecorded)` (~89% of 1,675 delegates, §3), and a `return destination unknown` strip.

**Q4 Upstream-first: two stages—exact read-only slice in v0.3.0a, then one bundled `mu` v2→v3 sync bump before v0.4.0 writes.**
*Ships in v0.3.0a (no DB/sync bump):* migrate `mural` identity to `<harness>:<uuid>` + disk index (`~/.pi`, `delegate-sessions/`, `~/.claude`, `~/.codex`), killing 191 rename splits and 295 `--fresh` merges (§5); expose `DashboardAgent.spawner` (`durability: "live_only"`) and `listLogs` taskKey/wave fields via SDK (`mu/src/logs.ts`, `dashboard-data.ts`, no raw SQL); extract `call_id` dispatch/settle entries in `pi-jsonl.ts`. *Required in `mu` before v0.4.0 graph writes:* (1) `actor_session` + `actor_anchor` (entry id + unique `toolCallId`) in `withOpContext`/`appendLog`/`edges.ts`/`edit.ts` (fixes 0% work-task provenance and 5,738 `NULL` ops, §2); (2) `session_id` on `agent.spawn` and `agent.send mode=fresh` (fixes `c3d-honesty`: `crew-ladder/reviewer-1` is 90 respawns, 0 fresh); (3) explicit `fork` (`parent_session`, `origin_entry_id`, `child_session`) and `return/accept` records; (4) retain wave verdict/target summary across `delegate.prune`. Bundle (1)–(4) into **one** segment v2→v3 reader-before-writer sync bump across the 9 synced machines (§2) to avoid four migrations.

**Q5 Visual vocabulary: canonical shape=type, colour=state, explicit glyphs, `dashed` strictly for inferred—reserve `⎇` for `/tree` branches.**
Unify across Goal/Graph/Thread/Next/Agents/Cmd+K (`c4d-vocab`):
- **Task:** sharp rect `▭` (`rx=3`), 4px left status bar, `🎯` when pinned Goal, mono `ws/id`.
- **Delegate check:** diamond `◇` (replace `⎇ checks:` at `src/client/components/Breadcrumb.tsx:183`), always printing `✓`/`✗`/`…`/`⊘`/`!` beside/inside it—never hue-only.
- **Thread:** pill `◖` (`rx=14`), harness mark (`π`/`✻`/`◈`/`↗`/`▤ pane_only`); closed = hollow **solid** border (never `.th.closed` dashed, `c4e-honesty`); missing remote transcript = `remote_ghost`.
- **Branch/fork:** `⎇ n` exclusively for in-session `/tree` (`WorkNodeCard.tsx:190`, `BranchSwitcher.tsx:52`); `⑂` for cross-session `/fork` (store `originEntryId` separately from display prompt; `fork point unknown` for Codex `parent_id_only`).
- **Wave:** stacked `❐` with `×N`, explicit `✓ ✗ … ⊘` counts, `p pruned`.
- **Actors (all 6, §2):** `session` (harness ring), `agent` (`▢`), `os_user` (`◌ $USER — ambiguous`, never human double-ring, `c3d-honesty`), `literal_user` (`○`), `daemon` (`⚙` muted), `unknown`/`NULL` (`◌ unrecorded`).

**Strongest objection & pre-emption:**
Others will argue: *"Banning heuristics and gating full graph features on upstream `mu` records leaves v0.3.0a sparse on `aiv-blog/blog-p0` (0 exact thread links) and `mural-graph` (`mtrojer` adds), delaying the weaving workflow."* Pre-emption: papering over 0%-exact work provenance with a 28–41% local-only `cwd×window` guess (§2) or fake `human`/`joined ✔` labels erodes trust immediately (`c3d`/`c4e`) and guarantees throwaway UI code. Shipping an honest v0.3.0a (exact TR outline + mini-strip, `<harness>:<uuid>`, exact `call_id` waves, Context shelf, visible provenance gaps) delivers day-1 value while forcing the single clean `mu` v2→v3 contract instead of letting heuristics calcify.


### data
## Ken — opening position

References: **GT** = `ground-truth.md`; **R** = `refutations.md`; **J** = `results.md`, all under `docs/design/graph-tournament/`.

### Q1 — Primary surface: a specific hybrid
- Choose **attempt-4’s virtualized outline + Git-log lane gutter + focus-scoped topology strip**, with attempt-3’s persistent FocusBar, docked Split Peek and Prompt Rail. This serves the guiding note’s “show the relation, not two pictures.”
- Reject both finalists unchanged: `swayward-open` has **36 tiny waves**, defeating attempt-3’s within-wave compression; `crew-ladder/ladder` has **678 tasks**, while **29/47** goal workstreams exceed attempt-4’s indent cap (R §c3a-scale, §c4a-nocanvas).
- Apply transitive reduction **for display**, retain all recorded edges in drill-down, and show compressed depth rails plus separate “blocks downstream” badges. The **147 out-degree** of `vtmux-m1/m1_root` means downstream dependants, not prerequisite children.
- Budget the topology strip—including waves, fork siblings and edges—rather than promising “10–25 nodes.” Overflow becomes counted bundles; selection synchronizes strip, outline and reader. Any chosen budget is a design limit, not a measured performance claim.

### Q2 — Goal data: pinned task dependency cone
- A goal is a **pinned mu task and its transitive blockers**, not a new track entity or a session lineage. Call it a dependency cone, not a tree: shared prerequisites must remain visible.
- GT §6 records only **one pi and one Codex cross-session fork**, versus durable task DAGs reaching **787 tasks / 1,400 edges** (GT §4). That supports task anchoring today; it does not justify designing only shallow exploration.
- Prefer umbrella tasks in the picker, but permit isolated tasks and newly created question tasks. The “229/232 have no blockers” argument is misleading: **228 are parked findings** (R §c4a-nocanvas).
- Keep manually pinned sessions in **“Context—not attributed.”** Migration is additive: existing goal task keys stay stable as provenance attaches threads; bookmarks never become causal edges automatically (J §5v4-swap STEAL).

### Q3 — Return is not acceptance
- Separate **result available**, **returned to an exact conversation entry**, and **accepted into the goal**. Neither task closure nor `judges` establishes acceptance (J §3v5 and §5v3-swap STEAL).
- A return names its source call/branch and destination session-entry; acceptance additionally names the goal and decision. Render paired labelled jump ports, not global back-arcs.
- `vtmux-m4/m4-panel` has two pruned delegates whose exact REFUTED/timeout returns survive at **`9e19d1cf` / `5dfd1a31`**, beneath **12 branch points**. “2 pruned” alone discards recoverable evidence (R §c3c-forks).
- Preserve recorded `branch_summary` reintegration, such as `modelbridge` **`f2496bcf`**, without upgrading it to goal acceptance. Otherwise show **“return unrecorded” / “acceptance unrecorded”**; non-active means inactive, not abandoned (R §c4c-forks).

### Q4 — Upstream-first release gates
- Before v0.4’s causal graph/write loop, require `actor_session` on every agent-originated op, nullable truthful `actor_anchor`, and SDK `listLogs` exposure of task key, session and anchor. Parallel calls require exact call IDs or reduced precision—not “latest tool” guesses.
- Require durable spawn/run identity and **old/new session IDs on fresh sends**. `crew-ladder/reviewer-1` has **90 files but zero fresh sends**: slot grouping is valid; a fresh lineage is not (R §c3d-honesty).
- Fork actions must emit explicit parent/child/origin records; return/accept actions must emit durable source/destination/goal records. Establish their SDK and sync contracts before advertising those actions as graph-producing.
- Before those gates, ship the exact outline, stable `<harness>:<uuid>` resolution, live-owner context, delegate links and recoverable forks/returns. Match delegate `call_id` to transcripts: **33/33** matches exist in `osc75xx`; bash work-task attribution remains unavailable (R §c3b-loop; GT §2).

### Q5 — Canonical visual vocabulary
- **Type shapes:** task = sharp rectangle; check = diamond; thread = rounded capsule; branch point = dot; wave = stacked cards. Reserve **⎇ exclusively for branching/forks**; replace existing `⎇ checks:` with **◇** (R §c4d-vocab).
- Checks always print **✓ confirmed, ✗ refuted, … pending, ⊘ refused**; failure/cancellation remain distinct call states. Colour never substitutes for these labels.
- Colour means state: zinc neutral/unavailable, sky active, amber blocked/input, green-dim closed/confirmed, red refuted/error. Harness glyphs and labelled verbs carry identity/relation; receipts carry precision and durability.
- Preserve six actor kinds: `os_user` open ring, `agent` square, `session` harness ring, `daemon` hexagon, `literal_user` labelled ring, `unknown` question mark. OS account names are **not “you”**: **39.1%** of ops use them, including orchestrator bash operations (GT §2; J §2v4 STEAL).

### Strongest objection—and answer
**“Your outline-first hybrid underbuilds the bushy-fork target.”** A bare outline does; I reject it. The lane gutter, synchronized topology strip and explicit return ports address the measured **18-level branch tree** and many-to-many waves. Expand that same bounded projection as exact fork records accumulate—without replacing goal identity, inventing lineage, or requiring a second graph engine first.


## Round 2

### viz
## Ilse: Round 2 rebuttals

**Tomás.** I disagree with this: *"topology strip … at most 12 nodes and 16 edges … No pan, zoom, rings, or second selection model."*
- Your own objection says the strip has to show where the selected paths meet. 12 nodes can't do that on the shapes we measured.
  - In `crew-ladder`, `vocab` alone blocks 7 distinct tasks (refutations l.148). Showing it, its 7 dependants, and the path from the selected row up to the goal (longest path 20) already exceeds 12.
  - The `vtmux-upstream` wave `"review"` is 12 calls judging 8 tasks, 6 of them failed (l.152). If you collapse it to a pill so it fits, you lose which failed call hit which task. That loss is exactly what c4a's FIX was meant to repair ("which delegates joined which tasks", l.199).
- You concede the strip needs a convergence test against a real diamond. A 12/16 cap fails that test before you run it.
- **Conceded:** one selection model. The strip and the outline share one selection, with no second cursor. I also drop pan/zoom. The ring is the semantic zoom, and it's reached by keyboard (`[`/`]`), not by gesture.
- **Conceded:** your `Enter`/`u`/`Alt+[` loop, and stopping at the last verified hop.

**Priya.** I disagree with this: *"Shipping attempt-3's 4-zone canvas as primary either leaves Zones 1/3 empty …"*
- The thread zones are empty, yes. The task zone isn't: 6,156 `blocks` rows across 47 subtrees, p50=38 and max=678. That is the only exact graph we have, and it's where the 79 TR diamonds live.
- So sparse threads are an argument for collapsing the thread bands until v0.4.0. They are not an argument for flattening the one dense, exact DAG into a tree projection.
- **Conceded:** your incrementality point is real. Judges scored attempt-3 down on c5 because its thread layer has only 4 exact threads in osc75xx and about 0 in `crew-ladder` (results l.48). I accept that a four-zone page is premature.
- **Conceded:** I adopt your `Receipt {source, precision, durability}`, the single v2→v3 sync bump, and gate item (4), keeping wave verdict and target across `delegate.prune`.
- **Smaller disagreement:** a "fixed-width" gutter for `01a1aaf6`. It has 21 leaves, with 3-way splits at turns 112 and 152 (l.156). Fixed width holds only if inactive heads fold into a counted `⎇ n` stub. Otherwise the gutter has to grow lanes, and at that point it's a canvas.

**Ken.** I disagree with this: *"…without … requiring a second graph engine first."*
- There is no second engine. mural already ships `graph-layout.ts`: dagre, TB, with `UMBRELLA_FAN=8` turning hubs into badges (refutations l.142).
- A topology strip that shows diamonds is that engine running with a budget. Calling it a "strip" doesn't make it cheaper, and calling it a "canvas" doesn't make it costlier.
- You cite "29/47 exceed indent cap" against attempt-4 and then make that outline primary. The rail fixes depth. It doesn't fix convergence. A shared prerequisite still renders once plus N `alsoUnder` links.
- **Conceded:** "dependency cone, not a tree" is the better term. I'm switching from "subtree".
- **Conceded:** budgets are design limits, not measured performance claims.
- **Conceded:** TR is applied for display only, with every recorded edge kept in drill-down.
- **Conceded:** the `m1_root` 147 out-degree should be a downstream badge.

### Where I've moved

**Q1 (changed): a hybrid that ships the outline first, while the strip is a real layout.**
- Ship attempt-4's virtualised outline with rails and a lane gutter, plus FocusBar, Split Peek and Prompt Rail.
- Above it sits a **focus strip**. It's the attempt-3 ring-1 canvas, restricted to the task-DAG zone plus wave pills. It runs on the existing `layoutGraph`.
- Budget: after TR, **≤25 nodes and ≤40 drawn edges**. Overflow folds into counted bundles. Each bundle opens as outline rows, not a new pane.
- **Positions persist per goal.** A node's rank never reshuffles when the selection changes.
- Acceptance tests before freezing the budget:
  - the `vocab` diamond;
  - the `"review"` 12→8 wave with per-task ✓/✗ on edges;
  - the 18-deep `01a1aaf6` tree.
- Thread bands are added to the strip in v0.4.0, once exact provenance exists. If the strip fails any of the three tests, it grows before the outline does.

**Q2 (refined):** a goal is a pinned task's dependency cone, stored as URL plus localStorage. There is no new entity, and the goal id is the layout key. Session bookmarks go on the "Context, not attributed" shelf.

**Q3 (adopted from all three):** three distinct states.
1. **Result available.** A task close or a finished wave.
2. **Returned.** Backed by `call_id` settlement or a `branch_summary` at an exact entry.
3. **Accepted.** Needs an explicit record naming the goal and the decision.

When a state has no record, the labels say so: "return not recorded" and "acceptance not recorded". Heads are `active | inactive` only.

**Q4 (changed):**
- **v0.3.0a:** the exact read-only slice as Priya scoped it.
- **Before v0.4.0:** one v2→v3 bump bundling:
  1. `actor_session`/`actor_anchor` on every op path;
  2. session ids on spawn and fresh send;
  3. fork records, plus return and accept records;
  4. wave verdicts that survive prune.
- mural's Fork/Split/Accept writes are disabled until those records land.

**Q5 (resolving the remaining splits):**
- Task: `▭`.
- Check: `◇` with ✓✗…⊘ printed.
- Thread: `◖` with harness mark.
- In-session branch: **`⎇ n`**, and it is used for nothing else.
- Cross-session fork: **`⑂`**. Ken, "⎇ for forks" would bring the collision back at a different level.
- Wave: `❐` with tally.
- Return port: `⇠`.
- `Breadcrumb.tsx:183` becomes `◇ checks:`.
- Actors:
  - `os_user` is `◌ $USER?`. Tomás, a double ring reads as "human", which c3d refutes.
  - daemon is `⚙`, muted.
  - agent is `▢`.
  - session uses its harness ring.
  - `literal_user` is a labelled `○`.
  - unknown is a dotted `◌`.
- Dashed lines mean inferred, and only that. Closed is shown muted with a solid outline.


### purist
## Tomás — Round 2

**Ilse**, you said, “Attempt-4's outline becomes the drill-down inspector for bundles, not the map.” That makes the canvas an extra stop on the way to the actionable row. `refutations.md` c3a gives us `swayward-open`: **36 waves, none larger than two**. Your 25-card cap prevents clutter, but it still puts some waves behind a bundle. Why make me enter the map before I can filter the roster? I concede your stronger point: a single-parent outline hides real convergence. `crew-ladder` still has **79 diamonds after reduction**. Show the selected convergence spatially; keep its named endpoints in the keyboard path. I’d also take your paired return ports over back-arcs.

**Priya**, you count “live `delegate_calls.record_*` (`judges` onto tasks, 157/186 rows, §3)” as exact returns. Those fields answer *what was judged*, not *where the result landed*. In `m4-panel`, both call rows are gone, yet the transcript preserves two different receiving entries, `9e19d1cf` and `5dfd1a31` (`refutations.md`, c3c). The UI must be able to show a judgment without a return and a return without a surviving judgment target. I’m with you on the receipt fields—source, precision, durability—and on keeping unlinked context out of provenance.

**Ken**, you said, “selection synchronizes strip, outline and reader.” Sync the highlights, yes; don’t make `j/k` replace what I’m reading. In `modelbridge`, a four-way split contains an off-path three-way fork (`refutations.md`, c4c). I should be able to scan sibling summaries while holding one decision entry open, not reopen it after every comparison. I concede your directional correction: `m1_root` **blocks 147 downstream tasks**; those aren’t 147 prerequisites. And your distinction between display reduction and recorded edges is right.

### Q1–Q5 after rebuttals

1. **Primary: (c), outline first.** One virtualized outline, fixed-width Git-log gutter, failure-first wave roster, persistent goal bar, and a prompt rail in the existing reader. The strip follows selection: **12 nodes / 16 edges**, named overflow one key away in the outline. No rings, pan/zoom, mandatory re-root, or second cursor. Peek is explicit and stays put while I scan. `Enter` takes the exact hop, `u` restores the goal, and history restores row, branch, and scroll. `c4b` showed history drops `?turn=` today: fix that before promising the loop.
2. **Goal: unchanged.** Pin one `ws/id` and its transitive blockers, a DAG rather than a tree. Prefer umbrellas, allow any task, and keep session bookmarks explicitly unlinked. No track entity.
3. **Return is delivery; join is acceptance.** A matched settlement or attributable `branch_summary` proves delivery to an entry. Acceptance names the source, goal, and decision. Show paired links where recorded; otherwise say “return not recorded” or “returned · acceptance not recorded.” A closed task or `judges` verdict is neither; inactive is not abandoned.
4. **Gate the v0.4.0 write loop on upstream records.** Require SDK-readable, task-keyed `actor_session` and exact `actor_anchor` where available; spawn session ID and old/new IDs on fresh sends; parent/child/origin on forks; and distinct return and acceptance receipts that survive pruning. Require sync before promising remote parity. Before that, ship stable session links and closed-file lookup, the exact outline, live-only owner context, and verifiable checks, waves, forks, and returns. No guessed chains or reconstructed verdicts.
5. **Shape = type; colour = state, never state alone.** Sharp task rectangle, `◇` check with printed verdict or call state, harness-marked thread pill, prompt dot with `⎇ n` for `/tree`, `⑂` for cross-session forks, `❐` wave with tally. Replace `⎇ checks:` with `◇ checks:`. Actors: labelled OS-account ring, agent square, session harness ring, daemon gear, literal `user` ring, dotted `?` for unknown. `$USER` is not “you”; closed is muted solid, not dashed.


### arch
**Priya (Systems Architect / Non-Papering Guardian) — Round 2**

### To Ilse
**Disagree:** *"The primary surface is attempt-3's FocusBar and focus canvas, with Split Peek on the right."*  
Shipping a 4-zone canvas as primary builds prime screen real estate around links the data layer does not record: **0%** of `kind=work` ops carry a session ID (4,395 adds, 4,633 claims, 4,041 closes, 1,261 blocks; `ground-truth.md` §2), only **1/4,226** pi and **1/95** Codex sessions have fork headers (§1), and `spawner` vanishes on close (§5). On live `aiv-blog/blog-p0` (85 blockers, 0 `pi:` actors, 0 `delegate_calls`; `refutations.md` c3d), Zones 1 and 3 sit empty—even your Q4 claim that agent-name claim slots mean *"blog-p0 still reaches a thread with inference off"* overstates the data: all 21 claims come from remote machine `7a32d117` (`sem-*` have 0 local dirs; `worker-1` has 4 local sessions), so you reach an **actor placeholder**, not a thread. Meanwhile, persisting per-goal node positions breaks once upstream provenance populates Zones 1/3, and splitting `mu` schema changes across v0.3.0b (ops) and v0.4.0 (fork/return/fresh) forces **two** reader-before-writer segment sync bumps across 9 machines (§2) instead of one.  
**Concede:** Your hard drawing budgets (TR first, explicit card/edge caps, per-caller bundling for `swayward-open`'s 36 ≤2-call waves, c3a) and paired labelled jump ports (`⇠`, c3c) are right—we should enforce them inside the focus-scoped topology strip.

### To Tomás
**Disagree:** *"Require task-keyed ops with actor_session and exact actor_anchor where the harness supplies one."*  
An entry-level anchor alone is ambiguous under parallel tool calls and batched bash: `pi:01a2172d…` in `vtmux-osc75xx` has **26** assistant messages with parallel tool calls and **11** bash calls emitting **42** `mu task add` ops (`ground-truth.md` §2). The `mu` op contract must record nullable `{ entryId, toolCallId }` (degrading precision when absent, never guessing) **and** retain wave target/verdict summaries across `delegate.prune`, or **89%** of 1,675 historical delegates still lose judge targets (§3). Two Q5 contract slips as well: giving `os_user` a *"double-ring"* contradicts your own rule that `$USER` ≠ human (39.1% of ops are bash-driven `$USER`, §2), and your thread marks `(π, ✻, ◈, ↗)` drop `▤ pane_only` (§5).  
**Concede:** Your Q3 phrasing—*returned is delivery; joined is explicit acceptance*—is sharper than mine, and your Q2/Q1 details (allow isolated/new question tasks in the picker; restore branch/scroll on `Alt+[/]`) improve my position.

### To Ken
**Disagree:** *"require actor_session on every agent-originated op"*  
Restricting provenance to "agent-originated" ops misses the largest exact-link hole in `ground-truth.md` §2: orchestrator sessions invoking `mu` via bash without `$MU_AGENT_NAME` emit `$USER` (`mtrojer`/`martintrojer`: 2,743 `task.add`, 1,707 `task.close`, 3,077 `agent.spawn`), while `mu/src/tasks/edges.ts:277,356,424` and `edit.ts:63` emit **5,738 `NULL`** ops. `withOpContext` must stamp `actor_session` on **every** op executed inside a harness session, not just worker-agent ops—and bundle ops, spawn/fresh session IDs, fork, return/accept, and prune summaries into **one** v2→v3 segment bump across the 9 synced machines (§2). Also, in Q5, collapsing `/tree` and cross-session forks under one `⎇` blurs an in-file tree edge with a cross-session boundary where Codex `parent_id_only` lacks a fork turn (§1); keep `⎇ n` and `⑂` distinct.  
**Concede:** Calling the goal a **dependency cone** (separating `blocks downstream` out-degree badges for `vtmux-m1/m1_root`'s 147 dependants, c4a) and surfacing surviving transcript `call_id` returns on pruned calls (`m4-panel` `9e19d1cf`/`5dfd1a31`, c3c) in v0.3.0a rather than hiding them under `"2 pruned"`.

---

### Updated Position (Q1–Q5, changes only)
- **Q1:** Still hardened attempt-4 outline + fixed-width git-log gutter + focus-scoped topology strip + FocusBar/Split Peek/Prompt Rail + `Receipt`, now adding **Ilse's** hard strip cap (TR first, ≤16 nodes / ≤24 edges, counted bundles for per-caller waves and fork siblings) and **Ken's** compressed depth rails + separate `out-degree` badges.
- **Q2:** Same pinned `mu` task (no `track` entity, unlinked Context shelf), adopting **Ken's** "dependency cone" term and **Tomás/Ken's** picker rule (prefer umbrellas, filter parked findings, allow isolated/new question tasks).
- **Q3:** Same 3-way split, adopting **Tomás's** *delivery vs acceptance* framing, **Ilse/Ken's** paired `⇠` jump ports, and **Ken's** v0.3.0a transcript-return recovery (`m4-panel` `9e19d1cf`/`5dfd1a31`) via `pi-jsonl.ts:buildTree`.
- **Q4:** Unchanged two-stage gate, sharpened: v0.3.0a renders `blog-p0` agent claims as `remote_or_missing` actor placeholders (not threads); **one** bundled `mu` v2→v3 sync migration stamps `actor_session` + `{ entryId?, toolCallId? }` on *all* session-invoked ops (incl. `edges.ts`/`edit.ts`), spawn/fresh session IDs, fork, return/accept, and prune-retained wave summaries before v0.4.0 writes ship.
- **Q5:** Unchanged (`▭`, `◇` + `✓✗…⊘`, `◖` + `π ✻ ◈ ↗ ▤`, `⎇ n` `/tree` only, `⑂` cross-session fork, `❐`, `⇠`, `Breadcrumb.tsx:183` → `◇ checks:`, solid-hollow closed threads, `os_user` as ambiguous `◌`).


### data
## Ken — Round 2

References: **GT** = `docs/design/graph-tournament/ground-truth.md`; **R** = `refutations.md`; **J** = `results.md` in that directory.

### Ilse

> “The primary surface is attempt-3’s FocusBar and focus canvas.”

Your revised budgets make the canvas a credible **scoped projection**, but do not establish it as the primary surface. `aiv-blog/blog-p0` has **85 blockers, zero exact session actors, zero recorded delegates and zero live owners**. Its thread zones cannot support today’s weaving loop without an explicitly unlinked shelf (R c3d). Meanwhile, `crew-ladder/ladder` reaches **678 tasks / 1,327 cone edges**: budgets make that drawable by hiding detail, not necessarily navigable.

You correctly fixed the **36 tiny waves** problem with across-wave bundles. I also concede that convergence and sibling comparison need spatial representation; a bare outline fails. But the tournament’s **net +1** is a judgement margin, not measured navigation performance. It cannot settle primary placement.

Keep your paired return ports and persistent goal. Make the bounded topology projection serve the outline first; expanding it later requires neither new goal identity nor invented lineage.

### Tomás

> “The topology strip follows the selected row: at most 12 nodes and 16 edges.”

I disagree with treating **12/16 as final limits**, rather than an initial viewport policy. `vtmux-upstream/review` has **12 calls judging eight tasks**, six calls failed (R c4a/c4c). Representing every call and target distinctly already needs **20 nodes**, before caller and wave. A selected-row strip can therefore conceal precisely the many-to-many relation the refutation requires us to expose.

That does **not** justify drawing everything. It requires comparison-scoped selection: reveal named targets and relevant failed calls together, bundle the remainder, and retain wave context while opening overflow.

You got prerequisites versus downstream dependants right, rejected depth-four re-rooting, and separated delivery from acceptance. Your proposed replay against a real diamond and the **18-level fork tree** is the right acceptance test. Numeric ceilings alone are not that test.

### Priya

> “Exact returns today are strictly: (1) live `delegate_calls.record_*` (`judges` onto tasks, 157/186 rows…).”

That first item is **judging evidence, not conversation-return evidence**. GT §3 says **157/186** rows name record targets; the link lives in `delegate_calls.record_*`, not a stored task edge. It does not identify a receiving conversation entry.

The counterexample is `vtmux-m4/m4-panel`: both calls were pruned, yet returns survive at **`9e19d1cf` and `5dfd1a31`** (R c3c). Conversely, a surviving judged-task target alone cannot establish where delivery occurred. Classify those separately.

I concede your receipt model, retained wave summaries and reader-before-writer migration discipline. They give the target regime a migration path without manufacturing today’s missing provenance.

## Q1–Q5: revised position

**Q1 — Outline-first hybrid, unchanged; comparison scope strengthened.** Attempt-4’s virtualized outline, compressed depth rails and Git-log gutter; synchronized, bounded mini-DAG/fork strip; attempt-3’s FocusBar, docked Split Peek and Prompt Rail. Display transitive reduction, retain recorded edges in drill-down. Budgets cover waves, siblings and edges; overflow preserves named relations, not merely counts.

**Q2 — Pinned task dependency cone, unchanged.** Goal = stable `ws/id` plus transitive prerequisites, including shared prerequisites—not a tree or new track entity. Session bookmarks remain **Context—not attributed**. Provenance attaches additively later.

**Q3 — Completion, return, acceptance remain distinct.** `judges` supplies a verdict; exact call settlements or attributable `branch_summary` supply return evidence; join requires explicit goal acceptance and decision. Otherwise print **return unrecorded / acceptance unrecorded**. Inactive is not abandoned.

**Q4 — Strengthened durability gate.** Before v0.4’s causal write loop: session-stamped ops with truthful nullable anchors; SDK task/session/anchor exposure; durable spawn identity and old/new fresh-session IDs; explicit parent/child/origin fork records; separate return/accept records; retained wave membership, targets and outcomes through pruning. Sync readers precede writers. Before those records, ship stable UUID routes, exact outline/checks, live-only owner context, recoverable native forks/returns and Context shelf—no timestamp attribution.

**Q5 — Narrow the glyph reservation.** Shapes: task rectangle, check diamond **◇**, thread capsule, branch dot, wave stacked **❐**. **⎇** exclusively in-session branches; **⑂** cross-session forks. Print **✓ ✗ … ⊘**, with failures separate. Colour = state: zinc neutral, sky active, amber blocked/input, muted green closed/confirmed, red refuted/error. Actors: OS-user open ring, agent square, session harness ring, daemon gear, literal-user labelled ring, unknown **?**—never `$USER` = “you.”


## Round 3

### viz
# Ilse: final position (Round 3)

## Where all four members agree

- **Q1:** The primary surface is a hybrid that puts the outline first. It is attempt-4's virtualised outline with:
  - transitive reduction for display only, with every recorded edge kept in drill-down;
  - compressed depth rails and "blocks downstream" badges, so `m1_root` shows as 147 dependants, not 147 children;
  - a git-log lane gutter;
  - a failed-first wave roster.

  Added to it from attempt-3: FocusBar, docked Split Peek and the Prompt Rail. There is one selection model, with no pan/zoom gestures. A focus-scoped topology strip runs on the existing `layoutGraph`, with a budget, and overflow goes into counted, named bundles. Attempt-3's four-zone canvas is not shipped as the primary surface.
- **Q2:** A goal is a pinned task's **dependency cone**. It lives in the URL plus localStorage, with no new entity. Session bookmarks go on a "Context, not attributed" shelf.
- **Q3:** There are three separate states: result available, returned (delivery), and accepted (join). "Not recorded" labels replace inference. A branch head is only `active | inactive`.
- **Q4:** v0.3.0a ships an exact, read-only slice. Before v0.4.0 there is **one** mu v2→v3 sync bump. mural's fork, split and accept writes stay disabled until it lands.
- **Q5:** `⎇ n` is used only for `/tree` branches and `⑂` for cross-session forks. `Breadcrumb.tsx:183` changes to `◇ checks:`. `$USER` is never shown as "you". Dashed means inferred and nothing else.

## Concessions in this round

- **Priya:** Stored per-goal coordinates would go stale once thread bands fill. Spatial memory should come from a *deterministic* layout instead: a stable rank order keyed on task id after transitive reduction, so the same goal always looks the same.
- **Priya:** For blog-p0, a claim leads to an actor placeholder, not to a thread.
- **Tomás:** Peek stays put while `j/k` moves the highlight.
- **Ken:** The strip's scope is driven by what you're comparing, not only by a node count.

## The one disagreement left for the human

What the strip is, and how large it can get. Members proposed 12/16 (Tomás), 16/24 (Priya), 25/40 (me), or no fixed cap (Ken). Underneath the numbers is a product question: is the strip a glanceable ribbon, or a focus pane you can enlarge, which is where a spatial view goes once thread provenance exists?

My view: forks and joins in bushy trees are understood spatially, so the strip needs a way to grow. Whoever is right, the three acceptance tests below decide the default size, not anyone's opinion.

## Recommendation

**Q1.** Build the outline-first hybrid described above.
- The strip shows three things: the selected row's path to the goal, named convergence points, and fork or wave siblings.
- Budget: by default ≤16 nodes and ≤24 edges after transitive reduction. `z` expands it to ≤25 nodes and ≤40 edges. Anything beyond that folds into bundles, and opening a bundle shows outline rows.
- The budget is frozen only after it passes three tests: the `vocab` diamond (7 dependants); the `review` wave of 12 calls judging 8 tasks, with ✓/✗ per task on each edge; and the 18-deep `01a1aaf6` tree.
- Fix `?turn=` being lost from history (c4b) before shipping the `Enter`/`u`/`Alt+[` loop.
- Thread bands join the strip only in v0.4.0.

**Q2.** A goal is `{kind:"task", ws/id}` plus its transitive prerequisites.
- The picker ranks umbrella tasks first, leaves out parked findings, and allows isolated or new "question" tasks.

**Q3.** There are three states:
- **Returned:** an exact `call_id` settlement or a `branch_summary` at an entry, shown as paired `⇠` ports.
- **Accepted:** an explicit record of source, goal and decision.
- A `judges` verdict or a task close only means a result is available.

When unrecorded, show "return not recorded" or "acceptance not recorded". Transcript returns are recovered even when the call was pruned (`9e19d1cf`/`5dfd1a31`). Every link carries a `Receipt{source, precision, durability}`.

**Q4.**
- **v0.3.0a ships:**
  - `<harness>:<uuid>` identity, with closed and delegate sessions resolved from disk;
  - the exact outline and strip;
  - wave→turn links via `call_id`;
  - native forks (shared id, direction right);
  - live-only owners and `spawner`, labelled live-only;
  - the Context shelf.
- **One v2→v3 bump before v0.4.0:**
  1. `actor_session` plus a nullable `{entryId, toolCallId}` on *every* op run inside a session, including bash, `edges.ts` and `edit.ts`, all exposed through `listLogs`;
  2. session ids on spawn and on fresh sends;
  3. fork records (parent, child, `originEntryId`), and separate return and accept records;
  4. wave targets and verdicts kept when delegates are pruned.

**Q5.** Shape means type and colour means state. Colour never stands alone.

| Type | Mark |
|---|---|
| Task | `▭` with a left state bar and mono `ws/id` |
| Check | `◇` with ✓ ✗ … ⊘ printed |
| Thread | `◖` with a harness mark: π ✻ ◈ ↗ ▤ |
| Branch point | dot with `⎇ n` |
| Cross-session fork | `⑂`, or "fork point unknown" for Codex |
| Wave | `❐ ×N` with a tally and "p pruned" |
| Return | `⇠` |

- **Actors:**
  - os_user: `◌ $USER?`
  - agent: `▢`
  - session: harness ring
  - daemon: `⚙`, muted
  - literal user: labelled `○`
  - unknown: dotted `◌`
- **Colours:** zinc is neutral, sky is active, amber is blocked or needs input, dim green is closed or confirmed, red is refuted or error.
- Closed things are muted with a solid outline. `judges` edges are solid violet.


### purist
**Tomás — final position**

**All four now agree:** ship the outline first, with a bounded topology view for convergence and sibling comparison. Anchor it on one task’s dependency cone. Keep completion, return, and acceptance distinct. Ship exact reads now; gate the full write loop on durable upstream records. Use one glyph vocabulary across mural.

**One human call remains:** how much screen space topology earns. Ilse wants a persistent, position-stable 25-node/40-edge projection above the outline. I want a compact strip that serves the selected comparison. Start small; grow it only if the replay shows fewer hops.

1. **Surface — (c), outline-first hybrid.** Virtualized rows, compressed depth rails, fixed-width Git-log gutter, and filterable failure-first wave rosters. Steal Attempt 3’s persistent FocusBar, docked Peek, and Prompt Rail. Start the strip at **12 nodes / 16 edges** after display-only transitive reduction; keep recorded edges in drill-down and named overflow one key away. One selection; `j/k` never replaces an open Peek. `Enter` follows the exact link, `u` restores the goal, and `Alt+[`/`]` restores turn, branch, selection, and scroll. No rings, pan/zoom, or forced re-root. Replay the `vocab` diamond, the 12-call/8-target `review` wave, and the 18-deep fork tree: compare without open–back–open.

2. **Goal.** Pin one `ws/id` in the URL and local storage. Its transitive `blocks` prerequisites form a DAG, not a tree. Prefer umbrellas but allow any task, including a new question task. Session bookmarks are **Context—not attributed**. No track entity.

3. **Join.** Closure means result available; `judges` means verdict. A matched `call_id` settlement or attributable `branch_summary` proves return to an exact receiving entry, even if the call was pruned. Join requires explicit acceptance naming source, goal, and decision. Use paired `⇠` jumps; otherwise show “return not recorded” or “returned · acceptance not recorded.” Inactive is not abandoned.

4. **Release gate.** Ship exact read-only first: `<harness>:<uuid>` routes, closed/delegate-file lookup, live-only owners, cross-workstream checks/waves, and verifiable native forks/returns. Mark unavailable transcripts and unrecorded turns; no timestamp guesses. Before v0.4.0 writes, require SDK-readable task-keyed `actor_session` on all session-invoked ops, including bash, with truthful nullable `{entryId, toolCallId}` anchors; spawn session IDs and old/new fresh-send IDs; fork parent/child/exact origin separate from display prompt; distinct return/accept receipts; and prune-retained wave membership, targets, and outcomes. Roll out one sync bump, readers before writers. Each link carries source, precision, and durability.

5. **Vocabulary.** Shape = type; colour reinforces state, never replaces text. Sharp task with status bar; `◇` check with `✓ ✗ … ⊘` and separate failure label; thread pill with `π ✻ ◈ ↗` or `▤` pane-only; prompt dot with `⎇ n` for `/tree` only; `⑂` cross-session fork; stacked `❐` wave with tally. Replace `⎇ checks:` with `◇ checks:`. Actors: ambiguous OS-account ring, agent square, session harness ring, muted daemon gear, labelled literal `user` ring, dotted `?` unknown. Closed stays muted solid; dashed never means closed.


### arch
**Priya (Systems Architect / Non-Papering Guardian) — Round 3 Final**

### 1. Where all 4 members now agree
- **Q1 foundation:** Outline-first hybrid: virtualized outline, compressed depth rails, `blocks downstream` badges, fixed-width git-log gutter (`⎇ n` folds inactive siblings), failure-first paged wave tables, `FocusBar`, docked Split Peek, Prompt Rail, and a bounded focus-scoped topology strip. Display transitive reduction (full edges in drill-down), one selection model, no pan/zoom, no `Probably` heuristics (use an unlinked Context shelf), and typed `Receipt { source, precision, durability }` on every link.
- **Q2 goal:** Pinned `mu` task (`ws/id`) + transitive `blocks` **dependency cone** (URL/`localStorage`, no `track` entity). Picker prefers umbrellas, filters parked findings, allows isolated/new question tasks; session bookmarks stay unlinked.
- **Q3 join semantics:** Three states: **result available** (close, wave finish, or `judges`—I accept Tomás and Ken's correction that `delegate_calls.record_*` is judging evidence, not conversation return), **returned** (`call_id` settlement, including pruned transcript returns like `m4-panel` `9e19d1cf`/`5dfd1a31`, or pi `branch_summary`), and **accepted/joined** (explicit source/goal/decision record). Missing records print `return/acceptance not recorded`; branch heads are `active | inactive`.
- **Q4 upstream-first:** Exact read-only `v0.3.0a` (no sync bump), then **one** bundled `mu` `v2→v3` reader-before-writer migration across the 9 synced machines gating `v0.4.0` writes.
- **Q5 vocabulary:** Shape = type, colour = state, printed glyphs always, dashed = inferred only (closed threads = muted **solid**). `▭` task, `◇` check + `✓ ✗ … ⊘` (`Breadcrumb.tsx:183` `⎇ checks:` → `◇ checks:`), `◖` thread + `π ✻ ◈ ↗ ▤`, `⎇ n` `/tree` only, `⑂` cross-session fork, `❐` wave, `⇠` paired return ports, all 6 actor kinds (`$USER` ≠ "you").

### 2. Single unresolved disagreement (human's call)
**Role and budget of the Q1 topology strip:** Tomás wants a permanently subordinate, stateless lens (`≤12`/`≤16`, no rings, Peek pinned while `j/k` scans); Ilse wants a stateful `layoutGraph` mini-canvas (`≤25`/`≤40`, keyboard rings, per-goal persisted coordinates) that adds thread bands in `v0.4.0`.

### 3. Concrete buildable recommendation (Q1–Q5)
- **Q1:** Ship the outline-first hybrid with a **stateless, comparison-scoped strip** on existing `layoutGraph` (TR first, **≤20 nodes / ≤32 edges**, bundles naming endpoints, no rings or persisted coordinates in `v0.3.0a`; `j/k` brushes highlights, `Enter`/toggle updates Peek). Expand the strip in `v0.4.0` only after testing `vocab` (diamond), `vtmux-upstream/review` (12→8 wave), and `01a1aaf6` (18-deep tree).
- **Q2:** Pin `ws/id` dependency cones in URL/`localStorage`; keep session bookmarks in `Context (not attributed)`.
- **Q3:** Render paired `⇠` ports only for recorded returns/acceptances; keep `judges` separate; never infer `joined`/`abandoned`.
- **Q4:**
  - **v0.3.0a:** `<harness>:<uuid>` + closed/delegate disk index, `pane_only`/`remote_ghost`, cross-ws delegates, SDK `spawner` (`live_only`) + `listLogs` task/wave fields, `pi-jsonl.ts` `call_id` return extraction, `?turn=` history restore, remote actor placeholders.
  - **One `mu` v2→v3 bump gating v0.4.0:** `actor_session` + nullable `{ entryId?, toolCallId? }` on *all* session-invoked ops (bash `$USER`, `edges.ts`, `edit.ts`), spawn/fresh `session_id`s, explicit fork (`parent`, `originEntryId`, `child`) + return/accept records, and prune-retained wave summaries.
- **Q5:** Apply the canonical glyph/actor table uniformly across Goal, Graph, Thread, Next, Agents, and Cmd+K.


### data
## Ken — final position

**Convergence:** All four now support an **outline-first hybrid**, not either finalist unchanged: persistent goal, spatial topology, searchable overflow, one selection model and reversible navigation. We agree on task anchoring without a track entity; completion ≠ return ≠ acceptance; exact evidence with precision/durability receipts; upstream-gated writes; and distinct check/branch/fork glyphs.

**One human call remains:** the topology strip’s expansion policy. Tomás retains selection-only **12 nodes/16 edges, no rings**; Priya proposes **16/24**; Ilse allows **25/40** and scope widening. These are design budgets, not measured usability results. I recommend permitting bounded comparison-scope widening: `vtmux-upstream/review` has **12 calls → eight targets, six failures**. A small cap must not conceal which call affected which target.

### Q1 — Build the outline-first hybrid

Attempt-4’s virtualized outline, compressed depth rails, Git-log gutter and failure-first wave roster; attempt-3’s FocusBar, explicitly docked Split Peek and Prompt Rail. Add a comparison-scoped mini-DAG/fork strip using the **existing layout engine**—Ilse correctly challenged my “second engine” wording.

Start provisionally at **25 nodes/40 edges**, including bundles. Bundle across waves and fork siblings; overflow opens named outline relations while preserving comparison context. Apply transitive reduction only for display; retain every recorded edge. Row scanning changes highlights, not the docked reader.

Before freezing limits, replay `crew-ladder/vocab` convergence, `review`’s 12→8 mapping, and `01a1aaf6`’s **18-level tree/21 leaves**, including off-path siblings. Fix history’s dropped `?turn=` before promising reversible hops.

### Q2 — Goal = pinned task dependency cone

Store stable `ws/id` in URL/localStorage; include transitive blockers and shared prerequisites. Prefer umbrellas, filter parked findings, allow isolated/new question tasks. Session bookmarks remain **“Context—not attributed.”**

This matches today’s durable graph and provides additive migration: provenance attaches later without replacing goal identity.

### Q3 — Return is delivery; join is acceptance

A return identifies source call/branch and receiving session-entry through exact settlement IDs or attributable `branch_summary`. Acceptance additionally records source, goal and decision.

Task closure and `judges` prove neither delivery nor acceptance. Preserve `m4-panel` returns at **`9e19d1cf`/`5dfd1a31`** despite pruning. Use paired `⇠` links; otherwise print **“return not recorded” / “acceptance not recorded.”** Inactive is not abandoned.

### Q4 — Ship evidence first, writes after upstream

Before v0.4’s causal write loop, require:

- Session provenance on **every harness-invoked op**, including bash/edge/edit paths; truthful nullable `{entryId, toolCallId}` anchors and SDK exposure.
- Durable spawn session IDs and old/new fresh-send IDs.
- Explicit parent/child/origin fork records.
- Separate return/accept receipts; prune-retained wave membership, targets and outcomes.
- One bundled reader-before-writer sync migration.

Beforehand ship UUID/closed-session resolution, exact outline/checks, recoverable native forks/returns, live-only ownership and Context shelf. `blog-p0` reaches actor placeholders—not invented threads.

### Q5 — Canonical vocabulary

Task sharp **▭**; check **◇** with **✓✗…⊘** and separately labelled failures; thread pill **◖** with **π✻◈↗**, **▤ pane_only**; prompt branch dot **⎇ n**; cross-session fork **⑂**; stacked wave **❐**. Replace `⎇ checks:` with `◇ checks:`.

Colour = state: zinc neutral, sky active, amber blocked/input, muted green closed/confirmed, red refuted/error. Closed stays solid. Actors: ambiguous OS-account open ring, agent square, session harness ring, daemon gear, labelled literal-user ring, dotted unknown. Never `$USER` = “you.”

