# Attempt 3: Focus-Track-First Thread↔Task Graph

## Summary

1. **Goal-pinned frame:** `mural` pins one Goal (`ws/id` umbrella task or session) in an always-on `FocusBar`, rendering only its causal subgraph.
2. **Stratified 4-zone track:** Nodes flow left-to-right (*Caller/Fork Threads→Frontier Tasks→Workers & Waves→Goal*) across on-demand rings (`0→1→2→All`).
3. **Stable `<harness>:<uuid>` identity:** Kills title-rename splits and `--fresh` merges, indexing disk JSONLs while reserving `pane:<host>:<server>:<pane>` for `pane_only`.
4. **Honest provenance:** Solid edges draw exact facts only; optional `cwd×window` matches render dotted `inferred`, and `NULL`/`$USER`/pruned gaps surface explicitly.
5. **4-hop Split Peek:** `Space` docks `ThreadView` at `?turn=<id>` beside the track, keeping Goal visible and `Alt+[`/`Alt+]`-reversible.

## Data model

```ts
import type { AgentPlacement, RunningTool, WorkEdge, WorkNode } from "../../shared/types";

export type HarnessKind = "pi"|"claude"|"codex"|"cursor-agent"|"muse"|"other";
export type ThreadKey = `${HarnessKind}:${string}`|`pane:${string}:${string}:${string}`;
export type FocusGoal = { kind: "task"; taskKey: string }|{ kind: "thread"; threadKey: ThreadKey };
export type FocusRing = 0|1|2|"all";
export type ActorKind = "human"|"agent"|"session"|"daemon"|"unknown";
export type Confidence = "exact"|"inferred";

export interface ActorRef { kind: ActorKind; raw: string|null; threadKey?: ThreadKey }
export interface TurnAnchor {
  turnId: string; preview: string;
  branchLeafIds: string[]; retractedCount: number;
  forkChildKeys: ThreadKey[]; waveIds: string[];
}
export interface ThreadNode {
  key: ThreadKey; harness: HarnessKind;
  capability: "tree"|"linear"|"pane_only";
  placement?: AgentPlacement;
  role: "orchestrator"|"worker"|"delegate"|"standalone";
  agentSlot?: { workstream: string; agent: string; runIndex: number; runTotal: number };
  state: "running"|"blocked"|"idle"|"closed"|"remote_ghost";
  lastLine?: string; runningTool?: RunningTool;
  turnCount: number; anchors: TurnAnchor[];
}
export interface WaveNode {
  id: string; callerKey: ThreadKey; callerTurnId?: string; label: string;
  tally: Record<"confirmed"|"refuted"|"running"|"failed"|"refused"|"pruned", number>;
  delegateTaskKeys: string[]; judgedTaskKeys: string[];
}
export interface FrontierBundle {
  id: string; parentTaskKey: string;
  bucket: "closed_settled"|"open_queued"; taskKeys: string[];
}
export type ThreadEdge =
  | { kind: "forked_from"; from: ThreadKey; to: ThreadKey; atEntryId?: string; atPromptId?: string; basis: "shared_entry_id"|"header_turn"|"parent_id_only" }
  | { kind: "spawned"|"subagent"; from: ThreadKey; to: ThreadKey; confidence: Confidence }
  | { kind: "fresh_next"; from: ThreadKey; to: ThreadKey; agent: string }
  | { kind: "dispatched_wave"; from: ThreadKey; waveId: string; atPromptId?: string };

export interface CorrelationEdge {
  actor: ActorRef; turnId?: string; toolCallId?: string; taskKey: string;
  verb: "created"|"claimed"|"dispatched"|"noted"|"judged"|"closed";
  at: string; confidence: Confidence;
}
export interface FocusGraph {
  workstream: string; goal: FocusGoal; ring: FocusRing;
  tasks: WorkNode[]; bundles: FrontierBundle[]; taskEdges: WorkEdge[];
  threads: ThreadNode[]; waves: WaveNode[];
  threadEdges: ThreadEdge[]; correlations: CorrelationEdge[];
  unlinkedSessionCount: number;
}
```

## Views & layout

- **Always-on `FocusBar` (32px strip under `TopBar` in every view):** Shows Goal (`🎯 vtmux-osc75xx/osc75xx·27/39✓·3 active`), `Alt+G` jump, Goal Picker (`G`: sorts open tasks with `blocks` subtrees >0 first, hiding 229/232 zero-blocker `goals` rows under *Other open*), Ring stepper (`[`/`]`: `0→1→2→All`), and `+Inferred` toggle.
- **Stratified 4-zone Canvas (`#/graph/<ws>?goal=<id>&ring=0`):**
  1. **Zone 1 (Caller & Forks):** Orchestrator/standalone `ThreadNode`s and `TurnAnchor` fork trees.
  2. **Zone 2 (Frontier Tasks):** Topological `blocks` ranks flowing right; settled subtrees and >8-sibling fans fold into `FrontierBundle`s.
  3. **Zone 3 (Workers & Waves):** Worker `ThreadNode`s (`--fresh` stacked per `agentSlot`) and `WaveNode`s fanning via `◆` into `judges` arcs.
  4. **Zone 4 (Goal Sink):** Pinned Goal card with progress, critical blockers, and verdict tally.
- **Split Peek (`Space`) & Prompt Rail:** `Space` docks a 42%-width `ThreadView`/`TaskDetailView` beside the track (`Enter` full-screen; keeps `f`/`0`/`1`/`/`/`Alt+[`). `ThreadView`'s 20px **Prompt Rail** (`[`/`]`) marks prompts with `⎇ n`/`⑂` chips and `⋯→Fork from here` (`v0.4`).

## Visual vocabulary

**Shape=type** (legible dimmed/greyscale), **colour=state** (`sky` active, `orange` `human_needed`/blocked/`refused`, `red` `REFUTED`/error/dead, `amber` stalled/match, `emerald` `CLOSED`/`CONFIRMED`, `zinc` queued/closed/pruned, `violet` `#a78bfa` `judges`), **icons/strokes=harness, verb, confidence** (`π` pi, `✻` claude, `◈` codex, `↗` cursor-agent, `▤` `pane_only`; `+` created, `⚑` claimed, `⇉` dispatched, `✎` noted, `⚖` judged, `✓` closed; solid=exact, dotted `2 4`=`inferred`). Shared across `Next`, `Agents`, `Cmd+K`, `Graph`.

|Type|Shape|State colour|Icons & badges|
|---|---|---|---|
|**Task**|Sharp rect (`rx=3`), 4px left bar; double lip on `FrontierBundle`|Left bar+tint by `status`/`substate`|`▣` (`🎯` Goal), mono `ws/id`, `unblocks N`, `✓✗…⊘`|
|**Delegate check**|Rotated-diamond chip (`◆`) on task/wave|`emerald` `CONFIRMED`, `red` `REFUTED`, `sky` running, `orange` `refused`|`✓`/`✗`/`…`/`⊘`+model|
|**Thread**|Pill chat card (`rx=14`), circular avatar; bound cards dock mini `▣`|Pulsing `sky` dot, `orange` input, `zinc` idle/closed, dashed `remote_ghost`|`π`/`✻`/`◈`/`▤`, `run k/n`, `RunningToolPill`, placement|
|**Branch/fork point**|12px circle (`●`) on prompt tick; hollow stub (`○`) if abandoned|`sky` active, `violet` joined, `zinc` retracted|`⎇ n` (`/tree`), `⑂` (`/fork`)|
|**Wave**|3-layer stacked card (`❐`), expands inline|Segmented bar (`✓`/`✗`/`…`/pruned)|Label+`n✓ m✗ k…` (`p pruned`)|
|**Actor kinds**|`human` double-ring (`●`), `agent` square (`▢`), `session` harness ring, `daemon` hex (`⚙`), `unknown` (`NULL`) dotted (`◌`)|`zinc` neutral; `daemon` 50% opacity, hidden Rings 0–1|Monogram/`worker-N`/`π`/`⚙`/`?`+verb|

## The goal loop walkthrough

On **`vtmux-osc75xx/osc75xx`** (39 blockers, 15 disk worker dirs, 1 live; orchestrator `pi:01a2172d…` on `%360` with 18 exact delegate adds, live `worker-15.spawner`, 40 `mtrojer` bash adds; `worker-1` `%373` `--fresh` `01a2176d…→01a21775…`) plus pi's shared-id fork (`aiv` `pi:01a1e95c…→pi:01a1e942…`, 51 shared IDs through `12a6fb3c`):

1. **Anchored (0 hops):** `FocusBar` pins `osc75xx`. `Ring 0` folds settled work into `[+27 closed✓]`, showing frontier tasks, `worker-15` (`spawned`), and `pi:01a2172d…` via its 18 delegate calls.
2. **Goal→Thread (Hop 1, `Space`):** Click `pi:01a2172d…` (or a `REFUTED` `◆`) to dock Split Peek beside the track.
3. **Thread→Turn (Hop 2, Prompt Rail):** Click `●` (`?turn=<promptId>`), skipping collapsed `WorkRun`s.
4. **Turn→Fork (Hop 3, `⑂`/`⎇`):** Click `⑂` (exact via shared entry IDs, e.g. `01a1e95c→01a1e942` after `12a6fb3c`, or `/tree` `⎇ 2`). Peek opens the child's first diverged turn and highlights its task/verdict chip.
5. **Back to Goal (Hop 4, `Alt+G`/`Alt+[`):** Click the task chip for Zone 2 or press `Alt+G` to return to `osc75xx` with viewport/scroll intact.

## Fork/split/join

- **Fork:** User prompts are `TurnAnchor`s. Pi `/tree` (191/4,226 sessions, ≤4 heads) links via `parentId`; pi `/fork` intersects entry IDs (`12a6fb3c`); Claude reads `forkedFrom.messageUuid`; Codex (`forked_from_id`, no turn) attaches at header (`parent_id_only`). Abandoned leaves fold into `○ +k` until `Ring 2`.
- **Split:** Delegates group by `(caller,ws,wave)` into `WaveNode` (`❐`). Workers link via `spawned`; 295 `--fresh` sends (`01a2176d→01a21775`) stack as `fresh_next` (`run 2/2`) per `agentSlot`, never faking forks or merging files.
- **Join:** `WaveNode`/`◆` draw violet `judges` arcs to tasks and `settledDelegate` banners in `WorkRun`s; closed blockers turn Goal edges emerald; `v0.4` promotion emits a `created` `CorrelationEdge`.

## Scale strategy for 300 sessions / waves of 20 / bushy forks

- **Ring 0+`FrontierBundle`s (`crew-ladder`: 787 tasks, 1,400 edges, in-degree 357):** Replaces `UMBRELLA_FAN=8` edge-dropping by showing active/blocked/refuted tasks and bundling siblings (`[+58 open]`, `[+27 closed✓]`), holding `Ring 0` to ~10–25 nodes (`blog-p0`: 85, `osc75xx`: 39).
- **Slot stacking (376 sessions, 90 in `reviewer-1`, 74% 1-turn):** Grouping per `<ws>/<agent>` compresses 376 files to 18 slots (`run 90/90`); 3,117 1-turn pi and 179 delegate files stay off-canvas or inside `WaveNode`s.
- **Wave compression (380 waves, `p90=8`, max 77):** 1 `WaveNode` per wave; waves `>12` open a virtualized popover sorted `REFUTED`/`refused`/`failed` first.
- **Anchor cap (`01a1aaf6`: 224 turns, 18 branches) & header index:** Cards cap at `≤5` `TurnAnchor`s (`[+13 branches]`); line-1 header `mtime` index prevents rename splits (191 files) with `<5ms` slicing and zero fleet scans.

## Honesty & degradation

- **Inferred links:** Off by default; `+Inferred` shows session-level `cwd+[header.ts,lastEntry.ts]` matches (28–41% ceiling) as **amber dotted `2 4` arcs (`inferred`)**. Turn×timestamp guessing is banned (26 parallel-tool turns, 42 `mu task add` in 11 bash calls in `pi:01a2172d…`).
- **Explicit gaps:** `$USER` ops (`mtrojer`, 39.1%; 0% exact on `kind=work`) show `human/shell`; `NULL` ops (`task.block`, 1,261) show `◌ unrecorded`; pruned delegates (89% of 1,675) show `WaveNode` `N pruned` without fake `judges` targets.
- **Remote & `pane_only`:** Remote `pi:<uuid>` ops with 0/28 local files (`8cf4e600`) render `remote_ghost` cards keeping wave/task edges; `pane_only` (`pane:<host>:<server>:<pane>`) shows `▤ pane_only`, no branch chips, and live ANSI `glance`.

## Incremental plan

- **Before upstream `mu` provenance (`v0.3.0a`):**
  1. Migrate `mural` to `<harness>:<uuid>`, header index (`~/.pi`, `delegate-sessions/`, `~/.claude`, `~/.codex`), and shared-entry-id fork diffing.
  2. Ship `FocusBar`, Goal Picker, 4-zone `Ring 0..All` Track, unified shapes (`Next`/`Agents`/`Cmd+K`/`Graph`), Split Peek, and Prompt Rail over exact `blocks`, cross-ws `delegate_calls`, and live `sessionFile`.
  3. Expose `spawner` on `DashboardAgent` and `key`/`actor`/wave summary on `listLogs` (read-only SDK, no schema bump, no raw SQL), plus opt-in dotted `inferred` links and an *Unlinked sessions* shelf.
- **After upstream `mu` provenance (`v0.3.0b→v0.4.0`):**
  1. `mu` stamps `actor_session`+`actor_anchor` in `withOpContext`/`appendLog`/`edges.ts` and exports `listOpsProvenance(ws)` (local first, segment v2→v3 sync next).
  2. `mural` upgrades `TurnAnchor→WorkNode` edges to solid exact without UI rework; `v0.4.0` wires `Fork`/`Split wave`/`Promote` onto `TurnAnchor`.

## Rubric self-score

- **Goal-loop speed (×2): 5/5:** 4 reversible hops; Split Peek keeps Goal live (*caveat:* bash task→turn awaits `actor_anchor`).
- **Readability at scale (×2): 5/5:** `Ring 0`, bundles, slot stacks, and `WaveNode`s cut 787 tasks, 376 sessions, and 77-waves to ~10–25 nodes (*caveat:* `All` needs `/`).
- **Fork/split/join legibility (×1): 4/5:** Zones separate forks (`⑂`/`⎇`), waves (`❐`), `--fresh` runs, and joins (*caveat:* >3 cross-rank fork joins need hover-dimming).
- **Honesty (×1): 5/5:** Zero heuristic-as-fact links; explicit `NULL`/`$USER`/pruned/remote/`pane_only` states.
- **Incrementally buildable (×1): 4/5:** `v0.3.0a` needs no DB migration; closed work-task provenance stays ≤41% inferred until `v0.3.0b` (~4–5d UI).
- **Fits mural vocabulary & nav (×1): 5/5:** Reuses `TopBar`, `#/` routes, `Alt+[`/`Alt+]`, and `WorkNodeCard` palette app-wide.

## What I rejected and why

1. **Whole-workstream overlay (Option C):** 787 tasks, 1,400 edges, and 376 sessions make spaghetti; `UMBRELLA_FAN=8` severs `blog-p0` (85) and `osc75xx` (39) from blockers.
2. **Unfiltered dual DAGs (Option B without Focus Track):** With 1 pi fork, 0 Claude forks, and 74% 1-turn sessions, the session pane shows 300 floating cards needing brushing.
3. **Persisted `Track` entity:** Duplicates `blocks` subtrees and URL-pinned `FocusGoal` with extra schema.
4. **Timestamp×bash-regex turn matching:** Breaks on 26 parallel-tool turns and 42 `mu task add` in 11 bash calls, violating non-papering.
