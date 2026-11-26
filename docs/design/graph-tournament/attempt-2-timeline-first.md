# Attempt 2: Timeline first

## Summary

- Time runs left to right: square task lifetimes above rounded session lanes.
- Pin a `mu` task; its transitive blockers define the track, not a guessed conversation tree.
- Read the work as events: prompt, fork, split, verdict, return. A graph is a secondary view of dependencies.
- Inspect one event at a time. Follow its evidence to a task, branch, or turn; return without losing your place.
- Missing provenance leaves a gap, not a connector.

## Data model

Projection over `WorkGraph`, `SessionBinding` and `ConversationTree`, not a second store. `At` is a UTC timestamp; missing bounds do not get synthetic timestamps.

```ts
type At = string;
type TaskKey = `${string}/${string}`;
type SessionKey = `${string}:${string}`; // harness:transcript UUID only
type ThreadRef = { session: SessionKey; entry?: string; leaf?: string; toolCall?: string };
type Actor = { kind: 'os_user' | 'agent' | 'daemon' | 'session' | 'literal_user' | 'unknown';
  label?: string; host?: string; session?: SessionKey };
type Bounds = { start?: At; end?: At }; // recorded lifetime / observed transcript extent
type Lane =
  | { kind: 'task'; key: TaskKey; span: Bounds; status: string; substate: string }
  | { kind: 'thread'; key: SessionKey; span: Bounds; capability: 'tree' | 'linear' | 'pane_only' }
  | { kind: 'pane'; attachment: string }; // ephemeral, no transcript clock
type Evidence =
  | { confidence: 'exact'; source: 'task' | 'binding' | 'transcript' | 'delegate' | 'op'; ref: string }
  | { confidence: 'inferred'; reason: string };
type WaveKey = readonly [caller: SessionKey, workstream: string, label: string];
type Event = { id: string; at?: At; actor?: Actor; evidence: Evidence } & (
  | { kind: 'turn' | 'branch'; anchor: ThreadRef }
  | { kind: 'fork'; parent: ThreadRef; child: SessionKey }
  | { kind: 'split'; caller: ThreadRef; callId: string; wave?: WaveKey }
  | { kind: 'settled'; callId: string; recordTask?: TaskKey; verdict?: string; returnedTo?: ThreadRef }
  | { kind: 'task_op'; verb: string; task: TaskKey; origin?: ThreadRef }
  | { kind: 'joined'; from: ThreadRef | TaskKey; into: ThreadRef }
);
```

## Views & layout

Add **Track** beside **Dependencies** in Graph. Pin from Task Detail or Cmd+K; suggest umbrellas before isolated goals. A sticky goal bar names the scope and provides **Back to goal**. The time ruler is shared across task bars and session lanes. Color is current state, not a reconstruction of state history. Unknown-time items sit off-ruler; clipped spans get chevrons. The inspector gives the selected event's evidence and one-click destinations. Compare another session explicitly without adding it to the track's evidence.

Open existing Task & Verdicts, Outline, Lineage and Artifact Preview from the inspector or Thread. Deep links carry task/session and, when present, entry and leaf. `Alt+[` / `Alt+]` restore range, row scroll, selection, and thread leaf/scroll; returning to the pin restores its saved timeline. Dependency arrows stay in the DAG; even within Track, only the selected relation gets a connector.

## Visual vocabulary

Shape = type; color = state; icons = harness or verb. Keep text status and a focus outline in monochrome. Reuse the same silhouettes in Next, Agents, Cmd+K and Graph.

| Entity | Shape | State / icon |
|---|---|---|
| Task | Square bar/card with left stripe | Open, active, closed or blocked text; add/claim/close glyph on the event |
| Delegate check | Diamond chip | Verdict text; check verb glyph; execution state separate from verdict |
| Thread | Rounded bar/chat card | Busy, input, idle or historical; pi/Claude/Codex avatar |
| Branch / fork point | Notched dot on prompt rail | Active or abandoned; `⎇ n` opens heads. Offset tick if the exact fork entry follows the prompt |
| Wave | Stacked rectangles | Confirmed/refuted/other/pending counts; split glyph |
| Actor | Ring: single OS user, double agent, hex daemon, speech-tail session, dotted literal `user`, empty unknown | Name and host when known; harness icon only for resolved session; don't rename every human “you” |

## The goal loop walkthrough

1. Pin `mural-graph/graph_design` (six blockers in ground truth). Select `attempt_2`, then **Open current owner**. That binding is live context, not proof of which session created or claimed the task.
2. The worker's opening user turn contains the assignment. For the tournament decision itself, return to Track and open the explicitly compared `pi:01a216a7…` lane, then the 12:07:21Z “agreed” prompt. These are transcript bookmarks, not op anchors: the seven adds and one close are stamped `mtrojer`. The 12:16:42Z ground-truth call settles without a record target; don't label it a verdict on the pin.
3. No recorded fork extends that decision. The mock's separate **Recorded fork** replay demonstrates the real `aiv` fork: open parent `…01a1e942`, jump via user anchor `8d1dd0a3` to shared assistant entry `12a6fb3c`, then open child `…01a1e95c`. No join is asserted. Back to goal restores the track at the decision; select `attempt_2` to resume work. A new fork there is a later write action, not a historical link.
4. For a recorded return to a task, the measured `scratch` review call for `mural-021/v021_review_release` is an exact `judges` link via `record_*`, not a blocker or a confirmed return to a caller turn. If the target is torn down, show its retained key without a dead link.

## Fork/split/join

An in-session branch opens a head under the same lane; a new session starts its own lane at the child header time. The fork connector starts at the exact parent entry when known, not at child start. For parent-only records, link to the parent header and write “fork point unknown.” A split expands into calls under its caller, not task dependencies. A verdict lands on its record target; a result lands on a caller turn only with a recorded settlement anchor. A promoted branch or merged result needs explicit provenance. Never infer a join from closure or the absence of more turns.

## Scale strategy for 300 sessions / waves of 20 / bushy forks

Default to recent goal activity, with closed lanes behind counted groups; **Widen** pages by range and **Find** searches outside the viewport. Index by task, session and time; virtualize rows, bucket dense ticks by pixel, and fetch transcript bodies only on open. Expand a 20-call wave into a filterable list, not 20 new lanes; unlabelled calls stay individual. For the 224-turn, 18-point vtmux case, show one active path with counted sibling heads; expand one point at a time, keep abandoned heads searchable. No fleet JSONL scan or op×turn join on render.

## Honesty & degradation

No heuristic links in the default view or initial release. If opt-in inference is ever tested, use a dashed line, “Inferred” and the reason; exclude it from exact counts. Never join on title, pane reuse or name/time coincidence. Remote placement is separate from capability: a known session ID can have facts but no transcript. For `pane_only`, use Glance if reachable, no turns/branches or remote file previews; unknown placement timestamps stay off-ruler. Missing/pruned checks become “details pruned” only when retained history supports the count; never reconstruct lost record targets.

## Incremental plan

- **Before upstream provenance:** stable UUID resolution for local and closed sessions, including delegate roots; keep pane handles separate. Ship shared shapes, pin, range, task bounds from SDK rows, current owner, prompt rail, exact harness lineage, and extant caller/call/wave/record relations (including cross-workstream). Use only available timestamps; use header-level navigation otherwise.
- **After upstream:** consume keyed `listLogs` provenance (`actorSession`, optional `actorAnchor`), and expose retained wave history through an SDK reader. Verify anchor identity across parallel calls; missing old stamps stay missing. Add Fork/Split/Promote writes via supported harness or `mu` commands only once they can persist explicit links.

## Rubric self-score

| Criterion | Score | Why |
|---|---:|---|
| Goal-loop speed ×2 | 4 | Direct jumps and a stable return; early work-task anchors unavailable. |
| Readability at scale ×2 | 4 | Bounded detail; sparse long spans still consume vertical space. |
| Fork/split/join legibility | 4 | Separate event semantics; deep sibling comparisons take effort. |
| Honesty | 5 | Recorded, compared and missing stay distinguishable. |
| Incrementally buildable | 4 | Exact partial track ships early; UUID resolution is real work. |
| Mural fit | 5 | Keeps existing detail views, shapes, and navigation. |

**34/40**, design estimate, not a measured usability result.

## What I rejected and why

- **One merged DAG:** ordering and dependency look alike, and 357 incoming edges swallow the decision trail.
- **Always-on parallel graphs:** two viewports to restore and no common clock for a split and its returns.
- **Bare event feed:** cheap to scan, poor at comparing concurrent lifetimes or holding one goal in view.
