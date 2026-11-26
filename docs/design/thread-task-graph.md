# Design note: agent thread graph, overlaid on the task graph

**Status:** Exploration (2026-11-26). Target: `v0.3.0`. Not approved; read the open questions first.

## Guiding idea: the mural workflow

The human holds **one goal** (a task, or a question) in mind and gets there by **weaving through tasks and agent threads**: dipping into a thread, forking it to try something, splitting work out to other agents, joining results back, dropping dead ends, and keeping going. The task graph and the thread graph together are the map of that journey. Everything in this doc serves that loop:

1. **Stay anchored on the goal.** The goal is always visible and one key away (a pinned "focus" task/track). Everything else is shown relative to it: what serves it, what blocks it, what was tried for it.
2. **Move freely.** Task -> the thread working on it -> the turn where a decision was made -> the fork that explored an alternative -> the task that fork produced -> back to the goal. Every hop is one click or key, reversible (`Alt+[` / `Alt+]`), and keeps context (viewport, scroll, selection).
3. **Fork and join are first-class.** Trying things is cheap: fork a thread at a turn, split a question into parallel delegates, spawn a task from a branch. Joining is explicit: a fork's result, a delegate verdict, or a closed task flows back to where it was asked, visibly.
4. **Dead ends are fine but stay out of the way.** Abandoned branches and rejected tasks are collapsed by default but never lost, so "we tried that" is always answerable.
5. **Show the relation, not two pictures.** The value is the correlation: which conversation turned into which work, and which work came back into which conversation.

A design choice that doesn't make this loop faster or clearer doesn't belong in `v0.3.0`.

## Why this matters

`mu` already shows *what* is being worked on (the task DAG). Each agent session already holds *how* the work was thought through (turns, `/tree` branches, `/fork`s, delegate calls). No tool shows how the two relate: which conversation, at which turn, created, dispatched, judged or closed which task, and which discussion branch led to which piece of work. Showing that relation is what `mural` can do that a terminal can't, and the reason the user works in "tracks": jumping between a task, the threads that touched it, and the agent input.

## The three graphs

| Graph | Nodes | Edges | Source today |
|---|---|---|---|
| **Task graph** | tasks, delegate tasks | `blocks`, `judges` (delegate → judged task) | `mu` SDK (`listWorkstreamEdges`, dashboard) |
| **Thread graph** | sessions; inside a session, branch points and leaves | `forked_from` (session → parent session, at a turn); `spawned` (spawner session → child agent's session); `delegated` (caller session → delegate session) | pi/Claude/Codex JSONL (`parentSession`, `forkedFrom`, `forked_from_id`), `mu` agents (`spawner`), delegate tasks (`call` with caller `pi:<session>`) |
| **Correlation edges** | — | session(turn) → task, with a verb: `created`, `claimed`/`owns`, `dispatched`, `noted`, `judged`, `closed` | `mu` ops log: `actor`, `intent` (`task.add`, `task.claim`, `delegate.register`, `task.close` …), `created_at`/`hlc` |

## What the data already gives us (checked 2026-11-26)

- `ops.actor` is `pi:<session-uuid>` for ops issued **through the pi extension** (`mu_delegate`, etc.). That is the session id, so correlation at **session** level is exact for those.
- Ops issued by **workers** carry the agent name (`worker-1`, `reviewer-1`). An agent maps to a session only through time, because `--fresh` starts a new session file for the same agent. So we need the agent's session at the time of the op.
- Ops issued by the **orchestrator through `bash`** (`mu task add …` in a shell tool call) carry the OS user (`mtrojer`), not the session. **This is the biggest provenance gap.** All of today's task creation in `mural-mvp` / `mural-020` is attributed to `mtrojer`.
- **Turn-level** correlation is not recorded anywhere. It could be inferred by matching op timestamps to tool calls in the session JSONL (a `bash` call whose command starts with `mu task …`), but that is a heuristic.

### Upstream changes this needs (non-papering rule)

1. **`mu`: stamp provenance on every op.** When `mu` runs inside an agent pane (env: `PI_SESSION_FILE`, `MU_AGENT_NAME`, Claude/Codex session env, or `murmur`'s pane → session map), record `actor_session` (harness + session id) on the op. Ideally also an **anchor** (pi entry id / tool-call id) when the harness exposes it (`pi` ctl can report the current tool-call id).
2. **`mu`: an SDK reader** `listOpsProvenance(workstream)` returning `{ seq, at, intent, taskKey, actor, actorSession?, anchor? }`, so `mural` never reads `ops` with SQL.
3. **Harness readers** (already in `mural`) expose fork lineage: pi `parentSession`, Claude `forkedFrom`, Codex `forked_from_id`.

Without (1), the overlay works at session level for pi-extension ops and is heuristic everywhere else. With it, it's exact.

## Data model (mural)

```ts
interface ThreadNode {            // one per session (local or remote)
  sessionKey: string;
  harness: string;
  agent?: string;                 // mu agent / murmur label
  workstream?: string;
  startedAt: string; endedAt?: string;
  branches: { leafId: string; label?: string; forkTurnId?: string }[];
}
type ThreadEdge =
  | { kind: "forked_from"; from: string; to: string; atTurnId?: string }
  | { kind: "spawned";     from: string; to: string; atTurnId?: string }
  | { kind: "delegated";   from: string; to: string; callId: string; atTurnId?: string };
interface Correlation {
  sessionKey: string; turnId?: string;       // turnId only when known (exact or inferred)
  taskKey: string;
  verb: "created" | "claimed" | "dispatched" | "noted" | "judged" | "closed";
  at: string;
  confidence: "exact" | "inferred";          // UI must show inferred links differently
}
```

## Visualization options

**A. Badges on the task graph (lowest clutter).** Each task card shows the sessions that touched it (avatar chips with verb icons). Hovering a chip highlights that session's other tasks. Clicking opens the thread at the correlated turn. *Good first step; doesn't show the thread structure.*

**B. Linked dual view (recommended core).** Task graph on the left, thread graph on the right: sessions as lanes or a compact tree, forks as branches, delegate fan-outs as children. Selecting anything **brushes** the other side: pick a task to light up the sessions and turns that touched it; pick a session or branch to light up its tasks and dim the rest. Both sides keep their own layout, so neither graph gets distorted.

**C. Single overlay canvas.** Session nodes drawn in a band beside the task DAG, with correlation edges between them. Most "one picture", but it becomes spaghetti beyond ~10 sessions × 30 tasks, and the two layouts fight. Use only as a focus mode for one task's neighbourhood ("show everything that touched `X`").

**D. Timeline / track view (later).** Time on the x axis, sessions as lanes, task lifetimes as bars, correlation verbs as markers. Best for "what happened in this track today" and for replay.

Recommendation: ship **A + B** in `v0.3.0`, **C as a focus mode** (one task or one session at a time), **D** in a later release.

## Visual vocabulary (prerequisite)

The overlay is unreadable unless node types are distinct at a glance. Shape encodes **type**, colour encodes **state**, and icons encode **harness / verb**:

| Type | Shape | Notes |
|---|---|---|
| Task | square-cornered card, left status bar | `ws/id` in mono |
| Delegate check | small diamond chip attached to the task it judges | verdict glyph |
| Thread (session) | rounded chat-style card, harness avatar, live state dot | last output line |
| Branch / fork point | dot on a user-prompt node with `⎇ n` | abandoned branches greyed |
| Wave (fan-out) | stacked-cards node with an `n✓ m✗ k…` tally | expands in place |
| Actor: you / agent / daemon | distinct avatar ring styles | daemons de-emphasised |

Shape alone must carry the type, so it stays readable when colour shows status, when nodes are focus-dimmed, and for colour-blind users. The same vocabulary is used in Next, Agents, Cmd+K and Graph, so the graph needs no legend once you've used the lists.

## Interaction rules

- **User inputs are the fork points.** Each user prompt in a thread is an anchor (a marker on a scroll rail, t3code style) and a potential fork location: pi `/tree` branches by re-asking from an earlier user message, and Claude/Codex `/fork` start from a turn. In the thread graph, branch points therefore sit on user-prompt nodes, and `Fork from here` (v0.4.0+) attaches there.
- **Focus track.** The human pins a goal (task or session). The graphs then default to that goal's neighbourhood: ancestors, descendants, the sessions that touched them, and their forks and delegates. Everything else is dimmed or hidden, with one key to widen back out.

- **One selection model** across Graph, Thread and the thread graph. A selected entity (task, session, turn) is highlighted wherever it appears; `Alt+[` / `Alt+]` history includes selections.
- Opening a correlation **jumps to the turn** (`#/thread/<key>?turn=<id>`), not just the session.
- **Inferred links** are dashed and labelled "inferred"; exact ones are solid. Never present a heuristic as fact.
- **Scale guards:** collapse closed sessions and closed tasks by default; group delegate fan-outs into one "wave" node with a verdict tally (`3✓ 1✗`) that expands on click.
- **Remote sessions** appear as nodes with `pane_only` capability. Their branches are unknown, but session-level correlation still works.

## `v0.4.0+` hooks (keep the seams, don't build)

- From a thread branch: **Promote to task** (create a `mu` task, `spawned` edge from that turn).
- From a task: **Fork a session at turn N** to work on it, with a placement picker.
- **Split** an open question into N delegate calls (a wave), drawn immediately as a fan-out node.

All three must emit the same `Correlation` / `ThreadEdge` records the read side uses, so writes show up in the graph without special cases.

## Open questions (need the user's call)

0. **What is a "goal" in data terms?** A pinned `mu` task (its subtree is the track), a pinned session (its forks and spawns are the track), or a new lightweight `track` entity that groups both? Options are ordered from least to most new state; the first two need no upstream change.

1. **Upstream provenance scope.** Is adding `actor_session` (+ optional turn anchor) to every `mu` op acceptable? It touches `mu`'s op schema and sync. Without it, the orchestrator's bash-issued ops stay unattributed.
2. **Turn-level precision.** Is session-level correlation good enough for `v0.3.0`, with turn anchors later? Or is jumping to the exact turn a must from day one?
3. **Primary view.** Linked dual view (B) as the default `Graph` mode, or a separate `Tracks` tab so the plain task graph stays untouched?
4. **Human actor.** Ops by the human through the UI or a plain shell (`mtrojer`): show them as a "you" lane, or leave them out?
5. **History depth.** Correlate only open and recently closed work, or the whole workstream history (thousands of ops in `scratch`)?

## Risks

- **Identity drift:** `--fresh` sends, compaction, `/resume` and remote re-attach can split or merge what a user thinks of as "one conversation". Session keys must stay stable across these, or the graph will show ghosts.
- **Clutter:** C fails at real scale; B depends on brushing being fast (pre-index correlations per task and per session).
- **Heuristic creep:** time-window matching of ops to tool calls is tempting and fragile. Keep it behind `confidence: "inferred"` and remove it once upstream provenance lands.

## Review findings and revised plan (fresh-context critique, 2026-11-26)

The critique (`delegate_thread-graph-critiqu_c7ac7dd8`) corrected several facts above. They're kept here instead of rewriting the doc, so the reasoning stays visible.

### Corrections
1. **Bash ops lack the session for a different reason than stated.** pi already sets `PI_SESSION_ID` / `PI_SESSION_FILE` in every bash tool call. `mu`'s `resolveActorIdentity()` (`mu/src/tasks/claim.ts:458`) just ignores them and falls back to `$MU_AGENT_NAME → $USER`. Some verbs (`mu human-needed`, via `spawnerFromEnv`) already stamp `pi:<session>` from bash.
2. **Many ops have no actor at all.** ~5.7k ops have `actor = NULL`, including every `task.block` / `unblock` / `reparent` / `update`. `withOpContext` is called without an actor in `mu/src/tasks/edges.ts` and `edit.ts`.
3. **pi ctl does not expose the tool-call id**, and an unmanaged orchestrator has no ctl socket. Turn anchors should come from env + the session file instead (see below).
4. **Fork lineage is thinner than claimed.** pi's `parentSession` is a file path with no turn. Codex has no turn either. Only Claude gives a fork turn. `loadDashboard` doesn't expose `spawner`, and closed agents lose it.
5. **`mu` already has an ops reader**, `listLogs` (`mu/src/logs.ts`). It needs `key`, `actorSession` and `actorAnchor` fields, not a new API.

### Design flaws found
1. **mural's `sessionKey` is a pane key** (`host/server/pane/pi_session`). `--fresh` in one pane merges sessions, renaming a session splits it, and closed sessions disappear from the API. **Thread identity must become `<harness>:<sessionId>`**, with closed local sessions resolved from disk on demand. Pane keys stay only for `pane_only` remotes.
2. **Delegates cross workstreams.** Delegate tasks live in `scratch` but judge tasks in other workstreams, and `mural`'s `mu-adapter` currently drops them (`src/server/adapters/mu.ts`, filters by the delegate's own workstream). This is a bug to fix now.
3. **Remote sessions get no correlation** until provenance syncs and remote session ids reach `SessionBinding`.
4. **Scale.** 85k ops and 4.2k session files exist locally. No JSONL fleet scans, and no op×turn timestamp joins.
5. **Actor types are more varied than "the human".** Several OS usernames across synced machines, plus daemons (`reaper`, `mu delegates prune`, `system`). The lane model must classify actor types, not assume one human.
6. **Parallel tool calls** defeat both timestamp heuristics and "last running tool" anchors.

### Topology: today vs. target
Only **1 of 4,220** local pi sessions has a `parentSession`, and today’s shape is a shallow fan-out (one orchestrator → tasks → workers/delegates). **That reflects what the TUI makes cheap, not what mural is for.** mural improves the workflow rather than replicating the TUI. Once forking a thread, splitting a question into delegates, and promoting a branch to a task are one gesture each, expect **much wider fan-out and real fork trees**: many short exploratory branches per goal, most abandoned, a few joined back.

So the views are designed for the target, not for today’s data:
- **Wide fan-out is the normal case.** Waves of 5–20 delegates or workers per question, collapsed into one wave node with a verdict tally that expands on demand.
- **Deep and bushy fork trees.** Branch points on user prompts, abandoned branches collapsed but reachable, the joined-back branch highlighted.
- **The focus track is the default lens**, because the full graph will be too big to read once forking is cheap.
- **Performance is budgeted for hundreds of sessions per workstream**: pre-indexed correlations, lazy session reads, no fleet scans.

### Revised v0.3.0 plan
1. **Upstream `mu` provenance first (exact, no heuristics):** a new `src/provenance.ts` derives `actorSession` (`pi:$PI_SESSION_ID`, extensible to other harnesses) and `actorAnchor` (the latest assistant entry id read from `$PI_SESSION_FILE`, plus the tool-call id when unique). Stamp them in `withOpContext` and `appendLog` so every verb records them. Add nullable `actor_session` / `actor_anchor` columns, expose them on `listLogs`, and have `mu_delegate` pass the exact `toolCallId` and leaf. Local-only first; sync format bump (segment v2→v3, reader before writer) as a later step.
2. **mural: session identity `<harness>:<sessionId>`**, with closed sessions resolvable.
3. **mural: fix cross-workstream delegates** on the task graph and task detail.
4. **Option A first:** "Touched by" chips on task cards plus a provenance list in `TaskDetailView` (`session @ turn`, grouped by verb). Each item deep-links into the thread at that turn, using exact data only.
5. **Then the linked thread graph (B)**, starting as the shallow fan-out view (orchestrator → tasks → workers/delegates), with fork branches drawn where they exist, and a **focus track** around the pinned goal.
6. Defer: overlay canvas (C) to focus mode only, timeline (D) to later, inferred links (dropped).
