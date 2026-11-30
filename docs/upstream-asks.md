# Upstream asks (mu / murmur)

Things mural needs from `mu` or `murmur` that must not be papered over in mural. Each entry
has what we saw, where it lives upstream, how mural copes today (an honest degradation, not a
patch), and what would let mural drop that.

Recorded 2026-11-27, against `mu` 5.7.0 and `murmur` 3.0 in `/Users/mtrojer/hacking/crew`.

| # | Repo | Ask | Severity | Status |
|---|------|-----|----------|--------|
| 1 | murmur | Keep idle panes that have no OSC 7577 resume record | Bug: breaks `Send` | Resolved upstream (murmur `f9102a9`, `fa6351d`; node/bun hosts `381504b`, `2db7154`); nothing to change in mural |
| 2 | mu | A ctl command to switch model / effort on a running pi agent | Missing feature | Resolved (mu `c6620d42`, `a8858435`); adopted in mural |
| 3 | mu | Record an orchestrator role for interactive sessions, not just `--orchestrator` spawns | Missing provenance | Resolved in mu 6.0.0 (`23d8e0fd`, `c4f3f790`, `c683b72b`); adopted in mural (`listSessionRoles`) |
| 4 | mu | `LogRow.workstreamName` returns the raw op key, not the workstream | Bug: contract mismatch | Resolved in mu 6.0.0 (`ed5c12a8`, `1333a31f`); adopted in mural (key-prefix parsing deleted) |
| 5 | murmur | A status read that does not write (`localStatus` syncs the store) | Missing read API | Resolved upstream (murmur `027a1b2`); mural adopts once murmur 3.1 is published |
| 6 | mu | Query ops by actor session / intent / workstream | Missing read API | Resolved by #3's `listSessionRoles` (mu `23d8e0fd`); adopted in mural (no ops window) |
| 7 | murmur | `murmur stop` reports success on delivery, not on effect; pi ignores the Escape mid-tool | Bug: false success | Resolved (murmur `5f35283`, `61d4824`); adopted in mural |
| 8 | mu | `mu-run.ts` propagates `MU_ACTOR_SESSION` / `MU_ACTOR_ANCHOR` (fsj U1) | Missing provenance | Resolved in mu 6.0.0 (`162b96ab`, `ae928186`) |
| 9 | mu | `agent.close` / `task.close` persist repo root, target ref, base / head SHA, preserved ref (fsj U2) | Data loss on teardown | Resolved in mu 6.0.0 (`25330e8d`, `b1a693e5`); mural reads it (`dd52ed9`, `readCloseLanding`) |
| 10 | mu | `task close --if-ready` fails on a rejected required blocker; `--why` / `--evidence` read stdin (fsj U3) | Bug: false `done` closes | Resolved in mu 6.0.0 (`68d7c999`..`13344230`, durable finding mark); **adopted (Slice 2)**: mural's Close is `mu task close --if-ready` with `--evidence -` / `--why -` on stdin; mural's guard no longer re-checks a rejected required blocker (`src/server/actions.ts`, `src/server/landing.ts`) |
| 11 | mu | Transcript-settle delivery independent of shell `mu wait` cursors; `owed` kept across Esc (fsj U4) | Bug: 26.4% lost returns | Resolved in mu 6.0.0 (settle lane, `MU_WAIT_SETTLE`; changelog in `5b3b2d39`) |
| 12 | pi | `pi --fork <src> --at-entry / --before-entry <id> --session-id <uuid>`, `originEntryId` in the header, prompt-1 flush (fsj U5) | Missing feature | Forwarded to pi as an external ask, with the requirement that a fork emits its own OSC 7577 resume record (Rex / vtmux restore) |
| 13 | mu | Typed action context `{initiator, onBehalfOf, origin, actionId}` on register / spawn / note (fsj U6) | Missing provenance | Built on mu `feat/sync-v3` (action receipts, `readActionReceipt`); adopted on mural `feat/slice4` (S4a/S4b). Merge pending (see below) |
| 14 | mu | Typed `DecisionSet` + per-unit landing receipt, sync v3 (fsj U7) | Missing record | Built on mu `feat/sync-v3` (`mu decision`, `mu landing`, `--import-legacy`); adopted on mural `feat/slice4` (S4c/S4d, `mural migrate-receipts` in S4e). Merge pending (see below) |
| 15 | mu | Keep-driving settle entries carry the structured list of shown answers (`details.shown`) | Missing record: returns from settles are corroborated from text | Resolved in mu 6.0.1 (`d8315f6c`); mural reads `details.shown` (`fd3f886`) |
| 16 | pi | Code mode records each nested tool's result id (e.g. `mu_delegate`'s `call_id`) in `details.calls[]` | Missing record: code-mode-issued calls have no caller turn | Open |
| 17 | mu | `agent.close` op payload names the agent's workstream and incarnation (agent id) | Ambiguity: a namesake close in another workstream can't be told apart | Resolved (mu `bdf34628`, `readCloseRecord`); adopted in mural (exact-incarnation match; legacy closes keep the fallback) |
| 18 | mu | Every `markDelegate` state change (`queued→refused`, `refused→queued`, `starting→running`) moves a workstream's `latestSeq` | Missing signal: snapshot readers can't see these transitions | Built on mu `feat/sync-v3` (`delegate-state` ops, capture revision 10); adopted on mural `feat/slice4`. Merge pending (see below) |
| 19 | mu | `listSessionRoles` also reports sessions whose ops carry no `actor_role` (`role: null`) | Missing read API: "no role recorded" needs a payload-loading `listLogs` scan | Resolved (mu `3ed61a91`, `includeUnrecorded`); adopted in mural (`listLogs` scan deleted) |
| 20 | mu | `task.claim` op payload names the claimant's workstream | Ambiguity: a reaped claimant's worktree can't be pinned to one workstream | Built on mu `feat/sync-v3` (`agent_workstream` on the claim delta); adopted on mural `feat/slice4` (S4a: local claims only, scoped probe). Older claims keep the conservative namesake probe. Merge pending (see below) |

**Sync v3 / Slice 4 (2026-11-30).** #13, #14, #18 and #20 are built on mu branch `feat/sync-v3`
(schema 15, capture revision 10, segment writer v3; [design](design/sync-v3-slice4-spec.md)) and
adopted on mural branch `feat/slice4`. Neither branch is merged. mu's schema bump waits for a
coordinated merge with the `hooks-channel-on-osc` Stop-recorder table, and mural's branch
follows it. Until then mu `main` and mural `main` keep the behaviour described in the entries
below.

Status updated 2026-11-27 against mu main `a3003d25` and murmur main `61d4824`, neither
published to npm yet. mural uses the SDKs through `file:` links to the sibling repos and the
CLIs on `PATH` (installed: mu 5.7.0, murmur 3.0.2). Where a fix needs the new SDK, mural waits
for the release rather than vendoring it.

---

## 1. murmur: idle panes without a resume record are dropped

**Seen.** A standalone `pi` pane, idle, started without an OSC 7577 `resume_command`,
disappears from `murmur` status. mural's `Send` to it then fails with
`pane_gone: %4 is no longer here`, even though the pane is alive in tmux.

**Where.** `murmur/src/local.ts:241`:

```ts
if (state === "" && agentName === "" && resumeCommand === "") return null;
```

An idle pane (no OSC 7501 state yet), with no `@mu_agent` and no 7577 record, is
indistinguishable from "not an agent", so it's skipped.

**mural today.** Nothing to do honestly: if murmur doesn't report the pane, mural can't
steer it. `Send` surfaces the `pane_gone` error.

**Ask.** Keep panes whose foreground program is a known harness (`cli` / `pane_current_command`
is `pi`, `claude`, `codex`, …) even with an empty state, or have the harness emit an idle
OSC 7501 state on startup (`crew-osc7501`), so "idle" is reported rather than inferred
from silence.

**Verify.** Start `pi` in a fresh pane, don't type anything, `murmur status --json` lists it;
mural `Send` reaches it.

**Resolved (murmur `f9102a9` + `fa6351d`, merged 2026-11-27).** Panes whose foreground program
is a known harness are kept with an empty state, including `.real` / `.js` wrappers and Rex
children; murmur `381504b` + `2db7154` cover `node` / `bun`-hosted harnesses on tmux through
the process environment. mural needs no change: the projector already turns every pane murmur
reports into an agent with a `murmur` target, and `Send` is `murmur prompt <jump_target>`.
Live check pending: the installed murmur CLI is 3.0.2 (without the fix), and the SDK at
`61d4824` cannot open the 3.0.2 store read-only (schema 14, needs 15), so an end-to-end Send
to a fresh idle pi pane can only be checked once murmur 3.1 is installed.

## 2. mu: no ctl command to switch model mid-session

**Seen.** mural's `ModelSelector` can't change the model / effort of a running `mu` pi
agent.

**Where.** `mu/src/ctl/protocol.ts:86`:

```ts
export const CTL_COMMANDS = ["new", "reload", "compact"] as const;
```

There's no `model` (or `/model <provider/id>[:effort]`) command on the ctl channel.

**mural today.** `ModelSelector` shows the current model (from murmur telemetry / the pi
JSONL) and disables switching (`MID_STREAM_SWITCH_SUPPORTED = false`), with the tooltip
"Mid-stream /model switching awaits mu ctl support; use Promote/Split to pick model for new
agents".

**Ask.** Add a ctl command, e.g. `model <provider/id> [effort]`, delivered to pi as
`/model …`, and expose it as a `mu agent` verb (`mu agent model <name> <model> [--effort]`)
so mural can call it via `execFile` like the other verbs.

**Verify.** `mu agent model <w> anthropic/claude-haiku-5-5 --effort low` changes the running
agent's model; murmur telemetry reports the new model.

**Resolved (mu `c6620d42` + `a8858435`).** `mu agent model <name> <provider/id> [--effort]`
switches the model over the ctl socket (exit 2 off ctl). mural calls it from the `model` action
(`src/server/actions.ts`) instead of typing `/model` into the pane, and `ModelSelector` is no
longer frozen (`MID_STREAM_SWITCH_SUPPORTED` removed). It works once the `mu` on `PATH` is a
release with the verb; until then the action surfaces mu's "unknown command" error.

## 3. mu: no recorded orchestrator role for interactive sessions

**Seen.** mural shows an agent's role (orchestrator / worker / delegate / standalone). Only
agents spawned with `mu agent spawn --orchestrator` carry a recorded role (`@mu_role` pane
option, read by murmur). The usual orchestrator, a human-started `pi` session driving `mu`,
has no recorded role.

**Where.** `mu/src/agents/spawn.ts:725` and `:917` set `@mu_role` only at spawn time.
`ops.actor_session` (`mu/src/provenance.ts`) records *which* session issued an op, but not
in what capacity.

**mural today.** `src/server/roles.ts` infers `orchestrator` when a non-worker session issued
orchestration ops (`task.add`, `agent.spawn`, `agent.send`, `agent.close`, `workstream.init`,
`task.reap`; see `ORCHESTRATION_INTENTS` in `src/server/adapters/mu.ts`). The badge is
dashed and its tooltip says "inferred from mu ops". Sessions that orchestrated before
`actor_session` capture (CAPTURE_VERSION 7), or that never issued one of those intents,
show as standalone.

**Ask.** Record the role where `mu` already knows it, e.g.:
- stamp an `actor_role` next to `actor_session` on ops (orchestrator when the session isn't a
  registered agent of that workstream), or
- a durable `mu session role <orchestrator|…>` set by the mu skill / pi extension when a
  session starts orchestrating, readable by SDK (`listSessions()` or similar).

**Verify.** A plain `pi` session that runs `mu task add …` is reported by the SDK as an
orchestrator of that workstream; mural shows a solid (recorded) badge.

**Resolved upstream (mu `23d8e0fd`, `c4f3f790`, `c683b72b`).** Every op stamps `actor_role`
(`orchestrator|worker|delegate`, null for system actors), and `listSessionRoles(db, { since })`
returns `{ actorSession, workstream, role, lastSeq }` without payloads. **Adopted in mural.**
`readOrchestrators()` (`src/server/adapters/mu.ts`) reads `listSessionRoles` incrementally
(`since` = last `lastSeq`) and keeps sessions mu recorded as `orchestrator`, per workstream;
`classifyRole` reports them as recorded (solid badge, source `mu:ops`). `readProvenance()`
carries each op's `actorRole`, and the Goal orchestrator pill counts only goal ops mu recorded
as `orchestrator`. mural's `ORCHESTRATION_INTENTS` copy and its inference are deleted. A session
whose ops all predate `actor_role` (capture revision < 8), or that mu never tagged, has no
recorded role: mural shows it as `unrecorded` (dashed, "role not recorded by mu"), not
standalone, and does not guess. Standalone means the session has no mu ops at all (see #19).

## 4. mu: `LogRow.workstreamName` is the raw op key

**Seen.** `listLogs()` rows return `workstreamName` like `crew-rex/fix-valid-server#23677`
or `crew-rex/a->crew-rex/b`, not `crew-rex`.

**Where.** `mu/src/logs.ts`: the log SELECT aliases `l.key AS workstream` (lines 84 and 98),
and `rowFromDb` (line 328) copies that into `workstreamName`, whose doc comment (line 31)
says "Workstream this entry belongs to". So both `key` and `workstreamName` hold
`ops.key`.

**mural today.** `readOrchestrators()` derives the workstream from the key prefix
(`key.split("/")[0]`, stripping `#n`), commented at the call site.

**Ask.** Return the real workstream name in `workstreamName` (join `workstreams` or parse
the key in one place in mu), or fix the doc comment if `key` is the intended contract.

**Verify.** `listLogs(db, { limit: 5 })` rows have `workstreamName === "crew-rex"` for keys
under `crew-rex/…`; mural can drop the prefix parsing.

**Resolved upstream (mu `ed5c12a8`; `1333a31f` moved mu's own renderers to `LogRow.key`).**
**Adopted in mural.** The key-prefix parsing went with the old `readOrchestrators()` body; the
workstream now comes from mu (`SessionRole.workstream`, the same derivation as
`LogRow.workstreamName`).

## 5. murmur: no status read that doesn't write

**Seen.** The SDK's `localStatus(store, …)` calls `readLocal`, which runs `store.syncLocal`, an
immediate write transaction (`murmur/src/local.ts:422`, `murmur/src/store.ts:838`). It needs a
writable store, and opening one writable can migrate or reset the store. That breaks mural's
rule: read through the SDK, write only through the CLI.

**mural before murmur 3.1.** It polled `murmur status --json` via `execFile` (80–110 ms per call), so murmur's
own CLI did its bookkeeping write. The SDK store was opened `{ readonly: true }`, only for the
version check and `glance` (`src/server/adapters/murmur.ts`).

**Ask.** A pure read, e.g. `readStatus(store, identity, now)` on a read-only store, using the
recorded `since` values without syncing (or `syncLocal` behind an explicit opt-in). Live tmux
panes not yet recorded can carry `since = now` and a `recorded: false` flag.

**Verify.** `openStore({ readonly: true })` + the new read returns the same panes as
`murmur status --json`, and the store file's mtime / WAL stay unchanged.

**Resolved upstream (murmur `027a1b2`), adopted in mural (murmur 3.1).** `readStatus(store,
identity, now)` is a pure read on a read-only store, with a per-pane `recorded` flag. mural now
reads status in process: `openStore({ readonly: true })` + `readStatus`, no subprocess on the poll
path. Tests over a disposable `murmur init` state dir check that it returns the same panes as
`murmur status --json --cached` and leaves `state.db` bytes / mtime and the WAL unchanged
(`src/server/adapters/murmur.test.ts`). The two open questions, answered:

- **Who records sightings and crashes now?** `murmur collect --quiet --floored`, still on the CLI,
  run at most every 15 s while a client is active. Its floor applies to peers only; its local
  read (`readLocal`) always records. The same CLI call also creates the store after a fresh
  `murmur init` (init writes only identity.json) and upgrades an older schema, which a read-only
  open refuses. While no client is active, mural records nothing; murmur's own tmux status bar
  or dash still do.
- **Identity without the legacy migration.** mural calls `loadIdentity()` only once
  `<stateDir>/identity.json` exists, so the murmur2 migration branch is never reached; a missing
  file maps to `not_initialized`. **Residual ask (small):** a pure `readIdentity()` in the SDK, so
  mural need not know the identity file's name.

## 6. mu: no query for ops by actor session, intent and workstream

**Seen.** To attribute orchestrator roles, mural needs "which sessions issued `task.add` /
`agent.spawn` / … and in which workstream". The SDK only offers `listLogs` (whole rows, with
payloads), so mural reads a 20,000-row window and then follows new rows (`readOrchestrators`
in `src/server/adapters/mu.ts`). The reviewer measured ~18 MiB of transient heap for 71
matching rows on a copy of the local DB. Evidence older than the window is lost when mural restarts.

**mural today.** It reads that window incrementally, filters to `ORCHESTRATION_INTENTS`
(`src/shared/orchestration.ts`), and derives the workstream from the key prefix (see #4).

**Ask.** A narrow read, e.g. `listActorOps(db, { intents, since })`, returning
`{ seq, actorSession, intent, workstream }` with no payloads. Or, better still, #3 (a recorded
role), which makes this query unnecessary for roles.

**Verify.** One call returns every orchestration op by session without loading payloads; mural
drops the window and the key parsing.

**Resolved by #3** (`listSessionRoles`, mu `23d8e0fd`): one call, no payloads. Adopted with #3:
the 20,000-row `listLogs` window and its key parsing are gone.

## 7. murmur: `stop` reports success without stopping pi

**Seen (smoke test, 2026-11-27).** A `mu` pi worker running `sleep 90` was stopped via
`murmur stop <jump-target> --json`: it returned `{"ok":true,"action":"stop"}`, but the pane kept
"Working" and `sleep 90` kept running. A hand-sent `tmux send-keys -t %63 Escape` (twice) did not
interrupt it either. The ctl path (`mu agent abort`) stopped the same agent in ~36 ms.

**Where.** `murmur/src/dash-input.ts:162` (`buildEscapeDelivery`: `tmux send-keys … Escape`);
`stop` treats a delivered key as success.

**mural today.** It uses `mu agent abort` for every mu agent (works). For murmur-only panes,
a `murmur stop` that exits 0 is reported as **unconfirmed** ("Escape sent; murmur cannot confirm
the agent stopped"), never "Done" (`src/server/actions.ts` `mapMurmur`).

**Ask.** Make `stop` confirm the effect (wait for the pane's OSC 7501 state to leave
`working`, bounded, and report `stopped: true|false`). Use a harness-specific interrupt where
Escape isn't one: for pi, the ctl socket if present (that's what `mu agent abort` uses).

**Verify.** `murmur stop` on a pi pane running a long bash tool returns `stopped: true` once
the pane is idle, or `stopped: false` with the state it saw.

**Resolved (murmur `5f35283` + `61d4824`).** `stop --json` uses pi's ctl `abort` when the socket's
`hello` names the pane's own agent (else Escape), then reads the state back for up to 5s: exit 0
only with `stopped: true`; `not_stopped` (`stopped: false`) and `unconfirmed` (`stopped: null`)
exit 1. mural (`mapMurmur`) maps them to done / error / unconfirmed. An older murmur's bare exit 0
(no `stopped` field) is still reported as unconfirmed.

## 8–14. Fork / split / join asks

Recorded from the approved [fork / split / join spec](design/fork-split-join-spec.md) §7, where each has its evidence (refutations r1–r9 in [`fsj-tournament/refutations.md`](design/fsj-tournament/refutations.md)) and the slice it unlocks. In short:

- **#8 (U1) mu provenance from `mu-run.ts`.** `delegate.register` ops carry no `actor_session` (0/44 since capture v7; 75% of post-v7 `NULL` groups) because `mu/extension/mu-run.ts` subprocesses lack `PI_SESSION_ID`. Ask: propagate `MU_ACTOR_SESSION` / `MU_ACTOR_ANCHOR`.
- **#9 (U2) mu keeps landing metadata on close.** `releaseWorktree` / `deleteAgent` drop `root` / `base`; `agent.close` ops never log them (1,510 worktree closes). Ask: persist `repo_root, target_ref, base_sha, head_sha, preserved_ref` before teardown. mural today: reads what is still live; otherwise shows "landing unverified".
- **#10 (U3) mu close gate.** `--if-ready` treats any `CLOSED/*` blocker as ready, including `rejected` merges (3 real goals closed `done` over one); `--why -` / `--evidence -` store a literal `-`. Ask: fail on a rejected required blocker; read stdin for both. **Adopted in Slice 2:** Close runs `--if-ready` (a not-ready no-op is reported as refused), prose on stdin; mural keeps only the checks mu can't make (waves, LAUNCH slots, merge landing).
- **#11 (U4) mu settle delivery.** 26.4% of delegate calls never settle into the caller transcript: shell `mu wait` consumes `wait_cursors` and Esc wipes `owed`. Ask: decouple the transcript acknowledgement from shell waits and keep `owed` across Esc. mural today: `⇠` only on observed entries.
- **#12 (U5) pi entry-level fork.** Stock RPC `fork` only cuts before a user message, in its own process, and writes no file for prompt-1 forks. Ask: `pi --fork <src> [--at-entry <id> | --before-entry <id>] --session-id <uuid>`, with `originEntryId` + position in the child header and prompt-1 forks flushed. ~~mural today: whole-session fork only; historical branches read-only.~~ **Not needed (2026-11-29):** mural Slice 3 forks at / before any entry and continues historical branches through `mu agent navigate` (pi's own `navigateTree` over mu's ctl socket); see the spec's Amendments.
- **#13 (U6) mu typed action context.** mural can only pass `--caller mural:<id>` and `--author mural`. Ask: `{initiator, onBehalfOf, origin, actionId}` on register / spawn / note, exposed on the receipt read surface.
- **#14 (U7) mu typed DecisionSet.** Ask: a validated decision record (`kept ∪ dropped ∪ deferred = candidates`, `supersedes`, per-unit `source_sha → landed_sha`), synced in segment v3. mural today: dashed `JOIN [v1]` / `LANDED [v1]` notes, migrated when it lands. **Built (2026-11-30, merge pending):** #13 and #14 are mu `feat/sync-v3`, adopted on mural `feat/slice4`. The legacy notes are imported by `mural migrate-receipts` (dry run by default; `JOIN [v1]` all or nothing per set, `LANDED [v1]` per receipt).

## 15. mu: keep-driving settles carry no structured `shown` list

**What breaks.** `settleBody` (`extension/settle-events.ts`) returns `{head, blocks, shown}`, but `nudge.ts` `entry()` writes the `mu-keep-driving` custom message with `content` only. `shown` goes only to the in-memory `delivered()` callback. A reader of the transcript can't tell which answers a settle delivered, except by matching answer headers in text. A report that quotes another call's header then looks like a second delivery.

**mural today** (`src/server/adapters/session/pi-jsonl.ts`, `841dca0`). It uses `details.shown` / `details.calls` when present. Otherwise, a header counts only if it starts a block, names the call's own task, and the settle's own head names the call as consumed. This under-reports (shown as unknown, never claimed) in "Another event came before…" blocks and in follow-up wave settles whose head names no ids.

**Ask.** Write `details: { shown: body.shown }` on the `mu-keep-driving` entry.

**Verify.** A settle that shows answer A, where A's report quotes B's header, records `shown = [A]`.

## 16. pi: code mode records no per-call result mapping

**What breaks.** A code-mode tool result's `details` is `{calls: [{id, name, args, status, durationMs, error?}], fullOutputPath}`: one row per nested tool invocation, without the nested tool's result. So a `mu_delegate` issued from code mode leaves no record of which call id it created. mu's call row doesn't store the pi `toolCallId` either (`extension/delegate.ts`). A count of invocations isn't a mapping, and ids printed in the output can be echoes.

**mural today** (`841dca0`). Code-mode-issued calls get no caller turn, so their `LAUNCH` slots stay unverified.

**Ask.** Record each nested tool's structured result details (at least `mu_delegate`'s `call_id`) in `details.calls[]`. Or mu could store the caller's tool call id on the call row.

**Verify.** A code-mode script that issues two `mu_delegate` calls leaves both call ids in its tool result details.

## 17. mu: `agent.close` records only the agent's bare name

**What breaks.** `closePayload(text, name, landing)` (`src/worktree.ts`) writes `{text, name, landing}`. The op's workstream is the closing session's, not necessarily the agent's, and it carries no agent incarnation. mural ties a task's landing to its claimant by `task.claim`: the actor is the agent name and `owner_id` is the incarnation. But it can't prove which `agent.close` belongs to that incarnation when an agent with the same name in another workstream also closes.

**mural today** (`14836c0`). It takes the single `agent.close` of that name in the window between the claim and the next claim or release. Zero or several candidates, a prose close, or a claimant still registered all mean no record (dashed, needs `L`). Residual: if the claimant's row vanished without its own close while exactly one namesake closed in the window, that close is taken.

**Ask.** Add `workstream` (the agent's) and `agent_id` (the incarnation that `task.claim` records as `owner_id`) to the `agent.close` payload, and expose them from `readCloseLanding`.

**Verify.** Two agents named `worker` in workstreams `x` and `w` both close. Each `agent.close` names its own workstream and agent id.

**Resolved** in mu `bdf34628`: `agent.close` payloads carry `workstream` and `agent_id`, read by `readCloseRecord(row)` → `{name, workstream, agentId, landing}`. **Adopted** in mural (`closeRecords`, `src/server/adapters/mu.ts`): a typed close whose `agentId` equals the claim's `owner_id` is the record (exact incarnation, any workstream); a typed close naming another incarnation is never the claimant's, so the residual above is gone. Pre-#17 closes (`agentId: null`) keep the conservative spawn-window fallback. Tests: `test/adopt17.test.ts`.

## 18. mu: some delegate state changes move no sequence

**What breaks.** `markDelegate` (`src/delegates.ts`) updates `delegate_calls` inside `withOpContext`, but that table's UPDATE isn't captured as an op. Only the task-status side effects are, and they're no-ops when the status doesn't change. So `queued→refused`, `refused→queued` (reissue) and `starting→running` leave every workstream's `latestSeq` unchanged: it was probed with the SDK, scratch stayed at 7→7. A snapshot reader keyed on sequences (mural's Goal, task and graph views) can't see these transitions.

**mural today** (`8618c26`). Views refresh on any workstream's `latestSeq`. After an unseen `queued→refused`, the client keeps refusing `C` until the next move, which is safe. After an unseen `refused→queued`, the client can show `C` as allowed, but the server's `POST /api/actions/close` re-runs the guard and refuses the write.

**Ask.** Make every `markDelegate` transition emit an op (for example `delegate.<state>` in the call's workstream), so `latestSeq` moves. This touches capture, so it needs a coordinated capture-revision release, not a dev build against the live DB.

**Verify.** `markDelegate(c, "refused")` on a queued call advances the call's workstream `latestSeq`.

**Built (2026-11-30, merge pending)** on mu `feat/sync-v3`: a `delegate-state` op (`queued`, `starting`, `running`, `refused`) under the call task's key moves `latestSeq`. Adopted on mural `feat/slice4`.

## 19. mu: `listSessionRoles` skips ops without a role

**What breaks.** `listSessionRoles` (`src/logs.ts`) filters `actor_role IS NOT NULL`. A session whose ops all predate `actor_role` (capture revision < 8), or whose ops mu did not tag (a plain note from a human-started session), is missing from the result, the same as a session with no mu ops. Those are different claims: the first is a mu actor whose role mu did not record, the second is not a mu actor.

**mural today** (`roles_unrecorded`). `readSessionRoles` (`src/server/adapters/mu.ts`) reads `listLogs` incrementally (`since` = last seq) and aggregates per `actorSession`: recorded roles, orchestrated workstreams, and whether any op has no role. The first read loads every op with its payload (about 100 ms on a 77,000-op DB); later reads see only new ops.

**Ask.** Return the null-role triples too (`role: ActorRole | null`), or add a flag, so one payload-free aggregate answers both questions.

**Verify.** On a DB with a pre-rev-8 op from `pi:old`, `listSessionRoles(db)` includes `{ actorSession: "pi:old", role: null }`.

**Resolved upstream (mu `3ed61a91`).** `listSessionRoles(db, { since, includeUnrecorded: true })`
returns `SessionRoleOrUnrecorded[]`: one `role: null` row per (session, workstream) whose ops
recorded no role, from the same payload-free aggregate. **Adopted in mural.** `readSessionRoles`
(`src/server/adapters/mu.ts`) calls it with `since` = the last `lastSeq` and keeps the same
per-session aggregate (recorded roles, orchestrated workstreams, `unrecorded`); the `listLogs`
scan and its first-read payload load are gone.

## 20. mu: `task.claim` names the claimant, not its workstream

**What breaks.** A `task.claim` op records the claimant's name (`source`) and incarnation (`owner_id`), not the workstream its agent row lives in (`claimTask --agent-workstream` may differ from the task's). Once mu reaps that row (ghost-reap), nothing ties the incarnation to a workstream, and the worktree registry is keyed by `(workstream, agent)`.

**mural today** (Slice 2, `readClaimWorktrees` in `src/server/adapters/mu.ts`). JOIN probes the checkouts of every agent that claimed a candidate task: a live incarnation pins its workstream; for a reaped one, every registry row of that name made at or before the claim, in any workstream. A namesake's checkout can make JOIN refuse; dirty work is never passed.

**Ask.** Add the claimant's `workstream` to the `task.claim` payload (or keep a durable incarnation → workstream record past reap).

**Verify.** `claimTask(t, {agentName: "worker-1", agentWorkstream: "x"})` writes a claim op that names `x`.

**Built (2026-11-30, merge pending)** on mu `feat/sync-v3`: a claim that sets `owner_id` records `agent_workstream`. Adopted on mural `feat/slice4` (S4a). `readClaimWorktrees` looks at local claims only, probes the reaped claimant's own workstream, and keeps the namesake probe for older claims.
