# Goal workflow: fork, split, and join

A Goal is a mu task opened as a board. The tasks on the board say what must get done. The linked threads say what an agent was asked, what it tried, and what it answered. A thread can belong on the board without blocking the Goal.

| What you need | Use | What changes |
| --- | --- | --- |
| Independent takes on a question | Split → wave | Starts parallel delegate calls; their answers form a review set. |
| Work someone must finish | Split → subtasks | Creates tasks that block the Goal; each can also depend on another subtask. |
| A different answer from a known point in a pi thread | Fork from here | Starts a new session from that point; the original thread and task stay unchanged. |

![A wave gathers parallel advice for review; subtasks have dependencies and block the Goal](images/split-wave-or-subtasks.svg)

## Ask for advice: wave

On the Goal, press `s` and choose **wave**. Give the set a label and an absolute path to a Git checkout. Each line is `id: prompt`; use the shared brief for instructions that apply to both calls.

```text
sunny: Suggest an outdoor picnic plan and one thing people often forget.
rainy: Suggest an indoor fallback and say when to switch.
```

Launch registers the calls. Watch the set on the Goal for answers or failures. When both answers arrive you can keep them both: one is the default plan, the other is the fallback. You haven't assigned anyone to write the final checklist yet.

## Assign work: subtasks

Use **Split → subtasks** when you know what needs doing. In the same form, `after` names a prerequisite. The split starts workers in separate Git worktrees for ready tasks, up to its configured cap.

```text
pack-draft: Draft a four-item packing list and put it in the task report
pack-check after pack-draft: Read the report and check for water and a rubbish bag
```

Both tasks block the picnic Goal. The check waits for the draft instead of starting another draft in parallel. In Graph, follow the dependency from `pack-draft` to `pack-check` and then to the checklist Goal. The Goal is still open in this example because the original supplies, rain plan, and review tasks are unfinished.

![Workstream Graph showing pack-draft feeding pack-check, with unfinished tasks still blocking the picnic checklist](images/graph.png)

## Try a different prompt: fork

Open the original pi thread. Use **⋯ → Fork branch from here** on a turn, or **Fork from here** on the Prompt Rail. Read the position in the dialog: forking before a user prompt lets you replace that ask; forking at an answer continues with the answer in context. Each fork has its own session. For a chat-only experiment you can leave the worktree option off.

![Forking before the original packing-list prompt lets you ask separate bike and train questions without changing the original draft](images/fork-from-prompt.svg)

For example, re-ask the draft worker for a four-item list for cyclists or for train passengers carrying one small bag. If the dialog says the fork is pinned, its arms appear on the Goal. An unpinned fork appears on the source thread's **Context** shelf. On the Goal, a **Thread bands** fork link shows the parent on the left and the child on the right.

## Decide, then close

Open **Join review** beside a set. Pin two previews with `Enter` if a comparison helps. Mark each candidate keep, drop, or defer (`y` / `n` / `d`), give a rationale, and select **Record decision**. To make a result into work the Goal waits for, use **Promote**; it adds a task without dispatching it. To send a result back to its asking thread, use **Relay** when the thread is available.

![Join Review records a decision; promoting, relaying, and closing are separate actions](images/join-review.svg)

Close the Goal when the required work is done. Before closing, mural checks linked launches and landing evidence; mu checks task readiness. For code, a worker closing a task and its commits reaching the target branch are different events. Use **Attest landed** when you need to verify and record that a change is on the target ref. Join Review does not merge code or close tasks.

If you already know the work and its dependencies, go straight to tasks. Use a wave to compare opinions, or a fork to see what changes when you change the prompt.
