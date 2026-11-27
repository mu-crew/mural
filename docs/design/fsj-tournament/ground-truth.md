# Fork / Split / Join: Stage 0 ground truth (2026-11-27)

Two read-only studies, by different model families:

- [`gt-capabilities.md`](gt-capabilities.md): what each layer (pi, Claude Code, Codex, mu, murmur, mural) supports today for every fork / split / join gesture, with `file:line` evidence and a gesture × layer matrix (`openai/gpt-6.2-sol`).
- [`gt-usage.md`](gt-usage.md): how forking, splitting and joining actually happen on this machine, measured over `mu.db` (pinned at `ops.seq <= 128687`), ~4.7k session files and 28 git repos (`google/gemini-4-carbon`).

Every Stage 1 attempt must be consistent with both. Read them in full; this page is only the index.

## Facts a designer must respect

**Capabilities**
1. pi RPC can fork *before a user entry*, but has no stock command to fork from, or navigate to, an arbitrary entry; the pi SDK can do both. Claude's SDK and Codex's app-server can fork from earlier points; their installed CLIs cannot select an entry.
2. Neither `mu` ctl nor `murmur` can fork or resume at an entry. mural's Fork action is hard-disabled and historical `/tree` branches are read-only.
3. mural **Promote** creates a blocker task and can spawn a worker, but records the branch origin only as optional prose; a failed spawn can leave the task behind. **Split** creates tasks atomically but starts no workers or delegates. **Accept** writes a prose `ACCEPT:` note, not a typed join receipt (and `mu task accept` means something else: moving a triaged finding into the queue).
4. Session provenance (`actor_session` / `actor_anchor`) is captured locally since capture v7, but inferred anchors come from the transcript tail, and sync v2 does not carry them across machines.
5. The Goal page can count a delegate wake pointer as a return while missing a direct fallback delivery; pruned waves are only partly recoverable.

**Usage (today's shape, not the target)**
1. **Cross-session forks are ~absent**: 1 human fork in 4,683 session files (0.021%); 0 in Claude; Codex's 4 links are subagent spawns.
2. **`/tree` branches are mostly corrections, not alternatives**: 98.9% (445/450) of branch points end on the newest arm as a 1-turn rewind; 2/450 ever switch back; abandoned arms live p50 5.9 s, p90 49 s; 77.6% of abandoned first arms stopped on an Esc abort.
3. **Splits are delegate waves**: 418 recorded waves, size p50 2 / p90 8 / max 77; 51% of delegate calls (and 100% of single-turn fan-outs of 4 or more, up to 36 at once) are launched from `codemode` JS, not direct tool calls; 13.9% of checks now cross workstreams.
4. **Task splits are wide and shallow, goals are diamonds**: 50% of composite goals (10/10 of the largest, up to 677 blockers, depth 21) are diamond DAGs; 83% of work sinks are isolated single tasks; wiring is `task.add` / `task.block` (reparent 0.8%); p50 3 / p90 9 / max 38 task adds per orchestrator session-hour.
5. **The return half of a join is unreliable**: 26.4% of issued delegate calls never deliver a settle back into the caller transcript (148 lost in Esc-interrupted wakes); delivery is 3.9× slower than the delegate finishing (p50 5.6 min vs 1.4 min). 47% of done delegates carry no verdict (research / tournament helpers); labelled verdicts split ~55% CONFIRMED / 45% REFUTED.
6. **Code joins are linear and recorded in notes, not git**: 99.8% of integrations land by cherry-pick / fast-forward / rebase / apply; 0% merge commits in vtmux, 1.2% in mu. 100% of 4,009 closed tasks have a `close` note; 83.6% of `CLOSE:` notes cite a commit SHA; 880 prose `ACCEPT:` notes vs 4 typed `review` notes.
7. **Split-to-join time is a step function**: delegate 1.4 min → wave 4.4 min → caller settle 5.6 min → worker claim-to-close 10.4 min → multi-blocker goal 9.0 h (p90 up to 5.7 days).
8. **Provenance coverage**: since capture v7, 100% of bash-invoked crew `task.add` / `claim` / `close` / `block` and `agent.spawn` carry exact `actor_session` + `actor_anchor`, but 0/44 `delegate.register` groups do (`mu/extension/mu-run.ts` subprocesses lack `PI_SESSION_ID`). 98.9% of all ops predate v7.

## Target vs today

As in the graph design (`docs/design/graph-spec.md`), today's shape reflects what the tools make cheap: forking is interactive-only, so nobody forks across sessions, and `/tree` is used to fix a prompt, not to explore. **Design for the target** (cheap forks and splits will produce real fork trees and wider waves), but never claim a capability or a usage pattern the ground truth contradicts.
