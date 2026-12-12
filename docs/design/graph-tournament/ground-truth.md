# Ground truth for the thread↔task graph (measured 2026-11-26 ~12:10Z, mtrojer-mac)

**Method.** Everything here was read-only: `mu sql --all "<SELECT>"` (shortened to `Q"…"` below), plus Python scans of the JSONL files. The **turns** of a session are its user messages. A pi **branch point** is a node with two or more child user or `branch_summary` nodes, the same rule as `pi-jsonl.ts:249-258`, where toolResult and other non-node entries fold into their owner node. Percentiles are taken from the sorted list at index ⌊p·n⌋.

## 1. Sessions

| Source | Files | Turns p50 / p90 / p99 / max | 1-turn | Fork field: count, contents |
|---|---|---|---|---|
| pi `~/.pi/agent/sessions` | **4,226** (1.8 GB) | 1 / 6 / 69 / 254 (mean 4.1) | 3,117 (74%) | `parentSession`: **1**. An **absolute file path** with no turn field. |
| pi delegate sessions `~/.local/state/mu5/delegate-sessions/<ws>/<task>/` | **179** | 1 / 1 / – / 2 | – | 0 |
| Claude `~/.claude/projects` | 6 top-level + 3 `subagents/` sidechains | turns 1,1,1,1,2,35 | – | `forkedFrom` / `fork-context-ref`: **0** |
| Codex `~/.codex/sessions` | **95** | 1 / 8 / – / 409 (20 have zero turns) | 54 | `forked_from_id`: **1**, a UUID with no turn. `parent_thread_id`: 4, of which 3 are subagents (`source.subagent`, e.g. guardian). |

- **Commands:** `/tmp/pi_scan.py` reads every header plus a node tree per file. `/tmp/cc_scan.py` does the same for Claude and Codex (`session_meta`, plus `response_item` user messages that are not injected text).
- **pi bucket sizes:** 1 turn: 3,117; 2–5: 668; 6–20: 260; 21–50: 114; 51–100: 47; over 100: 20.
- **Last 30 days** (header ts ≥ 2026-10-27): 1,545 sessions; p50 1, p90 3, max 224; 1,231 have one turn; 65 have branches.
- **Where pi sessions run (cwd):** 1,090 in mu worktrees, 164 in tmp, 2,972 in repo dirs.
- **`/tree` branches:** **191 of 4,226 sessions (4.5%)** have a branch point, adding **469** extra branches in total.
  - Branch points per session: 1: 102, 2: 42, 3: 13, 4: 16, 5: 5, 6: 1, 7: 6, 8: 1, 9: 1, 10: 3, 18: 1.
  - The most heads at any one point is **4**.
  - The bushiest session is vtmux `01a1aaf6…`: 224 turns, 18 branch points, 20 extra branches.
  - `branch_summary` appears in 2 files, `label` in 0, `compaction` in 27.
  - Delegate sessions have 0 branches.
- **Correction (the pi fork turn is exactly derivable).** The one pi fork (`aiv/…01a1e95c` → `…01a1e942`) copies the parent's entry **ids**: 51 shared ids. The last shared id, `12a6fb3c` (an assistant entry), is the fork point, and the parent has 5 entries after it. The turn can therefore be found by id equality while both files exist, with no heuristics.

## 2. mu ops provenance

The ops table holds **85,456 rows / 45,840 groups**. Its oldest row is from 2026-10-28T09:38Z, so "last 30 days" is the whole table. It comes from 9 machine ids; the local one, `03c4887a`, has 45,350 rows.

**Actor kinds (rows):**

| Kind | Rows | % |
|---|---|---|
| OS user (`mtrojer` 28,056; `martintrojer` 5,329, a remote machine `8cf4e600`) | 33,385 | 39.1 |
| Agent names (≈2,740 distinct: worker-N, reviewer-N, delegate-*, merger…) | ≈25,415 | 29.7 |
| Daemons (`mu delegates prune` 5,185; `reaper` 4,918; `system` 3,220; `mu:close-notice` 96) | 13,419 | 15.7 |
| `pi:<session>` (83 distinct) | 6,153 | 7.2 |
| NULL | 5,738 | 6.7 |
| literal `user` (`mu log` prose with no intent, `mu/src/cli/log.ts:120`) | 1,346 | 1.6 |

**Per intent, in op groups.** Each verb call is one group: `Q"SELECT intent,count(*),… FROM (SELECT DISTINCT group_id,intent,<kind CASE> k FROM ops …) GROUP BY 1"`.

| Intent | Groups | pi | Agent | OS user | NULL | Exact session today |
|---|---|---|---|---|---|---|
| task.add | 6,382 | 1,980 | 1,077 | 2,743 | 582 | **31.0%**, but these are only delegate (1,673) and human (307) tasks |
| …of which `kind=work` puts | 4,395 | **0** | 1,070 | 2,743 | 582 | **0%** |
| task.claim | 4,633 | 0 | 4,609 | 24 | 0 | 0% |
| task.close | 4,041 | 0 | 2,334 | 1,707 | 0 | 0% |
| task.block | 1,261 | 0 | 0 | 0 | 1,261 | 0% |
| delegate.register | 1,674 | 1,673 | 1 | 0 | 0 | 99.9% |
| agent.spawn | 3,084 | 0 | 1 | 3,077 | 0 | 0% |

- **Overall:** add, claim, close and block together tie exactly to a session in 1,980 of 16,317 groups, **12.1%**.
- **Why NULL and OS-user actors appear:**
  - The `task.block` / `unblock` / `reparent` calls pass no actor (`mu/src/tasks/edges.ts:277,356,424`).
  - So does one `task.add` path (`mu/src/tasks/edit.ts:63`).
  - `edit.ts:188` uses `noteAuthor`, which resolves through `resolveActorIdentity()` to `$MU_AGENT_NAME`, then `$USER` (`mu/src/tasks/claim.ts:460-466`).
- **What inference could add.** I matched agent name + workstream to the local worktree sessions whose [header ts, last entry ts] range covers the op time.
  - Ops with exactly one matching session: add **648**, claim **1,279**, close **1,560**.
  - Upper bounds with inference: add 41.2%, claim 27.6%, close 38.6%, block 0%.
  - The rest have no local session: remote, or delegate sessions that were pruned.
- **Live example.** In `vtmux-osc75xx`, one orchestrator (`pi:01a2172d…`) appears under two actors: 18 delegate adds are `pi:01a2172d`, but 40 work-task adds are `mtrojer`.
  - Its transcript has **11 bash calls containing 42 `mu task add`**, so one tool call can create many tasks.
  - It also has 26 assistant messages with parallel tool calls.
  - The same happens in `mural-graph`: all 7 adds and 1 close are by `mtrojer`, although they ran from `pi:01a216a7…`, whose transcript contains `mu workstream init mural-graph`.
- **Reader gap.** `listLogs`' `LogRow` has no task-key, session or anchor field (`mu/src/logs.ts:25-51`).

## 3. Delegates and waves

- **History** (`task.add` ops with `kind='delegate'`):
  - **1,675** delegates ever, from **79** caller sessions.
  - 1,674 have a `pi:<uuid>` actor; 87% (1,460) carry a wave label.
- **Waves**, grouped by (caller, ws, wave): **380**. Sizes:
  - p50 **2**, p90 **8**, max **77** (scratch/`docs-refute`), mean 3.84.
  - 170 singletons; 89 have 5 or more delegates; 30 have 10 or more.
- **Delegates per caller session:** p50 7, p90 49, max 222.
- **Live table** (`delegate_calls`, 186 rows, 2026-11-09 to now):
  - States: done 170, failed 9, cancelled 3, running 3, refused 1.
  - 8 callers, **all `pi:<uuid>`, and 8 of 8 equal a local pi session header id**.
- **Do pi actor ids resolve to local files?** Across all ops, 49 of 83 do:
  - local machine: 40 of 41 (the miss is the fake `pi:worker-3-smoke-ssh`);
  - `7a32d117`: 12 of 13;
  - remote `8cf4e600`: **0 of 28**;
  - `f41694f4`: 0 of 4.
- **Cross-workstream records:** 157 of the 186 live rows have a record target. **Only 2 of 157 (1.3%)** point at another workstream: scratch→mural-020 and scratch→mural-021. 29 have no record.
- **`judges` is not a stored edge.** No rows in `task_edges` touch a delegate task (0 of 186); the judge link lives only in `delegate_calls.record_*`.
- **Correction.** The critique's "cross-ws delegates are dropped" is already handled in `src/server/adapters/mu.ts:239-245` (the `foreign` filter).
- **History is pruned.** There are 5,185 `delegate.prune` ops; about 89% of the 1,675 delegates have neither a call row nor a session file today. Wave membership and caller survive only in the ops payloads and actors; record targets do not survive.

## 4. Workstream scale

| Metric | p50 | p90 | Max |
|---|---|---|---|
| Tasks per ws, live `tasks` table (62 ws incl. torn down; 5,451 tasks) | 34 | 174 | 787 (crew-ladder) |
| Task keys ever per ws (ops, 57 ws) | 39 | 204 | 1,823 (scratch) |
| `blocks` edges per ws (6,156 total, **0 cross-ws**) | 32 | 255 | 1,400 (crew-ladder) |
| Longest path, in nodes | 5 | 14 | 22 (crew-ut-plugins); crew-ladder 20 |
| Distinct agent names per ws (`agent.spawn` ops, 44 ws) | 17 | 97 | 1,114 (scratch, 1,109 `delegate-*`) |
| Spawns per ws | 19 | 181 | 1,243 |
| Sessions per agent worktree dir (505 dirs) | 1 | 3 | 90 (crew-ladder/reviewer-1) |

- Max in-degree is **357** and max out-degree is **147**.
- The 300-sessions-per-workstream target is already exceeded: crew-ladder has 376 worktree sessions across 18 agent names. Next are tuicr-fix848 (143 sessions / 69 names) and crew-hill2 (102 / 92).
- Harness mix of spawns: pi 3,034, cursor-agent 41, other 9.

## 5. Identity in mural today

The session key is `sessionKey = base64url(JSON[host_id??"local", server, paneId, pane.pi_session??""])` (`src/server/projector.ts:421-424`, encoder at `:201-202`).

- **The fourth element is murmur's `pi_session`, which is the session title, not a UUID.** Live `murmur status --json` shows e.g. `%252 → "Mural Web Frontend MVP"`.
- For mu-managed panes `pi_session` is null, so the key is a pure pane key. The file then comes from mu ctl `sessionFile` (`projector.ts:429`; `mu/src/dashboard-data.ts:161`).
- For standalone panes the UUID match fails on a title, and lookup falls back to a title index over the 80 newest files (`projector.ts:213-297`).

| Drift | Effect | Live example |
|---|---|---|
| Rename | The key changes, so one session splits into two | Pane %252, file `01a216a7…` (the caller of this delegate): `Brainstorm Web Frontend For Mu Crew` → `Mural Web Frontend MVP`. Also %0 and %20. 191 of 1,145 titled files were renamed. |
| Title collision | The newest file by mtime wins | 35 final titles are shared by 131 files (`Reply With Exactly OK` ×29) |
| `--fresh` | The key's session element is `""`, so successive sessions merge under one pane key | `vtmux-osc75xx/worker-1`, pane %373: spawned 10:36:42 (session `01a2176d…`), `agent send mode=fresh` at 10:44:58 (session `01a21775…`), closed 10:47:16. 295 fresh sends in ops; 137 of 505 agent dirs hold more than one session. |
| Closed pane | No binding is built (bindings come only from live mu agents and murmur panes, `projector.ts:470-515`) | The `agents` table has 4 rows now. vtmux-osc75xx has 15 worker session dirs on disk but only 1 is reachable; crew-ladder has 376 sessions and 0 live. |
| Delegates | Session files outside `~/.pi` are not searched by `resolve.ts:39-45` or the default resolver | Reachable only while live, through mu `sessionFile` |
| Spawner | Exact but ephemeral | `worker-15.spawner = pi:01a2172d…` (pane %360). The row is deleted on close, `DashboardAgent` doesn't expose it, and `agent.spawn` ops carry `mtrojer`. |

## 6. Data available for a "goal" today, with no upstream change

| | Pinned task subtree | Pinned session lineage |
|---|---|---|
| Structure | Exact: tasks and `blocks` edges, never cross-ws. mu already has a **`goals` view** (open tasks that block nothing): 250 rows, but **229 of 232 work goals have no blockers**. Only `aiv-blog/blog-p0` (85 direct blockers, transitive max 87), `vtmux-osc75xx/osc75xx` (39) and `mural-graph/graph_design` (6) have subtrees. | Exact: the in-session tree (branches). Fork parent: pi path, 1 case, turn derivable by shared ids; Codex id, 1 case; Claude id+uuid, 0 cases. Codex subagents: `parent_thread_id`, 3 cases. |
| Who touched it | Note authors; ops actors per verb (exact only for delegate and human adds); the live owner's pane | Delegates called: exact (`caller`, 186 live rows; 1,675 historical through ops, with wave labels) |
| Judging | `delegate_calls.record_*` (live rows only) | The same rows, reached from the caller side |
| Threads behind it | A live owner's sessionFile. Closed owners only by inference from worktree cwd plus a time window. | Spawned workers: `agents.spawner`, live only. Work tasks the session created: **none exact** (attributed to `$USER`). |
| Turn level | None | Only the fork point (pi, Claude) |

## Implications for the design

- **A goal should be a pinned task (the subtree is the track), and session lineage should hang off it.** Today task structure is the only exact, durable, non-empty graph. Session-to-session links exist in 1 pi fork, 0 Claude forks, 1 Codex fork, and live spawners only. Most `goals`-view rows are isolated tasks, so a goal picker must surface the few rows that have subtrees, or umbrellas.
- **Session identity must be `<harness>:<uuid>` now, not later.** The current key embeds a title, which splits on rename (191 of 1,145 titled files were renamed), and a pane, which merges on `--fresh` (295 sends) and vanishes on close. Closed and delegate sessions (`delegate-sessions/…`) need on-disk resolution by uuid or path.
- **The only exact session↔task links today are delegate calls and human needs; work tasks have none** (0% of add, claim, close and block are session-exact). Until mu stamps `actorSession` on ops, the useful v0.3 overlay is: orchestrator session → wave → delegate → judged task. The wave node is the main fan-out case: 380 waves, p90 8, max 77. Avoid heuristics: the worker-name × time-window join reaches only 28–41% and depends on local disk.
- **Design for the scale that already exists.** That means 300+ sessions per workstream, and task DAGs up to 787 tasks, 1,400 edges, depth 22 and in-degree 357. Delegate history is pruned about 9:1, so the graph must degrade to "wave of N, details pruned" rather than show missing nodes.
- **Forks are rare but cheap to get exactly.** The pi fork turn = last shared entry id; Claude carries `messageUuid`; Codex has only the parent id. `/tree` branches are rare too: 4.5% of sessions, at most 4 heads at one point. Render forks and branches exactly where they exist, keyed on user-prompt nodes, and don't invent lineage for the other 95%.
