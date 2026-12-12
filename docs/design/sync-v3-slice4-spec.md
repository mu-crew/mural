# Design rev 2: mu sync v3 + mural Slice 4

**Baseline:** mu `main` at `bdf34628`; mural at `ae7fe53`. mu #17 (`readCloseRecord`) and #19 (`listSessionRoles(db, { includeUnrecorded: true })`) are already landed and adopted. Keep both integrations; do not reopen them in Slice 4.

**Release contract:** Ship schema **15** on this baseline, capture revision **10**, and segment writer **v3** together. The reader accepts v2 and v3 lines in the same file. Typed decisions and landing receipts are portable. Action receipts, delegate runtime state, and ownership remain machine-local. mural keeps `LAUNCH [v1]` for membership and launch observation; only new `JOIN` and `LANDED` note writes are replaced on typed-capable installations.

This is a read-only design report. The baselines and source paths were checked; no files or live databases were changed, and no implementation tests were run.

## 1. Typed action context and local receipts — #13 / U6, F1

### CLI and SDK

Add the following options to `mu delegates register <call-id>`, `mu agent spawn <name>` with or without `--task`, and `mu task note <id> [text]`:

```text
--action-id <uuid> --initiator <principal>
[--on-behalf-of <user-id>] [--action-origin <thread-or-task-ref>]
```

`--action-id` and `--initiator` are required together. Optional fields without the pair, or action flags with `agent spawn --attempt`, are usage errors (exit 2). With no action flags, existing behavior and output are unchanged. Context is **declared attribution**, not authentication, authorization, or proof that the selected thread executed the action. Do not infer it from the environment. Existing caller, author, and actor fields retain their meanings.

```ts
type TaskKey = `${string}/${string}`;
type OpHlc = string; // existing serialized HLC, including originating machine ID
type ActionPrincipal = `mural:${string}` | `user:${string}` | `agent:${TaskKey}`;

interface ActionContext {
  actionId: string;
  initiator: ActionPrincipal;
  onBehalfOf: `user:${string}` | null;
  origin:
    | { kind: "thread"; sessionKey: `pi:${string}`; entryId: string }
    | { kind: "task"; task: TaskKey }
    | null;
}

type ActionResultRef =
  | { kind: "delegate"; callId: string; task: TaskKey }
  | { kind: "note"; task: TaskKey; noteOp: OpHlc }
  | { kind: "spawn"; agent: TaskKey; agentId: number;
      delivery: "not-requested" | "sent" | "unsent" | "unknown" };

interface ActionReceipt {
  context: ActionContext;
  verb: "delegate.register" | "agent.spawn" | "task.note";
  target: string;
  state: "pending" | "done" | "failed" | "unknown";
  phase: "reserved" | "spawned" | "sending" | null;
  result: ActionResultRef | null;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}
```

Canonicalize UUIDs to lowercase. Accept `--action-origin thread:pi:<uuid>@<entryId>` or `task:<ws>/<id>`; a bare session is not a turn. `--on-behalf-of` takes the full `user:<opaque-id>` token. Use mu’s existing name validators, preserve the case of opaque entry IDs, and bound opaque IDs to 128 bytes without control characters. Do not put paths, email addresses, prompts, or credentials in identity fields.

Add `actionContext?: ActionContext` to `RegisterDelegateOptions`, `SpawnAgentOptions` (including `TaskSpawnRequest.spawn`), and `AddNoteOptions`. Tagged SDK calls return the receipt and a `replayed` flag; the receipt is sufficient to return a historical result without reconstructing a live agent, task, or delegate row. Tagged CLI JSON exposes `actionReceipt` and `replayed`, including structured outcomes for busy, retryable failure, and unknown delivery. Export `readActionReceipt(db, actionId)`, and add `actionContext`, `hlc`, and `machineId` to `LogRow`.

### Storage and request identity

Add `action_context TEXT` to `op_ctx` and `ops`. Add a machine-local `action_receipts` table, with **no foreign keys**:

```text
action_id TEXT PRIMARY KEY NOT NULL
verb, target_key, request_sha, action_context, state TEXT NOT NULL
result_json, error_code TEXT NULL
created_at, updated_at TEXT NOT NULL
spawn_phase TEXT NULL; reserved | spawned | sending
agent_key TEXT NULL; actual allocated workstream/name
agent_id INTEGER NULL
pane_id, pane_identity, msg_id, transport TEXT NULL
spawn_evidence_json TEXT NULL
```

Constrain verb, state, and phase to their enumerations. The spawn evidence holds only what recovery needs: the exact task row ID if task-bound, staging or carrier identity, launch-intent evidence, and transport-specific confirmation data. It does not hold the prompt.

- Hash canonical `{verb,target,context,request}` with SHA-256. Include the resolved natural scope, all explicit semantic options and input bytes, and markers for omitted options. Exclude output flags, generated names and timestamps, and delivery results. For implicit `--task` briefs, hash the omission marker; record a digest when first resolving the brief and refuse to start a new attempt under that ID if the derived brief changed. No brief lookup is needed to replay a finished receipt.
- An action ID is unique on its originating DB. Same ID/different hash is conflict 4, even if the prior attempt failed. No TTL and no automatic failover to another DB. A rebuild from ops reports loss of the action journal; it must not imply that retrying old IDs is safe.
- **Register and note:** check the receipt before requiring a live target. Commit receipt, mutation, and captured ops in one immediate transaction. A different action ID cannot take credit for an already-registered call. A note receipt records the HLC of its actual note put, not a projected note ordinal. A rollback commits neither the mutation nor a success receipt.
- **Capture:** synchronous nested scopes inherit and restore context even when they mint a new group; suppression clears it. Across spawn awaits, pass context explicitly to spawn/failure events and to claim and brief writes. Never hold `op_ctx` across an await or export action context to the child agent. The action ID correlates groups; it is not a group ID.

### Spawn: one journal for taskless and task-bound tagged calls

Tagged spawns use `action_receipts`, **not** `spawn_receipts`: the latter requires a non-null task FK and remains unchanged for untagged/manual/auto attempts. The tagged path reuses the spawn, claim, rollback, and first-delivery primitives; it does not run a second, independently retryable task attempt.

Take a strict file lock for the complete attempt, using the `withSpawnAttemptLock` pattern in `mu/src/agents/lock.ts`: key by canonical originating DB and action ID in the DB’s lock directory, using `locksDir()` for in-memory tests. Use the existing token-fenced release and dead-PID reclaim. Age alone does not let a caller steal a live lock. A caller that cannot acquire the lock returns busy/pending and performs no effects.

| Durable state | Write and recovery contract |
|---|---|
| `pending / reserved` | Reserve before `--next-free`, staging, or pane creation; preallocate the first `msg_id` when a prompt is requested. Persist the chosen name and exact staged identity as they become known. When the lock can be reacquired and creation was never attempted, roll back any owned staging and reset. A dead creator with no effects does not strand the ID. |
| `pending / spawned` | Record launch intent **before** crossing the external creation boundary; persist pane birth identity as soon as reported and tie registry insertion/finalization to its exact incarnation. On recovery, before any `sending` entry exists, undo only this attempt’s claim and clean up only this attempt’s resources. Use expected-owner and pane-birth fences, never a namesake. Reset once no prompt could have been written and cleanup is confirmed. |
| `pending / sending` or `unknown` | Journal `sending`, the exact target, transport, and available confirmation baseline before the first write. This includes `job.start` for plugins that take a first prompt at start. Probe saved `msg_id`, session/run baseline, or carrier effect evidence on retry. Verified acceptance may finish the receipt; absence, an evicted receipt, or an unreachable endpoint is not permission to resend. Do not spawn a replacement. |
| `failed` | Means **proved unsent and rolled back**. A same-hash retry under the lock may reset to `reserved` and allocate a fresh per-attempt message ID. A synchronous refusal after journaling `sending` qualifies only if the transport proves no write occurred and rollback succeeds. A timeout or process death at that boundary does not qualify. |
| `done` | Return the saved result without checking whether the agent still exists or has been replaced. Cover both confirmed first delivery and successful spawn with no prompt requested. |

`spawned` covers the interval between requesting creation and receiving the pane ID. A missing callback is not proof that no pane was created. Journal the existing backend/carrier evidence at that boundary and use it for recovery. If the creation request is still unresolved, report **pending with recovery detail**, not a clean reset. A surviving taskless pane whose delivery cannot be established is **unknown** and must not be duplicated. A pre-send pane that can be proved owned, unsent, and removed is retryable. Do not free a host slot or clear a claim by name; use the same guarded cleanup as the existing spawn paths. A successful delivery followed by failed brief pinning or wait arming is still delivered.

## 2. Typed decision sets and landing receipts — #14 / U7, F2, F4–F6, F8

A decision revision and a landing receipt each use **one whole-record `put`**. A decision belongs to a Goal and set; a landing receipt belongs to a code unit and one completion of that unit. A receipt can serve more than one Goal without claiming that an entire set landed.

```ts
type CandidateRef =
  | `thread:pi:${string}` | `task:${TaskKey}` | `delegate:${string}` | `wave:${string}`;
type DecisionId = string; // lowercase SHA-256

interface DecisionSet {
  id: DecisionId;
  goal: TaskKey;
  setId: string;
  parents: DecisionId[];
  candidates: CandidateRef[];
  dispositions: { ref: CandidateRef; verdict: "keep" | "drop" | "defer"; reason: string }[];
  evidence: { ref: CandidateRef; sha256: string }[];
  rationale: string;
  author: string;
  legacyNote: OpHlc | null;
}

interface LandingReceipt {
  id: string;
  unit: TaskKey;
  completion: OpHlc;
  targetRef: `refs/heads/${string}`;
  targetSha: string;
  baseSha: string | null;
  sourceSha: string;
  landedSha: string;
  mode: "ancestor" | "attested";
  author: string;
  legacyNote: OpHlc | null;
}

interface DecisionRead {
  state: "none" | "decided" | "pending" | "conflict";
  current: DecisionSet | null;
  heads: DecisionId[];
  revisions: DecisionSet[];
}
```

### Storage, capture, and scope

Define the new portable tables in `mu/src/db-decisions.ts` and include their DDL in `CURRENT_SCHEMA`:

```sql
CREATE TABLE decision_sets (
  goal_key TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  hlc TEXT NOT NULL,
  body_json TEXT NOT NULL CHECK (json_type(body_json) = 'object'),
  PRIMARY KEY (goal_key, decision_id, hlc)
) WITHOUT ROWID;
CREATE INDEX idx_decision_sets_scope
  ON decision_sets(goal_key, json_extract(body_json, '$.setId'), hlc);

CREATE TABLE landing_receipts (
  unit_key TEXT NOT NULL,
  receipt_id TEXT NOT NULL,
  hlc TEXT NOT NULL,
  body_json TEXT NOT NULL CHECK (json_type(body_json) = 'object'),
  PRIMARY KEY (unit_key, receipt_id, hlc)
) WITHOUT ROWID;
CREATE INDEX idx_landing_receipts_completion
  ON landing_receipts(unit_key, json_extract(body_json, '$.completion'), hlc);
```

`body_json` is the canonical wire body, with arrays and objects stored as such, not as JSON inside strings. The HLC is the **put occurrence**, not part of the body or content ID. The same body at two HLCs is one logical record with two witnesses. In particular, a put in a dead life does not prevent recording the same content in a new life. A duplicate delivery of the same op does not add a witness.

- Add all three tables to `EXPECTED_TABLES`; classify `decision_sets` and `landing_receipts` in `PORTABLE_TABLES`, and `action_receipts` in `MACHINE_LOCAL_TABLES` and rebuild’s `UNREBUILDABLE_TABLES`. Add `decision` and `landing` to `SYNCED_ENTITIES`. None of the new tables has an FK to a task, agent, or predecessor row.
- In `mu/src/capture.ts`, extend `CAPTURED_COLUMNS`, `KEY_COLUMNS`, and `INSERT_COLLISION` to satisfy their exhaustive table checks. For the two `WITHOUT ROWID` tables, collision checks use the full composite PK and **never** `NEW.rowid`, `rowid`, or integer-ID guards. Keep the integer-ID guard set explicit. Refuse replacement collisions and updates; refuse deletes unless capture is suppressed. Protect all three tables in `mu/src/cli/db-query.ts`’s `PROTECTED_TABLES`.
- The typed writer reserves an HLC with `nextHlc` inside its immediate transaction, then inserts the row under the reserved intent. A guarded `AFTER INSERT` trigger emits one put with `json(NEW.body_json)` and that reserved HLC, using the shared op-column emitter without ticking the clock a second time. The local trigger rejects a mismatched intent or unreserved HLC. Apply and rebuild insert under echo suppression, with the incoming HLC. The SDK does not hand-insert a second op.
- Ordinary hard deletion leaves typed audit history intact. Live reads first require a live task in a live workstream, then use the same horizon as task/note fold: `compareHlc(put.hlc, taskHorizon) > 0`, where the horizon is the newest covering task or workstream hard tombstone, or none. Filter **occurrences before deduplicating content IDs**. There is no `goalEpoch` in the API, DB, or hash. A decision above a tombstone attaches whether the peer retained that tombstone or locally forgot it; late tombstones hide only puts they cover.
- In `mu/src/compact.ts`, `mu db forget` deletes the two scoped projections under `withCaptureSuppressed` **inside** the existing immediate transaction, after rechecking the forget plan and alongside deleting the ops. Scope by the exact `ws/` prefix range, not a substring. Emit no tombstones or new ops and retain `action_receipts`. Add occurrence-aware probes to `checkCheapDriftInvariant` and comparisons in `SNAPSHOT_SQL`/`COMPARED`; `projectLog` and `rebuildInto` recreate the typed projections from validated puts. Existing cautions still apply: local forget does not retract published segments or make reimporting forgotten history safe.

### Decision recording and reconciliation

```text
mu decision record <goal-id> -w <ws> --input - --author <name> --json
mu decision show <goal-id> -w <ws> --set <set-id> --json
mu decision list <goal-id> -w <ws> --json
mu decision capabilities --json
```

`record` takes exactly `setId`, `parents`, `candidates`, `dispositions`, `evidence`, `rationale`, and `legacyNote` on stdin. The writer supplies scope, author, ID, and occurrence HLC. It returns `{record,replayed}`. The normal writer leaves `legacyNote` null; the explicit importer supplies it.

- The roster is nonempty and duplicate-free; require exactly one disposition per candidate and at most one evidence digest per candidate. `reason: ""` is valid. Set `rationale.trim()` must be nonempty. Bound a canonical record to 256 KiB and the roster to 512 candidates; reject rather than truncate. `parents` is a unique, sorted list of content IDs: `[]` for a root, `[head]` for a successor, and all current heads for a merge. Hash ordering is independent of the order in which a caller saw heads.
- Apply the same ref canonicalization to mu input, mural’s `LAUNCH [v1]` roster, dispositions, and evidence. Case-fold only the UUID portion of `thread:pi:<uuid>[@entryId]`; preserve the case of `entryId`. Validate task refs by the existing mu name rules; do not invent a stricter roster-only grammar. A bare session ref is a launched arm identity, not its moving leaf; an entry-qualified ref identifies frozen content. Check for duplicates **after** canonicalization.
- A revision belongs to a roster within `(goal, setId)`. Revisions can only descend from parents in the same scope, set, and canonical roster. `readDecisionSet(db, goal, setId, { expectedCandidates })` selects that roster before evaluating the DAG. mural always supplies the canonical LAUNCH roster. Foreign-roster records remain visible as an audit diagnostic, but neither their roots nor their children attached to foreign roots can replace or block a valid LAUNCH decision. An unfiltered mu read reports multiple roster lanes as a conflict, not as a selected winner.
- Within a roster, out-of-order children wait for all live parents; they do not hide resolved heads while waiting. Missing or below-horizon parents cannot attach, and are treated alike for the live read so retaining a tombstone is not required for convergence. Known incompatible links and cycles are invalid and reported, never made heads. Valid competing roots or successors remain heads regardless of HLC or arrival order. Multiple valid heads give `conflict`; unresolved ancestry cannot yield a decided state. In all undecided states `current` is null. Return sorted heads and a deterministically ordered revision history.
- Check identical **live** record retry before head CAS, under the write lock. Otherwise, require `parents` to equal the complete current head set for the supplied roster. Refuse pending ancestry rather than guessing a parent or installing a replacement root. A merge of compatible heads uses the same complete partition and rationale validation as any other decision. No resolution is chosen by timestamps.

### Landing recording and verification

```text
mu landing record <unit-id> -w <ws> --repo <absolute-checkout-root> \\
  --target <named-branch> --target-sha <oid> --completion <hlc> \\
  --source-sha <oid> --landed-sha <oid> --mode ancestor|attested \\
  [--base-sha <oid>] [--legacy-note <hlc>] --author <name> --json
mu landing list <unit-id> -w <ws> --json
```

- **Bind to the folded completion.** `readLandingCompletion(db, unit)` scans live task puts above the task horizon in HLC order. Share status/substate normalization with `foldTask`, including legacy status mapping, defaults, and changed-column deltas. Remember the HLC when the folded pair enters `CLOSED/done`; clear it on leaving that pair or on any subsequent non-null `owner_id` assignment. An owner clear that leaves the task `CLOSED/done` does not invalidate it, including an FK clear from teardown or reaping. `CLOSED/wontfix → CLOSED/done` establishes a new completion even when the op has only `substate`. Return null if the unit is not live, is not currently `CLOSED/done`, or no qualifying completion survives. Use the same reader for record, migration, and display; recheck the requested completion inside the write transaction.
- **No repository ID to configure.** `--repo` selects the checkout to inspect. Neither a path nor a repo hint is part of receipt identity, matching, or validation. This slice stores no checkout path in the typed body. Resolve the target to an exact `refs/heads/...` ref and all supplied OIDs to full lowercase SHA-1 commits; SHA-256 Git repositories are outside this slice. Use argv-only read-only Git, scrub inherited `GIT_*` overrides, and disable replacement objects for verification. Refuse detached or ambiguous targets, missing objects, unreadable Git, or a branch that does not match the pinned target or moves during the check.
- Both modes require `git merge-base --is-ancestor <landedSha> <targetSha>`. `ancestor` additionally requires `sourceSha === landedSha`, a known base, and nonempty `base..source`. `attested` requires distinct source and landed commits and refuses a source at or behind a known base. It verifies where the named landed commit is, not source-to-landed patch equivalence. An identical record for the same completion is an idempotent replay, not a fresh assertion that the branch still contains it.
- `listLandingReceipts` returns records for the **current completion** above the unit horizon, not a Git verdict. mural matches unit, completion, full ref, and exact current source when known. With no independently resolved tip, an attested receipt can speak only for its own named source OID, which must resolve in the selected checkout and pass the source/base checks. Re-run ancestry against the **current** branch on every verification. Missing checkout or branch, unreadable comparison, or a force-push that removed the landed commit cannot produce a solid receipt. Keep independent live direct-ancestry evidence and dashed patch matches. A receipt never closes a task, performs a merge, or bypasses a blocker.

### Read SDK and capability probe

Export `listDecisionSets`, `readDecisionSet`, `readLandingCompletion`, `listLandingReceipts`, `readNoteOpRefs`, and `readRecordCapabilities` through `mu/src/index.ts`. `readNoteOpRefs(db, task, noteNumber)` matches the live note’s fold identity and returns **every** surviving matching put HLC, not an inferred winner. The capability SDK reports `{schema, capture, typedRecords}`. Unsupported DBs report `typedRecords:false`; typed readers raise a typed unavailable error rather than returning empty history.

`mu decision capabilities --json` adds `dbPath`, `segmentRead:[2,3]`, and `segmentWrite:3`. Resolve the same DB path as the writer, open it read-only, and **do not use `handle()`**: even with ambient sync disabled, that wrapper imports state and opens the DB writable. The probe must not create, import, migrate, ingest, or flush. Record/show/list commands use the existing error envelope: bad shape 2, missing live scope 3, stale CAS/completion or operation conflict 4, unreadable Git/DB 5.

## 3. Delegate refresh and claimant scope — #18 and #20, F7

- **#18:** Add `_cap_delegate_calls_mark` in `mu/src/capture.ts`: `AFTER UPDATE OF state`, with the echo guard, actual state change, and `op_ctx.intent = 'delegate.' || NEW.state` limited to `queued`, `starting`, `running`, and `refused`. Emit one machine-local `delegate-state` put under the **call task’s** natural key, with `{"call_id":…,"from":…,"to":…}`. Registration, `finishDelegate`, rejected CAS, metadata-only updates, and rollback emit no such op. Existing task-status capture remains unchanged. The op passes `TOUCH_OP_FILTER` and advances the call workstream’s `latestSeq`, even when the record target is elsewhere. List `delegate-state` in `MACHINE_LOCAL_ENTITIES`; preserve it as log history in rebuild, not as reconstructed `delegate_calls`.
- **#20:** In `_cap_tasks_upd`, add `agent_workstream` to the changed-column JSON only under `task.claim` when `owner_id` actually changes to non-null. Resolve it by joining `NEW.owner_id` through `agents` to `workstreams`. No extra field for `--self`, release, raw owner updates, or same-owner no-ops. Both `owner_id` and `agent_workstream` are history, not peer ownership or task-fold inputs.
- Add the four delegate intents plus `decision.record` and `landing.record` to the typed intents, `VERBS`, and `renderKnown` in `mu/src/log-render.ts`. `mu log` and the TUI Recent card use the same structured rendering; none of these intents should fall through to raw op output.
- In mural’s `readClaimWorktrees`, filter claims to `c.machineId === localMachineId(db)` before looking at registry IDs. A still-live incarnation is matched by its `agents.id` and exact local `cwd`/`base`, then checked against that registry path. For a reaped claimant with `agent_workstream`, probe matching `listWorktrees(db, agentWorkstream)` rows with `w.agent === c.source` and `w.createdAt <= c.createdAt`. For older local claims without scope, retain the conservative cross-workstream namesake probe. The `worktrees` table contains `path`, `agent`, `workstream`, `root`, `base`, `last_collected_head`, `created_at`, and `target_ref`—**no incarnation column**. A historical match narrows what to probe; it does not prove exact incarnation. A peer claim cannot stand in for local checkout evidence, and an unreadable checkout required by Join is not clean. Keep the already-adopted #17 exact close match and its legacy fallback, and the #19 role read.

## 4. Segment v3, replay, upgrade, and rollout — F2–F4, F7

**Framing.** Preserve the v2 envelope and raw payload rules. A v3 line adds required `actionContext` (object or null) immediately before `payload`. Insert canonical JSON for that field between `op` and raw `payloadText` in the existing unit-separated CRC input. V2 CRC bytes are unchanged. Do not put `actor_session`, `actor_anchor`, or `actor_role` on the wire. CRC and sealed manifests detect corruption, not forged authorship.

**Typed ops.** Use `decision` / `decision.record` / `<goal>#<id>` and `landing` / `landing.record` / `<unit>#<id>`, both put-only. The body is the SDK record minus `id` and scope. The ID is lowercase SHA-256 of canonical JSON `[entity, scope, body]`: sort object keys, sort roster/disposition/evidence arrays by canonical ref, and sort `parents` by ID. Preserve prose bytes. Use the same shape and hash validator in local writes, ingest, and rebuild. The validator does not require parents, a live scope, a local Git checkout, or a local agent to be present during replay. Historic prose under those entity names without the reserved intents is log-only; retain it in rebuild and do not newly publish it as typed history. Reserve both entity names in log writes and use the same publish predicate for pending lines and unpublished-op counts.

**Op identity and duplicate comparison.**

1. Use one comparator for `applyIncomingOp` and the already-recorded check on non-monotonic re-appended blocks. Run it on **every** existing `(machine_id, hlc)` before projection, including monotonic ingest, `--repair`, conflict copies, and `sync --from`. Compare entity, key, op, group, actor, intent, and normalized payload/context. Normalize payload using the existing wire/stored-text rules; canonicalize typed bodies, but don’t round or reorder arbitrary legacy JSON. Do not compare local `seq`, ingest time, or provenance fields absent from the wire.
2. For a `note` `del` only, permit the payload difference if either side is the compacted `{}` representation, provided all other comparable fields match. This handles replay after `mu db compact` on the receiver **and** regenerated blank tombstones from a compacted sender. It does not excuse a different context, a different tombstone key, or a changed payload on a put. Do not restore or reapply a compacted payload on duplicate delivery.
3. In `ops.action_context`, SQL `NULL` denotes a legacy source that did not carry the field; JSON text `null` denotes an explicit no-context v3 value. New local ops and v3 ingest store explicit JSON. V2 and a source DB without the column supply legacy absence. Both read as `null` to SDK consumers. An otherwise identical replay may fill a legacy SQL `NULL` from the first explicit v3 value, including explicit JSON `null`; never erase known context with a legacy read. Two explicit values must match. This one-way enrichment changes only context, not projection.
4. An identical delivery is a no-op for projection. An identity/body conflict, invalid typed op, or malformed v3 line reports a line defect and stops there, with the **preceding prefix and watermark committed**. Catch these at the line boundary; do not throw out the segment transaction’s good prefix. Preserve the existing handling of known machine-local entities sent by a peer. `sync --from` uses the same comparison and validation and retains its atomic snapshot-ingest behavior.

**Compatibility.** Read `[2,3]`; write `3` for all newly encoded lines, including regenerated tails. Keep good v2 prefixes, machine IDs, offsets, and watermarks. Accept v2/v3 sidecars with the existing layout and seal; stamp new sidecars v3. The pre-v2 directory guard still rejects v1 evidence, including an empty file with a v1 manifest. Unknown future versions stay protected from append, truncate, and repair; move the synthetic unknown-v3 fixtures in `mu/test/segments-mixed-version.test.ts` to v4 and add real v2/v3 seam fixtures. Guard `action_context` reads in `segments.ts` (`pendingLines`), `sync.ts` (`ingestFromDb`), `logs.ts`, and `rebuild.ts` with the existing `PRAGMA table_info(ops)` pattern. In particular, flushing a read-only pre-upgrade import fixture must not select a nonexistent column. Rebuild preserves local op history and action context, not local receipts or peer ownership.

**DB upgrade.** Set `CURRENT_SCHEMA_VERSION=15` on the stated baseline, keep `MIN_ACCEPTED_SCHEMA_VERSION=14`, and set `CAPTURE_VERSION=10`. DDL, added columns, indexes, replacement triggers, and both `schema_version` stamps commit in one `upgradeSchema` immediate transaction. No v14 op rewrite or prose backfill. Preserve the explicit v13 importer and its `13→14` step; finish `14→15` while the imported copy is still unpublished. Do not reuse `PRAGMA user_version`: `adoptSettleLane` still preserves bits (`v | 2`). Fresh DBs start at schema/capture `15/10`, `user_version=2`. An old writable binary refuses the new schema, and a new writer refuses unsupported stamps. Read-only opens alone do not establish capabilities.

**OSC coordination.** Unit 2 of `/Users/mtrojer/hacking/crew/2026-11-29-hooks-channel-on-osc.md` adds a machine-local Stop recorder table in `mu/src/db-schema.ts`. Coordinate `CURRENT_SCHEMA_VERSION`, table classification, and schema tests at merge time: use one combined bump if shipping together, or the next free schema number if the recorder’s bump ships first. The Stop recorder has no capture trigger or segment entity; capture revision 10 and sync v3 do not collide with it.

**Development and cutover.** Use disposable `MU_DB_PATH` **and** `MU_SYNC_DIR`; clear inherited overrides and do not set `MU_ALLOW_MIGRATE`. `MU_DB_PATH` wins over `MU_STATE_DIR`. The development-build guard protects the resolved default live DB from migration and publication, not arbitrary live paths or already-open handles. For rollout, stop writers and long-lived extensions, flush v2 on every host, and take consistent DB and segment backups. Upgrade all readers and writers with ambient sync off, verify stamps and `mu doctor`, then resume sync and enable mural typed writes. A v2-only reader stops at the first v3 line; a mixed fleet is a cutover condition, not a supported steady state. After the first published v3 line, roll forward or restore a **coordinated** DB/segment backup with an explicit decision about post-cutover data loss. Do not downgrade one writer against the shared directory.

## 5. mural adoption and `[v1]` migration — F1, F5–F7

### Actions, Join, and Landing

- **Capabilities and attribution.** Read through the readonly SDK and write through the CLI. Enable typed writes only when the SDK and actual CLI agree on capability and canonical DB path; use that same path for execution. Retain legacy writes only for a positively identified legacy pair. Unknown command output alone, I/O failure, or mismatch is not permission to downgrade or dual-write. Keep `buildEnv` scrubbing, existing caller/author labels, and declare `mural:<installation-id>` with an optional local operator alias. Use the exact selected turn or Goal/task origin when available, otherwise null. Display declared action context separately from actor/session role and transcript-return evidence.
- **Launch retry.** Retain a distinct action ID and stable request inputs for each LAUNCH note, registration part, and spawn arm within the live mural request/runner. Keep pre-minted fork session IDs and observation checks. A pane or transcript proves that an arm exists, not by itself that its first prompt was accepted. Retry the same ID after a proved retryable failure; on busy or unknown, consult mu’s receipt and existing exact evidence, never manufacture a fresh ID to get around an uncertain send. A subtask runner must be able to reconcile its pending action even if its own provisional claim made the task ineligible for *fresh* dispatch. Keep bounded retry/hold behavior; do not spin on failure.
- **No mural restart replay promise.** Fork progress and the subtask watch/attempt state are in memory. An explicit Fork Retry with an unknown request ID after restart refuses instead of minting a new set or relaunching arms. Keep the existing observation and manual recovery paths; do not automatically re-drive lost launches after restart. mu’s journal can still replay a known, unchanged action on the originating DB across CLI process restarts. Slice 4 adds no mural DB or durable launch queue.
- **Join.** In typed mode, `POST /api/actions/join` carries structured `setId`, `parents`, dispositions, evidence, and rationale instead of formatted prose. The server derives the candidate roster from canonical LAUNCH slots, checks the complete partition, and serializes on the Goal. Keep checkout dirty/unknown refusal and reread LAUNCH and the typed heads after the slow probe before calling `record`; the DB CAS handles a competing typed writer, not filesystem changes. Extend `GoalSet` with `decisionState` and `decisionHeads`. `JoinReview` sends all displayed heads for an explicit reconciliation, and disables both the record button and keyboard submit when the partition is incomplete, the rationale is blank, the state is pending/unavailable, or the request is busy. Per-candidate reasons may remain empty. Goal, Join, and Next use typed IDs, not note numbers, for decision/card identity; legacy note numbers remain display labels.
- **Landing.** `L` retains server-side target and source resolution and calls `mu landing record` with a pinned target OID and the folded completion. Display and Close use fresh verification on the selected checkout. In typed mode, a legacy LANDED note is at most dashed evidence; it cannot stand in for a missing or stale typed receipt. Independent live Git ancestry can still establish a solid fact. Existing Close/`--if-ready`, launch, wave, and merge guards remain in force.
- **Precedence.** For a canonical LAUNCH roster, a valid typed decision takes precedence. Use legacy decisions only when there is no applicable typed record, and mark them dashed. Do not use a legacy note to mask pending, conflict, read failure, or capability mismatch. A foreign-roster record alone does not suppress legitimate legacy history for that LAUNCH.

### Explicit migration

```text
mural migrate-receipts --goal <ws>/<id> [--origin-views <file>] [--apply]
```

Default is dry-run. Run on one designated upgraded writer after draining legacy writers/sync and before enabling typed writes. Keep every original note and label. Report planned imports, already imported records, and skips with reasons. Do not import `ACCEPT:` prose or fabricate action context.

- **JOIN: all or nothing per `(goal, setId)`.** Inventory all attributable `JOIN [v1]` notes for the set, including recognizable malformed ones. Require strict mural authorship, review kind, one exact canonical LAUNCH roster, a unique surviving note put for each revision, and one complete, unambiguous chain. For numeric `supersedes`, require the exact historical **origin note view used to write the child**. An optional origin-views file supplies retained contemporaneous views, keyed by child-put HLC, mapping the historical ordinals to stable note-put HLCs. Match the supplied identities against surviving ops, validate each predecessor’s scope/roster and the complete linear chain, and reject incomplete or inconsistent evidence. A current note ordinal, the numeric suffix of an op key, peer `seq`, and sorting by HLC are not proof of that view. Without proof, skip the **whole** set. A single strict root with no other JOIN for the set needs no numeric-link proof.
- **Atomic apply.** Use a migration-only form of `mu decision record`, `--import-legacy --input -`, for one set’s ordered revisions and an expected Goal-note snapshot token. Compute the token from the live note-log snapshot and scope horizon, not projected row IDs or max `seq`. Recheck it and the absence of competing typed history under one immediate transaction; validate and insert the complete chain oldest first, or write nothing. The SDK exposes the same read-only token to the planner. Every imported revision includes its `legacyNote` HLC. An exact completed import is replayable; a partial or conflicting existing history is reported, not filled around. A failed import must not publish a typed prefix that makes an older decision look current.
- **Late legacy notes.** Report unlinked JOIN notes, specifically those newer than the effective typed head (`legacyNote` for an imported head, put HLC for a native head). If a late or unprovable note could supersede an imported head, surface migration divergence and withhold that head as a solid decision for Join/Next. Show the unresolved legacy note as dashed history, even if its ordinal can no longer be interpreted. A fresh, explicit native decision against the current heads may settle it; do not auto-import or silently reinterpret it.
- **LANDED: per receipt.** Require strict mural authorship, the note on the exact unit, a unique note put, and proof that it described the current completion. Compare the completion at the originating note view with today’s folded completion. A note HLC after today’s close is necessary but not sufficient if the origin’s view is ambiguous. Resolve abbreviated SHAs in the selected checkout, verify source/base and current target ancestry, and retain `ancestor` versus `attested`. A legacy path can help locate a candidate checkout but is not proof of identity. Leave stale, ambiguous, or unverifiable notes dashed. Identical successful imports reuse their content ID.

## Parallel Implementation Plan

Paths below are **relative to the named repository**. Freeze the public types, canonical bodies, schema keys, and v2/v3 fixtures first. Dependencies are merge gates; work against frozen interfaces can start earlier. Each shared file has one owner at a time.

| mu unit | Exact files and acceptance | Dependencies |
|---|---|---|
| **M1 — Schema, capture, context, and rendering** | `src/db-schema.ts`, `src/db-decisions.ts` (new), `src/db.ts`, `src/state-import.ts`, `src/action-context.ts` (new), `src/op-context.ts`, `src/capture.ts`, `src/logs.ts`, `src/log-render.ts`, `src/cli/db-query.ts`; `test/db.test.ts`, `test/state-import.test.ts`, `test/state-import-released.integration.test.ts`, `test/entities.test.ts`, `test/capture.test.ts`, `test/capture-persistent.test.ts`, `test/db-query.test.ts`, `test/log-render.test.ts`, `test/log-render-intent.test.ts`. Own the coordinated schema stamp and repin the generated capture DDL once. Exercise upgrade/rollback, v13 import, settle bits, `WITHOUT ROWID` inserts/guards, #18 refresh/non-events, #20 claim deltas, and log rendering. | Baseline; coordinate OSC Unit 2 before merging. |
| **M2 — Action journal and spawn retry** | `src/action-receipts.ts` (new), `src/agents.ts`, `src/agents/lock.ts`, `src/agents/spawn.ts`, `src/agents/spawn-plugin.ts`, `src/agents/spawn-rollback.ts`, `src/agents/task-spawn.ts`, `src/delegates.ts`, `src/tasks/claim.ts`, `src/tasks/edit.ts`, `src/cli/agents.ts`, `src/cli/delegates.ts`, `src/cli/tasks/wire.ts`, `src/cli/tasks/edit.ts`; `test/action-receipts.test.ts` and `test/action-spawn-recovery.integration.test.ts` (new). Test exact replay after deletion, different-hash conflict, taskless `--next-free`, live-PID exclusion, dead pre-pane/pre-send reset, transient same-ID retry, and no resend after an ambiguous write. | M1 schema and context. |
| **M3 — Typed record semantics and commands** | `src/typed-records.ts`, `src/decisions.ts`, `src/landings.ts`, `src/cli/decision.ts`, `src/cli/landing.ts` (new), `src/fold.ts`; `test/decisions.test.ts`, `test/landings.test.ts`, `test/typed-records-cli.test.ts` (new). Own canonical validators, shared task-horizon/status-pair helpers, roster-scoped DAG/CAS, atomic import, capabilities, and Git verification. Test both roster conflicts and reconciliation, partial lifecycle deltas, stale imports, and branch movement. | M1 table and capture contract. |
| **M4 — Wire, ingest, rebuild, and forget** | `src/segment-line.ts`, `src/segment-manifest.ts`, `src/segment-resume.ts`, `src/sync-dir-guard.ts`, `src/segments.ts`, `src/sync.ts`, `src/apply.ts`, `src/rebuild.ts`, `src/drift.ts`, `src/compact.ts`; `test/segments.test.ts`, `test/segments-manifest.test.ts`, `test/segments-filtering.test.ts`, `test/segments-mixed-version.test.ts`, `test/sync.test.ts`, `test/apply.test.ts`, `test/rebuild.test.ts`, `test/drift.test.ts`, `test/compact.test.ts`. Test monotonic and re-appended identity conflicts, valid-prefix commit, compact on either side, old readonly sources, mixed-version resume/repair, identical content across recreation, asymmetric forget, and late tombstones in both arrival orders. | M1 columns/classification and M3 validators/fold helpers. |
| **M5 — Public integration and cutover** | `src/index.ts`, `src/cli.ts`, `src/cli/handle.ts`, `CHANGELOG.md`; `test/sync-v3-cutover.integration.test.ts` (new). Wire exports, commands, and error mapping. Verify the capability probe cannot migrate and rehearse a two-DB installed-binary cutover: old-reader stop, mixed prefix, repair, convergence, and rollback boundary. | M1–M4. |

| mural unit | Exact files and acceptance | Dependencies |
|---|---|---|
| **S4a — SDK/CLI adapter, provenance, and freshness** | `src/server/adapters/mu.ts`, `src/server/actions.ts`, `src/server/identity.ts`; `test/mu-adapter.test.ts`, `test/cli-actions.test.ts`, `test/identity.test.ts`, `test/adopt17.test.ts`. Own the read/write interfaces for the following units. Test capability/path mismatch, caller/context separation, cross-workstream refresh, and live/reaped/local/peer claimant cases without regressing #17/#19. | M1–M3 contracts; M5 exports for integration. |
| **S4b — Launch actions and retry** | `src/server/fork.ts`, `src/server/split.ts`, `src/shared/fork.ts`, `src/client/components/ForkDialog.tsx`; `test/fork-actions.test.ts`, `test/split-launch.test.ts`, `test/ui-fork.test.tsx`. Test same-ID retry after definite failure and indeterminate outcomes, pre-minted session observation, shutdown, and refusal of a replay after progress is lost. | S4a action interface and M2. |
| **S4c — Decisions in Goal, Join, and Next** | `src/shared/conventions.ts`, `src/shared/types.ts`, `src/server/goals.ts`, `src/server/projector.ts`, `src/server/http.ts`, `src/client/components/JoinReview.tsx`, `src/client/views/GoalView.tsx`, `src/client/views/NextView.tsx`, `src/client/lib/set-cards.ts`; `test/goal-sets.test.ts`, `test/join-http.test.ts`, `test/ui-join.test.tsx`, `test/s1b-next-sets.test.tsx`. Test canonical roster matching, foreign-roster isolation, all-head reconciliation, blank rationale refusal, stale submissions after checkout probing, and legacy display. | S4a record interface and M3; parallel with S4b. |
| **S4d — Landing and Close integration** | `src/server/landing.ts`, `src/server/projector.ts`, `src/server/http.ts`, `src/shared/types.ts`, `src/client/components/LandingPanel.tsx`; `test/landing.test.ts`, `test/landing-honesty.test.ts`, `test/landing-http.test.ts`, `test/ui-landing.test.tsx`. Develop the landing ladder in parallel; integrate shared files after S4c. Test unconfigured equivalent checkouts, wrong checkout, re-completion, force-push, and Close refusal where receipt evidence is stale or unreadable. | S4a and M3; S4c for shared files. |
| **S4e — Migration and release** | `src/cli.ts`, `src/server/receipt-migration.ts` (new), `test/receipt-migration.test.ts` (new), `docs/ROADMAP.md`, `docs/upstream-asks.md`. Verify dry-run, retry, remapped ordinals, failed mid-batch with no typed prefix, late legacy JOIN divergence, and stale LANDED refusal. Release only after the M5 rehearsal and installed-binary fork, wave, Join, and Landing smoke tests on disposable state. | S4a, S4c, S4d and M3 import contract; release gate depends on M5 and S4b. |


## Final Amendments (Resolving Refuter Round 2: R2-1 – R2-4)

These four rules override earlier wording in sections 1–5 and the Parallel Implementation Plan:

1. **R2-1 (`DecisionSet` unanchored parents — no permanent deadlock):**
   - Live DAG evaluation does NOT make missing or below-horizon parents unrecoverably block writes or wipe out anchored heads.
   - Surface `(anchoredHeads ∪ unanchoredUndominatedTips)` as **reconcilable `conflict`** (never non-writable `pending`) whenever an unanchored tip exists alongside anchored heads or alone with missing/below-horizon parents.
   - `mu decision record` and `JoinReview` accept an explicit reconciliation revision whose `parents = sorted(anchoredHeads ∪ unanchoredTips)`, which anchors itself and subsumes those tips.
2. **R2-2 (`LandingReceipt` cross-machine / clone verification without `mu.repoId`):**
   - Keep strict `sourceSha` + `baseSha` + `landedSha` commit resolution at **write time** in `mu landing record` (storing full 40-char lowercase OIDs).
   - At **read/display verification time** when `tip` is `null` on a peer or second clone: require `landedSha` to resolve in the selected checkout and pass `git merge-base --is-ancestor <landedSha> refs/heads/<branch>` (and if `baseSha !== null`, require `baseSha` to resolve, `baseSha !== landedSha`, `baseSha !== sourceSha`, and `baseSha..landedSha` non-empty), verify `sourceSha !== landedSha` by OID inequality, and run `isAncestor(sourceSha, baseSha) === false` **only if** `sourceSha` is present in the local object store.
3. **R2-3 (`CURRENT_SCHEMA`, `applyOp`, file splits, and fast-gate ownership across M1–M5):**
   - All new DDL in `CURRENT_SCHEMA` MUST use `CREATE TABLE IF NOT EXISTS` and `CREATE [UNIQUE] INDEX IF NOT EXISTS` (required by `applySchemaDdl`, `rebuildInPlace`, and `expectedObjects()`).
   - **M1** owns: schema 15 + capture rev 10 + `PORTABLE_TABLES` / `MACHINE_LOCAL_TABLES` / `UNREBUILDABLE_TABLES` (`src/rebuild.ts`) + safe `case "decision": case "landing":` stubs in `src/apply.ts` + `#18` / `#20` capture + `log-render.ts` intents + `test/schema-task-fields.test.ts` + `test/entities.test.ts`.
   - **M2** owns: `action_receipts` + `src/agents/spawn-remote.ts` + `src/agents/lease-carrier.ts` + split `src/cli/agent-spawn.ts` (do not grow `src/cli/agents.ts` past 1,500 LOC).
   - **M3** owns: `DecisionSet` + `LandingReceipt` core + SDK + handler-level unit tests (not CLI wiring).
   - **M4** owns: segment v3 + `apply.ts` full projections + `drift.ts` + `src/cli/rebuild.ts` + `test/cli-rebuild.test.ts` + `test/checks.test.ts` + `test/segments-mixed-version.test.ts` + split `src/segment-compare.ts` (keep `src/segments.ts` under 1,500 LOC).
   - **M5** owns: CLI wiring (`src/cli.ts`, `src/cli/handle.ts`, `mu decision` / `mu landing` subcommands) + `test/cli-json-wire-matrix.test.ts` + `test/cli-bare-namespace-help.test.ts` + `test/cli-help-sorted.test.ts` + `test/typed-records-cli.test.ts`.
4. **R2-4 (`DecisionRead.hlcById`, `S4c` client files, and `staleLockMs: 0`):**
   - Add `hlcById: Record<DecisionId, OpHlc>` (live put HLC per `DecisionId` above `taskHorizon`) to `DecisionRead`.
   - Add `src/client/components/SetCardRow.tsx`, `src/client/components/ProvenanceBands.tsx`, and `src/client/lib/provenance.ts` to `S4c`.
   - `action_receipts` file lock MUST pass `{ strict: true, staleLockMs: 0 }` (matching `importState`) so dead-PID locks are reclaimed immediately without a 30s delay.
5. **Coordination with `hooks-channel-on-osc.md`:** All Slice 4 `mu` units (`M1`–`M5`) land on branch `feat/sync-v3` in `/Users/mtrojer/hacking/crew/mu` (branched from `ce8b7cce`) so `mu` `main` stays untouched until `SCHEMA_VERSION` is coordinated with the parallel `hooks-channel-on-osc` Stop-recorder table.
