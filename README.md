# mural

Mural is a local web UI for running and reviewing agent work with [mu](https://github.com/mu-crew/mu) and [murmur](https://github.com/mu-crew/murmur). Open it to see what needs your attention, read what an agent did, or follow one outcome across several tasks and threads. Mural uses your existing workstreams and terminal sessions; it doesn't replace them.

![Mural Goal board showing task dependencies, linked threads, and wave and fork results](docs/images/goal.png)

## What you can do

- **Next** shows tasks, agents, and result sets that need attention.
- **Agents** opens a transcript or jumps to its terminal pane. Read tool calls and diffs, leave comments, or message a live agent.
- **Graph** shows what blocks what in a workstream. [See the picnic task graph](docs/images/graph.png).
- **Goal** follows one outcome: its blocker tasks, related threads, and results you can review together.

From a Goal, split a question into a **wave** of independent delegate calls, or split required work into **subtasks** with dependencies. From a pi thread, **fork** at an earlier prompt to try another approach without changing the original thread. **Join Review** records what you keep, drop, or defer. That decision is separate from closing the tasks or verifying that code landed.

## Run it

Use Node 22.14–26 with `mu` 7.0+ and `murmur` 3.2+ on `PATH`. Mural currently runs from a checkout with both sibling projects built. Start it from a regular terminal:

```sh
npm ci
npm run build
node dist/cli.js
```

Open [127.0.0.1:4317](http://127.0.0.1:4317). Mural only listens on loopback. Press `?` in the app for keyboard shortcuts.

- [Install and use Mural](docs/usage.md): setup, views, and thread navigation.
- [Goal workflow: fork, split, and join](docs/goal-workflow.md): a worked example of when to ask, branch, dispatch, and close.
