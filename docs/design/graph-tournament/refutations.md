# Stage 2 refutations (finalists attempt-3, attempt-4)

## delegate_refute-c3a-scale_79df0316
VERDICT: attempt_3 REFUTED c3a-scale: Pinning a goal limits scope, not breadth. Real causal neighborhoods exceed the design’s ~25-card readability target even when no individual wave is large.

EVIDENCE:
- `attempt-3-focus-track-first.md:103–112` — The design draws one card per `(caller, workstream, wave)` and virtualizes delegates **within** waves larger than 12. It does not group waves across a caller.
- `mu sql` (`delegate_calls` joined to `tasks`) — Pin `pi:01a1e327-cff9-72eb-bdfb-522156cb75e5` and replay `swayward-open`: 44 retained calls in **36 waves**, 28 of them singletons, none larger than two. `All` has 37 cards including the caller before showing any judged tasks; the wave popover never triggers.
- `mu sql` (recursive blocker query joined to judge targets) — The design’s own `vtmux-osc75xx/osc75xx` walkthrough, replayed from retained records, has **26 waves judging 28 tasks** in the goal’s blocker cone. Of those waves, 21 contain a `REFUTED` verdict. Hiding settled task cards does not group those waves.
- `mu sql` (recursive blocker query) — `crew-ladder/ladder` reaches **678 tasks and 1,327 edges**, with **357 direct blockers**. Settled bundles can keep Ring 0 compact, but the design specifies no card or edge budget when drilling into them. Search finds a node; it does not simplify the relationships around it.

FIX: Keep the rings, but give every ring a shared card and edge budget. When it is exceeded, group overflow into counted bundles—including waves and fork siblings—and expose exact members and links in a searchable drill-down that keeps the goal pinned. `All` should widen what is reachable, not draw everything at once.


## delegate_refute-c3b-loop_3fd7e9bd
I'm rating this claim **REFUTED**. Two of the four hops either rest on a link the design never sources, or degrade in a way that isn't honest. Real data on `vtmux-osc75xx` shows the loop doesn't hold end-to-end with exact data, and one degradation passes off a guess as fact.

**Counterexample (`vtmux-osc75xx`, orchestrator `pi:01a2172d…`, wave `review-srv7577`)**

- **Hop 1, goal → thread: holds.** `delegate_calls` has 33 live rows with `caller=pi:01a2172d…`. Most of them record to `osc75xx` or tasks in its subtree, and the session file is on local disk.
- **Hop 2, thread → decision turn: no source.** Suppose you click the REFUTED `◆` for `review_srv_7577` and expect `?turn=<promptId>`.
  - The design has `WaveNode.callerTurnId?`, `dispatched_wave.atPromptId?` and `TurnAnchor.waveIds`, all optional, and never says where they come from. `CorrelationEdge.turnId?` is also optional.
  - Exact data does exist. All 33 `mu_delegate` toolResults in the transcript carry the matching `call_id` (`…:58bbdc-1` through `-33`, one-to-one). The design never uses it, and its incremental plan only adds `spawner` and the `listLogs` fields.
  - So as written, the hop either needs a timestamp join, which the design bans, or leaves the user scanning 14 prompts (224 in `01a1aaf6`). No "turn unknown" state is defined, yet the walkthrough presents the hop as one click.
- **Hops 1 and 4: degradation that isn't honest.**
  - `osc75xx` has 109 `task.add` ops whose actor is `mtrojer`. The orchestrator's transcript shows 42 `mu task add` calls inside 11 bash calls, so many of these were made by the agent.
  - The design renders `$USER` ops as `human/shell`, with the `human` double-ring. "OS user means human" is a guess shown as fact. mu falls back to `$USER` for agents, so `mtrojer` is ambiguous. The same thing happens in `mural-graph`, where all 7 adds ran from `pi:01a216a7…`.
- **Hop 3, turn → fork: holds on this workstream.** `01a2172d` has 4 exact `/tree` branch points. The walkthrough instead uses the `aiv` fork, which has no exact link to `osc75xx`.
  - Its only exact task links are `human_needed_*` tasks in `antony-lanes` and `proofcert-align`, plus delegates in `scratch` whose record targets are gone.
  - The fork arrow is also reversed. `01a1e95c` carries `parentSession` pointing at `01a1e942`. Measured after the last shared id `12a6fb3c`, the parent `942` has 5 entries and the child `95c` has 1,402.
- **Hops 3–4, the task chip: no exact data.** "Highlights its task/verdict chip" and "click the task chip" need a turn → task link, which doesn't exist exactly for work tasks. The design's own self-score caveat admits this: "bash task→turn awaits `actor_anchor`". `Alt+G` back to the goal still works because it's just navigation.

**What survives:** hop 1 for live delegate callers, hop 3 for pi `/tree` branches and the shared-id fork, and returning via `Alt+G`.

VERDICT: attempt_3 REFUTED c3b-loop: hop 2 (thread→decision turn) has no stated exact source and no defined degraded state, and the `$USER`→`human/shell` fallback presents a guess as fact. The real `call_id` join exists but the design never uses it.
EVIDENCE:
- `attempt-3…md` §Data model: `callerTurnId?`, `atPromptId?`, `turnId?` and `TurnAnchor.waveIds` have no stated source. `grep call_id` on the design returns nothing.
- `mu sql "…delegate_calls WHERE caller LIKE 'pi:01a2172d%'"` returns 33 rows with `call_id pi:01a2172d…:58bbdc-N`, recorded to `osc75xx` and its subtree, and a few with no record.
- Python scan of `2026-11-26T09-26-26-611Z_01a2172d….jsonl`: 33 `mu_delegate` toolResults, each with one `58bbdc-N` in its details. 14 turns and 4 `/tree` branch points.
- `mu sql "…ops task.add key LIKE 'vtmux-osc75xx/%' GROUP BY actor,kind"`: `mtrojer` 55 work + 54 null-kind, `pi:01a2172d` 33 delegate. §Honesty maps `$USER` to `human/shell`.
- `01a1e95c` header has `parentSession` → `01a1e942`. The design's "Turn→Fork" step draws `01a1e95c→01a1e942`. `aiv` sessions' exact ops land only in `antony-lanes`, `proofcert-align` and `scratch`, never in `vtmux-osc75xx`.

FIX: Source the turn link exactly. Set `WaveNode.callerTurnId` and `TurnAnchor.waveIds` from the user prompt that owns the `mu_delegate` toolResult whose details contain `delegate_calls.call_id`. Where `call_id` is gone (pruned) or the work came from bash, show a "turn unrecorded" state on the Prompt Rail instead of a jump. Render `$USER` and `NULL` actors as `◌ unknown ($USER fallback)`, never as `human`. Fix the fork direction to `01a1e942 → 01a1e95c`, and use `01a2172d`'s own `⎇` branches in the `osc75xx` walkthrough.


## delegate_refute-c3c-forks_2dc0f27f
**Refuted as specified.** The zones separate node types, but the design does not represent a result’s return to a particular conversation entry. That is distinct from a `judges` edge to a task.

### Concrete counterexample: `vtmux-m4`, wave `m4-panel`

The orchestrator is `pi:01a1aaf6-3d99-71c4-8512-343b7f1da6d6`:

- Its actual tree has **224 user turns and 18 nested branch points**. Wave `m4-panel` launches two delegates at assistant entry `1e646e81`, beneath **12 branch points**.
- Delegate `pm-s3-g` returns **REFUTED** at entry `9e19d1cf`.
- Delegate `pm-s4-o` returns **failed/timeout** at a different entry, `5dfd1a31`.
- Both return messages contain their exact call IDs and delegate task keys. Both delegates have subsequently been pruned.

Under Attempt 3’s stated degradation, this becomes a wave with “2 pruned,” without `judges` targets. Yet the transcript still contains precisely where each result returned. The proposed `ThreadEdge` has no return/join relation; `CorrelationEdge` targets only tasks. Moreover, replaying the real session through `buildTree` exposes **neither return entry and zero `settledDelegate` banners**. Thus Split Peek, as currently supported, does not rescue the promised join visibility.

Drawing the missing returns directly would also introduce **Zone 3 → Zone 1** edges across the frontier-task zone. The design specifies neither return ports nor routing rules for these edges. Its own self-score concedes that “>3 cross-rank fork joins need hover-dimming.”

The actual `aiv` cross-session fork is recoverable: parent `01a1e942…` → child `01a1e95c…`, at assistant entry `12a6fb3c`. That confirms fork-origin extraction, **not** the broader fork/result/join-back claim. No Attempt 3 HTML was present, so I am not claiming measured visual crossing counts.

VERDICT: attempt_3 REFUTED c3c-forks: Exact fork origins are recoverable, but deep-tree result returns have no explicit graph relation or guaranteed non-spaghetti route.
EVIDENCE:
- `attempt-3-focus-track-first.md:Data model / Fork/split/join` — no thread-entry return edge; joins described as task-directed `judges` arcs and banners.
- Real `01a1aaf6…jsonl:6040,6092,6103` — `m4-panel` dispatches at `1e646e81`; separate REFUTED and timeout returns at `9e19d1cf` and `5dfd1a31`, with exact call IDs.
- Read-only Node replay of `pi-jsonl.ts:buildTree` — 18 nested branch points; dispatch depth 12; both return nodes absent; `settledDelegate` count 0.
- `mu sql` selecting the two delegate keys from `ops` — both belong to `m4-panel`, both pruned; corresponding live `delegate_calls` query returns 0 rows.
- Read-only shared-ID comparison of the `aiv` sessions — 51 shared entries, fork at assistant `12a6fb3c`; `attempt-3…md:Rubric self-score` acknowledges cross-rank join clutter.
FIX: Keep the four zones, but add an explicit call/branch-result → `(threadKey, returnEntryId)` relation and expose exact settle entries in the reader. Render returns as paired, labelled jump ports rather than global back-arcs; selecting one reveals its exact ancestry and return destination, overriding the five-anchor cap. Unrecorded joins must remain explicitly unknown.


## delegate_refute-c3d-honesty_1d1cadbe
I'm calling this **REFUTED**. Two of the claim's three parts break on real data, and the third holds only for the cases the design names. There is no `.html` for attempt 3, so this covers the `.md` only.

**Counterexample 1: `fresh_next` and `run k/n` show inference as fact (`crew-ladder/reviewer-1`)**
- The design stacks each `<ws>/<agent>` slot as a `--fresh` chain ("Worker ThreadNodes (`--fresh` stacked per `agentSlot`)", "90 in `reviewer-1` … `run 90/90`").
- The `fresh_next` edge type has no `confidence` field, and the vocabulary gives it no dotted style.
- The ops data says otherwise. For `crew-ladder` / `reviewer-1` there are 91 `agent.spawn`, 89 `agent.close` and 95 `agent.send`, and **0** of the sends have `mode=fresh`. The worktree session dir holds 90 files.
- So these are 90 separate spawn/close cycles of a reused agent name. The design would draw them as one solid chain of 90 runs, which is not true.
- Even for a real fresh send (`vtmux-osc75xx/worker-1`, `01a2176d→01a21775`), the op only gives ws, agent and a time. Matching it to session files means joining the worktree cwd against header timestamps. That is the same cwd×window guess the design puts behind `+Inferred` elsewhere, but here it is drawn solid.

**Counterexample 2: `$USER` actors are labelled as human when an agent did the work (`mural-graph`)**
- Every `task.add` in `mural-graph` (`task_0`, `graph_design`, `attempt_*`), plus the closes of `task_0` and `attempt_3`, has actor `mtrojer`.
- The orchestrator transcript `pi:01a216a7…` contains those exact commands, e.g. `mu task add graph_design -w mural-graph` and `mu task close attempt_3 …`.
- The design maps `$USER` ops to `human/shell` and draws them with the `human` double-ring. There is no "ambiguous `$USER`" actor kind, so the graph asserts that a human created the goal. The same happens to the 40 `mtrojer` adds in `vtmux-osc75xx`, which the doc itself says came from bash.

**Counterexample 3: turning off `+Inferred` breaks Hop 1 (`aiv-blog/blog-p0`)**
- `blog-p0` is one of only three goals with a subtree. Its 85 blockers (76 closed, 9 open) have no owner.
- Across their ops there are 0 `pi:` actors: 62 adds have a NULL actor, 25 adds and 32 closes are `mtrojer`, and claims come from `sem-1/2/3` and `worker-1`.
- No `delegate_calls` row records into `aiv-blog`, and no live agent exists there.
- With inference off, the goal has no exact link to any thread, so you cannot get from goal to thread. The doc's self-score lists only "bash task→turn awaits `actor_anchor`" as a caveat.

**Counterexample 4: remote agent-named actors disappear rather than show as unavailable**
- All 21 claims on `blog-p0` blockers by `sem-1/2/3` and `worker-1` come from machine `7a32d117`, not the local `03c4887a`.
- `sem-*` have no local session dir. `worker-1` has 4 local sessions, so picking the one that made a given claim is again a time-window guess.
- The design's `remote_ghost` card only covers `pi:<uuid>` actors, so these get no "session unavailable" placeholder.

**What holds:** pruned delegates as `N pruned` with no invented `judges` targets, `NULL` as `◌ unrecorded`, turn×timestamp matching banned, and remote `pi:` ids shown as `remote_ghost`. Inferred `spawned` edges do carry `confidence`. One smaller gap: a Codex `parent_id_only` fork "attaches at header" with no visual difference from an exact fork point.

VERDICT: attempt_3 REFUTED c3d-honesty: `fresh_next`/`run k/n` are drawn solid from a cwd×time join (`crew-ladder/reviewer-1` is 90 respawns, 0 fresh), `$USER` actors render as human, and turning off inferred edges cuts the loop for `blog-p0`.
EVIDENCE:
- attempt-3 §Data model: `fresh_next {from,to,agent}` has no `confidence`; §Scale and §Views say "`--fresh` stacked per `agentSlot`", "`run 90/90`".
- `mu sql "… key='crew-ladder' … reviewer-1"` → spawn 91, close 89, send 95 with 0 `mode=fresh`; `ls …crew-ladder-reviewer-1--/ | wc -l` → 90.
- `mu sql "… mural-graph …"` → `task_0`/`graph_design`/`attempt_*` adds and the `task_0`/`attempt_3` closes are actor `mtrojer`; grep of `01a216a7…jsonl` finds `mu task add graph_design -w mural-graph`, `mu task close attempt_3`. §Honesty: "`$USER` ops … show `human/shell`", drawn with the `human` double-ring.
- `blog-p0` blockers: 85 work tasks, 0 owned, 0 `pi:` actors (NULL 62 adds, `mtrojer` 25 adds / 32 closes), 0 `delegate_calls` into `aiv-blog`, 0 live agents → no exact goal→thread link.
- `sem-1/2/3` and `worker-1` claims on `machine_id` `7a32d117` (local is `03c4887a`): no local session dir for `sem-*`, and §Remote covers only `pi:<uuid>` actors.
FIX: Give `fresh_next` and `agentSlot` run membership a `confidence`. Draw them solid only when an `agent.send mode=fresh` op exists for that slot, otherwise dotted or not chained, and keep the op→file pairing inferred until mu records the session id on the send. Show `$USER` actors as an `unknown`-style `◌ $USER (agent or human?)` chip, not the human double-ring. Add `remote_or_missing` placeholder threads for agent-named actors with no local session. Make Ring 0 fall back to exact agent-name claim/close slots (no session pick) plus an Unlinked shelf, so a goal like `blog-p0` still reaches a thread with inference off, and state that limit in the self-score.


## delegate_refute-c3e-build_465623b3
The strongest counterexample is the design’s own `vtmux-osc75xx/osc75xx` walkthrough. I ran the current adapter and layout on live data: the goal has 53 direct blockers, 52 closed, and **none of the 53 edges enter Dagre’s ranking**. The `plan-check` wave does judge the goal, but the current projector returns 404 for its retained delegate transcript when no pane is bound. The existing canvas and session lookup cannot deliver the walkthrough unchanged.

That does not block a useful first release. The same adapter already returns exact cross-workstream checks for `mural-graph/graph_design`. An additive focus projection can bundle blockers before ranking, reuse Dagre for the task zone, and place waves separately. Split Peek can reuse `ThreadView` and its outline jump, with goal/ring/turn added to the existing hash history and a shared UUID resolver added to the projector. None of that requires replacing the existing views or readers.

The claim would fail if the first release **required exact turn attribution for ordinary work tasks**: all 55 recorded work-task adds in `vtmux-osc75xx` carry `mtrojer`, not a session or turn. It would also fail if “without rewriting” meant the existing layout and pane lookup had to stay **unchanged**, rather than be extended.

VERDICT: attempt_3 CONFIRMED c3e-build: An exact goal-to-wave-to-thread slice is buildable before upstream provenance; the full turn-linked walkthrough is not.  
EVIDENCE:
- `src/client/lib/graph-layout.ts:32–49` — read-only replay of `osc75xx` retained 0 of 53 incoming blockers for ranking; the exact `plan-check` judge edge was present in the adapter output.
- `src/server/adapters/mu.ts:239–263` — read-only replay found `scratch/graph-refute` from `pi:01a216a7…`: five exact checks each on `mural-graph/attempt_3` and `attempt_4`, both blockers of `graph_design`.
- `src/server/projector.ts:774–784` — `plan-check` transcript `pi:01a2176b…` returned 404 with no pane binding; the existing session reader decoded the same file directly.
- `src/client/lib/history.ts:16–39` and `src/client/views/ThreadView.tsx:553–565` — round-tripping hashes stripped `goal`, `ring`, and `turn`; the existing outline already has a jump primitive.
- `listLogs` / `listDelegates` SDK probe — `scratch/docs-refute` (`pi:01a17cf9…`) had 77 historical adds and zero remaining call rows: enough for “77 pruned,” not for exact judge targets.  
FIX: Not applicable.


## delegate_refute-c4a-nocanvas_7deeaa04
### Refutation Analysis (`attempt-4-boring-lists.md` & `.html`)

#### 1. Factual verification against ground truth & live DB
Attempt 4 cites real numbers from `docs/design/graph-tournament/ground-truth.md`, but **misinterprets them to support a false premise** ("Goal subtrees are small") and **inverts edge direction**:

- **"229 of 232 work goals have no blockers" → FALSE support for "Goal subtrees are small."**
  Live `mu sql --all` shows the `goals` view only covers 3 non-torn-down workstreams (`aiv-blog`, `vtmux-osc75xx`, `mural-graph`). Of the 232 work rows, **230 are in `aiv-blog`**, and **228 of the 229 unblocked rows are `substate='parked'` findings** (`finding-abseil-c1`..`security-park-redis-sds-s2`) plus 1 unlinked `todo` (`final-pass-1111`). Attempt 4's own picker filters these out (*"The picker lists only tasks with subtrees"*). Across all 47 workstreams with actual goal subtrees, subtree sizes are **p50 = 38, p90 = 154, max = 678** (`crew-ladder/ladder`), and the 3 live goals today are 88 (`aiv-blog/blog-p0`), 55 (`vtmux-osc75xx/osc75xx`), and 7 (`mural-graph/graph_design`) nodes.
- **"longest path p50 5, p90 14" → Depth metric, not size, and breaks Attempt 4's own `indent capped at 4` rule.**
  `p50 = 5, p90 = 14, max = 22` (`crew-ut-plugins/plugins`; `crew-ladder/ladder` = 20) is per-workstream DAG depth. **29 of 47** goal workstreams exceed depth 4 on the task DAG *alone* — before nesting `Thread (+1) → Turn (+1) → Fork (+1) → Head (+1)`.
- **Edge-direction inversion on `out-degree 147`.**
  `attempt-4-boring-lists.md` §Scale strategy writes: *"Hubs (in-degree 357, out-degree 147): a hub's children group by status with counts (`147 → 12 open · 135 closed ▸`)."* In `mu`, `task_edges(from_task_id → to_task_id)` means `from` blocks `to`. `vtmux-m1/m1_root` (`out-degree 147`, 120 even after transitive reduction) **blocks 147 downstream tasks** — it has **147 parents** in a top-down goal outline, not 147 children. Attempt 4's `"appears once, other parents get alsoUnder"` turns `m1_root` into a node carrying 119–146 `alsoUnder` parent references (and `vtmux-m0/task_0` has 60).
- **Strawman against canvases on hubs.**
  Attempt 4 claims canvases fail on hubs like in-degree 357, ignoring that mural's existing `src/client/lib/graph-layout.ts` (`UMBRELLA_FAN = 8`) already strips hub edges from layout into `blockedBy/blocks` badges with on-demand edges.
- **Minor fork direction error:** `01a1e95c`'s JSONL header has `parentSession: ...01a1e942...` (`01a1e942 → 01a1e95c`, inherited from a typo in `ground-truth.md` §1); Attempt 4's HTML labels `01a1e942` as both "forked" and "parent session".

#### 2. Concrete counterexamples from real data shapes

1. **Deep + diamond DAGs (`crew-ladder/ladder` and live `vtmux-osc75xx/osc75xx`):**
   - `crew-ladder/ladder` has **678 subtree nodes**, 1,400 edges (**564 redundant transitive edges**), **357 raw direct blockers** on `ladder` (68 after transitive reduction), **441/787 raw multi-parent tasks** (**79 genuine non-transitive diamonds**, e.g. `job_plugin_builtin_channels` and `vocab` each blocking 7 distinct tasks), and longest path **20** (`ladder → … → spec_a_prep`). **263 tasks** (min-depth; **400** max-depth) exceed indent cap 4. Even live `vtmux-osc75xx/osc75xx` (55 tasks, longest path 12) has **51/116 redundant edges** and **26–29 tasks** beyond depth 4.
   - Without transitive reduction, Attempt 4 puts 289 phase tasks directly at depth 1 under `ladder` and turns phase subtrees into `alsoUnder` stubs; with indent cap 4, walking to `spec_a_prep` takes **5 re-roots** (3 even in live `vtmux-osc75xx`), destroying global goal orientation. Cross-branch convergence (which single task unblocks 7 downstream tracks) is invisible in a single-parent tree.

2. **Many-to-many wave joins (`vtmux-upstream` wave `"review"`, `swayward-bugs` wave `"refute-34"`, `mural-graph` wave `"graph-refute"`):**
   - In `vtmux-upstream`, `pi:01a1f365…` ran wave `"review"` (**12 calls judging 8 distinct tasks**, 6 done / 6 failed). In `swayward-bugs`, `pi:01a1e327…` ran `"refute-34"` (**8 calls across 7 tasks**). In `mural-graph`, `pi:01a216a7…` ran `"graph-refute"` (10 calls across `attempt_3` & `attempt_4`).
   - Attempt 4 separates tasks (*Serving*) from waves (*Threads that served this goal* + Peek table). There is no visual join tying the 6 failed wave rows back to the 6 blocked tasks in Section 1; clicking a target task in the wave table leaves the wave context behind.

3. **Bushy fork trees — real (`vtmux` `01a1aaf6…`, `019e8c05…`) and future regime:**
   - `vtmux` session `01a1aaf6-3d99-71c4-8512-343b7f1da6d6.jsonl` (caller of 98 delegates / 151 `task.add` ops across `vtmux-m2`/`vtmux-m3`) has **224 turns, 18 branch points chained 18 levels deep along the active path, 21 leaves**, with 3-way splits at turns 112 and 152. Session `019e8c05-ec92-75eb-ac36-5510f7cf9555.jsonl` has **nested off-path branches** (branching inside an abandoned branch) and multi-turn parallel explorations.
   - Breadcrumbs represent a **single linear path**, not a tree/DAG. In the target regime (cheap fork/split/promote), collapsing abandoned branches to `"2 abandoned ▸"` hides whether a dead-end branch spawned tasks, ran waves, or forked further, and comparing 3–4 parallel exploration branches degrades into serial pogo-sticking (`Enter` → `Alt+[` → `j` → `Enter`). Attempt 4's own rubric admits *"Fork/split/join legibility: 3 — Fork shape is weaker in a list"* and *"no spatial overview"*.

VERDICT: attempt_4 REFUTED c4a-nocanvas: Lists/outlines alone break on real deep diamond DAGs (depth >4, 564 redundant edges, 79–96 TR diamonds, inverted out-degree 147), many-to-many wave joins, and bushy/future fork trees where breadcrumbs only show one linear path.
EVIDENCE:
- `mu sql --all` on `goals`: 228/229 unblocked work goals are `aiv-blog` `substate='parked'` findings; across 47 workstreams with goal subtrees, subtree size is p50=38, p90=154, max=678 (`crew-ladder/ladder`), and 29/47 exceed Attempt 4's indent cap of 4 (`crew-ladder/ladder`: 263–400 tasks >depth 4, 79 TR diamonds; live `vtmux-osc75xx/osc75xx`: 26–29/55 tasks >depth 4, 51/116 redundant edges).
- `mu sql --all` on `task_edges`: `vtmux-m1/m1_root` has `out-degree=147` (120 TR), i.e. 147 *parents*, refuting `attempt-4-boring-lists.md` §Scale strategy's claim that `147` is a hub's children.
- `mu sql --all` on `delegate_calls`: `vtmux-upstream` wave `"review"` fans 12 calls across 8 tasks (6 failed) and `swayward-bugs` `"refute-34"` fans 8 calls across 7 tasks, splitting join visibility across outline sections and peek tables.
- `~/.pi/agent/sessions/...01a1aaf6...jsonl` (18 chained branch points, 21 leaves, 98 delegates) and `...019e8c05...jsonl` (off-path nested branch points): indent cap 4 + collapsed `"abandoned ▸"` rows hide tree shape and nested spawns.
- `src/client/lib/graph-layout.ts` (`UMBRELLA_FAN = 8`): existing canvas already collapses hub edges rather than drawing 357-edge spaghetti.
FIX: Keep the virtualized outline + breadcrumbs + paged wave table for lists/hubs, but (1) apply transitive reduction, replace indent-cap-4 re-rooting with compressed-rail depth + separate prerequisite (`out-degree`) badges, and (2) add a compact, focus-scoped mini-DAG / fork-join topology strip (reusing `UMBRELLA_FAN` collapsing and collapsed wave pills, synced with outline selection) so diamond convergence, many-to-many wave joins, and bushy fork trees remain spatially legible at a glance.


## delegate_refute-c4b-loop_914e531c
VERDICT: attempt_4 REFUTED c4b-loop: The walkthrough stitches a closed `mural-graph` task, its orchestrator, and an unrelated `aiv` fork into one path; `Enter, Enter, u` does not traverse it.  
EVIDENCE:  
- `mu task show graph_design -w mural-graph` confirms six blockers. `mu sql` shows `attempt_4` is `CLOSED` with no owner. Its claim ops name `attempt-4`, not orchestrator `pi:01a216a7…`; there’s no live-owner `sessionFile` for the advertised first hop.  
- `src/server/adapters/session/pi-jsonl.ts:112` run on the two `mural-graph/attempt-4` worktree files (`01a217c9…`, `01a217ca…`) yields one user turn and zero branches each. The orchestrator has branches, but no `12a6fb3c` node; its parsed tree has zero `settledDelegate` nodes.  
- `attempt-4-boring-lists.html:99–101` shows `01a1e942…` as the fork child. The `aiv` JSONL headers show the reverse: child `01a1e95c…` points to parent `01a1e942…`. Their 51 shared IDs do establish the exact fork entry, but `12a6fb3c` is an assistant entry, not the user-prompt branch point shown.  
- `mu sql` on `ops` and `delegate_calls`: `scratch/docs-refute` has 77 historical calls from `pi:01a17cf9…` and zero surviving call rows, not a wave from `pi:01a216a7…` with 11 pruned. The latter does have five `scratch/graph-refute` calls targeting `mural-graph/attempt_4`; those are exact **judging** links, not ownership links.  
- `src/client/lib/history.ts:29–38`, executed directly: `#/goal/mural-graph/graph_design` resolves to `next`, and `#/thread/pi:01a216a7…?turn=12a6fb3c` drops the turn. Existing history does not implement those deep links.  
- `attempt-4-boring-lists.md:59–63` adds `l` and another `Enter` to open the fork. Replaying the HTML handler at `:168–175` leaves `attempt_4` selected on both Enters; `u` selects the goal without any route change.  

FIX: Make the three-key loop conditional on a verified task → working session → anchored fork path. Wire `Enter` to open the working session, the second `Enter` to open the fork at its exact anchor without a separate expand step, and `u` to restore the goal. Stop at the last verified hop when a link is missing. Show the `aiv` fork and the delegate waves as separate, correctly attributed examples; don’t advertise the full `mural-graph` loop as available today.


## delegate_refute-c4c-forks_d6171fab
The claim is **REFUTED**. Attempt 4's boring-list outline breaks down on all three parts of the claim ("where a branch came from", "which branch was joined back", and "which were abandoned") under real deep/bushy trees and wide waves already present in the local data — even before mural's v0.4 cheap-fork workflow increases fan-out further.

### Concrete counterexamples from real data

1. **Deep & bushy fork trees hit the hard indent cap (`depth ≤ 4`) and erase ancestry — `vtmux` session `01a1aaf6-3d99-71c4-8512-343b7f1da6d6` and `mural-graph` orchestrator `01a216a7-30ad-71c7-a551-ffc2af6e74de`**
   - Real shape: `vtmux` `01a1aaf6` has **224 turns, 18 nested branch points (`max_bp_depth = 18`), 21 leaves**, plus 16 waves (49 delegates). Even Attempt 4's own walkthrough session, `mural-graph` `01a216a7`, has **8 nested branch points (`max_bp_depth = 8`), 9 leaves**.
   - In `attempt-4-boring-lists.md` (§Views & layout), outline indent is capped at 4 ("deeper rows get 're-root here', which pushes a crumb"). Under a Goal page, `goal (d=0) → subtask (d=1..14) → thread (d=2) → turn/fork (d=3) → head (d=4)` hits the cap at the **first fork**. Even after re-rooting on a single thread (`f`), `vtmux 01a1aaf6` hits the cap at branch point 4 of 18; each re-root evicts the parent tree and sibling branches into a 1D text breadcrumb, so you cannot see where branches came from at a glance.
   - Conversely, if Attempt 4 flattens branch points onto the active path as siblings under the thread (as `attempt-4-boring-lists.html` does with `fk` at `d=1` under `or`, and §Scale strategy describes as "path to the active head plus `⎇ n` counters"), parent-child branch ancestry disappears and forks *inside* non-active branches become invisible.

2. **Joined vs abandoned branches are indistinguishable and unmodelled — `modelbridge` session `019e8c05-ec92-75eb-ac36-5510f7cf9555` (and `aiv` fork `01a1e942 → 01a1e95c`)**
   - Real shape: `modelbridge 019e8c05` (70 turns, 8 branch points, 14 leaves, `max_bp_depth = 8`) has a 4-way branch (`c088faf4`), a **nested 3-way branch inside an abandoned branch** (`BP[3] 143e9be5` → non-active `BP[3] e80587b5` → 3 leaves `e86bd28c`, `4103fc84`, `d5fb313f`), and a real pi **`branch_summary` join** (`f2496bcf` at `1a997b5e` summarizing sibling branch `733d7a8d..e70d41e6`, which modified 6 files, back onto the active path).
   - `ForkRow` in `attempt-4-boring-lists.md` (§Data model) has only `state: "path" | "joined" | "abandoned"` with **no `joinedIntoTurn` / `sourceBranch` pointer** (and §Fork/split/join only defines join for waves via `⇠ wave ...`, never for branch joins). Under Attempt 4's rule ("The `path` head is bold; abandoned heads collapse into '2 abandoned ▸'"), both `e80587b5` (truly abandoned, with a hidden 3-way sub-fork) and `733d7a8d` (the branch joined back via `f2496bcf`) collapse together as abandoned.
   - In `attempt-4-boring-lists.html` (lines 106–108), the mockup conflates active continuation with join by labeling `aiv` child `pi:01a1e95c` as `"active · joined ✔"`, whereas in real data `01a1e95c` forked from `01a1e942` at `12a6fb3c` and ran 94 turns (with 2 more branch points `fcfef70b`, `12f49a0e`) without ever joining back.

3. **Wide fan-out waves (20–77) detach split from branch and hide many-to-many joins — `tuicr` `01a1c0c1` (`panel-refute` ×60, `pr-panel-2` ×46, `panel` ×22), `vtmux-upstream/review` (×12 → 8 tasks), `scratch/graph-refute` (×10 → 2 `mural-graph` tasks)**
   - Real shape: `tuicr 01a1c0c1` ran **25 waves / 222 delegates** (3 waves ≥20: `panel-refute` ×60, `pr-panel-2` ×46, `panel` ×22) across 77 turns and 4 branch points, settling back across 10 `custom_message` turns. `vtmux-upstream` wave `review` (12 delegates: 6 done, 6 failed) judged **8 distinct tasks**; `scratch/graph-refute` (from `01a216a7`) judged both `mural-graph/attempt_3` and `attempt_4`.
   - `WaveRow` (`{ caller, label, size, tally, pruned }`) has **no `atTurn` or `branchId`**, and `attempt-4-boring-lists.html` renders waves flat under the thread in a separate section ("Threads that served this goal") detached from the judged tasks in "Serving". Expanding a wave of 60–77 delegates pushes them into a **paginated 25-row table in the Peek pane** (`.html` `waveTable`, 3–4 pages), while the judged tasks show only aggregate diamond counts — breaking at-a-glance visibility of which branch/turn split the wave, which delegates joined which tasks, and which failed/cancelled branches were dropped.

VERDICT: attempt_4 REFUTED c4c-forks: Depth-4 indent cap + re-rooting, unmodelled branch joins, and unanchored paginated wave tables lose branch ancestry, join targets, and abandoned-vs-joined status on real deep trees (`vtmux 01a1aaf6`, `modelbridge 019e8c05`) and wide waves (`tuicr 01a1c0c1`, `vtmux-upstream/review`).
EVIDENCE:
- `attempt-4-boring-lists.md` §Views & layout + §Data model: indent capped at 4 with destructive re-root; `ForkRow` has no join target/source fields; `WaveRow` has no `atTurn`/`branchId`; `Row` has no `⇠` join back-link field despite §Fork/split/join prose.
- `attempt-4-boring-lists.html` lines 104-108, 142-148: flattens `fk` and `wave` under thread `or` (detached from turns and from "Serving" tasks), mislabels `aiv` fork `01a1e95c` as `"active · joined ✔"`, and dumps ×77 waves into a 25-row paginated Peek table.
- Python scan of `~/.pi/agent/sessions/`: `vtmux 01a1aaf6` has 18 nested branch points (`max_bp_depth=18`, 21 leaves, 224 turns); `mural-graph 01a216a7` has `max_bp_depth=8` (9 leaves); `modelbridge 019e8c05` has nested `BP[3] e80587b5` inside non-active `BP[3] 143e9be5` plus real `branch_summary` join `f2496bcf` at `1a997b5e`.
- `mu sql --all` on `ops` and `delegate_calls`: `tuicr 01a1c0c1` has 25 waves / 222 calls (`panel-refute` ×60, `pr-panel-2` ×46, `panel` ×22); `vtmux-upstream/review` (×12) judges 8 distinct tasks; `scratch/graph-refute` (×10) judges 2 cross-ws tasks in `mural-graph`.
FIX: Add a fixed-width Git-log-style inline lane gutter (`│ ├─╮ │ ╯`) to the virtualized outline (especially in `f` fork view) to show arbitrary fork depth and nested/joined branches without hitting the 4-indent cap; add `parentBranchId` + `joinedAt: { turnId, summaryNodeId? }` to `ForkRow` so joined branches render an explicit merge rail separate from collapsed abandoned dead ends; and anchor `WaveRow` to its dispatching `{ atTurn, branchId }` with grouping by judged task + bidirectional hover/select highlighting between wave rows, settlement turns, and judged `TaskRow`s.


## delegate_refute-c4d-vocab_9786ae47
**Refuted. The strongest failure is a concrete type collision with the existing UI, not a speculative objection to small icons.**

### Real-data counterexample
`mural-graph/attempt_4` currently has **five running checks** in `scratch`, wave **`graph-refute`**, called by **`pi:01a216a7-30ad-71c7-a551-ffc2af6e74de`**.

Following that task into mural’s existing thread DAG strip encounters **`⎇ checks:`**. Attempt 4 instead assigns **`◇` to checks** and **`⎇` to branch/fork points**. Thus, along the intended goal→task→thread loop, the same glyph denotes two different entity types. Colour, greyscale and larger rendering cannot resolve that semantic collision.

### Additional failures
- The HTML does not implement its promised verdict vocabulary. For the real `swayward-kdl-refactor` wave **`c1-refute`**—one confirmed and two refuted checks—`chkChips` produces identically shaped coloured diamonds followed by **1, 2, 0**, without `✓`, `✗` or `…`. Type remains identifiable as “check”, but state requires colour, remembered ordering or hover. This contradicts the advertised colour-independent glyph vocabulary.
- Refusal is unrepresented by that renderer, despite a real refused check in `crew-ladder/lease_smoke_local_base`, caller `pi:01a204b3-c900-77c5-8ff4-a0830c37d5a2`.
- Existing Next/Agents use printed kind, state and harness labels; Graph renders work and delegates through the same rounded card with printed `node.kind`. The proposed vocabulary is **not already shared**, and “Graph stays untouched” leaves that inconsistency intact.

VERDICT: attempt_4 REFUTED c4d-vocab: Existing ⎇ means checks as well as branches; the mock also drops the promised non-colour verdict glyphs.
EVIDENCE:
- `attempt-4-boring-lists.md:Summary / Visual vocabulary`: Graph stays untouched; checks=◇, forks=⎇; claims shared glyphs and greyscale survival.
- `mu sql --all` joining `delegate_calls`, `tasks`, `workstreams`: `mural-graph/attempt_4` has 5 running checks in `scratch/graph-refute`, caller `pi:01a216a7-30ad-71c7-a551-ffc2af6e74de`.
- `src/client/components/Breadcrumb.tsx:183`: `⎇ checks:`; `WorkNodeCard.tsx:190` and `BranchSwitcher.tsx:52` also use ⎇ for branches.
- `attempt-4-boring-lists.html:chkChips`: actual execution emits three empty coloured diamonds and numbers; no ✓/✗/…/⊘. SQL confirms `c1-refute` has 1 CONFIRMED, 2 REFUTED, and crew-ladder has a refused check.
- `src/client/components/Badges.tsx:KindBadge`, `AgentsView.tsx:row rendering`, `WorkNodeCard.tsx:WorkNodeCardBody`: existing vocabulary uses printed labels, not the proposed shared type glyphs.
FIX: Keep the layouts, but adopt one canonical glyph mapping across Goal/Next/Agents/Graph: reserve ⎇ exclusively for forks, change `⎇ checks:` to ◇, add the same type marks beside existing labels, and print ✓/✗/…/⊘ inside or beside every check diamond rather than relying on hue or position.


## delegate_refute-c4e-honesty_7a990735
The claim is **false** on both halves: `attempt-4` mixes unattributed sessions, fabricated joins/verdicts, and unrelated lineage into its **exact** outline (outside `Probably`), and its own CSS and type model violate the "dashed = inferred only" / "never mixes with facts" invariant.

### Concrete counterexamples from real data

1. **Unattributed orchestrator & fabricated/misattributed waves in `mural-graph/graph_design` (`.html` lines 95–98 vs `mu sql`)**
   - `attempt-4-boring-lists.html` places `pi:01a216a7…` (`id:"or"`, `"Mural Web Frontend MVP"`) under the **exact** section `{g:"Threads that served this goal"}` (solid row, not in `Probably`), even though `.md` §Honesty & degradation states *"Work-task actor `mtrojer` shows as `you ○` with no thread link; we don't guess the orchestrator."*
   - In `mu sql`, every task creation/close on `mural-graph` (`task_0`, `graph_design`, `attempt_1..5`) and all 10 `agent.spawn` ops for `attempt-1..5` carry `actor='mtrojer'` (and `workstream.init` has `actor=NULL`). At the time `attempt_4` was authored (`2026-11-26T12:44Z`), `pi:01a216a7-30ad-71c7-a551-ffc2af6e74de` had **zero** exact ops or `delegate_calls` pointing at `mural-graph` (`delegate_graph-ground-truth_4470497f` lived in `scratch` with `record_workstream=NULL`; `attempt-1..5` were worker agents, not a wave — `wave "attempt-fanout"` (`id:"w1"`) has **0** rows in `ops`).
   - Nested as exact child `id:"w2"` under `pi:01a216a7…` is **`wave "docs-refute"`** (`size: 77, tally: [58,5,3], pruned: 11`). Real `mu sql` shows `docs-refute` is in workstream `scratch`, called by **`pi:01a17cf9-ad29-758b-b598-f7f45b693db5`** (not `pi:01a216a7…`), has **0** live rows in `delegate_calls` (all **77/77** are pruned, not 11), and has no link to `mural-graph`. Rendering `58✓ 5✗ 3…` invents 66 verdicts that do not survive pruning (`ground-truth.md §3`).

2. **Fabricated `joined ✔` / `abandoned` states and spliced `aiv` fork (`.md` §Data model / §Walkthrough step 3; `.html` lines 99–101)**
   - Both the `.md` walkthrough (line 61) and `.html` (`fk`/`fk1`/`fk2`) attach the real `/Users/mtrojer/aiv` fork (`01a1e942` → `01a1e95c`, from `2026-11-17`, 9 days earlier) directly under `pi:01a216a7…` on `mural-graph/graph_design` as exact evidence (and `.md:61` reverses the direction to `01a1e95c → 01a1e942`).
   - `fk1` displays `active · joined ✔` (`ForkRow.state: "joined"` in `.md:28`) and `fk2` marks parent `01a1e942` `abandoned` (strikethrough). Inspecting both JSONL files shows **no join record and no abandonment record** (`01a1e942` even continues for 5 entries after `12a6fb3c`). Moreover, `fk` labels `12a6fb3c` a `"user-prompt node"`, whereas in both JSONL files `12a6fb3c` is `type="message", role="assistant"` (parent `8d1dd0a3`, the user message).

3. **Dashed border leaks onto exact rows & schema encodes unverified attribution (`.html:34,79,103`; `.md:17,26–28,62,84`)**
   - `.html:34` sets `.th.closed{border-style:dashed}` while `.html:79` and `.md:7,80` promise *"Solid glyph = exact. Dashed + `~inferred` = heuristic, only in 'Probably'"*. Exact closed row `rm` (`pi:8cf4e600…`, outside `Probably` — which also uses remote `machine_id` `8cf4e600` as a session UUID and marks remote `martintrojer` as `actor: "you"`) renders with a **dashed** pill border.
   - `.md:26,53,84` maps OS-user `mtrojer` (actually orchestrator bash ops) and remote `martintrojer` (5,329 ops on `8cf4e600`) to `you ○` while dropping `NULL` (5,738 ops) and literal `user` (1,346 ops); `.md:17,62` claims `source: "spawner"` proves `"Fork → task it produced"` as an exact link even though `spawner` is agent-to-agent, ephemeral on close, and unexposed by `DashboardAgent` (`mu/src/dashboard-data.ts:147-162`).

VERDICT: attempt_4 REFUTED c4e-honesty: Both the mockup/walkthrough and spec mix unattributed sessions, fabricated joins/verdicts, and dashed exact glyphs into factual sections.
EVIDENCE:
- `attempt-4-boring-lists.html:95-98` vs `mu sql`: puts unattributed `pi:01a216a7…` + nonexistent wave `attempt-fanout` (0 rows in `ops`) + `scratch` wave `docs-refute` (caller `pi:01a17cf9-ad29-758b-b598-f7f45b693db5`, 0/77 live in `delegate_calls`) under exact `"Threads that served this goal"`.
- `attempt-4-boring-lists.md:28,61` & `.html:99-101` vs JSONL (`01a1e942`/`01a1e95c`): splices `/Users/mtrojer/aiv` fork (direction inverted in `.md:61`), mislabels assistant entry `12a6fb3c` as a user prompt, and fabricates `joined ✔` and `abandoned` states absent from JSONL/`mu`.
- `attempt-4-boring-lists.html:34,79,103`: `.th.closed{border-style:dashed}` renders exact closed threads (e.g. `rm`, which also uses machine_id `8cf4e600` as a pi UUID) with dashed borders, breaking `dashed = inferred only in Probably`.
- `attempt-4-boring-lists.md:17,26,62,84` & `mu/src/dashboard-data.ts:147-162`: collapses OS-user/remote/NULL actors into `you ○` and cites `spawner` as an exact fork→task link despite `DashboardAgent` not exposing `spawner`.
FIX: Reserve dashed styling strictly for inferred rows (use hollow/muted solid for `.th.closed`); remove `joined`/`abandoned` from `ForkRow.state` (use `active | inactive` unless backed by an explicit record) and store exact fork `originEntryId` separately from display prompt; replace `you/agent/daemon` with `ground-truth.md §2`'s actor kinds and drop `spawner` as a task-provenance edge; rebuild the walkthrough/mockup using only verifiable exact links for `mural-graph/graph_design` (moving unattributed `pi:01a216a7…` to an explicitly unlinked/bookmark section and separating `aiv` and `scratch/docs-refute` into their own real goals with `77 pruned`).

