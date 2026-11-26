# Graph tournament results (2026-11-26)

Ranking: 1st attempt-3 focus-track-first, 2nd attempt-4 boring-lists, 3rd attempt-5 wildcard (notebook), 4th attempt-2 timeline-first, 5th attempt-1 graph-first.
Round 1 produced a 3/4/5 cycle with close margins; swapped-order round 2 broke it: 3>4 (net +1), 3>5 (+4), 4>5 (+1).

## Judge reports

### 1v2
SCORES X: c1=4 c2=3 c3=3 c4=3 c5=3 c6=4 weighted=27
SCORES Y: c1=3 c2=3 c3=4 c4=5 c5=3 c6=4 weighted=28
WINNER: Y (attempt-2-timeline-first) margin=1
CLOSE: yes
WHY:
- Honesty and ground-truth fidelity decide this close match: Y has zero contradictions with `ground-truth.md`, separates `Compared` from attributed lanes ("Horizontal alignment is not attribution" in HTML/Walkthrough), models all 6 actor kinds (`Data model`, `Visual vocabulary`), keeps unknown-time `pane_only` remotes off-ruler (`Honesty & degradation`), and marks snapshot color as current state only.
- X contradicts `ground-truth.md` §5 by placing `live spawner` in its pre-upstream v0.3.0a scope and mockup (`Incremental plan`, `attempt-1-graph-first.html`) even though `DashboardAgent` does not expose `spawner` and raw SQL is forbidden (and contradicts itself under `After upstream mu`), collapses actors to `you/agent/daemon` despite `ground-truth.md` §2 (`Visual vocabulary`), and hand-waves a `settledDelegate` return edge absent from its TS model (`Fork / split / join`).
- On fork/split/join semantics (`Fork/split/join`, `Recorded fork` / `Wave ×20` mockups), Y rigorously separates in-session branches from cross-session forks—capturing the exact pi assistant-entry offset (`8d1dd0a3` → `12a6fb3c` → `01a1e95c`)—and distinguishes task verdicts from caller-turn receipts without inferring joins.
- X wins the goal loop (`The goal loop walkthrough`, `Views & layout`): keeping the goal's task DAG, docked live-owner satellites, and ordinal prompt-tick spines in one viewport with a `g` return key beats Y's `Track`/`Dependencies` mode split and linear UTC burst compression (already needing a `.lower` collision stagger for entries 19s apart in Y's 10-minute fork replay).
- At target scale (`Scale strategy`), both hit structural limits: Y's virtualized rows, folded closed lanes, single selected connector, and filterable inspector wave list handle 300 sessions and waves of 20 cleanly but flatten bushy fork trees onto a burst-compressed clock; X's closed clusters, wave chip-grids, and semantic zoom scale the task DAG well but leave cross-session fork trees uncollapsed in the Lineage band with cross-band `judges` edge crossings.
STEAL:
1. Unlinked tray (`Honesty & degradation`, HTML footer): explicitly counting unattributed ops, unlinked local worker sessions, and `--fresh` siblings turns provenance gaps into visible diagnostics instead of silent voids.
2. Docked task satellites + ordinal prompt spines + `g` snap-back (`Views & layout`, `The goal loop walkthrough`): keeping live owner threads directly under task cards and spacing prompt ticks uniformly eliminates wall-clock burst collisions during turn picking.
3. Closed task clusters + solid-violet `judges` rule (`Visual vocabulary`, `Scale strategy`): folding closed linear/same-prefix runs into expandable stacked-shadow cards with segmented verdict bars, and reserving dashed edges exclusively for inferred links.
FATAL: none (X's pre-upstream `live spawner` claim violates `ground-truth.md` §5 / the SDK-only boundary, but is fixable by deferring that edge to post-upstream).


### 1v3
SCORES X: c1=3 c2=3 c3=3 c4=3 c5=3 c6=4 weighted=25
SCORES Y: c1=4 c2=4 c3=4 c4=3 c5=3 c6=4 weighted=30
WINNER: Y (attempt-3-focus-track-first) margin=5
CLOSE: no
WHY: Y’s “Goal loop walkthrough” keeps the goal visible through the prompt and fork hops and restores the viewport. X’s walkthrough switches from a worker to the orchestrator mid-loop; neither can jump from ordinary work-task ops to the exact decision turn today (ground truth §2).
Y’s “Scale strategy” makes the active frontier readable first and opens a 20-delegate wave in a verdict-sorted popover. X’s “Scale strategy” caps rendered nodes without saying what stays visible at a 357-edge hub (ground truth §4).
Y’s “Fork/split/join” distinguishes forks, successive `--fresh` runs, and delegate verdicts. X’s spine is compact, but its stubs show local branch points better than deep fork ancestry.
Neither earns full honesty marks: X’s mockup labels borrowed branch geometry as exact; Y’s walkthrough promises a fork-to-task highlight without establishing that link. Y does handle pruned delegates correctly: counts survive, judge targets do not (ground truth §3).
X’s “Incremental plan” reuses more of Graph but promises live spawner links before the SDK exposes them; Y stages that reader explicitly but takes on a broader UI rollout. Both fit mural’s visual vocabulary and existing history navigation.
STEAL: Task-docked thread satellites; the exact-only unlinked tray; leave the existing Graph unchanged when no goal is pinned.
FATAL: none.


### 1v4
SCORES X: c1=3 c2=2 c3=4 c4=5 c5=3 c6=4 weighted=26
SCORES Y: c1=4 c2=4 c3=3 c4=4 c5=5 c6=4 weighted=32
WINNER: Y (attempt-4-boring-lists) margin=6
CLOSE: no
WHY:
- Scale geometry (c2 ×2): Y ("Scale strategy") handles 300 sessions, 357-in-degree hubs, 20–77 delegate waves, and deep fork trees via virtualised 24px rows, status grouping, failed-first paged wave tables, and indent-capped re-rooting (`f`); X ("Views & layout", "Scale strategy") stacks horizontal prompt spines in a top Lineage Band (already 222×1250px for 1 orchestrator + 7 waves of 1 in `attempt-1-graph-first.html`) that collapses under bushy multi-session fork trees and cross-band `judges` edge curtains.
- Goal-loop speed (c1 ×2): Y ("Views & layout", "The goal loop walkthrough") gives a pure keyboard loop (`j/k`, `l/h`, `Enter`, `u`) with live turn previews and clickable ancestor breadcrumbs; X ("The goal loop walkthrough") splits satellites and fork parents across two bands, relies on mouse canvas navigation, and switches mid-loop from `worker-16` to the orchestrator lane.
- Incremental buildability (c5 ×1): Y ("Incremental plan") reuses `TaskDetailView`, `ThreadView`, and untouched `GraphView` and delivers a useful goal outline on day 1 despite 0% session-exact work-task ops (`ground-truth.md` §2); X requires a custom two-band canvas + semantic zoom upfront while its thread layer is mostly empty pre-upstream (only 4 exact threads in `vtmux-osc75xx`, ~0 in closed workstreams like `crew-ladder`).
- Fork/split/join & honesty trade-offs (c3, c4): X beats Y on spatial fork/join legibility (spine ticks, branch stubs, return arcs) and honesty (exact-only v0.3 + explicit unlinked tray), whereas Y loses 2D fork/DAG shape and has minor mockup blemishes (`.th.closed` dashed border clashing with dashed=inferred, swapped `01a1e942` parent label, overstating `history.ts` scroll persistence).
- Codebase/GT checks: X misstates existing `layoutGraph` as LR (it is `TB` in `src/client/lib/graph-layout.ts`) and its mockup counts 41 blockers vs 39 in `ground-truth.md` §6; Y slightly underplays subtree fan-out by citing workstream longest-path depth ("Why no canvas"), though its scale mechanisms directly target hubs and 77-wide waves.
STEAL:
1. Unlinked tray (X "Honesty & degradation"): explicitly list what is omitted for lack of exact links (`40 adds by mtrojer`, `15 worker session dirs`, `--fresh` siblings) instead of shipping Y's optional 28–41% `worktree_window` heuristic.
2. Exact-only v0.3 with strict `dashed = inferred` reservation (X "Visual vocabulary"): drop heuristics pre-upstream and never reuse dashed borders for closed threads (fixing Y's `.th.closed` collision).
3. Compact prompt spine with `⎇`/`⑂` markers inside the right Peek pane plus X's clearer harness glyphs (`π ✻ ◎ ▸`) and `+k` `--fresh` sibling stacking (X "Visual vocabulary", "Scale strategy"): recovers fork-shape legibility inside Y's peek without building a second canvas.
FATAL: X has a target-scale architectural flaw — its horizontal-spine Lineage Band has no viable 2D layout for bushy, multi-session fork trees (the stated target topology) and never mocks cross-session forks, causing severe vertical blow-up and cross-band edge spaghetti once forking becomes cheap. None in Y (its lack of DAG overview is bounded by keeping the existing Graph tab intact, and its `.th.closed` mockup bug is trivial to fix).


### 1v5
SCORES X: c1=4 c2=2 c3=3 c4=3 c5=3 c6=4 weighted=25
SCORES Y: c1=3 c2=4 c3=4 c4=5 c5=4 c6=3 weighted=30
WINNER: Y (attempt-5-wildcard) margin=5
CLOSE: no
WHY:
- **Scale architecture (c2, ×2):** X's `Views & layout` + `Scale strategy` puts orchestrators, cross-session forks, and waves in a top lineage band pouring vertical `judges`/return edges into the task DAG—already crossing unrelated cards in `attempt-1-graph-first.html` with one orchestrator, with no folding rule for bushy cross-session fork trees or inline 20-chip wave grids. Y's `Scale strategy` bounds work by construction (40 virtualized index rows, one full reader, paginated +20 wave rosters, paginated high-degree blockers, and collapsed root-to-leaf spines).
- **Honesty & ground-truth accuracy (c4):** Y's `Data model`, `Honesty & degradation`, and `Visual vocabulary` have zero ground-truth contradictions—every link carries a `Receipt` (source/precision/durability), `ThreadAccess` handles UUID-less `pane_only`, Context Shelf separates manual bookmarks from provenance, and actors distinguish multi-user OS names, daemons, and `NULL`/literal `user`. X's `Incremental plan` contradicts ground truth §5 by placing live `spawner` in pre-upstream v0.3.0a (`DashboardAgent` doesn't expose it), omits UUID-less `pane_only` from `ThreadId`, keeps a "you/agent/daemon" actor taxonomy, and misstates `layoutGraph` as LR (it is TB).
- **Fork/split/join semantics (c3):** Y's `Fork/split/join` preserves exact assistant-entry fork points (ground truth §1's `12a6fb3c`) separately from the display user prompt, avoids labelling inactive branches "abandoned", separates call state (`failed`/`cancelled`) from verdicts, and models join as explicit acceptance rather than task/wave completion.
- **Goal-loop & incrementality tradeoff (c1 ×2, c5, c6):** X wins immediate spatial triage (`Goal loop walkthrough` reaches active docked satellites in 1 click) and fits mural's dark `WorkNodeCard` vocabulary tightly, whereas Y's 1-level-expanded 280px sidebar slows DAG-frontier discovery and its mockup/table drifts from mural's palette (`rejected` grey, `blocked` amber, polygon avatars). However, Y is immediately useful pre-upstream (Context Shelf + in-place `ThreadView` without leaving the goal) while X's lineage band sits mostly empty until upstream `actorSession` lands.
STEAL:
1. **Docked 1-task satellites and closed-task clusters on the DAG view** (X `Views & layout`, `Scale strategy`): docking live owners/checks directly under task cards (20px edges, no global wires) and folding closed task runs/same-prefix siblings into segmented cluster cards fixes Y's blind spot on global DAG-frontier visibility without adopting X's lineage band.
2. **Compact horizontal prompt spine + `g` goal-return hotkey** (X `Visual vocabulary`, `Goal loop walkthrough`): a lazy-loaded horizontal tick spine with `⎇` branch stubs makes thread shape scannable at a glance inside headers/cards, and a single `g` shortcut restores the pinned goal faster than clicking a button.
3. **Mural-native dark vocabulary and `settledDelegate` receipt** (X `Visual vocabulary`, `Fork/split/join`): adopt X's dark zinc/sky/emerald/orange/red/violet status tones, `RunningToolPill`, solid-violet `judges` (reserving dashed strictly for inferred), and ring-based actor badges (extended with Y's unknown/unclassified state) so Notebook and DAG share one cohesive look across Next, Agents, and Cmd+K.
FATAL: X has a structural scale flaw—its single-canvas dual-band overlay (`Views & layout`, `Scale strategy`) has no collapse strategy for bushy cross-session fork trees and routes cross-band `judges`/return edges straight across the task DAG, reproducing the Option C spaghetti failure mode under waves of 20; it also schedules live `spawner` pre-upstream despite `DashboardAgent` not exposing it (ground truth §5). Y has no fatal flaw.


### 2v3
SCORES X: c1=3 c2=3 c3=4 c4=5 c5=4 c6=4 weighted=29
SCORES Y: c1=4 c2=4 c3=4 c4=4 c5=4 c6=4 weighted=32
WINNER: Y (attempt-3-focus-track-first) margin=3
CLOSE: no
WHY:
- **Goal loop:** Y wins this. Its "Views & layout" and "Goal loop walkthrough" sections describe a FocusBar on every view and a 4-hop loop. Split Peek opens the thread beside the track, so the goal stays on screen; `Alt+G` jumps back. Thread links come from exact delegate-caller links (18 `pi:01a2172d` adds), the live spawner field, and per-agent session stacks. In X, the only goal→thread step is "Open current owner" ("Goal loop walkthrough" step 1). X is honest that this is weak, but finding a decision turn then means scanning time lanes, which costs hops.
- **Readability at scale:** Y also wins. Its "Scale strategy" section works directly from the ground-truth numbers. Grouping crew-ladder's 376 sessions by agent cuts them to 18 slots. Ring 0 plus FrontierBundles holds 787 tasks / in-degree 357 to about 10–25 nodes. Each wave is one WaveNode, and each session card shows at most 5 turn anchors. X's timeline gives every session its own lane, and its self-score admits that long, sparse spans eat vertical space. X has no slot grouping, so 74% one-turn sessions still need lanes or counted groups.
- **Honesty:** X wins. In its walkthrough, X says that owning a task is not proof of authorship. It says the 12:16Z call has no record target, so it isn't a verdict. It says no recorded fork extends the decision, and it shows the aiv fork as a separate replay with the parent/child direction right. Y's walkthrough step 4 splices the unrelated aiv fork into the osc75xx loop as if it were a hop there. Y also uses made-up example numbers (`27/39✓`, `[+27 closed✓]`). It claims "<5ms" without measuring it. And it says a header *mtime* index prevents rename splits, when uuid keys are what actually fix that.
- **Fork/split/join:** roughly even. Y's `basis` enum (`shared_entry_id`/`header_turn`/`parent_id_only`) and its separate `fresh_next` edge match the ground truth well. Y's "violet joined" branch state is vague. X's "fork point unknown" label for forks that only record a parent, and its rule against inferring joins, are just as sound.
- **Buildability and fit:** both 4. Y's pre-upstream plan quietly includes changes to the mu SDK (exposing `spawner` and `listLogs` fields), and it binds `[`/`]` to both the ring stepper and the Prompt Rail. X needs task lifetime timestamps that the ground truth doesn't confirm.

STEAL:
1. X's per-event evidence inspector: every link shows `confidence` + `source` + `ref`, and a compared session never counts as evidence.
2. X's explicit `literal_user` actor kind, the "fork point unknown" label for forks that only record a parent, and the rule that "current owner" is shown as live context, not as authorship.
3. X's `Alt+[`/`Alt+]` restore covers range, row scroll, selection and thread leaf/scroll. A shared time ruler could also be added to Y as an optional lens for checking concurrency within one wave.

FATAL: none. Y's misleading fork splice in the walkthrough should be fixed, but it is not fatal.


### 2v4
SCORES X: c1=3 c2=2 c3=4 c4=5 c5=3 c6=4 weighted=26
SCORES Y: c1=4 c2=4 c3=3 c4=3 c5=4 c6=4 weighted=30
WINNER: Y (attempt-4-boring-lists) margin=4
CLOSE: no
WHY:
- On the two ×2 criteria (goal-loop speed and target scale), Y's virtualized 24px outline + Peek + `#/thread?turn=` deep links + `j/k/l/h/Enter/u` beats X's horizontal swimlanes (`Y Views & layout`, `Y Scale strategy` vs `X Views & layout`, `X Scale strategy`).
- Y explicitly solves every ground-truth scale hazard: 357-in-degree hubs via status grouping, DAG diamonds via `alsoUnder`, depth-22 chains via indent cap + re-root, 300 sessions via collapsed closed groups, and 77-wide waves via failed-first paged tables (`Y Scale strategy`; `ground-truth.md §4`).
- X's timeline suffers from severe duration skew (82ms `task_0` ticks vs multi-hour orchestrators), 53px sparse rows, flattened task bands that lose DAG hierarchy, and separated task/session bands that break at-a-glance pairing (`X Views & layout`, `attempt-2-timeline-first.html`).
- X clearly wins on honesty and fork/join precision: zero heuristics, explicit "Compared (not attributed)" band, all 6 actor kinds from `ground-truth.md §2`, exact assistant-entry fork anchor `12a6fb3c`, and clean separation of verdicts vs caller receipts (`X Data model`, `X Fork/split/join`, `X Honesty & degradation`).
- Y loses honesty points for silently placing unattributed orchestrator `pi:01a216a7…` under exact "Threads that served this goal" (with unrelated waves and a fabricated `joined ✔` fork in `attempt-4-boring-lists.html`), collapsing 6 actor kinds into `you/agent/daemon`, and mislabeling assistant entry `12a6fb3c` as a user-prompt node (`ground-truth.md §1, §2, §6`).
- Y is much cheaper and more useful on day 1 before upstream provenance lands, reusing `TaskDetailView`, `ThreadView`, `history.ts`, and `nav.ts` without building a timeline engine (`Y Incremental plan` vs `X Incremental plan`).
STEAL:
1. X's 6-kind `Actor` model (`os_user | agent | daemon | session | literal_user | unknown` + host/label, never renaming every human "you") and explicit "Compared (not attributed)" bucket instead of silently attaching unlinked orchestrators or shipping `Probably` heuristics (`X Data model`, `X Visual vocabulary`, `X Honesty & degradation`).
2. X's exact fork/split/join semantics: handling assistant-entry fork points (`12a6fb3c`) with an offset from the user prompt, Codex "fork point unknown", and separating task `judges` verdicts from caller-turn receipts (`returnedTo`) without inventing `"joined"` states (`X Fork/split/join`, `X The goal loop walkthrough`).
3. X's remote-placement vs capability split (known remote session IDs retain exact op facts without local transcripts) and explicit gating of retained pruned-wave counts on an upstream SDK reader (`X Honesty & degradation`, `X Incremental plan`).
FATAL: X has an architectural scale flaw as a primary view: a shared time axis with separate task/session bands cannot preserve DAG hierarchy (depth 22, 85+ blockers) or stay readable under 82ms-to-days duration skew and 300 sessions. Y's mockup/walkthrough breaks honesty by attaching unattributed `pi:01a216a7…` (plus unrelated waves and a fabricated `joined ✔` fork) as exact goal evidence, though this is fixable without changing Y's architecture.


### 2v5
SCORES X: c1=3 c2=3 c3=4 c4=4 c5=3 c6=4 weighted=27
SCORES Y: c1=4 c2=4 c3=4 c4=5 c5=5 c6=4 weighted=34
WINNER: Y (attempt-5-wildcard) margin=7
CLOSE: no
WHY:
- Goal-loop speed (c1 ×2): Y's Goal Notebook (`Views & layout`, `The goal loop walkthrough`) docks the pinned goal and blocker/exploration index beside the live `ThreadView`/Task/Wave reader, eliminating map↔reader mode switches on every hop. X's `Track` (`Views & layout`, `attempt-2-timeline-first.html`) is a time-axis map + 306px metadata inspector that forces jumping out to `ThreadView` to read turns/diffs or fork, while real dynamic range (82ms `task_0` vs 6h orchestrator) adds pan/zoom friction.
- Scale readability (c2 ×2): Both collapse 20–77-call waves and bushy `/tree` sessions (`Scale strategy`), but X's horizontal lanes inherently suffer from 2D sparsity across 300 sessions/85 blockers and spawn one vertical lane per cross-session fork. Y keeps visual density bounded (~40 virtualized index rows + one reader), folds sibling forks inline on prompts, paginates +20 rosters and 357-in-degree blocker lists, and uses multi-parent cross-refs instead of duplicating DAG subtrees.
- Incrementally buildable (c5): Before upstream provenance lands (0% session-exact work-task ops per `ground-truth.md` §2/§6), X requires building a custom zoomable/bucketed timeline UI that initially renders mostly bare task bars with 0–1 live lanes. Y (`Incremental plan`) is useful on Day 1 by reusing `ThreadView`/`TaskDetailView` inside a pinned-goal blocker workspace with a manual context shelf, then slots in `listLogs` provenance cleanly later.
- Honesty (c4): Both have zero ground-truth contradictions and degrade `pane_only`/pruned history cleanly, but Y enforces honesty in the schema (`Data model`: every `Relation` requires a typed `proof: Receipt`), avoids accidental causal reading from shared-clock alignment, and explicitly downgrades mural's existing `heuristic` bindings and `judges` dashed-line styling (`Visual vocabulary`, `Honesty & degradation`).
- Fork/split/join & mural fit (c3, c6): Tied. X excels at showing exact temporal fork offsets (`Recorded fork` scene: prompt `8d1dd0a3` vs assistant fork `12a6fb3c` → child start) and keeping mural's dark aesthetic/route separation; Y excels at semantic join clarity ("Join is acceptance, not completion") and matches `WorkNodeCard` status colors.
STEAL:
1. Full 6-kind actor taxonomy (`Visual vocabulary` & `Data model` in X): keep distinct visual rings for `literal_user` and `session` alongside `os_user`, `agent`, `daemon`, and `unknown`, rather than folding `literal_user` into `unknown`.
2. Status-filterable wave roster including `refused` (`attempt-2-timeline-first.html` Wave scene & `Visual vocabulary` in X): add status filtering (`Confirmed`, `Refuted`, `Running`, `Queued`, `Refused`) and explicit `refused` tallying to Y's `Wave` type and roster.
3. Explicit torn-down target handling and elapsed fork-gap display (`The goal loop walkthrough` & `Fork/split/join` in X): retain torn-down record keys without dead links, and optionally keep a scoped timeline replay later as a secondary diagnostic lens for concurrent timing.
FATAL: none (both designs respect `ground-truth.md`, adopt `<harness>:<uuid>` identity, forbid raw SQL/default heuristics, and handle remote/`pane_only` and 89%-pruned delegate history honestly).


### 3v4
SCORES X: c1=4 c2=3 c3=4 c4=4 c5=3 c6=4 weighted=29
SCORES Y: c1=3 c2=5 c3=3 c4=3 c5=4 c6=4 weighted=30
WINNER: Y (attempt-4-boring-lists) margin=1
CLOSE: yes
WHY: Y’s §Scale strategy wins at target scale: virtualized rows, paged waves, fork re-rooting, and `alsoUnder` for shared dependencies. X’s bundles help, but its 10–25-node estimate is not a bound on active nodes or cross-zone edges.
X’s §Views & layout and §Fork/split/join make the loop faster and clearer: Split Peek keeps the goal visible, the Prompt Rail jumps to decisions, and fork, fresh-run, and verdict links look distinct.
Y’s §Incremental plan can ship a useful task outline with live owners and delegate calls before provenance lands; X’s first slice asks for a new canvas, app-wide focus, and more SDK work. Pruned-wave counts still need an SDK reader in either design (ground truth §§2–3).
Both walkthroughs splice in the `aiv` fork without an evidenced link to their pinned goal. X also assigns pane `%360` to the orchestrator rather than `worker-15` (ground truth §§1, 2, 6).
Y’s §Data model and §Goal loop lose honesty points: a spawner identifies who spawned a worker, not which task a fork produced, and mandatory `atTurn` cannot represent Codex’s parent-only fork (ground truth §§1, 5–6).
STEAL: X’s persistent FocusBar with docked Split Peek; the Prompt Rail; distinct pane-only keys and remote ghost cards.
FATAL: None intrinsic. Neither design demonstrates an exact end-to-end goal loop on today’s data; unsupported hops must remain unavailable.


### 3v5
SCORES X: c1=4 c2=4 c3=4 c4=4 c5=4 c6=4 weighted=32
SCORES Y: c1=3 c2=4 c3=3 c4=5 c5=4 c6=4 weighted=30
WINNER: X (attempt-3-focus-track-first) margin=2
CLOSE: yes
WHY:
- Goal-loop speed (x2) decides it. X's "Goal loop walkthrough" goes from the goal to a thread through exact facts: a delegate check's caller (186 live rows, all `pi:<uuid>`) or the live `spawner`. Split Peek keeps the goal on screen, and `Alt+G` takes you back. In Y's walkthrough, step 2 makes the goal-to-thread hop a manual pick from the context shelf. Y is right that no exact work-task link exists (GT §2/§6), but it never shows the delegate-check-to-caller route as the fast path.
- Readability at scale is a tie. X ("Scale strategy") uses Rings, FrontierBundles in place of the UMBRELLA_FAN=8 edge-dropping, `<ws>/<agent>` slot stacking (376→18) and one node per wave. That is concrete and keeps the fan-out visible. Y uses a single reader, a 40-row virtualized index, the root-to-leaf spine and a paginated in-degree list. Each item is readable, but Y admits it gives "no global topology glance", which works against the target of wide fan-out.
- Fork/split/join: X keeps fork chips (`⑂`/`⎇`), wave nodes, `fresh_next` run stacks and `judges` arcs apart in distinct zones. Y's nested entries hide fork ancestry across sessions.
- Honesty favours Y. In X's walkthrough, hop 3 uses the aiv `12a6fb3c` fork inside the osc75xx loop, which suggests a lineage GT doesn't support. Y explicitly separates that specimen from osc75xx and marks step 4 "not measured history". X also folds inactive leaves as "abandoned/retracted", where Y says "not automatically abandoned". Y's Receipt type (`precision` and `durability`) is the most rigorous provenance model in either design.
- Minor X faults: `[`/`]` is bound to both the Ring stepper and the Prompt Rail; "<5ms" is an unmeasured claim; it rounds the 39.1% OS-user figure to `mtrojer` only.

STEAL:
1. Y's `Receipt` on every relation (`source`, `precision`: entity/entry/tool_call, `durability`: durable/live_only). Shown as badges, it is stronger than X's plain `Confidence`.
2. Y's rule that a join means acceptance, not completion: show available results apart from returned or accepted ones, and add no `returns` edge without an upstream contract.
3. Y's context shelf as user bookmarks, explicitly not provenance, plus the "return destination unknown" strip. Together they are an honest stand-in for X's Unlinked-sessions shelf and Split Peek.

FATAL: none. X's walkthrough conflating the aiv fork with osc75xx is a correctable honesty slip, not a fatal flaw.


### 4v5
SCORES X: c1=4 c2=4 c3=3 c4=3 c5=4 c6=4 weighted=30
SCORES Y: c1=3 c2=4 c3=4 c4=5 c5=4 c6=4 weighted=31
WINNER: Y (attempt-5-wildcard) margin=1
CLOSE: yes
WHY:
- Honesty and ground-truth fidelity decide a tight match: Y's `Receipt` (`precision`, `durability`), `ThreadAccess` union (handling UUID-less `pane_only`), 4-way actor taxonomy (`person`/`agent`/`daemon`/`unknown`), and explicit `listLogs` SDK gap (§Data model, §Visual vocabulary, §Incremental plan) have zero contradictions with `ground-truth.md`.
- X slips against `ground-truth.md` in several places: labeling `mtrojer` as `you ○` despite orchestrator bash ops and remote `martintrojer` (§2), omitting `NULL`/literal `user` actors, treating non-active fork leaves as `abandoned`, calling assistant entry `12a6fb3c` a user-prompt fork point (HTML mockup), disallowing pane keys in `ThreadId`, and assuming pruned historical wave counts work pre-provenance despite §2's `listLogs` reader gap.
- On fork/split/join (c3), Y is substantially stronger: it preserves exact assistant-entry origins separately from user-prompt rail anchors, distinguishes inactive vs abandoned branches, separates call states from verdicts, and introduces "join is acceptance, not completion" (§Fork/split/join), whereas X's flat list weakens fork shape and blurs completion with acceptance.
- X clearly wins goal-loop speed (c1, ×2): its unified 24px outline + live Peek + `j/k/l/h/Enter/u` keyboard loop exposes task→thread→turn→fork in one view with direct `?turn=` deep links (§Views & layout, §The goal loop walkthrough), whereas Y's mouse-driven single-reader swaps and static 255px receipts column add hops and waste space.
- At target scale (c2, ×2), both land at 4 with complementary flaws: X handles 300 sessions, 357-edge hubs, and 77-member waves via virtualized rows and failed-first sortable/filterable tables but hits its depth-4 indent cap on the very first fork; Y's root-to-leaf spine + sibling counts scales to deep fork trees but crowds three lists into a 280px sidebar beside a single-item reader.
STEAL:
1. X's keyboard-first navigation (`j/k/l/h`, `Enter` to `#/thread/<id>?turn=<id>`, `u` to return to goal, `f` to re-root) and active Peek pane in place of Y's static receipts column (X §Views & layout, §The goal loop walkthrough).
2. X's failed-first sortable, `/` filterable, paged wave roster table and status-grouped hub summaries (`147 → 12 open · 135 closed ▸`) for fast operational triage at scale (X §Fork / split / join, §Scale strategy).
3. X's compact 12px inline glyph set designed for dark dense rows across Next, Agents, Cmd+K, and Goal (upgraded with Y's 4-way actor shapes) (X §Visual vocabulary).
FATAL: none


### 4v3-swap
SCORES X: c1=3 c2=4 c3=3 c4=3 c5=4 c6=4 weighted=28
SCORES Y: c1=4 c2=3 c3=4 c4=4 c5=3 c6=5 weighted=30
WINNER: Y (attempt-3-focus-track-first) margin=2
WHY: Y’s persistent goal, Split Peek and Prompt Rail better support weaving through tasks, decisions and alternatives without losing the goal.
X has the more credible scale controls; Y’s 10–25-node claim is unproven for wide active frontiers and recursive fork trees.
X’s “subtrees are small” rationale overweights today’s topology; single-path breadcrumbs weaken shared-task and multi-branch join visibility.
Both need evidence for joined/abandoned states. X additionally requires a fork turn despite Codex’s parent-only metadata and presents assistant entry 12a6fb3c as a prompt.
X is easier to ship incrementally; Y needs more layout and SDK work. Neither can promise exact work-task decision-turn links before upstream provenance.
STEAL: X’s depth-capped outline with explicit re-rooting; paginated, failure-first wave tables; isolated “Probably” group excluded from factual tallies.


### 5v3-swap
SCORES X: c1=3 c2=4 c3=4 c4=5 c5=4 c6=4 weighted=31
SCORES Y: c1=4 c2=4 c3=4 c4=4 c5=4 c6=5 weighted=33
WINNER: Y (attempt-3-focus-track-first) margin=2
WHY: The guiding idea is one goal woven through many threads and tasks, with wide fan-out and bushy forks. Y gives that a view you can take in at a glance: a goal-pinned track with rings, folded task bundles, one stack per agent slot and one node per wave. X narrows the graph to one reader plus an outline, and admits it has "no global topology glance". That moves it toward a TUI replica, which the target rules out.
Goal loop: Y keeps the goal on screen in every view through its FocusBar. Its Split Peek gives 4 reversible hops, and Ring 0 puts the hops that are exact today (orchestrator via delegate calls, live spawner) next to the goal. X's own walkthrough sends goal→thread through a manually chosen context shelf. That is honest, but it adds hops.
Scale: both handle the real numbers (787 tasks, in-degree 357, 376 sessions, a 77-member wave). Y's bundles and slot stacks keep the structure visible. X's paging and root-to-leaf spine keep the reader readable but lose the shape.
Honesty: X is stronger, and Y loses a point here. Y invents task status ("27/39✓", "+27 closed") that ground truth doesn't supply. Its walkthrough mixes the unrelated aiv fork into the osc75xx loop and implies the fork child highlights a task chip. It also asserts an unbenchmarked "<5ms" figure and leaves the source of `fresh_next` vague.
Fork/split/join: X has the sharper idea, "join is acceptance, not completion". Y's join, which turns closed blockers emerald, mixes completion and acceptance together, so the two tie on this criterion.

STEAL:
1. X's join model: keep "results available" separate from "explicitly returned/accepted". A join must name the source call or branch, the target goal and a decision note. A closed task by itself is not a join.
2. X's fork anchor: store the real origin entry (e.g. the assistant entry `12a6fb3c`) separately from the user prompt used for display. Codex forks with only a parent id stop at the session.
3. X's honesty rules: precision and live-only badges on each relation, a context shelf of user bookmarks kept apart from provenance, and "unavailable" never shown as "none" (missing file ≠ no branches; pruned waves are shown as "details pruned" and can't be expanded).


### 5v4-swap
SCORES X: c1=3 c2=3 c3=4 c4=5 c5=4 c6=3 weighted=28
SCORES Y: c1=4 c2=4 c3=3 c4=3 c5=4 c6=4 weighted=30
WINNER: Y (attempt-4-boring-lists) margin=2
WHY:
Y wins on the two x2 criteria because a unified, keyboard-driven (`j/k/l/h/Enter/f/u`) 24px outline with a Peek pane, indent-cap-at-4 re-rooting, status-grouped hubs, and failed-first paged wave tables actually lets a human weave rapidly across 300 sessions, 20-wide waves, and bushy fork trees without losing the goal overview.
X's single-reader Goal Notebook keeps reading continuity strong, but crams the dependency index, exploration outline, and context shelf into a 280px sidebar while giving 255px to receipts/legend—colliding with `ThreadView`'s existing drawer/diff/artifact panels and slowing multi-branch scanning at scale.
Y's `Goal` outline also composes cleanly with mural's existing `TaskDetailView`, `ThreadView`, `nav.ts` keys, and shared 12px inline glyph vocabulary, and places join summaries directly on the asking row.
X is markedly stronger on epistemic rigor and fork/join semantics, with zero ground-truth contradictions; Y loses honesty points for collapsing OS users into `you` (omitting multi-machine users and `NULL`), marking inactive fork heads `abandoned`, shipping the rejected `worktree_window` heuristic, and glossing over `spawner` ephemerality and the SDK payload-reader gap for pruned waves.
Still, Y's core layout and navigation model is the right foundation for mural's target workflow—once hardened with X's provenance and fork/join contracts.
STEAL:
1. First-class `Receipt` metadata (`precision: "entity" | "entry" | "tool_call"`, `durability: "durable" | "live_only"`) and the 4-way actor taxonomy (`person`/OS-user, `agent`, `daemon`, `unknown`)—drop Y's `Probably` heuristic and mark `spawner`/live bindings as `live_only` and historical wave tallies as optional when pruned.
2. X's fork/join semantics: preserve exact fork origin entries (e.g. assistant entry `12a6fb3c`) separately from the owning user-prompt display anchor, treat non-active heads as `inactive` rather than `abandoned`, distinguish call state from verdict, and model Join as explicit acceptance (return strip) rather than task completion.
3. The manual **Context shelf** (explicitly unlinked user session bookmarks beside the goal) plus an umbrella-preferring (not subtree-only) goal picker, making pre-provenance day-1 goals and brand-new goals immediately usable without heuristic links.

