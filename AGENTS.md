# mural (`@mu-crew/mural`)

Pure-recipe Pi package: markdown skills and prompts for T3 Code visual `mu` workflows. Spec: `docs/specs/2026-12-12-mural-t3-recipes.md`. The v0.x web app is tag `v0.7.0`.

Rules: no web stack, no build step, no runtime code or dependencies. Recipes use `mu` CLI, read-only `mu sql --all` and read-only `git`; never instruct raw writes to mu's DB.

## Layout

`skills/mural/SKILL.md` (≤ 500 words), `skills/mural/recipes/*.md` (≤ 400 words each), `prompts/mural-*.md` (≤ 80 words each), `test/*.test.mjs`.

## Gates

`npm test` (= `node --test`) must exit 0. It checks word budgets, frontmatter and recipe/prompt link integrity. CI runs the same plus `nix flake check`.
