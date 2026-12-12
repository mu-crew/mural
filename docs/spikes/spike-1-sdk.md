# Spike 1 — SDK & SQLite reality check

Date: 2026-11-26. Verdict: **PASS with caveats.** `@mu-crew/mu` 5.4.2 (`d3dbbed9`) and `@mu-crew/murmur` 2.6.0 (`77b4fdf`) import together in one Node v26.13.1 (ABI 147) process; zero better-sqlite3 / WAL / SQLITE_BUSY errors. Every read projection mural needs is exported from `"."`, but raw `blocks` edges need a per-task loop (no bulk edge reader), and the two SDKs differ in how their stores are opened.

Probe: `node spikes/spike-1-probe.mjs` (committed, read-only; mu opened `openDb({readonly:true})` on the live `~/.local/state/mu/mu.db`; murmur pointed at a temp **copy** of `~/.local/state/murmur2` via `MURMUR_STATE_DIR`, see gap 1).

## Executed probe output (verbatim, trimmed to the key lines)

```
node v26.13.1 abi 147
mu exports: 515 murmur exports: 73
murmur identity: mtrojer-mac
dashboard keys: caller,caller_scope,workstreams,tasks,edges,frontier,agents,log,next,next_source,human_needs,delegates,waves,attention
workstreams: 14 tasks: 311 edges(frontier): 355 agents: 6 attention: 20 human_needs: 0
murmur status counts: {"crashed":0,"error":0,"blocked":0,"done":0,"running":2,"waiting":0,"idle":6} panes: 14 peers: 2
listWorkstreams: aiv-blog,antony-lanes,crew-dogfood,crew-ladder,crew-placement,lhl-wmsweeps,mural-mvp,proofcert-align,scratch,swayward-rung2,swayward-rungs,tuicr-v030-sweep,vtmux-rungs,wm-proofcert
ws=mural-mvp listTasks(all)=18 closed=1 recentClosed(5)=1
raw blocks edges via getTaskEdges: 27 in 0.8ms; notes via listNotes: 21 in 0.7ms
sample TaskRow keys: name,workstreamName,workstreamId,title,status,substate,impact,effortDays,scored,dispatchHost,kind,wave,ownerName,ownerId,createdAt,updatedAt
glance pane=%332 state=undefined -> "\u001b[3m\u001b[38;2;150;160;164mThinking...\u001b[0m\n\n\u001b[48;2;37;65;49m\u001b[0m\n \u001b[1m\u001b[38;2;222;224;225m$ M=/Users/mtrojer/hacking/crew; se" 6.0ms
tick latencies (ms) [mu loadDashboard | murmur status | total]:
 #1: 57.7 | 16.5 | 74.1
 #2: 40.9 | 12.7 | 53.6
 #3: 39.9 | 13.3 | 53.2
 #4: 39.9 | 13.1 | 53.0
 #5: 39.1 | 17.8 | 56.9
loadDashboard scopeWorkstream=mural-mvp (ms): 3.8, 2.5, 8.7, 3.0, 3.0
status incl CLOSED -> tasks: 18 edges: 26
errors: none (no SQLITE_BUSY/locked/ABI errors)
```
Export presence (all `function`): mu `loadDashboard openDb listWorkstreams listTasks listRecentClosed getTaskEdges getTaskEdgesWithStatus listNotes selectTaskNotes latestSeq openHumanNeeds listDelegates getPrerequisites loadOpenTaskFrontier`; murmur `openStore status glance collect paneViews loadIdentity jumpToAgent StoreTooNewError`. Guessed bulk names `listEdges listBlocks listAllEdges getEdges listClosedTasks listTaskNotes` → `undefined` (do not exist).

## Latency (5 consecutive ticks, ms; live data: 14 workstreams, 311 open tasks, 355 frontier edges, 14 panes)

| tick | mu `loadDashboard` (unscoped) | murmur `status` | total |
| --- | --- | --- | --- |
| 1 | 57.7 | 16.5 | 74.1 |
| 2 | 40.9 | 12.7 | 53.6 |
| 3 | 39.9 | 13.3 | 53.2 |
| 4 | 39.9 | 13.1 | 53.0 |
| 5 | 39.1 | 17.8 | 56.9 |

- Tick #1 is warm-up (74 ms total); steady state ≈ **53–57 ms** (mu ≈ 39–41, murmur ≈ 13–18).
- That is **3–4× the spec's "~5–15ms" estimate** for the unscoped dashboard (it reads every workstream's tasks/DAG). With `scopeWorkstream`: **2.5–8.7 ms** (see output). `glance` of a live local pane: ~5–6 ms (tmux capture; output contains ANSI SGR escapes → mural must strip/convert).
- Still well inside a 1 s tick budget; no action needed for MVP, but the projector should use `scopeWorkstream`/`activity:false` for the Graph's selected workstream and keep the unscoped read for `MuralSnapshot`.

## Exact signatures (from `dist/index.d.ts`)

### @mu-crew/mu
```ts
openDb(options?: OpenDbOptions): Db                 // OpenDbOptions.readonly?: boolean, .path?: string
loadDashboard(db: Db, opts: DashboardOptions): Promise<DashboardSnapshot>
  // DashboardOptions: { caller: string|null (required); workstream?; scopeWorkstream?: string|null; status?: readonly TaskStatus[]
  //   (default OPEN+IN_PROGRESS); text?; callers?; logLimit?; logWorkstream?; activity?: boolean; syncWarnings?; agentStates?; agentRuntimes? }
  // DashboardSnapshot keys: caller, caller_scope, workstreams, tasks, edges, frontier, agents, log, next, next_source,
  //   human_needs, delegates, waves, attention
listWorkstreams(db: Db): Promise<WorkstreamSummary[]>
listTasks(db: Db, workstream?: string, opts?: { status?, substate?, ownerId? }): TaskRow[]   // omitted status = ALL incl. CLOSED
listRecentClosed(db: Db, workstream: string, limit?: number): TaskRow[]
getTaskEdges(db: Db, taskLocalId: string, workstream: string): TaskEdges                       // one hop: { blockers, dependents } (names)
getTaskEdgesWithStatus(db: Db, taskLocalId: string, workstream: string): TaskEdgesWithStatus  // same, each { name, status, substate }
getPrerequisites(...)                                                                          // transitive blockers
listNotes(db: Db, taskLocalId: string, workstream: string, opts?: ListNotesOptions): TaskNoteRow[]
  // TaskNoteRow { n, kind, author, content, createdAt }
selectTaskNotes(db, taskLocalId, { workstream, all?, from?, ... }): SelectedNotes
latestSeq(db: Db, workstream?: string): number
listDelegates / listDelegatesOf / openHumanNeeds / loadOpenTaskFrontier   // also exported
```
### @mu-crew/murmur
```ts
openStore(): Store                                   // NO readonly option; uses dbPath() under stateDir()
loadIdentity(): NodeIdentity | null                  // status() requires it
status(store: Store, identity: NodeIdentity, now?, warm?, context?, options?): Status   // sync, no network
  // Status { counts, orchestrated_counts, panes: PaneView[], peers[] }
paneViews(store, identity, now?): PaneView[]
glance(store: Store, agent: PaneView, lines?: number, run?: GlanceRunner): string | null  // sync; local = tmux capture, remote = ssh
collect(store: Store, channel: Channel, now?, options?): Promise<CollectResult[]>          // async SSH peer refresh (channel = `ssh`)
jumpToAgent / StoreTooNewError / VERSION (also exported)
```

## Answers to the task's questions

| Needed by mural | Exported from `"."`? | How |
| --- | --- | --- |
| Dashboard projection (workstreams, agents, waves, attention, human_needs) | Yes | `loadDashboard` + types `DashboardSnapshot/Task/Edge/Attention/HumanNeed/Wave/Agent/Delegate` |
| Raw `blocks` edges | **Partly** — no bulk reader | Loop `getTaskEdges(db, id, ws)` per task (27 edges / 18 tasks in 0.7 ms) and dedupe `blocker→id`. `DashboardSnapshot.edges` is a *frontier tree* (`DashboardEdge` with depth/parent, 355 rows, capped by `FRONTIER_MAX_*`), not the raw edge set — don't use it for `WorkGraph`. |
| Closed tasks | Yes | `listTasks(db, ws, {status:"CLOSED"})`, `listRecentClosed`, or `loadDashboard({status:[...,"CLOSED"]})` (18 tasks / 26 edges incl. closed) |
| Task notes | Yes | `listNotes` / `selectTaskNotes` |
| `judges` edges / verdicts | Yes | `listDelegates`, `DashboardCall.judges` |
| murmur openStore/status/glance | Yes | as above |

## Gaps & workarounds

1. **`openStore()` is read-write.** It takes a reset lock, may migrate/rebuild the schema, and salvages peers (`store.ts`). There is no readonly flag. Consequences: (a) the probe used a temp copy of the state dir; (b) mural's murmur-adapter will, when running live, write to the real store like any murmur CLI (which is safe and supported — WAL, same code path as `murmur status`) but must be treated as a participant, not a pure reader. Do not open it concurrently from many short-lived calls; open once per server and reuse. Upstream ask: a `openStore({readonly:true})`.
2. **No bulk raw-edge reader** (above). Upstream ask: `listEdges(db, ws)`. Workaround is cheap (sub-ms).
3. **Public API but need a `Db`**: lower-level readers take the `Db` from `openDb`; use `{readonly:true}`. `Db` is `better-sqlite3`'s type; mural must not run SQL on it (spec rule) — only pass it to SDK functions.
4. **Tick cost** unscoped ≈ 40 ms vs spec's 5–15 ms (see Latency). Use `scopeWorkstream` for per-graph reads.
5. **`glance` returns ANSI** SGR sequences; strip or render before putting in `ConversationTree.fallbackGlance`.
6. **Engines differ**: mu `>=22.12 <27`, murmur `>=22.14`. mural's `>=22.14 <27` satisfies both (probe ran on Node 26, within range).
7. `loadDashboard` requires `caller` (pass `null` for a human shell).

## better-sqlite3 co-residency

- Each package resolves its **own copy**: mu → `better-sqlite3@13.0.3`, murmur → `13.0.2` (separate `node_modules`, each shipping `prebuilds/darwin-arm64.node`; loaded fine on Node 26 / ABI 147). Both native addons loaded in one process without error; two connections (mu readonly on mu.db, murmur on state.db) ticked 5× with no ABI, WAL, or lock errors, while live agents were concurrently writing mu.db (WAL mode).
- Separate DB files, so there is no cross-DB lock contention; mu reads are `readonly: true`.

## Packaging strategy

- **Local dev:** in mural's `package.json` use `"@mu-crew/mu": "link:../mu"` / `"@mu-crew/murmur": "link:../murmur"` (pnpm/npm link or `file:`) so `dist/` is consumed; require `npm run build` in each sibling first (probe imports `dist/index.js`). A `MURAL_CREW_DIR` override, as in the probe's `CREW`, is useful for scripts.
- **Published:** depend on caret ranges (`@mu-crew/mu ^5.4`, `@mu-crew/murmur ^2.6`) as regular `dependencies` (not bundled by tsup: mark both and `better-sqlite3` `external`) so npm dedupes better-sqlite3 where ranges overlap (`^13.0.2` ⊃ 13.0.3 → a single copy when installed from the registry). Pin peer-ish range and map `SchemaTooNewError` / `StoreTooNewError` to `version_mismatch` per spec.
- Never import `src/`; only the `"."` export. Everything above is reachable from it.
