# Fork / Split / Join council: topic

**Read first, in full:** `brief.md` (rubric, hard rules), `ground-truth.md` (+ `gt-capabilities.md`, `gt-usage.md`), `results.md` (tournament ranking and the judges' STEAL lists), `refutations.md` (9 of 10 load-bearing claims refuted, with CONSEQUENCE sections). Skim the finalists: `attempt-4-boring-minimal.md` (1st), `attempt-1-chat-first.md` (2nd), `attempt-2-task-first.md` (3rd); and the two steals: `attempt-5-question-first.md` §3 (`DecisionSet`) and `attempt-3-git-model.md` (durable closed-worker branches).

The council decides the shape of the final spec. Argue on the merits, cite the files, and respond to the other members' specific claims.

## Questions

**Q1. The unit.** What is the single object a fork, a split and a join operate on, for chats and tasks alike? (e.g. a typed *candidate set / DecisionSet* over thread / task / delegate / wave, vs "everything is a mu task", vs separate chat and task mechanisms that only meet at review.) How does it get Goal membership honestly (refutation r3)?

**Q2. Chat forks.** Today `/tree` is used for 1-turn corrections (98.9%) and cross-session forks are ~absent. What should "fork this conversation" be: whole-session `pi --fork` now, entry-level fork later (r4: needs both before-prompt and at-entry, via pi CLI or a mu-pi ctl command)? When, if ever, does a chat fork become a task, and who decides? How are speculative forks kept out of `blocks` / Next / dispatch (r6)?

**Q3. Splits.** Delegate waves (p50 2 / p90 8 / max 77, half launched from codemode) vs subtask splits with workers in worktrees. Who launches a mural-initiated wave and who receives its results (r9: `mural:<id>` caller vs asking the orchestrator to delegate)? Worktrees opt-in or default?

**Q4. Joins and their records.** What counts as *returned*, *accepted*, *integrated* (landed), and *decided*? What does slice 1 honestly record (a labelled `JOIN [v1]` mural convention note, r2) vs the typed upstream record (DecisionSet-shaped)? How is "landed" established (r8 ladder: git ancestor of target ref; merge recipe forbids the merger from pushing; `--if-ready` treats a rejected merge as ready, r7)?

**Q5. Upstream asks.** Rank the candidate asks by value/cost and propose the minimal set + order: pi fork at/before entry (CLI flag or mu-pi ctl), mu taskless fork attempts / `spawn --fork-session`, mu typed action context for mural (`initiator`, `onBehalfOf`, `origin`), mu typed DecisionSet / join record, mu landing record (`repo_root, target_ref, base/head/landed sha` kept on close), `task close` gate that fails on rejected blockers + stdin for `--why`/`--evidence`, settle-delivery reliability (bash `mu wait` stealing cursors, Esc wiping owed), `mu-run.ts` provenance env.

**Q6. Slices.** What ships in mural with zero upstream changes (and is honest), and what is the order of the next slices? What is the single most valuable first slice for the goal loop?
