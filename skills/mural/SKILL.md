---
name: mural
description: >-
  Inline visuals for mu workflows in T3 Code: status boards and DAGs, cross-workstream triage, split/fork fan-out, join review and decisions, landing ladder and close guard. Use for "show status", "what needs me", "split", "join", "did it land", or any /mural-* shortcut.
---

# mural

Ask → recipe. Read the recipe in full before building.

| Ask / shortcut | Recipe |
|---|---|
| "status", "board", "DAG", `/mural-status` | [status](recipes/status.md) |
| "what's next", "needs me", triage, `/mural-next` | [next](recipes/next.md) |
| "split", "fan out", "fork", `/mural-split` | [split](recipes/split.md) |
| "join", "review candidates", "decide", `/mural-join` | [join](recipes/join.md) |
| "did it land", "close goal", attest, `/mural-land` | [land](recipes/land.md) |

**Every recipe layout is a loose starting point, never concrete.** Reshape it, drop panels, or drill in when asked.

## T3 Code native widgets

`t3-subagents` and `t3-todo` update automatically in Pi RPC mode. Pass `--json` on `mu agent spawn --send` and `mu wait` so worker cards capture `sessionFile` and become clickable child threads. Never rebuild a transcript viewer in HTML.

## Rendering

- Inline SVG + vanilla JS; no CDN.
- Transparent `html`/`body`; no outer card or banner.
- Use T3 variables: `--card`, `--foreground`, `--muted-foreground`, `--primary`, `--success`, `--warning`, `--info`, `--destructive`, `--border`, `--radius`, `--font-mono`.
- `color-mix()` for dividers.
- `tabular-nums` and `white-space: nowrap` on numeric cells.
- Height under `2000px`.
- Inspect `html_preview` at `728px` and `360px` before `html_render`.

## Data and mutation

- Pass `--all` to `mu sql` and `mu workstream list` (4 KB cap).
- Raw SQL over `tasks`/`workstreams` filters `w.torn_down_at IS NULL`.
- Use `mu decision list/show`, `mu landing list`, `mu state`, `mu agent list`. Never raw SQL on `decision_sets`, `landing_receipts`, or deprecated `agents.status`.
- `mu sql` is read-only. Mutate only through `mu` CLI verbs; `html_render` is sandboxed and cannot run them.
- Label actionable items with short IDs (`#1`, task id, label) so one-line replies work (`keep 1, drop 2`).
- Multi-item review sets get client-side staging plus a **Copy reply** button.
