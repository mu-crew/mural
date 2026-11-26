# Spike 3 — Non-TTY steering & `Jump` from a detached server

Date: 2026-11-26 · Versions probed: `mu 5.4.0`, `murmur 2.6.0`, tmux 3.8 (macOS), Node 26.
Question: what do `murmur jump`, `mu agent send`, `mu agent answer` and `mu agent abort` do when `cli-actions` runs them with `execFile` from a detached, non-TTY `mural` server started inside tmux, outside tmux, or inside Rex?

## TL;DR

1. **`mu agent send|answer|abort` need no TTY, no `$TMUX` and no Rex env.** They work the same in all three launch contexts.
   - They read only `MU_DB_PATH` / `MU_STATE_DIR` and talk to the agent over the pi ctl socket.
   - Hook harnesses on tmux use the `tmux` binary (`paste-buffer`, `send-keys`) by explicit pane id.
   - Probes with the env stripped (`TMUX`, `TMUX_PANE`, `TERM_PROGRAM`, `REX_*`) and with `{PATH, HOME}` only gave identical exit codes and JSON.
2. **`murmur jump` is the one verb that is context-dependent.** It needs a terminal *client* to move, and `mural` is not one.
   - **Outside tmux and not in Rex**, jump always fails: `open terminal failed: not a terminal` (exit 1).
   - **Inside Rex** (`TERM_PROGRAM=rex` and `REX_SESSION` inherited), it should open a new Rex tab with `rex window new`. This is code-traced only, not run live (see "What was not verified").
   - **Inside tmux**, jump issues a bare `tmux switch-client -t <pane>` with no `-c`. tmux then moves *some* attached client, not necessarily the user's browser-side terminal. It reports success.
3. **Recommendation for `cli-actions`:**
   - Always pass `-w <workstream>` and a scrubbed env.
   - Send text via stdin (`-`).
   - Treat `murmur jump` as best-effort.
   - Resolve the target client explicitly (see "Jump mitigations").

## Files traced

| File | What it told us |
| --- | --- |
| `murmur/src/cli/jump.ts`, `cli/jump-run.ts` | `murmur jump <target>`: `requireIdentity()`, then `openStore()`, then `runJump`. Any thrown error becomes one stderr line and exit 1. There is no `--json`. |
| `murmur/src/jump-select.ts` | `runJump`: parses the token (`not a valid jump target.`), takes a fresh `status()`, and finds the pane by host_id + server + pane (`%N is no longer here.`). If `attached_pane` is set it calls bare `mux.attach` and nothing else. Remote agents may prompt through `fzf` for a hardware tap. Otherwise it calls `jumpToAgent`. Every failure goes through `reportJumpFailure`: one line on stderr, exit 1. |
| `murmur/src/agents.ts` (`jumpToAgent`, `outsideTmux`, `runOutside`, `spawnRunner`) | The decision table is in the next section. |
| `murmur/src/mux.ts` (`attach`, `runTmux`, `tmuxArgs`) | `attach` is `tmux -L default switch-client -t %N` (stdin ignored, 3s timeout) with no `-c`. A default-server pane is always addressed explicitly, so `$TMUX` does not isolate it. |
| `murmur/src/jump-target.ts` | The token is `j1:` + base64url of `[host_id, server, pane]`. Invalid input exits 1 with `not a valid jump target.` |
| `murmur/src/goto.ts` | This is `murmur dash --goto`, *not* `murmur jump`. It hard-fails outside tmux (`must run inside tmux; bind it to a tmux key.`). **`cli-actions` must not use it.** |
| `mu/src/cli/agent-send.ts` | `cmdSend`, `--interrupt` (`cmdSendInterrupt`), `--wait`. The JSON receipt is `{agentName, sentBytes, transport, fresh, delivered, undelivered?, runs?, msgId?, ack?, warnings?}`. |
| `mu/src/cli/agent-answer.ts` | `cmdAnswer`: one short line per key (no `\r\n`). JSON is `{agentName, transport, keys, ack}`. |
| `mu/src/cli/agents.ts` (`cmdAbort`) | `abortAgent` result is emitted verbatim in the `--json` envelope: `{agent, workstream, aborted, before, after, elapsedMs, stopped?, ...}`. Default wait is 30 s (`DEFAULT_ABORT_TIMEOUT_MS`). |
| `mu/src/cli.ts` (`classifyError`, `emitJson`, `UsageError`) | Exit-code classes and the JSON envelope. |
| `mu/src/mux/detect.ts`, `mux/tmux.ts`, `mux/rex.ts` | The backend is detected per process: `MU_MUX`, then `$HERDR_ENV`, then `$TMUX` or `$TMUX_PANE`, then Rex (`$REX_SESSION` with `TERM_PROGRAM=rex`), then whichever binary works (tmux first). Nothing checks `isTTY` except colour output. |

## `murmur jump` decision table (code-traced, `jumpToAgent`)

| Agent | `$TMUX` in murmur's env | Action | Non-TTY result |
| --- | --- | --- | --- |
| local | unset, not Rex | `sh -c "tmux attach -t '%N'"` with inherited stdio | **Fails.** `open terminal failed: not a terminal`, then `could not attach to <agent> (tmux attach -t '%N' failed).` Exit 1 (probed on live `worker-1`). |
| local | unset, `TERM_PROGRAM=rex` and `REX_SESSION` set | `rex window new -s $REX_SESSION <label> -- sh -c "tmux attach -t '%N'"` | Returns at once. The tab owns the attach. Not run live. |
| local | set (any value) | Checks the pane is live with `list-panes`, then `tmux -L default switch-client -t %N` (no `-c`) | Exit 0 and no output if tmux found a client. **The client moved is tmux's pick, not mural's user's** (see below). Exit 1 `could not attach ... (tmux switch-client failed)` when no client is attached. |
| remote | unset, not Rex | `ssh` probe, then `sh -c <attach>` with inherited stdio | The attach fails without a TTY: exit 1 `attach to <target> failed.` |
| remote | unset, Rex | probe, then `rex window new` | As the local Rex row. |
| remote | set | probe, then a hidden wrapper tmux session, then bare `switch-client` | Same wrong-client hazard. It also creates a `*~` wrapper session. |
| any with `attached_pane` | any | Bare `switch-client -t <attached_pane>` and **no** `$TMUX` check | The wrong-client hazard even outside tmux. |

## Probe results

Probes were run with a Node `execFile` harness (stdin closed, no TTY, 20 s timeout) in three envs:
- `inherit`: the full env of an agent pane, so it includes `$TMUX`.
- `noMux`: `TMUX`, `TMUX_PANE`, `TERM_PROGRAM` and `REX_*` removed.
- `minimal`: `{PATH, HOME}` only.

The harness is at `/tmp/spike3/probe.mjs`. Every probe targeted a nonexistent agent, a stale pane or a bogus token, except where noted. No live agent was sent text, answered or aborted.

| # | argv | Result (same in all 3 envs unless noted) |
| --- | --- | --- |
| 1 | `mu agent send nosuch hi -w mural-mvp --json` | exit **3**, stdout `{"ok":false,"error":"AgentNotFoundError","message":"no such agent: nosuch","next":null,"exit":3}` |
| 2 | same, without `--json` | exit 3, stderr `not found: no such agent: nosuch`, stdout empty |
| 3 | `mu agent send nosuch hi --json` (no `-w`) | `inherit` and `noMux`: exit 3 (workstream taken from inherited `MU_WORKSTREAM`). `minimal`: exit **2**, `{"error":"UsageError","message":"no workstream: pass -w <name>"}`. |
| 4 | `mu agent send nosuch --json` | exit **2**, `error:"CommanderError"`, `missing required argument 'text'`, with a `usage` array |
| 5 | `mu agent send nosuch "" --interrupt -w … --json` | exit **2**, `UsageError`: `--interrupt needs a non-empty prompt` |
| 6 | `mu agent send nosuch -hello -w … --json` | exit **2**, `CommanderError`: `unknown option '-hello'`. **Text starting with `-` is parsed as a flag.** |
| 7 | `mu agent send -w … --json -- nosuch -hello` | exit 3. `--` works, as long as every option comes before it. |
| 8 | `mu agent send nosuch - -w … --json` with stdin `multi\nline text` | exit 3, so stdin text is accepted. This is the safe path for arbitrary text. |
| 9 | `mu agent send nosuch "" -w … --json` | exit 3 (the empty-text check applies only to `--interrupt` or pi's ctl at delivery time) |
| 10 | `mu agent answer nosuch 1 -w … --json` | exit **3**, `AgentNotFoundError` |
| 11 | `mu agent answer nosuch $'a\nb' -w … --json` | exit **2**, `UsageError`: `give the answer as one or more keys, each one line` |
| 12 | `mu agent answer worker-2 1 -w mural-mvp --json` (a live **pi** agent, which is the caller itself; the `AgentAnswerUnsupportedError` refusal happens before any keystroke) | exit **2**, `{"error":"AgentAnswerUnsupportedError","message":"agent worker-2 runs pi on the ctl channel: answer its dialog in the pane"}`. `answer` only works on hook harnesses (claude, codex, cursor, muse). |
| 13 | `mu agent answer nosuch -- -1 -w … --json` | exit 3, but **human-format output**. Anything after `--` is treated as a key, so `-w mural-mvp --json` became keys. Put options first. |
| 14 | `mu agent abort nosuch -w … --json` | exit **3**, `AgentNotFoundError`, message `... (in workstream mural-mvp)` |
| 15 | `mu agent abort nosuch --timeout x … --json` | exit **2**, `CommanderError`: expected a positive number |
| 16 | `mu agent send mural-mvp/nosuch hi --json` (qualified ref, no `-w`) | exit 3. The ref carries its own workstream, so `-w` is optional here. |
| 17 | `murmur jump garbage` / `murmur jump j1:@@@` | exit **1**, stderr `not a valid jump target.` |
| 18 | `murmur jump j1:<valid token, pane %999999>` | exit **1**, stderr `%999999 is no longer here.` (all envs) |
| 19 | `murmur jump <live worker-1 token>` with `TMUX`, `TMUX_PANE`, `TERM_PROGRAM`, `REX_SESSION` removed | exit **1**, stderr `open terminal failed: not a terminal` and `could not attach to worker-1 (tmux attach -t '%332' failed).` **No state change.** This is the outside-tmux case, and it confirms the code trace. |
| 20 | same token with `TMUX` pointing at a private, nonexistent-pane socket | exit **0**, no output. It reached the *default* server anyway (`-L default`) and issued a real `switch-client` (see "Incident"). So `$TMUX` is a gate, not a router. |

Latency was 50–90 ms per call, and 1 s for the one cold call, so it is negligible for human actions.

### tmux primitives on a throwaway server (`-L spike3sock`, deleted afterwards)

These reproduce murmur's two attach styles without touching the user's server.

| Probe (non-TTY, stdin `/dev/null`) | Result |
| --- | --- |
| `tmux attach -t %0`, `TMUX` unset | exit 1, `open terminal failed: not a terminal` |
| `sh -c "tmux attach -t '%0'"` (murmur's exact `runOutside`) | exit 1, same message |
| `tmux attach -t %0` with `TMUX` set | exit 1, same message (an attach never works without a pty) |
| `switch-client -t %0`, no client attached, `TMUX` set or unset | exit 1, `no current client` |
| One client attached to session `probe`, `TMUX` **unset**, `switch-client -t %1` (session `probe2`) | exit **0**, and **the unrelated client moved** from `probe` to `probe2` |
| Same, with `TMUX`/`TMUX_PANE` naming a session with no clients | exit 0, the client still moved |
| `switch-client -c <client_name> -t %2` | exit 0, moved exactly that client. This is the deterministic form. |

### Incident (disclosure)

Probe 20 hit the default server. It issued `switch-client -t %332` (worker-1's pane) against the live default tmux server. My own pane (`%333`, worker-2) is in the same session, so the effect was at most a client being moved to or kept on the `mu-mural-mvp` session. Before and after listings showed the client on `mu-mural-mvp` and later on `hacking/crew:node`, so I cannot say whether this probe moved it. This is exactly the wrong-client hazard the spike is about. It was not repeated.

## Exit-code & output matrix for `cli-actions`

### Argv (always `execFile`, never a shell)

| Action | argv |
| --- | --- |
| send | `mu agent send --json -w <ws> <name> -` with the text on **stdin** (UTF-8). Add `--steer`, `--interrupt [--timeout <s>]` or `--fresh` only when explicitly requested. Do not use `--wait`: it blocks for the whole run. |
| answer | `mu agent answer --json -w <ws> <name> <key>...` Each key must be non-empty with no `\r\n`. Keys that start with `-` need `--` placed *after* all options. `--force` only on explicit user confirmation. |
| abort | `mu agent abort --json -w <ws> <name> [--timeout <s>]` |
| jump | `murmur jump <jump_target>` with the token passed verbatim. There is no `--json`. |

Rules:
- Validate `<name>` and `<ws>` against `^[a-z0-9_-]+$` before spawning. The server must never let a name start with `-`.
- `-w` is mandatory. Never rely on an inherited `MU_WORKSTREAM` (see probe 3).
- Use `-` and stdin for send text. Probes 6–8 show `-hello` is parsed as a flag via argv.
- Set `maxBuffer` of at least 1 MiB.
- Treat stdout as one JSON line only when the exit code is 0, or when the code is non-zero and stdout is non-empty and starts with `{`.

### Env

Build the child env from `process.env`, then:

| Var | Rule |
| --- | --- |
| `MU_AGENT_NAME`, `MU_WORKSTREAM`, `MU_CTL_SOCK`, `MU_MANAGED_AGENT`, `MU_AGENT_CLI`, `MU_PI_*` | **Delete.** If `mural` is launched from inside an agent pane (as in this session), they would otherwise attribute actions to that agent and supply a default workstream. |
| `MU_DB_PATH`, `MU_STATE_DIR`, `MU_SYNC_DIR` | Keep if the user set them. The child env must match the SDK's DB, or the actions will act on a different DB than the one being displayed. |
| `PATH`, `HOME`, `TMPDIR`, `USER`, `LANG` | Keep. `{PATH, HOME}` alone was enough in the probes. |
| `TMUX`, `TMUX_PANE` | `mu`: harmless either way. `murmur jump`: pass through as-is (it uses `Boolean($TMUX)` as the inside/outside gate). |
| `TERM_PROGRAM`, `REX_SESSION`, `REX_BIN_DIR`, `MU_REX_SERVER`, `MU_MUX`, `MU_TMUX_SOCKET` | Keep, so a Rex-launched `mural` can open Rex tabs and select the right backend. |
| `NO_COLOR=1` | Add. It makes human-mode output clean. |

If `mural` runs outside any mux but the user's agents are in Rex, set `MU_MUX=rex` explicitly. Otherwise `mu` falls back to "whichever binary works" (tmux first), which would fail on Rex panes. This is code-traced, not probed.

### Timeouts

| Verb | `execFile` timeout | Why |
| --- | --- | --- |
| send, answer | 20 s | The probes took under 100 ms. `answer` waits up to `MU_SEND_ACK_MS` for ack. |
| abort | `--timeout` + 10 s (default 30 + 10 = 40 s) | The CLI waits up to 30 s for the agent to settle. |
| jump | 15 s | A local jump takes ≤ 3 s (tmux calls), but a remote probe is capped at 10 s. Hardware-tap remotes may block on fzf, so refuse those from the UI. |

### `mu` exit codes seen from these verbs

| Exit | Meaning | Examples |
| --- | --- | --- |
| 0 | Success. **Check `data.delivered` on send:** `false` with `undelivered:{reason,message}` is a soft failure with exit 0. For abort, check `data.aborted`: `false` means the agent was already idle. For answer, check `data.ack`: `unknown` means unconfirmed. | |
| 1 | Runtime failure | `AgentCtlUnreachableError`, spawn or outcome-unknown errors, `SendUndelivered` (`--wait` only) |
| 2 | Usage or refused recipe | `CommanderError` (missing arg, unknown option, bad `--timeout`), `UsageError` (no workstream, empty interrupt, bad keys), `AgentAnswerUnsupportedError`, `AgentAbortNeedsCtlError`, `AgentEmptySendError`, `AgentSteerUnsupportedError` |
| 3 | Not found | `AgentNotFoundError`, torn-down workstream, unknown `-w` |
| 4 | Conflict, state refuses | `AgentBusyError`, `AgentNotBlockedError` (answer on an agent that is not blocked), `AgentSendGateError` (hooks send gate), extension outdated, SQLite schema too new |
| 5 | Substrate failure | `AgentAbortTimeoutError`, `NoMultiplexerError`, mux or pane errors (`PaneNotFoundError`), db locked |

Error JSON envelope: `{"ok":false,"error":"<ErrorClass>","message":"...","next":null,"exit":N[,"usage":[...]]}` on **stdout**. Success is `{"ok":true,"data":{...},"next":...}`. The exit code in the process equals `exit` in the envelope. In human mode, errors go to stderr as `<label>: <message>`.

`ActionResult` mapping for `/api/actions/*`:

| Condition | `ok` | `code` | HTTP |
| --- | --- | --- | --- |
| exit 0, send and `delivered !== false` | true | `ok` | 200 |
| exit 0, send and `delivered === false` | false | `undelivered` (message from `undelivered.message`) | 502 |
| exit 0, abort and `aborted === false` | true | `already_idle` | 200 |
| exit 0, answer and `ack !== "confirmed"` | true | `unconfirmed` (warn) | 200 |
| exit 2 | false | `usage` / `unsupported` | 400 (422 for a refused recipe) |
| exit 3 | false | `not_found` | 404 |
| exit 4 | false | `conflict` (busy, not blocked) | 409 |
| exit 5 | false | `substrate` (timeout, mux) | 504 / 502 |
| exit 1, or no JSON on stdout | false | `failed`, with trimmed stderr | 500 |
| `ETIMEDOUT` / `ENOENT` from `execFile` | false | `timeout` / `binary_missing` | 504 / 500 |

### `murmur jump` exit codes

| Exit | stderr (single line, always) | `code` | Notes |
| --- | --- | --- | --- |
| 0 | empty | `ok` | Success, **but exit 0 does not prove the user's terminal moved** (see below). |
| 1 | `not a valid jump target.` | `bad_target` | |
| 1 | `<pane> is no longer here.` | `pane_gone` | The snapshot is stale. |
| 1 | `<agent> is gone -- its pane no longer exists.` | `pane_gone` | |
| 1 | `murmur is not initialised on this node; run: murmur init` | `not_initialised` | |
| 1 | `open terminal failed: not a terminal` + `could not attach to <agent> (tmux attach -t '%N' failed).` | `no_client` | Outside tmux and not Rex: **expected** for a detached server. |
| 1 | `could not attach to <agent> (tmux switch-client failed).` | `no_client` | Inside tmux, but no client attached. |
| 1 | `No peer configured for host ...` / `cannot reach <t> over ssh ...` / `<t> has no tmux server running ...` | `remote_*` | Remote only. |
| 1 | `murmur: <error>` | `failed` | Store corrupt or unexpected throw. |

Every murmur failure is exit 1 with the reason only in the text, so `cli-actions` must classify by matching the message (above) and fall back to `failed`.

## What happens on a `Jump` click, per launch context

| `mural` started | murmur sees | Result today | Required mitigation |
| --- | --- | --- | --- |
| **Inside tmux** (user ran `mural` in a pane or via `run-shell`) | `$TMUX` set. Takes the `switch-client` path. | `switch-client -t %N` (no `-c`) moves **tmux's choice of client**. With one client attached that is the user's terminal. With several (two terminals, a popup, an SSH client) it can be any of them, and exit 0 hides that. | Target the client explicitly (below). |
| **Outside tmux, plain shell** (or launchd, or `nohup`) | `$TMUX` unset, not Rex. Takes the `attach` path with no TTY. | Always exit 1 `open terminal failed: not a terminal`. Nothing moves, which is safe. | Do not call `murmur jump`. Return `no_client` plus the copyable command `tmux attach -t %N` (or the `-L`/`-S` form for a non-default server), and offer to jump if a client is found (below). |
| **Inside Rex** (`TERM_PROGRAM=rex`, `REX_SESSION`) | Takes the `rex window new` path. | Expected to open a new Rex tab with `sh -c 'tmux attach -t %N'` and return at once. Not verified live. | Keep `TERM_PROGRAM`, `REX_SESSION` and `REX_BIN_DIR` in the child env. Show the error from stderr if exit is non-zero. |
| **Rex-started, `mural` detached with a cleaned env** | `$TERM_PROGRAM` or `$REX_SESSION` missing. Takes the outside-tmux path. | Same as outside tmux. | Capture `REX_SESSION`, `TERM_PROGRAM` and `REX_BIN_DIR` at `mural` start and re-inject them for jump. |

## Jump mitigations (exact)

1. **At startup** record `launch = { insideTmux, tmuxSocket, rexSession }` from `process.env` and show it in the `/api/health` payload, so the UI can explain jump behaviour.
2. **Jump handler**, for a **local tmux pane** whose jump token resolves to `server` + `pane`:
   1. Run `tmux [-L|-S <server>] list-clients -F '#{client_name}\t#{client_activity}\t#{session_name}'`. This is read-only and works without a TTY.
   2. **0 clients:** do not spawn anything. Return `{ok:false, code:"no_client", hint:"tmux attach -t %N"}`. The UI shows the copyable command. If `launch.rexSession` is set, offer "Open in a Rex tab", which runs `murmur jump` with the Rex env.
   3. **1 client:** run `murmur jump <token>`. It is unambiguous, and this keeps murmur's liveness and `pane_gone` checks.
   4. **More than 1 client:** let the user pick from the list (default: highest `client_activity`). Then run `tmux switch-client -c <client_name> -t <pane>` directly with `execFile`. This is what murmur does internally, plus the `-c` that it omits. If upstream murmur adds `--client`, switch to it.
3. **Remote-agent jump:** return `{ok:false, code:"remote_unsupported_v1"}` plus the copyable `ssh <host> tmux attach -t %N` command. Spawning murmur's remote path from a server can create hidden `*~` wrapper sessions on the user's tmux and may block on a hardware-token tap.
4. **Never** call `murmur dash --goto` (it hard-fails outside tmux, and it is a toggle).
5. **Never rely on exit 0 as proof of focus.** Show a "Jumped (client <name>)" toast naming the client that was targeted.
6. **Error text:** surface `stderr` verbatim next to the button, and map the known strings in the table above to short UI hints (`no_client`, `pane_gone`, `not_initialised`).
7. **Test posture:** unit-test argv construction and the error classifier with a mocked `execFile`. The integration test for jump must use a private tmux server (`tmux -L <name>`, `MU_TMUX_SOCKET`) with a pty client (`script -q /dev/null tmux -L <name> attach`). **Never** probe a live `murmur jump` token with `$TMUX` set: it moves a real client (see "Incident").

## Residual risks and gaps

- **Not run live:**
  - `rex window new` jump (not in a Rex pane here). The behaviour is derived from `runOutside` and `rex window new --help`.
  - A successful `mu agent send` / `answer` / `abort` on a live agent. These would disturb live agents, so the success-JSON shapes in the argv table come from source (`cmdSend`, `cmdAnswer`, `cmdAbort`) rather than probes.
  - Remote jumps.
- **Backend detection is per process.** A mural started in Rex but steering tmux agents (or the reverse) relies on `MU_MUX`. The agent row does not record which mux it was spawned on.
- **`--steer`/`--fresh` and `answer` semantics** depend on the agent's channel (pi ctl vs hooks). The UI should read `channel` / `harness` from the agent record and offer `answer` only for hook harnesses (probe 12).
- **Concurrency:** `mu` serialises on a SQLite lock (exit 5 on contention). Serialise actions per agent in the server and surface exit 5 as retryable.
- **Secrets hygiene:** probes used a stripped env. During this spike, one unrelated debugging command printed the full agent environment to the session transcript. Nothing from it was written to this document or the repo.
