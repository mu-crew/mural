# Spike 2 — Real-data DAG layout (dagre vs ELK)

**Task:** `mural-mvp/spike_2_dag_layout` · **Date:** 2026-11-26 · **Host:** local macOS, Node v26.13.1
**Packages measured:** `@dagrejs/dagre@3.1.4` (+ `@dagrejs/graphlib@4.0.8`), `elkjs@0.12.2` (`elk.bundled.js`, main thread, no worker).
**Scope caveat (read first):** this spike measured layout *numerically* in Node. I did **not** build the throwaway Vite page, so there are no screenshots, no visual readability judgement, and no live `/` search or drill-in test. Search and drill-in below are a computed check plus a design, not a tested UI. "Readability" is proxied by edge crossings, aspect ratio, overlaps and canvas size.
npm was unreachable (503), so the packages were fetched from jsDelivr into `/tmp/bench`. Nothing was added to this repo's dependencies.

## 1. Fixtures

Exported with read-only `mu sql` (`tasks` joined to `workstreams`, plus `task_edges`). `task_edges.from_task_id` blocks `to_task_id`. No cross-workstream edges exist in either set (checked).

| Fixture | Tasks | `blocks` edges | Connected comps | Singletons | Nodes with fan-in ≥2 (diamond joins) | Max fan-in / fan-out | Longest chain | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fixtures/crew-dogfood.json` | 39 | 41 | 5 (sizes 32,4,1,1,1) | 3 | 2 | 31 / 2 | n/a | 34 closed work, 4 open work, 1 open human |
| `fixtures/antony-lanes.json` | 100 | 91 | 41 (sizes 60 + 40 singletons) | 40 | 15 | 7 / 21 | 14 | 78 closed work, 11 closed human, 7 closed delegate, 4 open human |

Findings that shape the design:
- Both workstreams are mostly **closed** (5 of 39 and 4 of 100 are open). The collapsed-closed toggle is the main readability lever, not the engine.
- Each has one **umbrella** node. `dogfood` has fan-in 31 and `task_0` has fan-out 21. Layered layouts put all of an umbrella's neighbours in one rank, which makes the canvas very wide.
- `antony-lanes` has 40 isolated nodes (40% of the graph) plus one 60-node component.
- Only `crew-dogfood` has real open work with edges (3 edges touch open nodes). The 4 open nodes in `antony-lanes` are all isolated `human_needed` tasks, so its collapsed view has no edges.

## 2. Benchmark method

Node card 260×96 px (width per task; height was my assumption for the 3-line card). Spacing: `nodesep` 40, `ranksep` 70. Direction top→bottom. Cold = first call; median = 15 warm runs. Crossings = pairs of edges, not sharing an endpoint, whose polylines intersect (dagre edge `points`, ELK `bendPoints`). Overlaps = card rectangles that intersect (0 everywhere). Aspect = width/height of the bounding box. ELK options: `layered`, `DOWN`, `separateConnectedComponents=true`, `elk.spacing.componentComponent=80`, `edgeRouting=POLYLINE`, network-simplex placement.

Scripts and raw output: `docs/spikes/spike-2-bench/` (`bench.cjs`, `pack.cjs`, `umbrella.cjs`, `bench-output.txt`). Run with `NODE_PATH=<dir with the two packages>`. `bench.cjs` includes a random synthetic-DAG section, so its last three lines vary between runs. My first run of `bench.cjs` crashed with an ELK stack dump; the rerun passed. I did not find the cause; the synthetic generator is the likely trigger.

## 3. Results

### 3a. Full graph, stock engines (all tasks, all edges)

| Fixture | Engine | Cold ms | Median ms | Canvas (px) | Aspect | Crossings |
| --- | --- | --- | --- | --- | --- | --- |
| crew-dogfood (39/41) | dagre | 12.2 | 4.7 | 8830×428 | 20.6 | 1 |
| crew-dogfood | ELK | 51.8 | 10.8 | 7027×1070 | 6.6 | 0 |
| antony-lanes (100/91) | dagre | 17.9 | 17.2 | 20260×2254 | 9.0 | 44 |
| antony-lanes | ELK | 118.7 | 87.8 | 7740×3600 | 2.2 | 20 |

- dagre is about 2.5× (39 nodes) to 5× (100 nodes) faster, but lays all components side by side in one strip: aspect 9–21, which is unusable without fit-to-view shrinking cards to specks.
- ELK packs components (aspect 2.2–6.6) and has fewer crossings, but costs about 90 ms at 100 nodes, and 119 ms cold.
- Nothing overlaps in either engine, so 260 px cards are handled by both.

### 3b. dagre tuning on antony-lanes (100 nodes)

| Variant | ms | Canvas | Crossings |
| --- | --- | --- | --- |
| dagre `network-simplex` (default) | 15.8 | 20260×2254 | 44 |
| dagre `tight-tree` | 15.8 | 20590×2254 | 40 |
| dagre `longest-path` | 18.9 | 22080×2254 | 57 |

The ranker barely changes width. Crossings stay at 40–57.

### 3c. ELK tuning on antony-lanes

| Variant | ms | Canvas | Aspect | Crossings |
| --- | --- | --- | --- | --- |
| POLYLINE + NETWORK_SIMPLEX | 85 | 7740×3600 | 2.15 | 20 |
| ORTHOGONAL + NETWORK_SIMPLEX | 94 | 6930×2686 | 2.58 | 20 |
| SPLINES + NETWORK_SIMPLEX | 95 | 6930×2680 | 2.59 | 32 |
| POLYLINE + BRANDES_KOEPF | 35 | 8420×3677 | 2.29 | 20 |
| POLYLINE + LINEAR_SEGMENTS | 44 | 7740×3489 | 2.22 | 20 |

ELK's best speed setting (Brandes-Köpf) halves its time at the same crossings, but it stays slower than dagre.

### 3d. dagre + my own component packing + umbrella edge handling

Two changes outside the engine, both cheap:
1. **Per-component layout + shelf packing:** run dagre on each connected component, sort components by area, place them left to right in rows up to `sqrt(totalArea × 1.6)` wide with an 60 px gap.
2. **Umbrella handling:** nodes with fan-in or fan-out ≥ 8 (`dogfood`, `task_0`) keep their card, but their edges are not fed to the layout. They show as a badge ("blocked by 31" / "blocks 21") plus on-demand edge highlighting on hover or select.

| Fixture | Setup | Median ms | Canvas | Aspect | Crossings |
| --- | --- | --- | --- | --- | --- |
| crew-dogfood | dagre + shelf pack | 4.7 | 7360×750 | 9.8 | 0 |
| crew-dogfood | dagre + shelf pack + umbrella dropped | 3.4 | **1540×1364** | **1.13** | 0 |
| antony-lanes | dagre + shelf pack | 17–19 | 9620×2566 | 3.75 | 46 |
| antony-lanes | dagre + shelf pack + umbrella dropped | 12.1 | **4100×2878** | **1.42** | **19** |

With both changes, dagre matches ELK's crossings (19 vs 20), beats it on aspect, and runs about 7× faster on the 100-node graph (12 ms vs 85 ms). The umbrella edges removed were 31 of 41 edges (`crew-dogfood`) and 21 of 91 (`antony-lanes`).
Caveat: 19 vs 20 crossings are on different edge sets (dagre dropped 21 edges; ELK kept all 91), so this is not a like-for-like comparison. I did not run ELK with umbrella edges dropped.

### 3e. Collapsed closed tasks (open nodes + 1-hop closed context)

| Fixture | Nodes shown | Edges | Layout ms | Canvas |
| --- | --- | --- | --- | --- |
| crew-dogfood | 5 | 3 | 0.6 | 860×418 (aspect 2.06) |
| antony-lanes | 4 | 0 | 0.2 | 260×564 |

The collapsed view is effectively instant on either engine. In the collapsed view with 1-hop context, `crew-dogfood` still shows its 3 open-work edges.

### 3f. Scale probe (synthetic random DAG, 1 run each, non-repeatable)

| Nodes | dagre ms | ELK ms |
| --- | --- | --- |
| 200 | 45 | 139 |
| 400 | 143 | 424 |
| 800 | 341 | 1585 |

Only a rough guide: dagre is 3–5× faster, and ELK at 800 nodes would need a Web Worker.

### 3g. `/` search highlight-and-pan (computed check only)

Substring match over `id + title + status` on the 100-node fixture: 6 hits for "lane" in 0.02 ms. Pan target = card centre `(x + 130, y + 48)` from the layout positions (e.g. `(4040, 48)` for the first hit). Layout-independent; nothing here depends on the engine. Not tested in a rendered canvas (no React Flow viewport call, no dimming).

## 4. Recommendation for `mvp_ui_graph` (Milestone 1)

**Use `@dagrejs/dagre` (v3.x), not ELK, with per-component packing and umbrella handling.**

Why:
- Speed: 3–17 ms for 40–100 nodes, 3–5× faster than ELK (no worker needed), so relayout on each `latestSeq` change is fine.
- Quality: once the width problems are handled, crossings equal ELK's (19 vs 20; see the caveat in 3d) and the aspect ratio is better.
- Simplicity: sync API, ~36 KB vs ELK's 1.6 MB bundle.
- Keep ELK as the fallback behind the same `layout(graph) → positions` interface. Switch if we hit >300 open nodes with heavy crossings or need orthogonal routing. Use `elk.layered` + `BRANDES_KOEPF`, `separateConnectedComponents`, and a Worker.

### Configuration

| Setting | Value |
| --- | --- |
| Node size | 260 × 96 (card with title ×2 lines, status/owner, `unblocks N`, check tally, `⎇ N`). Tune height once the card is real; width stays 260 |
| `rankdir` | `TB` |
| `nodesep` / `ranksep` | 40 / 70 |
| `ranker` | `network-simplex` (default; `tight-tree` gave 40 vs 44 crossings, not worth switching) |
| Components | Layout each connected component separately, shelf-pack in rows to a target aspect of 1.6 (`maxW = sqrt(Σ(w+60)(h+60) × 1.6)`, 60 px gap) |
| Umbrella rule | fan-in or fan-out ≥ 8 → exclude its edges from layout; show badge; draw its edges only when hovered or selected |
| Isolated nodes | Packed like any 1-node component (appear as a tail of rows) |
| Edge routing | dagre `points` as a polyline/bezier in React Flow (custom edge); `judges` edges excluded from layout and drawn only on demand |
| Relayout trigger | Only when node set / edge set / collapse toggle changes (key on `latestSeq`); memoize positions per `workstream+closed` |

### Transitive `unblocksCount` algorithm

Per node, DFS/BFS over `blocks` edges from the node with a `seen` set that starts with the node itself. Count each reached node whose status is not `CLOSED`, but continue through closed nodes. O(V·(V+E)), trivial at 100 nodes. Properties, checked on small cases:
- Diamond `a→b,c→d`, all open: `a=3` (d counted once), `b=1`, `c=1`, `d=0`.
- Closed intermediate `a→b(closed)→d`: `a=1`, so closed tasks do not hide open work behind them.
- Cycle `a⇄b`: terminates (`a=1`, `b=1`) thanks to the `seen` set.
Real data: the largest value in `crew-dogfood` is 1 and `antony-lanes` has none, because almost everything is closed. Showing `unblocks N` only when N>0 avoids noise. The spec's Vitest cases (diamond, cycle guard) should be ported from the cases above.

### Collapsed-closed toggle

- Default: **on** (closed hidden). Show all open/active nodes plus the 1-hop closed neighbours as muted context (as in 3e). Show a "+N closed" count chip.
- Toggle shows everything; closed cards render at reduced height (title only, no actions) and muted.
- The toggle drives the existing `GET /api/graphs/:workstream?closed=` parameter; layout runs client-side on the returned `WorkGraph`.
- Consequence: in the two real workstreams the default view is 4–5 nodes. The 100-node layout matters for the "show closed" and history views, so the packed layout must still be decent (it is: aspect 1.4).

### `/` search highlight-and-pan

`/` opens the fuzzy finder over id, title, owner, status, model and notes (`Cmd+K` shares the index). While typing, non-matching cards get `opacity-30`, matches get a highlight ring. `Enter` / `↓` / `↑` cycle matches and call `setCenter(x + 130, y + 48, { zoom: max(current, 0.9), duration: 250 })`. If matches are hidden by the collapse toggle, auto-enable "show closed" for the search session. `Esc` clears dimming and restores the previous viewport. (Design; not exercised in a browser.)

### Macro DAG → Micro `/tree` drill-in interaction

Not prototyped; this is the proposed interaction.
1. Card shows a `⎇ N` pill only when `branchCount > 1`. Single-click selects (highlights upstream/downstream edges, including umbrella edges); `j/k` + arrows move selection spatially.
2. `Enter` (or double-click) on a card with a live `SessionBinding` opens the **Thread** view in the full-width slot, URL `#/thread/<sessionKey>`, with the breadcrumb `workstream › upstream › current › unblocks N`. Cards with no session open sessionless Task Detail instead.
3. Clicking the `⎇ N` pill (or `b` when a card is selected) opens the Thread directly with the **branch switcher popover** already open, listing `BranchPoint`s and leaves. The active leaf is preselected; picking a historical leaf renders it read-only with the composer disabled and the banner from the spec.
4. `Esc` / breadcrumb click returns to the Graph with the **viewport and selection restored** (keep viewport + selection in view state, not in the URL), so drilling in and out never loses your place.
5. `Alt+↑/↓` in Thread jumps to the previous/next task along `blocks` (upstream/downstream), re-centring the Graph silently so Esc lands there.

## 5. Open items / not done

- No Vite prototype, screenshots or React Flow integration; visual readability (edge routing, curve style, card density) must be judged in `mvp_ui_graph`.
- Card height 96 px is an assumption; ELK/dagre layouts are linear in card size but the packing numbers shift if cards grow.
- Only two real workstreams were measured. Both are mostly closed; neither has a large *open* graph. The 792-task `crew-ladder` was not benchmarked.
- ELK was benchmarked on the main thread; in a browser it would use a Worker, adding message-passing overhead.
- The umbrella threshold (8) is tuned on two examples.
