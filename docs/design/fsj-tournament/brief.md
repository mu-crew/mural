# Fork / Split / Join tournament: shared brief

**Status:** Stage 1 brief (approved rubric, 2026-11-27). Every attempt author and every judge reads this file in full.

## The question

How should **fork**, **split** and **join** work in `mural`, for **agent conversations** and for **`mu` tasks** alike?

- **Fork**: try an alternative. Branch a conversation at a turn, fork a whole session, or try a task another way.
- **Split**: break one thing into many. Fan a question out into a delegate wave, split a task into subtasks, run N workers.
- **Join**: bring results back. A delegate's verdict returns to the caller's turn, a branch's outcome is accepted, a worker's worktree branch is merged, a parent task closes from its children, alternatives are compared and one is chosen.

Today the menus exist but are mostly disabled (`Fork branch from here` is hard-wired "later"; Promote / Split / Accept need a workstream-bound thread), and a historical `/tree` branch is read-only. See `gt-capabilities.md` and `gt-usage.md` (Stage 0 ground truth) before designing: **no claim may contradict them**; where you need something that doesn't exist, name it as an upstream ask.

## Scope

- **In:** conversations (pi first-class; Claude Code / Codex where their formats allow), `mu` tasks, delegate waves, agents/workers, **worktree branch merges as a kind of join** (how a merge is proposed, reviewed, recorded and shown), the Goal page, Thread view, Graph, Next.
- **Out:** implementing git merge mechanics (that stays `mu`'s merge recipe), multi-user, remote hosting.

## Hard rules (from the repos; violating one is fatal)

1. **Never paper over upstream gaps.** mural reads `mu` / `murmur` through their SDKs and writes only through their CLIs (`execFile` argv, stdin for prose). No raw SQL, no writing harness session files to fake a fork. Missing capability → an explicit upstream ask to pi, `mu` or `murmur`, and an honest degraded mode until it lands.
2. **Honesty of joins**: keep *result available*, *returned* (`⇠`) and *accepted* separate, each with a receipt (`source`, `precision`, `durability`). Exact over inferred; inferred is drawn dashed and labelled. No fabricated joins.
3. **Vocabulary** (`docs/design/graph-spec.md`): shape = type (`▭` task, `◇` check, `◖` thread, `⎇ n` `/tree` only, `⑂` fork, `❐ ×N` wave, `⇠` return), colour = state, dashed = inferred. Agent roles: orchestrator / worker / delegate / standalone. Placement: `local` · `remote workspace` · `remote loop` (mu's guide).
4. **Keyboard-first** (`j`/`k`, `Enter`, `r`/`c`, `Esc` layers, `?`), localhost only.

## The goal loop every design must speed up

Pin a goal → split or fork the work (chat or task) → watch it run (Goal page, Thread, Next) → results come back → compare / review → **join** (accept, merge, decide) → the goal advances. A gesture that does not make this loop faster or clearer does not belong.

## Rubric (judges score each 1–5, weighted)

| # | Criterion | Weight |
|---|---|---|
| 1 | **Goal-loop speed**: fewer steps and less context-switching from "I want alternatives" to "decided and merged" | ×3 |
| 2 | **Chats and tasks unified**: one mental model for both, without forcing either into the other's shape | ×2 |
| 3 | **Honesty**: available / returned / accepted kept separate; exact over inferred; honest degradation where upstream is missing | ×2 |
| 4 | **Upstream realism**: few, small, incrementally shippable asks to pi / mu / murmur; a useful slice before any land | ×2 |
| 5 | **Scale**: waves of 5–20, many short abandoned forks, hundreds of sessions per workstream | ×1 |
| 6 | **Join quality**: a join leaves a durable, reviewable record of what was kept, what was dropped and why (not just closing things) | ×2 |

## What each attempt must contain (`attempt-N-<slug>.md`, ≤ ~350 lines)

1. **Thesis** (5 lines) and **what this attempt rejects** (the other philosophies it argues against, and why).
2. **Gestures**: the complete list of fork / split / join gestures, each with: where it lives in the UI, the keyboard path, what it calls (exact `mu` / `murmur` / harness command, or the named upstream ask), and what it records.
3. **Data model**: the records a fork / split / join creates or reads (mu tasks, edges, notes, provenance, session lineage, worktree branches), mapped to what exists today vs upstream.
4. **Views**: how forks, splits and joins appear on the Goal page, in a Thread, in the Graph and in Next. What a *join review* screen looks like (comparing N alternatives or N delegate results).
5. **Three walkthroughs**, step by step with keystrokes:
   - (a) "Try 3 approaches to this bug": fork a conversation three ways, compare, keep one.
   - (b) "Research this question": split into a wave of 8 delegates, results return, synthesise, accept.
   - (c) "Build this feature": split a task into 4 subtasks with workers in worktrees, review, merge, close the parent.
6. **Honesty & degradation**: what each state looks like before and after each upstream ask lands.
7. **Upstream asks**: numbered, each small, with the exact surface (flag / ctl command / SDK call), and which gestures it unlocks.
8. **Incremental plan**: slice 1 (mural-only, today) → slices that need each ask.
9. **Risks** and the strongest argument *against* this attempt.

Optional: a single self-contained `attempt-N-<slug>.html` mockup (no network, no external assets).

## The five philosophies

1. **Chat-first**: forks are conversation branches at user-prompt turns; tasks are what a branch is *promoted* into; a join is a result returning to the parent turn.
2. **Task-first**: everything is a `mu` task. A fork is a task with its own session, a split is subtasks or a delegate wave, a join is accept/close; conversations are views onto tasks.
3. **Git model**: branch/merge semantics for both chats and tasks. A fork is a branch with a base, a join is a merge carrying an explicit result artifact; conflicts and abandoned branches are first-class.
4. **Boring minimal**: the fewest new gestures over today's verbs (Promote / Split / Accept + `--fork`), honest degradation, nothing upstream that isn't essential.
5. **Question-first (wildcard)**: a goal is a question. Split = explore N hypotheses, fork = try an alternative, join = a recorded **decision** (pick / combine / reject) with rationale.
