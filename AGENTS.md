# mural (`@mu-crew/mural`)

Localhost web control plane over `@mu-crew/mu` and `@mu-crew/murmur`. Spec: `docs/specs/2026-11-26-mural.md`.

Rules: never raw SQL against mu/murmur DBs (SDK reads, CLI writes); never paper over upstream gaps; bind 127.0.0.1 only.

## Gates

- Install: `npm install --registry=https://registry.npmjs.org` is flaky; use `npm install --registry=https://registry.npmmirror.com` (also set in `.npmrc`). `@mu-crew/mu` / `@mu-crew/murmur` are `file:` deps on sibling repos in `/Users/mtrojer/hacking/crew/` (build them first).
- `npm run check` = `typecheck` (tsc) + `lint` (biome check) + `test` (vitest run) + `build` (tsup + vite build). Must exit 0.
- `npm run lint:fix` to autoformat.
