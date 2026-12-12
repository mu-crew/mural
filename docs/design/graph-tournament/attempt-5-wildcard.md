# Wildcard: the Goal Notebook

## Summary
Pin an existing task; make its goal the notebook’s permanent heading.<br>
Read one selected thread or decision, not two graphs competing for attention.<br>
Keep a compact dependency index and an expandable exploration outline beside it.<br>
Represent forks, waves and returned results as nested entries with source receipts.<br>
A missing relationship is a visible gap, never an invitation to guess.

## Data model (TS types)

A notebook is a **lens**, not another mu entity. Reuse `WorkGraph`, `TaskDetail` and `ConversationTree`.

```ts
type ThreadId = `${string}:${string}`; // harness:UUID; never pane/title
type Anchor = { thread: ThreadId; entry?: string; toolCall?: string };
type Ref = { task: string } | Anchor | { call: string };
type Receipt = {
  source: "task_edge" | "call_record" | "transcript" | "binding" | "log";
  key: string; precision: "entity" | "entry" | "tool_call";
  durability: "durable" | "live_only";
};
type Relation = {
  from: Ref; to: Ref;
  verb: "blocks" | "calls" | "judges" | "forks" | "spawns" |
        "creates" | "claims" | "closes" | "returns";
  proof: Receipt; // only evidenced relations enter the outline
};
type Wave = {
  caller: ThreadId; workstream: string; label: string;
  total: number; available: number;
  outcomes?: { confirmed: number; refuted: number; pending: number };
};
type NotebookState = {
  goal: string; selected: Ref;
  contextThreads: ThreadId[]; // user bookmarks, NOT provenance edges
  expanded: string[];
};
type ThreadAccess =
  | { kind: "transcript"; id: ThreadId; capability: "tree" | "linear" }
  | { kind: "pane_only"; paneKey: string; host: string; id?: ThreadId };
```

Exact relation does not imply exact turn. Missing anchors remain absent. Wave identity is `(caller, workstream, label)`, not necessarily one simultaneous burst. Cancellation and failure remain call states, not verdicts. Bookmarks and view state persist locally; durable evidence remains upstream.

## Views & layout

Add **Notebook | DAG** inside Graph; retain Next, Agents and Cmd+K. A 280px index lists the pinned task’s transitive blockers (edges run blocker→goal), with multi-parent cross-references rather than duplicated tasks. Show counts and one level initially. Offer umbrellas/subtree counts in the goal picker: 229/232 work goals have no blockers.

The reader shows task notes, thread scrollback, wave roster or branch comparison. The exploration outline contains evidenced relationships; a separate **context shelf** contains user-chosen, unlinked sessions, never a “touched by” list. No global wires.

Selecting an entry replaces the reader without moving the index. A small return strip says what this result judges, or “return destination unknown.” Keep ThreadView’s artifacts, diffs, composer and review tray; don’t duplicate its renderer. Narrow screens turn the index into a drawer. One selection/history model preserves scroll, leaf, expanded entries and DAG viewport. Existing `Alt+[`/`Alt+]` traverse hops; a labelled Goal button always returns to the pin.

## Visual vocabulary

Shape=type; colour=state; icons=harness/verb. Selection uses a neutral outline. Text/glyphs repeat states for colour-blind readers.

| Entity | Shape | State colour + text | Icon |
|---|---|---|---|
| Task | Square card, left bar | amber blocked; blue working; green done; grey rejected | ☐; mono `ws/id` |
| Delegate check | Diamond beside judged task | green confirmed; red refuted; amber pending | ✓ / × / ? |
| Thread | Rounded capsule/card | blue busy; amber input; grey closed | pi / Claude / Codex badge |
| Branch/fork point | Dot attached to user-prompt rail | blue current; grey inactive, not automatically abandoned | ⎇ + child count |
| Wave | Offset stacked rectangles | tally segments; unknown stays grey | split arrows + N |
| Actor: person | Circular avatar, single ring | neutral; identity text | person glyph; OS username, not necessarily “you” |
| Actor: agent | Hexagonal avatar | activity state + text | harness badge |
| Actor: daemon | Octagonal avatar, dotted rim | subdued neutral | gear; daemon name |
| Actor: unknown | Hollow avatar with gap | grey unknown | ?; NULL/literal user unclassified |

Relations carry verb labels and source receipts. Solid means evidenced; precision and live-only badges qualify it. Dashes are reserved for an explicitly labelled inferred suggestion, never `judges` styling.

## The goal loop walkthrough

Measured example: `vtmux-osc75xx/osc75xx` has 39 blockers. Caller `pi:01a2172d…` produced 18 delegate adds and 40 work-task adds under different actors.

1. Pin `osc75xx`; choose a blocker to read its notes. Today there is **no exact historical work-task→thread link**. Show that gap; a live owner binding, when present and exact, opens the current working session, not its creation turn.
2. Explicitly choose `pi:01a2172d…` on the context shelf. This is a manual hop, not evidence that it created the selected task.
3. Open its prompt rail and inspect the bash calls: 11 contain 42 task adds. Read the decision; timestamps cannot assign tasks to calls.
4. Future-action example: from a chosen user prompt, fork an alternative OSC75xx approach. Persist the exact origin and return destination; inspect the new branch; promote its result to a task; return to the pinned goal with one click. This is **not measured history**.
5. Today’s real fork specimen is separately reachable from the shelf: aiv child `…01a1e95c` → parent `…01a1e942`, last shared entry `12a6fb3c`, with five parent entries after it. Open that exact entry and its owning user prompt; return through history. No claim connects this specimen to OSC75xx.

## Fork/split/join

Fork dots live on user prompts. Preserve the precise source entry (even an assistant entry) separately from the prompt used for display. In-session branches choose a leaf; cross-session forks open a child with “back to origin.” Codex parent-only forks stop at the session, never an invented prompt.

Split produces one wave with a roster of 20, not crossing wires. Selecting a check opens its verdict and evidenced `record_*` judged target, including foreign workstreams. **Join is acceptance, not completion**: show available results separately from explicitly returned/accepted ones. Future Join records destination, source IDs and decision note through supported upstream CLI verbs. Until that contract exists, notes imply no causal `returns` edge. Fork/split/promote/join writes remain v0.4+.

## Scale strategy for 300 sessions / waves of 20 / bushy forks

Render 40 virtualized index rows and one transcript at a time; fetch +20 roster entries per page. Index exact UUID/path headers incrementally, including delegate directories; parse bodies on demand. Never scan 4,226 JSONLs per request or join 85,456 ops against turns. Cache adjacency and task/caller/target lookup by SDK sequence; readers/watchers exist only while subscribed.

Collapse completed waves, inactive forks and closed threads with counts. A 77-member wave remains one entry; pruned details cannot be expanded. For bushy trees show the selected root-to-leaf spine and sibling counts at each prompt, not the whole tree. Search includes collapsed/pruned metadata with coverage labels. High-degree DAG nodes (357 incoming edges observed) open a paginated blocker list; multi-parent references avoid exponential expansion. These are targets, not benchmarks.

## Honesty & degradation

No name×time inference in shipping views. Existing heuristic bindings become unlinked candidates with “inferred” text and dashed boundary; opening one does not assert a relation. Remote UUIDs may be exact but unresolved locally: retain evidence, show host and unavailable transcript. Without a UUID, `pane_only` has pane identity only; glance cannot supply branch/turn provenance. Missing files mean “unavailable,” not “no branches.” About 89% of delegate history is pruned: retain only SDK-exposed totals/callers, show “details pruned”; do not invent record targets, verdicts or return arrows.

## Incremental plan

**Before provenance:** stable UUID identity and closed/delegate resolution; task notebook, prompt rail, exact fork extraction; live delegate `caller`/`record_*` routes via SDK; local context bookmarks and capability gaps. Cross-workstream delegates are already fixed. Historical wave recovery waits for an upstream SDK payload reader; no raw SQL or opaque log-text scraping.

**After provenance:** extend existing mu `listLogs` with task key, `actorSession`, `actorAnchor`; expose durable spawner and historical call/target records. Add per-task evidence entries and exact decision jumps. Parallel tool calls require unique anchors; assistant-only anchors stay entry-level. Local provenance first, synced remote provenance after reader-before-writer format migration. v0.4+ writes use that same evidence contract.

## Rubric self-score

| Criterion | Score / 5 | Limitation |
|---|---:|---|
| Goal-loop speed ×2 | 4 | One-click routes; historical work links absent |
| Scale readability ×2 | 4 | Bounded reader; outline needs usability testing |
| Fork/split/join ×1 | 4 | Explicit origin/return; no global topology glance |
| Honesty ×1 | 5 | Gaps and precision exposed, no invented links |
| Incrementally buildable ×1 | 4 | Identity and SDK work precede rich history |
| Mural vocabulary/navigation ×1 | 4 | Reuses navigation; notebook is a new lens |

Weighted total: **33/40**, not user- or performance-validated.

## What I rejected and why

- **Linked dual graphs:** brushing helps correlation, but consumes the space needed to read the decision; keep DAG as an alternate mode.
- **Force-directed semantic canvas:** attractive exploration, unstable positions and unreadable dense joins; hides uncertainty behind geometry.
- **Branch kanban:** outcome columns make alternatives comparable but erase fork ancestry and exact decision anchors.
- **Chronological swimlanes:** useful replay, poor default goal loop; 300 lanes privilege time over the question being answered.
