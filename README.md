# mural

T3 Code visual workflow recipes for [mu](https://github.com/mu-crew/mu).

**v1.0 pivot:** mural was a localhost web app (React/Vite/Hono). It is now a pure Pi package of markdown recipes: ask for a workflow and the agent builds a tailored inline visual (`html_preview` / `html_render`) from `mu` CLI, read-only `mu sql --all` and read-only `git`. T3 Code already renders `t3-subagents` and `t3-todo` natively. The web app lives on tag `v0.7.0`.

## Install

```sh
pi install npm:@mu-crew/mural
```

Nix: build the flake and `pi install <result>/share/pi/mural`.

## Workflows

| Workflow | Shortcut | Recipe |
|---|---|---|
| Workstream / goal board & DAG | `/mural-status [ws \| ws/goal]` | `status.md` |
| Cross-workstream attention triage | `/mural-next [ws]` | `next.md` |
| Split: wave, subtasks or pi fork | `/mural-split <goal> [wave\|subtasks\|fork]` | `split.md` |
| Join review, promote, relay | `/mural-join <goal> [set\|wave]` | `join.md` |
| Landing ladder & close guard | `/mural-land <goal>` | `land.md` |

Natural language works too; the `mural` skill routes by intent.

## Development

`npm test` (`node --test`). No dependencies. Spec: `docs/specs/2026-12-12-mural-t3-recipes.md`.
