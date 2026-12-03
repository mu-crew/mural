# Using mural

## Start

Use Node 22.14 or newer (below 27). Install the release with the latest `mu` and `murmur` CLIs:

```sh
npm install -g @mu-crew/mu @mu-crew/murmur \
  https://github.com/mu-crew/mural/releases/download/v0.5.1/mu-crew-mural-0.5.1.tgz
mural
```

Start from a normal terminal, not an agent sandbox. Waves, forks, and subtask dispatch require pi. Forks and workers use the tmux or Rex backend used to start mural. To run from source instead, run `npm ci`, `npm run build`, and `node dist/cli.js` in the checkout. No sibling checkouts are needed.

Open [127.0.0.1:4317](http://127.0.0.1:4317). The server binds only to loopback. Use `--port <port>` to change the port or `--no-open` to skip opening the browser. `--split-cap <n>` limits concurrent wave calls and, separately, concurrent subtask workers (default 2 each).

## Find your work

| View | Key | Use it to… |
| --- | --- | --- |
| Next | `g n` | Find tasks, agents, and review sets that need attention. |
| Agents | `g a` | Find a running agent, open its thread, or jump to its pane. |
| Graph | `g g` | See what blocks what in a workstream. |
| Goal | `g o` | Pick a task and follow its blockers, threads, and result sets. |

Use the workstream filter to narrow the views. In lists, `j` / `k` select an item and `Enter` opens it. Use `?` for shortcuts and `Cmd+K` / `Ctrl+K` for the command palette.

On a Goal, open a task row to peek at its linked thread, if it has one. The **Thread bands** section links recorded sessions, including both sides of a fork. Use **Open full** for the full thread, or **←** in the peek to return to the previous thread or artifact. A Goal only links sessions it can associate with the work; it isn't a session archive.

In a thread, read the transcript, expand tool activity, or open a diff. If there’s a live agent you can steer, send it a message there. To leave feedback on a turn or task, press `c`. When send-now is available, use `Ctrl+Enter` / `Cmd+Enter` to send or **+ Outbox** to save it for a batch.

For a worked example of deciding when to branch, ask for advice, or dispatch work, see the [Goal workflow](goal-workflow.md).
