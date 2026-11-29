# `mural` Fork / Split / Join: Design Spec

**Status:** Approved (2026-11-27).
**Target:** `v0.5` (Slices 1a and 1b, mural-only) → upstream asks in `mu` and pi (Slices 2–4).
**Process:** Stage 0 ground truth ([`ground-truth.md`](fsj-tournament/ground-truth.md)) → Stage 1 tournament (5 attempts, 14 cross-family pairwise judgements, [`results.md`](fsj-tournament/results.md)) → Stage 2 refutation (10 refuters, 9 refuted, [`refutations.md`](fsj-tournament/refutations.md)) → Stage 3 council (4 members × 3 rounds, [`council.md`](fsj-tournament/council.md)) → Stage 4 synthesis (this file). Brief and rubric: [`brief.md`](fsj-tournament/brief.md).

---

## 1. Guiding idea

The goal loop: **pin a goal → fork or split the work → watch it run → results come back → review → join → the goal advances.** Today forking is interactive-only (1 human cross-session fork in 4,683 sessions; `/tree` is used for 1-turn corrections, 98.9%), splits are delegate waves (p50 2 / p90 8 / max 77), 26.4% of delegate results never reach the caller's transcript, and the durable join record is prose (`CLOSE:` / `ACCEPT:` notes). mural makes fork, split and join **one gesture each**, keeps **every state honest**, and **never papers over** a missing upstream record: interim conventions are labelled and drawn dashed until `mu` / pi ship the typed version.

## 2. Core decisions (converged)

1. **The unit is a candidate set.** A fork or split adds candidates to a set; a join resolves the set. A candidate is a typed, immutable ref: `thread:pi:<uuid>@<entryId>`, `task:<ws>/<id>`, `delegate:<callId>`, `wave:<caller>/<ws>/<label>`. Refs never point at a moving leaf. Shape taken from attempt 5's `DecisionSet` (the judges' top steal). Chats stay threads and obligations stay tasks; they meet in the set, not by turning one into the other.
2. **Speculation is taskless.** A forked conversation is not a `mu` task, has no `blocks` edge, never enters `ready` or auto-dispatch. Only an explicit human **Promote** (`p`) turns an arm into an obligation (`mu task add … --blocks <parent>`). Next shows **one card per undecided set**, not one per arm (refutation r6); Next set cards ship in Slice 1b (amended 2026-11-28).
3. **Goal membership is written, never inferred.** A launch attached to a Goal writes one `LAUNCH [v1]` note on the Goal *before* launching (D7); each slot is confirmed by observation (r1, r3). A fork with no pinned Goal is allowed, writes nothing to `mu`, and shows on the Context shelf through its pi header lineage (D2); if promoted later, its record is labelled "recorded after launch".
4. **mural acts as itself.** mural scrubs inherited `PI_SESSION_*` / `MU_ACTOR_*` before every CLI call, registers its own waves as `--caller mural:<installation-id>`, and writes notes with `--author mural`. The selected thread and turn are shown as context, never stamped as the actor (r9, confirmed).
5. **Join states are separate, each with a receipt** (extends graph-spec's three-state join):

   | State | Means | Established by | Drawn |
   |---|---|---|---|
   | available | a result exists (delegate done, task closed, branch has an answer) | mu SDK | solid |
   | answered `●` | available, but no verdict (47% of done delegates) | mu SDK | solid, distinct from `UNVERIFIED` |
   | returned `⇠` | the result is in the caller's transcript, on the active branch | pi JSONL entry on the `activeLeafId` chain | solid; wakes and send logs never count |
   | relayed by mural | mural sent a digest to the caller and observed it arrive | observed transcript entry | own glyph, never `⇠` |
   | decided | kept / dropped / deferred recorded with rationale | `JOIN [v1]` note | **dashed** (`mural-convention:review-note`) until typed |
   | landed | a code unit is on a named target ref | `git merge-base --is-ancestor <sha> <repo>:<ref>` | solid only when verified |
   | closed (mu) | `mu` task closed | mu SDK | "closed (mu) · landing unverified" unless landed |

6. **Landing is a git fact, not a closed task.** A merger's `CLOSE:` SHA, `--if-ready`, and a patch match are not proof (merge recipe forbids the merger from pushing; `--if-ready` passes rejected blockers: 3 real goals closed `done` over a rejected merge, r7). See §6.

## 3. Gestures

| Key | Where | Gesture | Slice-1 command | Writes |
|---|---|---|---|---|
| `f` | Thread header / Goal | **Fork conversation** (whole session; N arms) | `mu agent spawn <name> -w <ws> --next-free --cli pi --command "pi --fork '<src>' --session-id <uuid>" --cwd <repo> [--worktree --root <repo> --from <sha>] --send - --json` (one per arm) | `LAUNCH [v1]` on the Goal if pinned |
| `f` on Prompt Rail / a selected turn | Thread | **Fork before this prompt / at this entry** (Slice 3) | `mu agent spawn … --command "pi --fork '<src>' --session-id <uuid>" … --json` (no `--send`), then `mu agent navigate <arm> -w <ws> --entry <id> --send - --json` (one pair per arm) | `LAUNCH [v1]` (`source: thread:pi:<src>@<entry>`) if pinned |
| — | Thread, historical `/tree` branch | **Continue here** (live idle pi agent) / **Fork from here** (any pi session) (Slice 3) | `mu agent navigate <agent> -w <ws> --entry <branch leaf> [--send -] --json` / the fork above at the branch leaf | nothing / as `f` |
| `s` | Goal | **Split → wave** | `mu delegates register --caller mural:<id> --wave <label> --record <ws>/<goal> --cwd <repo> --label … --text -`, then bounded `mu delegates run <call>` | `LAUNCH [v1]` |
| `s` | Goal | **Split → subtasks** | `mu task add <id> -w <ws> --blocks <parent> --note -` per part, diamond edges with `mu task block`, workers via `mu agent spawn --task <id> --worktree --root <repo> --from <sha>` (capped concurrency, queued) | `LAUNCH [v1]` |
| `p` | Thread / Join Review | **Promote** an arm to an obligation | `mu task add … --blocks <parent> --note -` | origin in the note |
| `v` / `J` | Goal (`v`, Slice 1a) / Next (`J`, Slice 1b) | **Join Review** for a set | read-only | — |
| `a` | Join Review | **Record decision** (keep / drop / defer with rationale) | `mu task note <goal> -w <ws> --author mural --review -` | `JOIN [v1]` |
| `R` | Join Review / Thread | **Return / relay** selected results to the asking turn | `mu agent send` / `murmur prompt` with stdin | nothing; "relayed by mural" once observed |
| `L` | Goal (Slice 1a); inside Join Review in Slice 1b | **Attest landing** of a code unit | read-only `git merge-base --is-ancestor <landed_sha> <ref>` | `LANDED [v1]` |
| `C` | Goal | **Close the parent** | `mu task close <id> -w <ws> --why=<text> --evidence=<text>` (argv, never `-`, r7) | mu close |

Keyboard follows the app model: `j`/`k` move, `Enter` opens, `Esc` closes the topmost layer, `?` lists all. `f` is not bound in the Graph tab (Fit owns it there).

## 4. Records (Slice 1 conventions, written only through `mu task note`)

All three are **mural conventions inside untyped notes** (r2). mural parses a note only if line 1 is the exact sentinel, every ref resolves against the Goal's cone or the set, and the note's `--author` is `mural`; anything else is shown as plain prose. Receipts read `mural-convention:<kind>-note`; their edges are drawn dashed with the label "recorded by mural (note, unvalidated)".

```text
LAUNCH [v1] set=<setId> kind=fork|wave|subtasks
source: thread:pi:<uuid>@<entryId> | task:<ws>/<id>
checkout: none | worktree root=<repo> base=<sha>
slot 1: thread:pi:<pre-minted uuid> | delegate:<callId> | wave:<caller>/<ws>/<label> | task:<ws>/<id>
slot 2: …
```

```text
JOIN [v1] set=<setId> [supersedes=<noteSeq>]
keep <ref> — <rationale>
drop <ref> — <reason>
defer <ref> — <reason>
evidence <ref> sha256=<hash of the frozen excerpt shown>
rationale: <free text>
```

```text
LANDED [v1] unit=<sourceRef>@<sourceSha> target=<repo>:<ref> landed=<sha> verified=ancestor|attested
```

Slots are matched exactly: a `delegate:` slot by its durable call id, a `wave:` slot by its wave identity (all its calls), a `thread:` slot by `parentSession` lineage. Labels are never matched to calls (amended 2026-11-28, course check; label matching produced R1 #6 and R2 #6). A launcher that only knows the label at LAUNCH time writes a `wave:` slot.

Rules: `kept ∪ dropped ∪ deferred` must equal the set's candidates before `a` enables (unread or hidden items are never implicit drops, r10). `JOIN` writes are idempotent on retry and preceded by a dirty-worktree check (r7 ordering). Existing prose `ACCEPT:` notes are shown as "untyped acceptance" and never upgraded.

## 5. Views

- **Goal page:** each set is one row (`⑂` fork set, `❐ ×N` wave, `▭` subtask split) with a state tally (`available · answered · returned · decided · landed`). Slots show "launch requested" (dashed) until observed. Next shows one card per undecided set and resurfaces it when new evidence arrives (Slice 1b).
- **Join Review:** a paged, keyboard-first roster (10 rows per page), one compact row per candidate: id, label or title, state, optional verdict, report length, receipts. At most **two full previews** side by side, pins kept by id across filters. Decision controls per row (`y` keep, `n` drop, `d` defer; `j`/`k` keep their meaning of moving); rationale field; `a` records.
- **Thread:** fork lineage (`⑂` from the pi header `parentSession`) in the header; `⇠` markers only for observed returns on the active branch; "relayed by mural" distinct.
- **Context shelf:** unpinned forks, with their lineage, until promoted.

## 6. Close guard and landing ladder

`C` is **refused** (client-side in Slice 1, labelled so) when the parent has a rejected *required* blocker (including a merger; listing it as dropped does not waive it), a wave still running, or a merge task whose tip is detached (not on the target ref). Otherwise `C` closes, and the Goal shows the strongest landing evidence per code unit:

1. **landed** (solid): `git merge-base --is-ancestor <tip> <repo>:<targetRef>` on a named branch, with a **known base** and `base..tip` non-empty. Tip and base come from the live worktree, else from mu's `agent.close` landing record (U2, `readCloseLanding`). No branch-name or note-text guessing (amended 2026-11-28, course check). Closes made before mu 6 have no record and fall to rung 4 until attested with `L`.
2. **landed (attested)** (solid): a human names `landed_sha` with `L` on a CLOSED/done unit, mural verifies it with `--is-ancestor`, writes `LANDED [v1] verified=attested`. It counts only for its recorded source and target; a source equal to the landed commit or at/behind the base is refused.
3. **patch-matched** (dashed): `git cherry` equivalence only.
4. **closed (mu) · landing unverified** (dashed): everything else. "No code" is refused when `base..tip` is non-empty.

Rationale: only 4 of 20 actually-landed `mu/*` branches pass `--is-ancestor` on their source tip (r8), so the attest rung is needed for honest closes; nothing unverified is ever drawn solid.

## 7. Upstream asks (ranked; recorded in [`docs/upstream-asks.md`](../upstream-asks.md) as #8–#14)

| # | Repo | Surface | Unlocks |
|---|---|---|---|
| U1 | mu | `extension/mu-run.ts` propagates `MU_ACTOR_SESSION` / `MU_ACTOR_ANCHOR` | provenance for `delegate.register` (0/44 today; 75% of post-v7 `NULL` groups) |
| U2 | mu | `agent.close` / `task.close` persist `repo_root, target_ref, base_sha, head_sha, preserved_ref` before teardown | the landing ladder after cleanup (1,510 worktree closes lost this) |
| U3 | mu | `task close --if-ready` fails on a rejected required blocker; `--why` / `--evidence` read stdin | the close guard server-side, also from the CLI |
| U4 | mu | transcript-settle acknowledgement decoupled from shell `mu wait` cursors; `owed` kept across Esc | trustworthy `⇠` (fixes the 26.4% lost settles, r5) |
| U5 | pi | `pi --fork <src> [--at-entry <id> \| --before-entry <id>] --session-id <uuid>`, header records `originEntryId` + position, prompt-1 forks flush | Prompt Rail fork-from-turn, historical `/tree` revival (r4) |
| U6 | mu | typed action context `{initiator, onBehalfOf, origin, actionId}` on register / spawn / note | exact "mural on behalf of user, from thread X turn Y" receipts (r9) |
| U7 | mu | typed `DecisionSet` (`kept ∪ dropped ∪ deferred = candidates`, `supersedes`) with per-unit `source_sha → landed_sha`, sync v3 | solid, validated, synced joins; `JOIN` / `LANDED [v1]` notes migrate with labels kept |

U1–U4 are small and independent (Slice 2); U5 is no longer needed (Slice 3 uses `mu agent navigate`, see Amendments); U6–U7 share the sync v3 bump (Slice 4).

## 8. Slices

| Slice | Scope (all mural unless noted) | Done when |
|---|---|---|
| **1a** | env scrub; reader fixes (`⇠` only on the active branch and only from structured delivery records, wake pointers and off-branch deliveries excluded, `custom_message` entries, `answered ●`; code-mode call ids stay unattributed until pi ask #16); Join Review (paged roster, 2 previews, `a` → `JOIN [v1]` with dirty check, idempotent); landing ladder + `L` attest; client-side close guard; `LAUNCH [v1]` indexing in `goals.ts` | a fixture of 20 mixed results (half without verdicts, one 28K report, one missing source), 77 roster entries and 5 forks is fully reviewable by keyboard (r10 smoke test); `C` refuses the hill2 case |
| **1b** | Next set cards + `J`; `L` inside Join Review; `f` whole-session fork (smoke-gated, leaf-mismatch refused, "copies full history"); `s` waves (`mural:<id>`, bounded runner) and subtasks (diamond-wired, worktrees default-on, capped); `p` Promote; `R` relay | r1 and r9 smoke tests pass on a disposable repo, **on both tmux and Rex** (Rex runs `--command` through its shell wrapper): `ctl=ok`, `send.delivered`, child `parentSession` set, prompt sent once; a `mural:` wave registers, runs and records |
| **2** | `mu` U1–U4 (all in mu 6.0.0; U2 already read by the 1a ladder); mural moves the close guard server-side and drops the provenance workaround | the corresponding mural fallbacks deleted |
| **3** | ~~pi U5~~ built on `mu agent navigate` (pi's own `navigateTree` over mu's ctl socket, no pi change); mural enables Prompt Rail fork before / at entry and continuing a historical branch | `HISTORICAL_BANNER` replaced by "Continue here" / "Fork from here" (done 2026-11-29) |
| **4** | `mu` U6–U7 (sync v3); mural reads typed decisions and receipts, migrates `[v1]` notes | decisions and landings draw solid from typed records |

## 9. Non-goals

- Implementing git merges (stays `mu`'s merge recipe); mural only proposes, checks ancestry and records.
- Writing harness session files to fake forks; raw SQL; inventing a Goal for an unpinned fork.
- Claude Code / Codex entry-level forks (their CLIs have no entry selector; whole-session only where supported).

## 10. Risks

- **The whole-session fork launch is unverified** until the r1 smoke test passes (ctl handshake through `--command "pi --fork …"`). Slice 1b ships `f` only behind it.
- **Conventions can drift from the typed records.** Mitigation: versioned sentinels, strict parsing, dashed rendering, and a planned migration in Slice 4.
- **Attestation can be misused.** Mitigation: an attested `landed_sha` must still pass `--is-ancestor`; unverified closes are drawn dashed and labelled.

## Amendments

- **2026-11-28 (course check, user-approved).** Next set cards, `J` and `L` inside Join Review move to Slice 1b. Landing rung 1 needs a known base, from the live worktree or mu's `agent.close` landing record; no tip guessing. Delegate slots match by exact call id only. Returns come only from structured delivery records (mu #15 for keep-driving settles); code-mode call ids stay unattributed (pi #16). Evidence: the `COURSE CHECK 2026-11-27` note on `mural-fsj1a/fsj_slice1a`.
- **2026-11-28 (Slice 1a shipped, user decision b).** Slice 1a ships with two known issues for Slice 2: JOIN can miss a dirty fork-arm or subtask worktree after a ghost-reap or release (round-6 client 2.2), and a GoalView refresh key gap (2.3, contrived). Details in `docs/ROADMAP.md` v0.5.
- **2026-11-28 (Slice 1b smoke gate PASSED).** r1 fork and r9 `mural:` wave launches pass on Rex and tmux: `ctl=ok`, delivered once, child `parentSession` and cwd correct, the wave registers, runs and records, and nothing leaks through mural's `buildEnv` (actor `mural:<id>`). Evidence: `mu task notes smoke_1b -w mural-v05`. UI notes from the run: results without a VERDICT line show as "no verdict", and forks land on the mux mural was started under, which the fork dialog states.
- **2026-11-28 (w2fix2, course check `delegate_v05-course-refute`).** (1) `s` → wave writes one exact `delegate:<ws>-<label>-<part>` slot per part: mural mints every call id before `LAUNCH`, so each part is kept, dropped, deferred and relayed on its own and counts in the tallies. `wave:` slots stay supported for launchers that only know the label (one candidate for the whole wave). `R` on a set whose source is a task (every `s` set) refuses: there is no asking turn. (2) The Close guard's **launch window**: `C` is refused while this server is launching a split on the Goal, and while any `LAUNCH [v1]` set on it has a slot not observed yet whose note mu recorded less than **10 minutes** (`LAUNCH_WINDOW_MS`) before the guard runs; a set with an unobserved slot and no readable note time refuses. Past the window an unobserved slot is a launch that never happened (its first write failed, or mural restarted) and no longer holds the Goal open. `GET /landing` and `POST /close` apply the same inputs. (3) A fork slot carries its arm's own answer (entry id and length, after the fork point) once it exists: it counts as available and answered, and it is set-card evidence, as is each call (state, verdict, report length) of a `wave:` slot. A Goal with fork sets is re-read every 5 s, since an arm's answer moves no mu state. (4) The subtask runner treats a spawn mu exits 0 on without a claim (its `manual:<id>` receipt replayed for a live worker, or the task still OPEN and unowned) as "already running elsewhere": one error on the Goal, and no new spawn of that task until its mu state (status, substate, owner) changes.
- **2026-11-28 (w2fix3, review round 2 `delegate_v05w2-r2-*`).** (1) A close record backs a claimant only inside its window: from its claim to the task's next claim or release, **and** to the next `agent.spawn` of the name in its one workstream after the claimant's own spawn (a re-spawned namesake is a new incarnation; its close is never the old claim's). The claimant's own spawn is the last one at or before its claim; with none (an at-start plugin claims before its spawn op is written) the first one after it. (2) Fork Retry never duplicates an arm: a nonzero `mu agent spawn --send` whose failure document carries the spawned agent is a spawned arm with its prompt not delivered; before any re-spawn mural looks up the arm's pre-minted session id in mu's agents (the pane's recorded `--session-id`) and in pi's transcripts, and reports an arm found there instead of spawning it; an unreadable check spawns nothing. A pinned fork runs inside the split launcher's Close fence (it is in flight on the Goal, and refused while its Close runs) and re-reads the Goal before writing or spawning: a closed Goal refuses with nothing spawned. (3) The mounted Goal re-reads its landing guard when a launch window ends. (4) A `delegate:` slot whose call failed, was cancelled, refused or pruned counts as incomplete, never pending; a pinned Join Review preview re-reads its source when the slot's evidence moves.
- **2026-11-29 (Slice 3 built without pi U5).** `mu agent navigate <agent> -w <ws> --entry <id> [--send -] --json` (mu ce8b7cce; `mu task notes s3_mu_nav -w mural-s34`) drives pi 1.6.1's own `navigateTree(entry, { summarize: false })` over the ctl socket, so no upstream pi change is needed. pi's semantics, verified live: a **user** (or custom) message entry lands on its parent ("before" that prompt; prompt 1 resets to the root); any other entry lands **at** it; busy, unknown entries and non-ctl agents are refused. (1) **Entry-level fork:** `pi --fork` copies the whole source tree, so an arm at the active leaf stays one `spawn --send -`; an arm at any other entry, or before a user prompt (also at the leaf), spawns without `--send` and is then moved with `navigate --send -` (prompt on stdin). An assistant turn is navigated to its last folded entry (its final tool result), so the branch keeps the turn's tool results. A selected entry the source lacks is refused before anything launches. Shutdown between spawn and navigate sends nothing; a navigate that fails after the spawn reports a **spawned** arm with its prompt not sent (Retry never spawns it again). (2) **Fork point:** a child's `forkedFrom.nodeId` is the parent of the first new entry on its active branch (never the copy's old leaf); a branch from the root is `forkedFrom.atRoot`. `latestAnswerNode` stops there, so inherited answers never count as the arm's. A Goal observes the arm against `LAUNCH source: thread:pi:<src>@<entry>` when its fork point is the entry ("at") or, for a user prompt, its parent turn or the root ("before"). (3) **UI:** the fork dialog says where the arms branch (at the leaf / at entry / before user prompt, root for prompt 1); Prompt Rail ⋯ → Fork from here (or `f` with that menu open) and `f` on a selected turn fork from any turn; a historical branch offers **Continue here** (a live idle pi agent: `POST /api/actions/navigate`, the composer's message sent on that branch, or only the branch switched when empty) and **Fork from here** (the fork dialog at the branch leaf; live, busy or closed sessions).
