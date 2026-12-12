# Ground truth: how fork, split, and join are actually used today (measured 2026-11-27 ~14:04Z, `mtrojer-mac`)

**Method & baseline.** Strictly read-only: `mu sql --all "<SELECT>"` (shortened to `Q"…"` below, pinned at `ops.seq <= 128687`, `2026-11-27T14:04:19.893Z`, `88,520` rows / `47,608` groups), `git --no-optional-locks`, and Python scans (`/tmp/fsj_sessions.py`, `/tmp/fsj_analyze_pi.py`, `/tmp/fsj_db.py`, `/tmp/fsj_del_lat_and_codemode.py`, `/tmp/fsj_git_worktrees.py`, `/tmp/fsj_verify_details.py`, `/tmp/fsj_final_check.py`). Percentiles take sorted index `⌊p·n⌋` (0-indexed). Node/branch definitions match `src/server/adapters/session/pi-jsonl.ts:289-413` and [`../graph-tournament/ground-truth.md`](../graph-tournament/ground-truth.md) (`GT1`, measured `2026-11-26 ~12:10Z`); unchanged `GT1` baselines are cited rather than re-derived.

---

## 1. Conversation forks

### 1.1 Corpus & delta since `GT1` (+25.9 h)

*Commands:* `python3 /tmp/fsj_sessions.py` + `python3 /tmp/fsj_analyze_pi.py` (scanning `~/.pi/agent/sessions/*/*.jsonl`, `~/.local/state/mu5/delegate-sessions/**/*.jsonl`, `~/.claude/projects/**/*.jsonl`, `~/.codex/sessions/**/*.jsonl`; `GT1` cutoff `ts >= 2026-11-26T12:10:00Z`).

| Corpus | Now (`GT1` → Δ) | User turns p50 / p90 / p99 / max | Cross-session fork links | In-session branch points |
|---|---|---|---|---|
| pi `~/.pi/agent/sessions` | **4,345** (`4,226` → **+119**; 1-turn: `3,204`, `73.7%`) | 1 / 6 / 69 / 254 (mean 4.08) | `parentSession`: **1** (**+0**); entry-ID copy pairs across all 4,345 files: **1** (**0** unrecorded file copies) | **196** files (`4.51%`, `191` → **+5**); **450** branch points; **495** extra arms (`469` → **+26**; **945** total arms). `branch_summary`: **2** files (**+0**); `label`: **0**; `compaction`: **28** (**+1**). |
| pi `~/.local/state/mu5/delegate-sessions` | **234** (`179` → **+55**) | 1 / 1 / 2 / 2 (mean 1.01) | **0** | **0** |
| Claude `~/.claude/projects` | **6** top-level + **3** `subagents/` (**+0**) | top-level: `1,1,1,1,2,31`; subagents: `1,1,1` | `forkedFrom` / `fork-context-ref`: **0** | `parentUuid` user sibling points: **0** |
| Codex `~/.codex/sessions` | **95** (**+0**; 0-turn: `20`, 1-turn: `54`) | 1 / 8 / 409 / 409 (mean 6.29) | `forked_from_id`: **1**; `parent_thread_id`: **4** (incl. the `forked_from_id` file). **Human forks: 0** (refining `GT1`: see §1.2). | `0` (linear rollout log) |

### 1.2 Cross-session forks (`/fork`, `--fork`, subagent lineage)

*Commands:* `python3 /tmp/fsj_sessions.py` (`parent_forks`, `shared_pairs_any`, `codex_forks`) + `python3 /tmp/fsj_analyze_pi.py` (`pi_fork_exact`, `codex_fork_details`).

- **pi (`1` of `4,345` = `0.023%`):** `aiv` parent `01a1e942…` → child `01a1e95c…` shares **51** non-session entry IDs; last shared entry is `12a6fb3c` (`assistant`, `2026-11-17T11:52:40.971Z`, after `5` user turns).
  - **Parent after `12a6fb3c`:** ran **1 user turn + 1 assistant turn** (`11:53:33Z–11:53:44Z`, plus `3` later `session_info`/`custom` bookkeeping lines = `5` entries) and stopped.
  - **Child after `12a6fb3c`:** opened `67s` after that aborted angle (`11:54:51Z`), first user turn at `11:56:00Z`, then continued for **89 user turns / 601 assistant nodes / 1,402 entries** over **3.16 days (`75.9 h`)**. Even the lone `/fork` on disk was a **1-turn rewind-and-replace**, not two concurrent explorations.
- **Codex (`0` human forks; `4` automated subagent threads):** Refining `GT1` §1, inspecting `session_meta.payload.source` on all `4` linked files shows **100% are subagent spawns**, never interactive user forks:
  - `01a1ab57…` (the sole `forked_from_id` = `parent_thread_id` = `01a1ab55…`): `source.subagent.thread_spawn` (`depth: 1`, `agent_path: "/root/count_files"`, `agent_nickname: "Dirac"`), ran `6` automated user messages / `7` assistant messages in **6.9 s**; parent (`8` total user turns) ran **2** further user turns afterward.
  - The other `3` `parent_thread_id` sessions all have `source.subagent.other = "guardian"` (`8` turns / `154.5 s`, `0` turns / `0.0 s`, `4` turns / `48.4 s`; parents had `0`, `23`, `0` subsequent user turns).

### 1.3 In-session `/tree` forks: abandoned vs continued

*Commands:* `python3 /tmp/fsj_analyze_pi.py` (`bp_patterns`, `bp_interleaved_count`, `*_arm_users`, `*_1turn_stops`, `inactive_lifespan_s`, `inactive_age_before_end_s`, `inactive_wall_age_days`) + `python3 /tmp/fsj_verify_details.py` (`interleaved_bps`, `branch_summary_sessions`).

Across `196` branched pi sessions there are **450 branch points** with **945 total arms** (`450` initial trunk arms `h_0` + **495** `/tree`-forked arms `h_{≥1}`; **447** arms on the path to the session's final `activeLeafId` vs **498** inactive arms):

- **Winning-arm pattern (`450` branch points):**
  - **Latest arm won (`h_{k-1}` holds `activeLeafId` — rewind-and-replace): `445 / 450` (`98.9%`)**.
  - **Returned to original trunk (`h_0` holds `activeLeafId`, chronologically interleaved): `2 / 450` (`0.44%`)** (`01a1aaf6…` bp `e527754e`: `1`-turn side dip then `61` trunk turns; `019ecac0…` bp `95319dc9`: `4`-turn side dip vs `9` trunk turns).
  - **Inside an already-abandoned outer branch: `3 / 450` (`0.67%`)**.
  - `branch_summary` ("summarize branch on return") was used in **2 / 196 (`1.0%`)** branched files (`019e8c05…`, `019ea645…`, `1` entry each).

| Arm class | `n` | User turns p50 / p90 / p99 / max (mean) | 1 turn | 2–5 turns | 6–20 turns | 21+ turns |
|---|---|---|---|---|---|---|
| Initial arm `h_0` (abandoned on rewind in 98.9%) | 450 | **1 / 1 / 4 / 61** (1.28) | 411 (`91.3%`) | 36 (`8.0%`) | 2 (`0.4%`) | 1 (`0.2%`) |
| Forked arm `h_{≥1}` | 495 | **14 / 81 / 187 / 234** (30.23) | 65 (`13.1%`) | 77 (`15.6%`) | 151 (`30.5%`) | 202 (`40.8%`) |
| **Active arm** (holds final `activeLeafId`) | 447 | **17 / 86 / 187 / 234** (33.30) | 24 (`5.4%`) | 70 (`15.7%`) | 152 (`34.0%`) | 201 (`45.0%`) |
| **Inactive (abandoned) arm** | 498 | **1 / 1 / 4 / 53** (1.31) | **452 (`90.8%`)** | 43 (`8.6%`) | 1 (`0.2%`) | 2 (`0.4%`) |

- **Why inactive arms are 1 turn (`411` abandoned 1-turn `h_0` arms; `65` 1-turn `h_{≥1}` arms):**
  - On abandoned 1-turn `h_0` arms, first assistant `stopReason` is **`aborted`: `319 / 411` (`77.6%`)** (user pressed `Esc` mid-stream and rewound via `/tree` to edit/re-prompt), **`toolUse`: `67` (`16.3%`)** (aborted mid-tool loop), `error`: `11` (`2.7%`), no assistant: `3` (`0.7%`), and **completed `stop`: only `11 / 411` (`2.7%`)**.
  - On 1-turn `h_{≥1}` arms (`65`): `toolUse` `30`, `aborted` `22`, `stop` `8`, no assistant `3`, `error` `2`.
- **Inactive branch lifespan & leaf age (`n = 498` inactive arms, `100%` rooted on `user` nodes):**
  - **Lifespan before abandonment (`arm_max_ts − arm_head_ts`):** **p50 = `5.86 s`, p90 = `49.42 s`, p99 = `609.2 s` (`10.2 m`), max = `85,803 s` (`23.8 h`)**. **459 / 498 (`92.2%`) live `≤ 60 s`** (`0 s`: `3`, `(0, 60 s]`: `456`, `(1 m, 10 m]`: `33`, `(10 m, 60 m]`: `4`, `> 60 m`: `2`).
  - **Leaf age at session end (`session_last_ts − arm_max_ts`):** **p50 = `93,152 s` (`25.9 h`), p90 = `1,370,130 s` (`15.9 d`), max = `2,585,844 s` (`29.9 d`)** — sessions stay open across days long after early prompt rewinds.
  - **Wall-clock leaf age at `2026-11-27T13:50Z`:** **p50 = `50.0 d`, p90 = `172.3 d`, max = `225.3 d`**.

---

## 2. Splits

### 2.1 Delegate waves & per-workstream split

*Commands:*
- `Q"SELECT seq, group_id, actor, substr(key,1,instr(key,'/')-1) ws, key, CASE WHEN json_valid(payload) THEN json_extract(payload,'$.wave') END wave, created_at FROM ops WHERE entity='task' AND op='put' AND intent='task.add' AND CASE WHEN json_valid(payload) THEN json_extract(payload,'$.kind') END='delegate'"` (`/tmp/fsj_db.py`)
- `Q"SELECT w.name AS delegate_ws, dc.record_workstream, w.name <> dc.record_workstream AS is_cross, count(*) AS n FROM delegate_calls dc JOIN tasks t ON t.id = dc.task_id JOIN workstreams w ON w.id = t.workstream_id WHERE dc.record_task IS NOT NULL GROUP BY 1, 2 ORDER BY n DESC"`
- `Q"SELECT substr(key,1,instr(key,'/')-1) ws, count(*) FROM ops WHERE entity='note' AND op='put' AND (CASE WHEN json_valid(payload) THEN json_extract(payload,'$.kind') END='verdict' OR CASE WHEN json_valid(payload) THEN json_extract(payload,'$.content') END LIKE 'REFUTER %') GROUP BY 1"` (`/tmp/fsj_db.py`)

- **Totals & delta vs `GT1`:** **1,792** delegates ever (`1,675` → **+117**) from **81** callers (`79` → **+2**); `1,791` have `pi:<uuid>` `actor`; **1,547 (`86.3%`)** carry a `wave` label (`245` unlabelled).
- **Waves `(actor, ws, wave)`:** **418** waves (`380` → **+38**). Size: **p50 = `2`, p90 = `8`, p99 = `28`, max = `77`** (`scratch/docs-refute`, mean `3.70`). Singletons: **191 (`45.7%`)**; size `≥ 2`: **227 (`54.3%`)**; `≥ 5`: **92 (`22.0%`)**; `≥ 10`: **32 (`7.7%`)**; `≥ 20`: **9 (`2.2%`)**.
- **Per workstream (execution vs target):**
  - *Execution workstream (`delegate` task key prefix, `20` ws):* **`scratch` holds `1,522 / 1,792` (`84.9%`) delegates and `287 / 418` (`68.7%`) waves** (size **p50 = `2`, p90 = `10`, p99 = `46`, max = `77`**, mean `4.59`). The remaining `270` delegates (`131` waves across `11` named ws) ran directly inside target workstreams: `swayward-open` (`44` calls, `36` waves, p50 `1` / p90 `2`), `swayward-kdl-refactor` (`44` calls, `32` waves, p50 `1` / max `11`), `vtmux-osc75xx` (`33` calls, `30` waves, p50 `1` / p90 `2`), `swayward-prs` (`23` calls, `6` waves, p50 `3` / p90 `12`), `swayward-bugs` (`22` calls, `5` waves, p50 `5` / p90 `8`), `tuicr-v030-sweep` (`21` calls, `5` waves, p50 `4` / p90 `6`), `vtmux-upstream` (`15` calls, `2` waves, max `12`), `crew-osc7501` (`12` calls, `5` waves, max `5`).
  - *Judged target workstream:* In live `delegate_calls` (**246** rows, **10** callers; `GT1` had `186` / `8`), **201 (`81.7%`)** have a `record_task` across `11` target workstreams (`45` unrecorded). **Cross-workstream judging (`delegate_ws <> record_workstream`) jumped `10.7×` since `GT1`: from `2 / 157` (`1.3%`) to `28 / 201` (`13.9%`)** (`scratch → crew-rex`: `27`, `scratch → mural-040`: `1`). Across all history, durable `REFUTER` / `kind='verdict'` notes (`859` note puts in `ops`) hit **36 target workstreams** at **p50 = `16`, p90 = `64`, p99 = `98`, max = `98`** notes/ws (top: `muzzle-review` `98`, `tuicr-fix848` `92`, `crew-lease` `81`, `crew-hill2` `64`, `crew-ut-plugins` `59`).

### 2.2 `mu_delegate` calls per caller session & per-turn fan-out

*Commands:* `python3 /tmp/fsj_db.py` (`delegates_ops.calls_per_caller`) + `python3 /tmp/fsj_del_lat_and_codemode.py` (`local_jsonl`).

- **Per caller session in `mu.db` (`n = 81` callers):** **p50 = `9`, p90 = `49`, p99 = `222`, max = `222`** (mean `22.12`; `GT1` p50 `7`).
- **Per local caller transcript (`n = 47` pi sessions with `call_id` toolResults, `1,073` calls):** **p50 = `16`, p90 = `67`, p99 = `96`, max = `96`** (mean `22.83`).
- **How splits are actually invoked — `codemode` vs direct `mu_delegate`:**
  - **548 / 1,073 (`51.1%`)** local calls are issued inside **`codemode` JS** (`Promise.all` / loops over `tools.mu_delegate(...)`), vs **525 / 1,073 (`48.9%`)** via direct `mu_delegate` `toolCall`s. (`src/server/adapters/session/pi-jsonl.ts:132-136` matches only `toolName === "mu_delegate"`, missing `callerTurnId` on all `548` `codemode`-launched calls.)
  - **Per-assistant-turn fan-out (`n = 693` assistant turns issuing delegates):** **p50 = `1`, p90 = `2`, p99 = `10`, max = `36`** (mean `1.55`): `1` call in `561` turns (`81.0%`), `2–4` in `108` (`15.6%`), `5–9` in `16` (`2.3%`), `10–19` in `6` (`0.9%`), `20+` in `2` (`0.3%`). Direct `mu_delegate` toolCalls never exceed **3** in one turn; **100% of single-turn fan-outs `≥ 4` (`24` turns) run through `codemode`**.

### 2.3 Tasks created per orchestrator session per hour (`task.add` bursts)

*Commands:*
- `python3 /tmp/fsj_analyze_pi.py` (`jsonl_task_adds`: regex `\bmu\s+task\s+add\b` over `bash` toolCalls across `4,345` pi files)
- `Q"SELECT seq, group_id, actor, actor_session, substr(key,1,instr(key,'/')-1) ws, key, created_at FROM ops WHERE seq <= 128687 AND entity='task' AND op='put' AND intent='task.add' AND CASE WHEN json_valid(payload) THEN json_extract(payload,'$.kind') END='work'"` (`/tmp/fsj_final_check.py`)

| Slice | Units (`n`) | p50 | p90 | p99 | Max | Mean / Notes |
|---|---|---|---|---|---|---|
| Local pi `bash` `mu task add` per **(session, clock-hour)** | `1,393` session-hrs (`534` sessions, `5,649` adds) | **3** | **9** | **21** | **38** | mean `4.06` adds / active session-hour |
| Local pi `bash` `mu task add` per **session lifetime** | `534` sessions | **3** | **22** | **125** | **294** | mean `10.58` |
| `mu task add` chained per **single `bash` toolCall** | `3,643` bash calls | **1** | **3** | **7** | **16** | **982 (`27.0%`)** chain `≥ 2` adds in one shell call |
| `mu.db` `work` `task.add` per **(workstream, clock-hour)** | `559` ws-hrs (`4,499` work adds; `GT1`: `4,395`) | **3** | **15** | **83** | **465** | mean `8.05` (`465` = bulk import/triage seeding) |
| `mu.db` `work` `task.add` **60-second bursts** (`Δt ≤ 60 s` in ws) | `1,251` bursts | **2** | **6** | **31** | **463** | `642` (`51.3%`) `≥ 2`; `185` (`14.8%`) `≥ 5`; `65` (`5.2%`) `≥ 10` |
| Post-v7 exact `(actor_session, clock-hour)` (`work` adds) | `5` session-hrs (`29` adds) | **5** | **10** | **10** | **10** | mean `5.80` |

### 2.4 Subtask trees (`reparent`, `blocks` edges, fan-in into goals)

*Commands:*
- `Q"SELECT intent, op, count(*) rows, count(DISTINCT group_id) groups FROM ops WHERE entity='edge' OR intent IN ('task.block','task.unblock','task.reparent') GROUP BY 1, 2"` (`/tmp/fsj_db.py`)
- `Q"SELECT id, workstream_id, local_id, status, substate, kind, created_at, updated_at FROM tasks"` + `Q"SELECT from_task_id, to_task_id FROM task_edges"` (`/tmp/fsj_db.py` `subtask_dag`)

- **How DAGs are wired (`ops` edge groups):** `3,423` `task.add` groups (`5,380` initial `--blocks` puts, **`72.4%`** of edge-creating groups), `1,273` `task.block` groups (`2,546` rows, **`26.9%`**), `194` `task.unblock` groups, and **only `37` `task.reparent` groups (`0.78%`, across just `4` workstreams)** — removing **p50 = `1`, p90 = `4`, max = `44`** edges and adding **p50 = `1`, p90 = `3`, max = `4`** edges per call. Subtask structure is almost entirely append-only (`add` + `block`), rarely refactored via `reparent`.
- **Live `work` task degrees (`4,470` `work` tasks, `6,318` `task_edges`, `0` cross-ws):**
  - Tasks with `≥ 1` blocker (`in_degree ≥ 1`, umbrellas/dependents): **1,633 / 4,470 (`36.5%`)**; `in_degree` **p50 = `1`, p90 = `6`, p99 = `53`, max = `357`** (mean `3.85`).
  - Tasks blocking `≥ 1` task (`out_degree ≥ 1`): **3,709 / 4,470 (`83.0%`)**; `out_degree` **p50 = `1`, p90 = `3`, p99 = `5`, max = `147`** (mean `1.69`).
- **Goal dependency cones (`761` `work` sinks with `out_degree = 0`):**
  - **631 / 761 (`82.9%`)** are isolated standalone tasks (`in_degree = 0`; in live non-torn-down `OPEN`/`IN_PROGRESS` workstreams, `230 / 234 = 98.3%` of open sinks are isolated, matching `GT1` §6's `229 / 232`).
  - **130 / 761 (`17.1%`)** are **composite goals** (`out_degree = 0, in_degree ≥ 1`; `107` `CLOSED`, `4` live open, `19` open in torn-down ws):
    - **Direct `blocks` fan-in (`in_degree`):** **p50 = `2`, p90 = `53`, p99 = `263`, max = `357`** (`crew-ladder/ladder`, mean `19.83`).
    - **Transitive blocker cone size:** **p50 = `5`, p90 = `87`, p99 = `395`, max = `677`** (mean `31.08`).
    - **Cone depth (longest blocker chain in edges):** **p50 = `2`, p90 = `8`, p99 = `19`, max = `21`** (mean `3.62`).
    - **Tree vs diamond DAG:** **65 / 130 (`50.0%`) are strict trees** (`edges == nodes − 1`) and **65 / 130 (`50.0%`) contain shared-blocker diamonds** (`edges > nodes − 1`) — including **10 / 10 of the largest goal cones** (`crew-ladder/ladder` `677` blockers / `1,327` edges / depth `19`; `vtmux-m1/m1` `395 / 753 / 13`; `tuicr-fix848/panel` `228 / 302 / 6`).

### 2.5 Agent spawns per session & per workstream

*Commands:* `Q"SELECT group_id, seq, actor, actor_session, key AS ws, payload FROM ops WHERE intent='agent.spawn'"` + `Q"SELECT state, count(*) FROM spawn_receipts GROUP BY 1"` (`/tmp/fsj_db.py`) + `python3 /tmp/fsj_analyze_pi.py` (`jsonl_agent_spawns`) + `python3 /tmp/fsj_verify_details.py` (`mu_next`).

- **Separating crew spawns from `scratch` delegates (`3,281` `agent.spawn` ops across `53` ws; `GT1` had `3,084` / `44`):**
  - **`scratch` delegate pane spawns:** **1,328 (`40.5%`)**.
  - **Non-`scratch` crew workstreams (`n = 52` ws, `1,953` spawns = `59.5%`):** spawns per crew workstream are **p50 = `15`, p90 = `83`, p99 = `315`, max = `315`** (mean `37.56`; vs `p50 = 15 / p90 = 98 / max = 1,328` when `scratch` is mixed in as in `GT1` §4). Distinct agent names per crew ws: **p50 = `10`, p90 = `81`, p99 = `238`, max = `238`** (`1,563` crew names total).
  - **Crew harness mix (`1,953` spawns):** `pi` **1,902 (`97.4%`)**, `cursor-agent` `41` (`2.1%`), `muse` `4`, `other` `3`, `claude` `1`, `codex` `1`, `pi_mule` `1`. (`spawn_receipts`: `1,875` `sent`, `10` `failed`, `1` `reserved`, `1` `unknown`.)
- **Spawns per orchestrator session:** Across **231** local pi sessions invoking `mu agent spawn` via `bash` (`2,771` spawns), per-session spawns are **p50 = `3`, p90 = `27`, p99 = `127`, max = `362`** (mean `12.0`). Only **10** sessions ever ran `mu next` (`24` calls total) — explicit `mu agent spawn` outnumbers `mu next` **115 : 1**.

---

## 3. Joins: how results come back today

### 3.1 Delegate & check verdicts (`CONFIRMED` / `REFUTED` / `UNVERIFIED`)

*Commands:*
- `Q"SELECT state, verdict, count(*) AS n FROM delegate_calls GROUP BY 1, 2 ORDER BY n DESC"` (`/tmp/fsj_final_check.py`)
- `Q"SELECT content FROM task_notes WHERE kind='verdict'"` + `ops` `entity='note'` `REFUTER %` / `kind='verdict'` (`/tmp/fsj_db.py`)
- `Q"SELECT id, checker, state, verdict FROM checks"` (`/tmp/fsj_db.py`)

| Store | Total rows | `CONFIRMED` | `REFUTED` | `UNVERIFIED` | Done / note with **no verdict label** | Failed / cancelled / running / refused |
|---|---|---|---|---|---|---|
| Live `delegate_calls` | **246** | **66** (`54.5%` of 121 labelled; `26.8%` of all) | **54** (`44.6%` / `22.0%`) | **1** (`0.8%` / `0.4%`) | **109** (`47.4%` of `230` `done`: open-ended research / tournament / helper runs) | `9` failed, `3` cancelled, `3` running, `1` refused (`16`, `6.5%`) |
| All-time `ops` verdict/`REFUTER` notes (`799` live in `task_notes`) | **859** | **423** (`63.7%` of 664 canonical; `49.2%` of all) | **239** (`36.0%` / `27.8%`) | **2** (`0.3%` / `0.2%`) | `111` `NO VERDICT LINE` (`12.9%`) + `29` custom/unparsed (`3.4%`) | `55` `no verdict (empty/died/error)` (`6.4%`) |
| `checks` table (`27` codex, `10` pi, `6` claude) | **43** (`43` answered, `0` open) | **23** (`53.5%`) | **8** (`18.6%`) | **12** (`27.9%`) | `0` | `0` |

### 3.2 Settled-delegate returns into caller sessions (pi JSONL)

*Commands:* `python3 /tmp/fsj_del_lat_and_codemode.py` (`local_jsonl.delivery_breakdown_of_issued`, `custom_message_totals`) + `python3 /tmp/fsj_analyze_pi.py` (`calls_per_settle_entry`, `sessions_reading_del_via_bash`).

- **Custom-message volume across `4,345` pi files:**
  - `customType == "mu-keep-driving"`: **1,663** entries — **510 (`30.7%`)** deliver `Delegate answer:` / wave results (**422** formatted as `Wave <name>: …` summaries), **72 (`4.3%`)** are `[mu] settle: a newer mu wait of this session began` superseded notices, and the rest are worker/close nudges.
  - `customType == "mu-delegate"`: **737** entries — **665** legacy pre-settle direct `Delegate scratch/… finished` bodies, **19** modern wakes (`details.calls`), and **53** `"Interrupted: N delegate answers recorded but not shown"` `Esc`-dropped wake notices.
  - `branch_summary` carrying a `call_id`: **0**. Manual `bash` reads (`mu delegates …` / `mu task notes delegate_…`): **214** calls across **58** sessions.
- **Return fate of the `1,073` `call_id`-bearing calls issued in local pi sessions:**
  - **Settled into caller transcript (`mu-keep-driving`): `751 / 1,073` (`70.0%`)** (including `55` calls first caught in an `Interrupted` dropped wake and later recovered by a subsequent settle).
  - **Wake-only (`mu-delegate` `details.calls`, no subsequent settle entry): `39 / 1,073` (`3.6%`)**.
  - **Never returned to caller transcript: `283 / 1,073` (`26.4%`)** — of which **148 (`52.3%` of unreturned)** appear in an `"Interrupted … not shown"` `Esc`-dropped wake where the caller session ended before settling again.
- **Batching per settle delivery entry (`n = 671` entries delivering `≥ 1` call ID):** **p50 = `1`, p90 = `7`, p99 = `27`, max = `45`** calls settled in one message (mean `2.96`).

### 3.3 Tasks closed with evidence & `ACCEPT:` / `VERDICT:` note conventions

*Commands:*
- `Q"SELECT t.substate, count(*) closed_work_tasks, sum(EXISTS(SELECT 1 FROM task_notes n WHERE n.task_id=t.id AND n.kind='close')) has_close_kind_note, sum(EXISTS(SELECT 1 FROM task_notes n WHERE n.task_id=t.id AND n.kind='report')) has_report_note, sum(EXISTS(SELECT 1 FROM task_notes n WHERE n.task_id=t.id AND n.kind='verdict')) has_verdict_note, sum(EXISTS(SELECT 1 FROM task_notes n WHERE n.task_id=t.id AND n.kind='review')) has_review_note FROM tasks t WHERE t.kind='work' AND t.status='CLOSED' GROUP BY 1"` (`/tmp/fsj_db.py`)
- `Q"SELECT kind, count(*) FROM task_notes GROUP BY 1"` + prefix/keyword scan over all `19,816` `task_notes` and `ops` note puts (`/tmp/fsj_db.py`)

- **Closed `work` tasks (`4,009` of `4,470` live `work` tasks = `89.7%`; plus `824` closed `delegate`, `297` closed `human`):**
  - Substates: `done` **2,976 (`74.2%`)**, `rejected` **482 (`12.0%`)**, `superseded` **419 (`10.5%`)**, `wontfix` **116 (`2.9%`)**, `duplicate` **16 (`0.4%`)**.
  - **Close-evidence coverage: `4,009 / 4,009` (`100.0%`)** carry a `kind='close'` note (enforced by `_cap_tasks_close_evidence` in `mu/src/capture.ts`). `378 / 4,009` (`9.4%`) also carry `kind='report'`, `514 / 4,009` (`12.8%`) carry `kind='verdict'` (`241` on `done`, `157` on `superseded`, `107` on `rejected`), and `0` closed tasks carry `kind='review'` (`4` open tasks do).
  - **What `CLOSE:` evidence contains (`4,147` close notes on `work` tasks; `3,076` prefixed `CLOSE:`):** **2,573 (`62.0%` of all close notes; `83.6%` of `CLOSE:` notes)** cite a 7–40 char hex commit SHA; **2,300 (`55.5%` / `74.8%`)** cite test execution (`vitest` / `pytest` / `cargo test` / `passed`).
- **Note kinds & uppercase `PREFIX:` conventions (`19,816` live `task_notes`):**
  - By `kind`: `note` `6,993` (`35.3%`), `brief` `5,508` (`27.8%`), `close` `5,271` (`26.6%`), `report` `1,232` (`6.2%`), `verdict` `799` (`4.0%`), **`review` `4` (`0.02%`, shipped in `mu 5.7.0` on `2026-11-27`)**.
  - By body convention: `CLOSE:` **4,128**, `VERDICT:` line **2,144** (`854` `REFUTER …` + `571` leading `VERDICT:`), **`ACCEPT` / `ACCEPTED` line `1,162`** (**880** literal `ACCEPT:` in live notes, **895** in `ops`, **744** as leading `ACCEPT: <ruling>` on `kind='note'` triage/review rulings), `FINDING:` **939**, `CLAIM:` **739**, `ACCEPTANCE:` **608** (brief criteria, distinct from `ACCEPT:` rulings!), `REJECT` / `REJECTED:` **578** (`547` leading `REJECTED:`), `PARKED:` **458**, `SUPERSEDED:` **428**, `GATE:` **313**, `WONTFIX:` **145**, `MERGED:` **83**.

### 3.4 Worktree branches merged (`git` & `~/.local/state/mu5/worktrees`)

*Commands:* `python3 /tmp/fsj_git_worktrees.py` + `python3 /tmp/fsj_verify_details.py` (all `git --no-optional-locks`: `rev-list --count --since=2026-10-28T00:00:00Z HEAD`, `log --merges`, `log --no-merges --grep='cherry picked from commit'`, `branch --list 'mu/*'`, `merge-base --is-ancestor`, `cherry HEAD mu/*`, plus `bash` `git merge|cherry-pick|rebase|apply|am` scan across `4,345` pi transcripts).

- **On-disk worktrees now:** `~/.local/state/mu5/worktrees` holds **only `3` agent worktrees** across `3` workstream dirs (`mural-040` empty), matching the `3` rows in `Q"SELECT * FROM worktrees"`: `crew-rex/worker-stop-confirm` (`murmur`, detached `HEAD`, `+2/-1` vs `main`, clean), `crew-rex/worker-tag-visible` (`mu`, detached `HEAD`, `+2/-3`, clean), and `mural-graph/attempt-3` (`mural`, detached `HEAD`, `+0/-162`, dirty). `mu` deletes worktrees on close/teardown (`505` historical worktree session dirs survive only under `~/.pi/agent/sessions`).
- **How worker commits actually land across `28` active local git repos (`10,003` commits on `HEAD` since `2026-10-28`):**
  - **Two-parent merge commits are rare in crew repos:** `466 / 10,003` (`4.7%`) overall, of which `353` are in one non-crew repo (`ai-verification-leanified-hl`) and `62` in `jruntime`. Across crew-driven repos: `vtmux` has **`0` merges / `1,327` commits (`0.0%`)**, `mu` **`13` / `1,053` (`1.2%`, `1` `Merge commit '<sha>'`)**, `opencode` `0 / 958`, `mule` `0 / 132`, `muzzle` `1 / 139`, `murmur` `3 / 131`, `tmux-session-picker` `0 / 92`, and `mural` **`33` / `242` (`13.6%`, all `Merge commit '<sha>'`)**. Only **36 (`0.36%`)** commits across all 28 repos are `mu/` / `worker-` / `Merge commit '<sha>'` merges; `938` (`9.4%`) carry `-x` `(cherry picked from commit …)` trailers (`909` in `jruntime`, `28` in `lean-semantics`).
  - **Integration commands run by repo orchestrators/mergers (`3,700` repo-side git integration calls across `561` pi sessions; plus `558` inside worktrees):**
    - **`git cherry-pick`: `1,745` (`47.2%`)** (mostly without `-x`, rewriting SHAs linearly onto `main`),
    - **`git merge` (default, fast-forwarding when linear): `898` (`24.3%`)**,
    - **`git rebase`: `398` (`10.8%`)**,
    - **`git merge --ff-only`: `373` (`10.1%`)**,
    - **`git apply` / `am`: `278` (`7.5%`)**,
    - **`git merge --no-ff`: `7` (`0.19%`)**, `--squash`: `1` (`0.03%`).
  - **Verification on the `70` leftover `mu/*` branches across the 28 repos** (`vtmux` `32`, `verify-skill` `13`, `murmur` `7`, `mu` `6`, `mural` `4`, others `8`): **45 / 70 (`64.3%`) are patch-equivalent on `HEAD` via `git cherry` (cherry-picked/rebased, NOT `merge-base --is-ancestor`!)**, **8 (`11.4%`) are commit-ancestors of `HEAD`**, **3 (`4.3%`) are partially cherry-picked**, and **14 (`20.0%`) are unmerged/abandoned**.

### 3.5 Split-to-join latency across workflows

*Commands:* `python3 /tmp/fsj_analyze_pi.py` (`inactive_lifespan_s`), `python3 /tmp/fsj_del_lat_and_codemode.py` (`ops_delegate_*`, `ops_wave_*`, `call_to_settle_delivery_lat_s`), `python3 /tmp/fsj_db.py` (`latencies_s`), `python3 /tmp/fsj_final_check.py` (`work_add_to_done_close_s`).

| Split → Join loop | `n` | p50 | p90 | p99 | Max |
|---|---|---|---|---|---|
| `/tree` prompt branch (`head_ts` → inactive `leaf_ts`) | 498 arms | **5.9 s** | **49.4 s** | 10.2 m (`609 s`) | 23.8 h (`85,803 s`) |
| Single delegate (`task.add` → `delegate.finish` `CLOSED` in `ops`) | 1,786 calls | **84.6 s** (`1.4 m`) | **950.1 s** (`15.8 m`) | 49.3 m (`2,955 s`) | 73.7 h (`265,235 s`) |
| Multi-delegate wave `size ≥ 2` (first `task.add` → last `delegate.finish`) | 225 waves | **266.5 s** (`4.4 m`) | **2,157.2 s** (`36.0 m`) | 65.4 m (`3,926 s`) | 94.3 m (`5,658 s`) |
| Delegate `toolCall` → caller JSONL settle delivery (`mu-keep-driving`) | 751 calls | **333.6 s** (`5.6 m`) | **2,598.3 s** (`43.3 m`) | 9.80 h (`35,285 s`) | 12.7 h (`45,784 s`) |
| Worker execution (last `task.claim` → `done` `task.close`) | 2,420 tasks | **621.1 s** (`10.4 m`) | **5,972.3 s** (`1.66 h`) | 35.9 h (`129,137 s`) | 86.4 h (`311,108 s`) |
| Work task end-to-end (`task.add` → `done` `task.close`) | 2,752 tasks | **1,339.0 s** (`22.3 m`) | **31,680.0 s** (`8.80 h`) | 80.0 h (`287,895 s`) | 133.8 h (`481,565 s`) |
| Composite goal `in_degree ≥ 2` (`goal.created_at` → `goal CLOSED`) | 56 goals | **32,460.9 s** (`9.02 h`) | **488,642.6 s** (`5.66 d`) | 8.20 d (`708,860 s`) | 8.20 d (`708,860 s`) |
| Composite goal `in_degree ≥ 2` (earliest cone task → `goal CLOSED`) | 56 goals | **71,896.8 s** (`20.0 h`) | **561,806.2 s** (`6.50 d`) | 8.20 d (`708,860 s`) | 8.20 d (`708,860 s`) |

---

## 4. Provenance coverage now (since capture v7)

*Commands:*
- `Q"SELECT * FROM schema_version"` → `version = 14, capture_version = 7`.
- `Q"SELECT seq, created_at, intent, actor, actor_session, actor_anchor FROM ops WHERE seq BETWEEN 127736 AND 127746 ORDER BY seq"` (`/tmp/fsj_db.py`)
- `Q"SELECT COALESCE(intent,'<NULL>') intent, count(DISTINCT group_id) groups, count(DISTINCT CASE WHEN actor_session IS NOT NULL THEN group_id END) with_actor_session, count(DISTINCT CASE WHEN actor_anchor IS NOT NULL THEN group_id END) with_actor_anchor, count(DISTINCT CASE WHEN actor LIKE 'pi:%' THEN group_id END) with_pi_in_actor, count(*) rows, count(actor_session) rows_with_session FROM ops WHERE seq BETWEEN 127741 AND 128687 GROUP BY 1 ORDER BY groups DESC"` (`/tmp/fsj_final_check.py`)
- `Q"SELECT json_extract(payload,'$.kind') kind, count(DISTINCT group_id) groups, count(DISTINCT CASE WHEN actor_session IS NOT NULL THEN group_id END) with_actor_session, count(DISTINCT CASE WHEN actor_anchor IS NOT NULL THEN group_id END) with_actor_anchor, count(DISTINCT CASE WHEN actor LIKE 'pi:%' THEN group_id END) with_pi_in_actor FROM ops WHERE seq BETWEEN 127741 AND 128687 AND intent='task.add' AND entity='task' AND op='put' AND json_valid(payload) AND json_extract(payload,'$.kind') IS NOT NULL GROUP BY 1"` (`/tmp/fsj_final_check.py`)

- **Activation boundary:** Provenance commit `9baeebdf` landed `2026-11-26T18:48:41Z`, `38` groups (`seq 127672..127740`) ran under the old binary, and capture v7 first stamped `mu.db` at **`seq = 127741` (`2026-11-27T07:04:24.231Z`)** on local machine `03c4887a` (`0` remote-peer ops have arrived since `seq 127741`).
- **Overall post-v7 (`seq 127741..128687`, `947` rows / `595` op groups):**
  - **`247 / 595` groups (`41.5%`)** carry `actor_session` (`417 / 947 = 44.0%` of rows), spanning **`34` distinct `pi:<uuid>` sessions** and **`106` distinct `<entryId>[:<toolCallId>]` anchors** (`246 / 595 = 41.3%` carry `actor_anchor`).
  - Reading `COALESCE(actor_session, CASE WHEN actor LIKE 'pi:%' THEN actor END)` raises session attribution to **`335 / 595` groups (`56.3%`)**.

| Intent (`seq 127741..128687`) | Groups | `actor_session` | `actor_anchor` | `actor LIKE 'pi:%'` | `actor_session` % (`GT1` exact % → now) | Why remaining groups are `NULL` |
|---|---|---|---|---|---|---|
| `agent.send` | 102 | 58 | 58 | 0 | `0%` → **56.9%** | `44` are `mu_delegate` extension sends |
| `task.add` (all kinds) | 76 | 32 | 32 | 47 | `31.0%` → **42.1%** (`100%` w/ `actor`) | `44` are `kind='delegate'` from extension (`actor='pi:…'`) |
| … `kind='work'` | 29 | **29** | **29** | 0 | **`0%` → 100.0%** | — |
| … `kind='human'` | 3 | **3** | **3** | 3 | `100%` → **100.0%** | — |
| … `kind='delegate'` | 44 | **0** | **0** | **44** | **`99.9%` (`actor`) → 0.0% (`actor_session`)** | Extension host lacks `PI_SESSION_ID` (`mu-run.ts`) |
| `agent.spawn` | 63 | 19 | 19 | 0 | **`0%` → 30.2%** (**100%** of `19` crew spawns) | `44` are `mu_delegate` extension spawns |
| `task.claim` | 61 | 17 | 17 | 0 | **`0%` → 27.9%** (**100%** of `17` worker claims) | `44` are `delegate-*` claims from extension |
| `agent.close` | 59 | 18 | 18 | 0 | `0%` → **30.5%** | `41` are `actor='system'` daemon closes |
| `task.reap` | 57 | 17 | 16 | 0 | `0%` → **29.8%** | `40` are `actor='reaper'` daemon sweeps |
| `task.note` | 49 | 45 | 45 | 0 | `0%` → **91.8%** | `4` are interactive `$USER` shell outside pi |
| `delegate.register` | 44 | **0** | **0** | **44** | **`99.9%` (`actor`) → 0.0% (`actor_session`)** | Extension host lacks `PI_SESSION_ID` (`mu-run.ts`) |
| `delegate.finish` | 41 | **0** | **0** | 0 | `0%` → **0.0%** | Extension (`mu-run.ts`) finishing `delegate-*` |
| `task.close` | 21 | **21** | **21** | 0 | **`0%` → 100.0%** | — |
| `<NULL>` (`mu log`) | 13 | 11 | 11 | 0 | `0%` → **84.6%** | `2` worker log lines without pi env |
| `task.block` | 5 | **5** | **5** | 0 | **`0%` → 100.0%** | — |
| `workstream.init` / `task.update` / `agent.abort` | 4 | **4** | **4** | 0 | **`0%` → 100.0%** | — |

- **Exact accounting of all `348` (`595 − 247`) `actor_session IS NULL` groups:**
  1. **`mu_delegate` pi-extension subprocesses (`261 / 348 = 75.0%`):** `44` `delegate.register` + `44` `task.add(delegate)` + `44` `agent.spawn` + `44` `agent.send` + `44` `task.claim` + `41` `delegate.finish`. `resolveProvenance()` (`mu/src/provenance.ts:75`) reads `PI_SESSION_ID` / `PI_SESSION_FILE`, which pi injects into `bash` tool children — **not** into pi's own extension host `process.env` — and `mu/extension/mu-run.ts:25-33` does not set `MU_ACTOR_SESSION` / `MU_ACTOR_ANCHOR`.
  2. **System / reaper daemons (`81 / 348 = 23.3%`):** `41` `agent.close` (`system`) + `40` `task.reap` (`reaper`) have no session by nature.
  3. **Outside-pi shell / unanchored (`6 / 348 = 1.7%`):** `4` `task.note` (`mtrojer` shell) + `2` `<NULL>` (`worker-*`).
  - For work-task `add + claim + close + block` invoked from `bash` (`29 + 17 + 21 + 5 = 72` crew groups), capture v7 raised exact session+turn provenance from **`0.0%` in `GT1` to `100.0%` (`72 / 72`)**, while historical `ops` prior to `seq 127741` (`87,573 / 88,520` rows = `98.9%`) remain permanently `actor_session IS NULL`.

---

## 5. What this implies for design

1. **Conversation forks today are almost exclusively sub-minute prompt rewinds, never parallel explorations that rejoin.** Cross-session human forks exist **once** across `4,683` sessions (`1` in `4,345` pi files, `0` in Claude, `0` human in Codex — all `4` Codex links are automated subagents), and in-session `/tree` branches (`196` pi files, `450` branch points) end on the newest arm **98.9% (`445 / 450`)** of the time (`0.44%` ever return to trunk; `90.8%` of inactive arms have `1` user turn, `77.6%` of abandoned `h_0` arms stopped on `Esc` `aborted`, and `92.2%` live `≤ 60 s`, p50 `5.9 s`).
2. **Real fan-out happens in delegate waves and `codemode` batches, spanning 1 to 77 concurrent calls.** There are **418** recorded waves (`p50 = 2, p90 = 8, p99 = 28, max = 77`), callers issue up to **222** delegates per session (`p50 = 9, p90 = 49`), **51.1% (`548 / 1,073`)** of local `call_id` delegates are launched inside `codemode` JS rather than direct `mu_delegate` toolCalls (including **100%** of single-turn fan-outs `≥ 4`, up to `36` in one turn), and cross-workstream judging (`scratch → <crew-ws>`) grew from `1.3%` to **13.9% (`28 / 201`)** in one day.
3. **Nearly half of completed live delegates are non-verdict helpers, while over a quarter of issued calls never settle back into the caller's transcript.** In live `delegate_calls`, **47.4% (`109 / 230`)** of `done` rows have `verdict IS NULL` (research/drafting/tournament runs, vs `66` `CONFIRMED`, `54` `REFUTED`, `1` `UNVERIFIED`), and in local caller JSONLs **26.4% (`283 / 1,073`)** of issued calls never record a settle return (`148` dropped on `Esc` `"Interrupted … not shown"` before session end), while settled entries batch up to **45** calls at once (`p90 = 7`).
4. **Task decomposition is bursty, append-only, bimodal, and diamond-heavy.** Orchestrators add **p50 = 3, p90 = 9, max = 38** tasks per active session-hour (`27.0%` of `bash` calls chain `2–16` `mu task add`s; `51.3%` of ws bursts add `≥ 2` tasks within `60 s`), wire `99.2%` of edges via `task.add` / `task.block` (`task.reparent` is `0.78%`, `37` groups ever), leave **82.9% (`631 / 761`)** of work sinks as isolated 1-task items, and build **50.0% (`65 / 130`)** of composite goals — and **100% of the top 10 (`126..677` blockers, depth up to `21`)** — as diamond DAGs rather than trees.
5. **Code joins are linear cherry-picks and fast-forwards, not git merge commits or retained worktrees.** Only `3` worktrees exist on disk (deleted on close), `--merges` commits are **`0.0%` in `vtmux` (`0 / 1,327`) and `1.2%` in `mu` (`13 / 1,053`)**, repo-side integration commands are **99.8% linear** (`1,745` `cherry-pick` + `898` default `merge` + `398` `rebase` + `373` `merge --ff-only` vs `7` `merge --no-ff`), and **64.3% (`45 / 70`)** of surviving `mu/*` refs are `git cherry` patch-equivalents rather than commit-ancestors; durable join evidence lives instead on `task_notes` (`100%` of `4,009` closed work tasks have `kind='close'`, `83.6%` of `CLOSE:` notes cite a commit SHA, plus `880` prose `ACCEPT:` rulings vs `4` `kind='review'` rows).
6. **Split-to-join timescales span four orders of magnitude.** Median / p90 durations step cleanly by mechanism: `/tree` branch abandonment **`5.9 s / 49.4 s`**, single delegate **`1.4 m / 15.8 m`**, multi-delegate wave **`4.4 m / 36.0 m`**, caller transcript settle delivery **`5.6 m / 43.3 m`** (`3.9×` slower than delegate completion at p50), active worker claim-to-close **`10.4 m / 1.66 h`**, work task creation-to-close **`22.3 m / 8.80 h`**, and multi-blocker composite goals **`9.0 h / 5.7 d`**.
7. **Capture v7 solved `bash` work-op provenance (`100%`) but left an inverted gap on `mu_delegate` extension ops (`0%` `actor_session`) and 98.9% legacy history.** Post-v7 (`seq >= 127741`), `100%` of crew `work` `task.add` (`29/29`), `task.close` (`21/21`), `task.block` (`5/5`), crew `agent.spawn` (`19/19`), and worker `task.claim` (`17/17`) carry both `actor_session` and `actor_anchor`, whereas `0 / 44` `delegate.register` groups populate `actor_session` (their `pi:<uuid>` caller still lives only in `ops.actor`, and `261 / 348 = 75.0%` of post-v7 `NULL` groups come from `mu-run.ts` subprocesses), and `87,573 / 88,520` (`98.9%`) total `ops` rows predate capture v7.
