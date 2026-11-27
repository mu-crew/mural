# Upstream asks (mu / murmur)

Things mural needs from `mu` or `murmur` that must not be papered over in mural. Each entry
has what we saw, where it lives upstream, how mural copes today (an honest degradation, not a
patch), and what would let mural drop that.

Recorded 2026-11-27, against `mu` 5.7.0 and `murmur` 3.0 in `/Users/mtrojer/hacking/crew`.

| # | Repo | Ask | Severity |
|---|------|-----|----------|
| 1 | murmur | Keep idle panes that have no OSC 7577 resume record | Bug: breaks `Send` |
| 2 | mu | A ctl command to switch model / effort on a running pi agent | Missing feature |
| 3 | mu | Record an orchestrator role for interactive sessions, not just `--orchestrator` spawns | Missing provenance |
| 4 | mu | `LogRow.workstreamName` returns the raw op key, not the workstream | Bug: contract mismatch |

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
