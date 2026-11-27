# mural

Localhost web control plane over [`@mu-crew/mu`](../mu) and [`@mu-crew/murmur`](../murmur): see tasks, agents, the task graph and agent threads in one place, and act on them (send, answer, abort, jump). Binds `127.0.0.1` only.

## Prerequisites

- Node >= 22.14
- Sibling checkouts of `mu` and `murmur` (murmur 3.0) next to this repo (`../mu`, `../murmur`), built first. They are `file:` dependencies.

## Install & build

```sh
npm install --registry=https://registry.npmmirror.com
npm run build        # tsup (server/CLI) + vite build (client)
npm run check        # typecheck + lint + test + build; must exit 0
```

`npm run lint:fix` autoformats.

## Run

```sh
node dist/cli.js [--port <port>] [--no-open]
```

- `-p, --port <port>`: port to bind on 127.0.0.1 (default `4317`)
- `--no-open`: don't open the browser

### Dev mode

Start the server (`node dist/cli.js --no-open`), then `npm run dev` for Vite with HMR. Vite proxies `/api` and `/artifact` to `http://127.0.0.1:4317`.

## Using mural

- **Tabs**: `g n` Next · `g a` Agents · `g g` Graph · `g o` Goal. `?` lists every shortcut,
  `Cmd+K` opens the palette, `A−`/`A+` zooms the UI.
- **Lists**: `j`/`k` move the active box, `0`/`G` top / bottom, `Enter` opens, Back restores
  where you were. Graph uses `h`/`j`/`k`/`l`.
- **Comments**: `r` / `c` open a comment box; `⌘↵` sends now, `+ Outbox` batches for review.
- **Side panel**: `←` / `Backspace` steps back through artifacts and drawer tabs.
- **Agent roles**: ★ orchestrator (violet), ◇ delegate (fuchsia), ▪ worker (slate), ○ standalone;
  a dashed badge means the role was inferred from mu ops rather than recorded.
- `MURAL_BEAUTIFY_MODEL` overrides the Beautify model (default `anthropic/claude-haiku-5-5:low`).

## Docs

- [Roadmap](docs/ROADMAP.md)
- [Graph spec](docs/design/graph-spec.md)
- [Spec](docs/specs/2026-11-26-mural.md)
- [Upstream asks (mu / murmur)](docs/upstream-asks.md)
