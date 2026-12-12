# Mural v1.0: T3 Code Visual Workflow Recipes

**Date:** 2026-12-12  
**Status:** Approved (revised after plan refutation)  
**Target repos:** `@mu-crew/mural` (pivot to v1.0) and `@mu-crew/mu` (dedup `inline-status` + `mu-status`)

---

## 1. Problem & Motivation

`mural` v0.7 was a standalone localhost web application (React, Vite, Hono, xyflow, Shiki) for viewing and driving `mu` workflows. Moving the primary workflow into **T3 Code** changes the equation:

1. An external browser tab at `127.0.0.1:4317` is extra friction and no longer desired.
2. T3 Code already renders live `t3-subagents` (clickable child threads for workers spawned with `--send --json` / `mu wait --json`) and `t3-todo` widgets automatically in Pi RPC mode (`mu` 7.3.0).
3. Models excel at generating tailored inline HTML/SVG visuals on the fly via `html_preview` / `html_render` (proven by `mu`'s `inline-status` prototype).

Pouring concrete on fixed HTML layouts in a web app limits flexibility. Instead, `mural` becomes a **lightweight Pi skill package**: a set of focused shortcut recipes for the core human-in-the-loop workflows, so the user asks for a workflow, gets a tailored inline visual on the fly, and can drill down or reshape it conversationally.

---

## 2. Approach & Key Decisions

| Decision | Choice | Rationale |
|---|---|---|
| **Home & packaging** | Standalone `@mu-crew/mural` Pi package (`skills/mural/` + `prompts/`) | Keeps `mu`'s skill lean (respects its 4,000-word recipe budget) and gives human-facing visual workflows their own clean home. |
| **Runtime surface** | Pure markdown recipes only (no CLI binary, no server) | Zero build/runtime maintenance; agent calls `mu` CLI, read-only `mu sql --all`, and read-only `git` directly. Any invariant that proves too fiddly belongs in `mu` later. |
| **Repo pivot** | Clean pivot on `main` (`v0.7.0` stays tagged in git history) | Drops React/Vite/Hono/npm deps completely. `flake.nix` simplifies to `stdenvNoCC.mkDerivation` installing `$out/share/pi/mural`. |
| **`mu` dedup** | Remove `mu/skills/mu/recipes/inline-status.md`, `mu/prompts/mu-status.md`, the `inline-status` line in `mu/skills/mu/SKILL.md`, and its `RECIPE_CAPS` override in `mu/test/prose-budget.test.ts` | Single source of truth in `mural`; keeps `mu`'s prompt-to-recipe test green. |
| **Invocation shortcuts** | Skill router + 5 Pi prompt templates (`/mural-*`) | Matches `@mu-crew/mu`'s `"pi": { "skills", "prompts" }` convention; supports both tab-completed slash shortcuts and natural language. |
| **Grouping / `setId`** | Drop `LAUNCH [v1]` notes; use `mu`'s native primitives + simple `setId` conventions | Wave sets use the wave label; subtask splits use `subtasks:<goal>`; forks use `fork:<goal>` (or user-named). Canonical candidate refs: `task:<ws>/<id>`, `delegate:<callId>`, `wave:<caller>/<ws>/<label>`, `thread:pi:<uuid>@<entryId>`. |
| **Mutation handoff** | Short IDs in visuals + optional client-side staging / "Copy reply" button | `html_render` is sandboxed and cannot run `mu` CLI. Short IDs enable 1-line replies (`keep 1, drop 2`); staging + copy makes 10-item Join Reviews painless. |

---

## 3. Scope

### In scope (v1.0)
- Pure Pi package layout (`package.json`, `flake.nix`, `README.md`, `AGENTS.md`, `.github/workflows/check.yml`).
- `skills/mural/SKILL.md`: intent router, T3 Code native-widget awareness, shared rendering & handoff contract.
- 5 core workflow recipes in `skills/mural/recipes/`:
  1. `status.md` — Workstream / Goal board & DAG
  2. `next.md` — Cross-workstream attention & triage
  3. `split.md` — Split → wave, Split → subtasks, Fork pi thread
  4. `join.md` — Join Review (`mu decision record`), Promote, Relay
  5. `land.md` — 4-rung git landing ladder (`mu landing record`) & Close Guard (`mu task close --if-ready --evidence`)
- 5 prompt templates in `prompts/mural-*.md`.
- Zero-dependency `node --test` suite checking word budgets, recipe/prompt link integrity, and frontmatter.
- Deduping `inline-status.md` + `mu-status.md` in `mu`.

### Explicitly out of scope (and follow-ups)
- Any web server, React/Vite/Hono app, or localhost daemon.
- Transcript viewers or live terminal pane streaming (handled natively by T3 Code + `t3-subagents`).
- Direct writes to `mu`'s SQLite DB (`mu sql` is read-only; all mutations use `mu` CLI verbs).
- Git merge automation (stays in `mu`'s `merge.md` recipe).
- Legacy `JOIN [v1]` / `LANDED [v1]` note migration (preserved on `v0.7.0`).
- Follow-up outside these two repos: adding `mural` to `dotfiles/scripts/crew-init` tool list and updating `org/INSTALL.md` / `org/ARCHITECTURE.md` / `org/profile/README.md`.

---

## 4. Package & File Layout

```text
mural/
├── .github/workflows/check.yml  # runs `node --test` (no npm ci needed)
├── AGENTS.md                    # updated for pure-recipe repo
├── package.json                 # pure pi-package (v1.0.0, no bin, no dependencies)
├── flake.nix                    # stdenvNoCC.mkDerivation → $out/share/pi/mural/{skills,prompts,package.json,README.md}
├── README.md                    # install (`pi install` / npm / Nix) + workflow overview
├── skills/mural/
│   ├── SKILL.md                 # ≤ 500 words
│   └── recipes/
│       ├── status.md            # ≤ 400 words
│       ├── next.md              # ≤ 400 words
│       ├── split.md             # ≤ 400 words
│       ├── join.md              # ≤ 400 words
│       └── land.md              # ≤ 400 words
├── prompts/
│   ├── mural-status.md          # ≤ 80 words: /mural-status [ws | ws/goal]
│   ├── mural-next.md            # ≤ 80 words: /mural-next [ws]
│   ├── mural-split.md           # ≤ 80 words: /mural-split <goal> [wave | subtasks | fork]
│   ├── mural-join.md            # ≤ 80 words: /mural-join <goal> [set | wave]
│   └── mural-land.md            # ≤ 80 words: /mural-land <goal>
├── docs/specs/
│   └── 2026-12-12-mural-t3-recipes.md
└── test/
    └── skill-budget.test.mjs    # node --test (zero external deps)
```

Removed from `mural` `main` (preserved on tag `v0.7.0`): `src/`, `spikes/`, `dist/`, old `test/*.test.ts`, old `docs/` (except `docs/specs/2026-12-12-mural-t3-recipes.md`), `package-lock.json`, `.npmrc`, `biome.json`, `components.json`, `tsconfig.json`, `tsup.config.ts`, `vite.config.ts`, `vitest.config.ts`, and `meta.mainProgram` in `flake.nix`.

---

## 5. `SKILL.md` & Prompt Templates

### `skills/mural/SKILL.md`
1. **Routing table:** maps intents and `/mural-*` shortcuts to the 5 recipes. States the core principle: *every layout in a recipe is a starting point, never concrete — drop panels, expand detail, or pivot on request*.
2. **T3 Code native widgets:** note that `t3-subagents` and `t3-todo` update automatically in Pi RPC mode; pass `--json` on `mu agent spawn --send` and `mu wait` so worker cards capture `sessionFile` and become clickable child threads; never rebuild a transcript viewer in HTML.
3. **Shared visual contract:**
   - Self-contained inline SVG + vanilla JS (no CDN), transparent `html`/`body` (no outer card/banner), T3 CSS variables (`--card`, `--foreground`, `--muted-foreground`, `--primary`, `--success`, `--warning`, `--info`, `--destructive`, `--border`, `--radius`, `--font-mono`), `color-mix()` dividers, `tabular-nums` + `white-space: nowrap` on numeric cells, `< 2000px` height.
   - Always inspect `html_preview` at `728px` (desktop) and `360px` (mobile) before calling `html_render`.
4. **Shared data & mutation rules:**
   - Pass `--all` to `mu sql` and `mu workstream list` so output isn't truncated at 4 KB.
   - Filter `w.torn_down_at IS NULL` in any raw SQL on `tasks` / `workstreams`.
   - Use `mu decision list/show`, `mu landing list`, and `mu state` / `mu agent list` (not raw SQL on `decision_sets`, `landing_receipts`, or `agents.status`).
   - Read-only `mu sql` only; mutations exclusively via `mu` CLI verbs.
   - Label actionable items with short IDs (`#1`, task id, or label); include client-side staging + **Copy reply** on multi-item review sets.

### `prompts/mural-*.md`
Each template is ~5 lines with YAML frontmatter (`description`, `argument-hint`) instructing the model to load the `mural` skill, read the matching `recipes/<name>.md` in full, and apply it to `$@`.

---

## 6. Core Recipes

Every recipe follows: **When to use → Data to gather → Invariants → Loose visual & handoff**.

### 6.1 `recipes/status.md` — Workstream / Goal Board & DAG
- **Data:** `mu task list -w <ws> --all --json`, `mu agent list -w <ws> --json`, `mu state -w <ws> --json` (includes active waves), `mu delegates tally -w <delegate-ws> --wave <label> --json` (note: delegates default to `-w scratch`), `mu log -w <ws> --json`, `mu decision list --json`, `mu landing list --json`; `mu sql --all` for `task_edges`, `task_notes`, `worktrees` (`path, agent, workstream, root, base, target_ref`), `human_needs` (always filtering `w.torn_down_at IS NULL`); `git -C <wt> diff --shortstat <base>...HEAD` when diff stats are requested.
- **Visual starting point:** Header KPI strip + stacked status bar (tab toggle to Event Log), topological left-to-right SVG DAG (`col = max(dep.col) + 1`, cubic Bezier edges, responsive `viewBox`, click node to highlight chain + inspector), merge queue & active workers strip, filterable/sortable task table.
- **Refinement:** Drop unrelated panels and expand whatever aspect the user asks about.

### 6.2 `recipes/next.md` — Cross-Workstream Attention / Triage
- **Data:** `mu workstream list --all --json` + `mu state --json` (or `mu agent list -w <ws> --json` per live workstream — never `agents.status` in SQL, which is always `'spawning'`); `mu sql --all` (filtering `w.torn_down_at IS NULL`) for open `human_needs`, `OPEN/triage` findings, and completed `delegate_calls` waves; `mu decision list --json` and `mu landing list --json` to find undecided sets and unlanded closed code tasks.
- **Invariants:** Show **one card per undecided set**, never one per arm.
- **Visual starting point:** Priority-grouped queue (1. Human needed / blocked agents → 2. Undecided sets → 3. Ready to land / close → 4. Triage findings) with short IDs and suggested next action.
- **Handoff:** Reply `"drill #2"`, `"join #1"`, or `"answer #3: <text>"`.

### 6.3 `recipes/split.md` — Fan-Out (Wave, Subtasks, or Fork)
- **Invariants:**
  - **Wave (advice, taskless):** `mu_delegate` (in Pi, with `wave` + `record`) or `mu delegates register --wave <label> --record <ws>/<goal>` + `mu delegates run <call-id>`. Never creates `blocks` edges.
  - **Subtasks (required work, blocks Goal):** `mu task add <id> -w <ws> --blocks <goal>`, `mu task block <id> --by <dep> -w <ws>` for `after` / diamond edges, `mu agent spawn <name> -w <ws> --task <id> --worktree --root <repo> --from <sha> --send - --json`. Respect concurrency cap.
  - **Fork (pi thread experiment, taskless):** `mu agent spawn fork -w <ws> --next-free --cli pi --command "pi --fork '<src>' --session-id <uuid>" --json` (no `--send`), then `mu agent navigate <arm> -w <ws> --entry <id> --send - --json`. Fork lineage (`parentSession`) lives in pi's `.jsonl` session file header, not in `mu` SQLite.
- **Visual starting point:** For non-trivial splits, show a compact plan preview (proposed DAG or wave cards with model/worktree choices) so the user can adjust before launch.

### 6.4 `recipes/join.md` — Join Review, Decisions, Promote & Relay
- **Data:** `mu delegates tally -w <delegate-ws> --wave <label> --json` + `delegate_calls` / `task_notes` (`report`/`verdict`), fork `.jsonl` headers (`parentSession`) + latest answers, `mu decision show` / `list --json`, plus dirty-worktree check (`git -C <wt> status --porcelain --untracked-files=all`) on every live candidate worktree.
- **Invariants:**
  - **No implicit drops:** `kept ∪ dropped ∪ deferred` must cover every candidate before calling `mu decision record` (enforced by `mu` itself).
  - **Set ID & refs:** use the wave label for waves, `subtasks:<goal>` for subtasks, `fork:<goal>` for forks (or user-named); canonical refs `task:<ws>/<id>`, `delegate:<callId>`, `wave:<caller>/<ws>/<label>`, `thread:pi:<uuid>@<entryId>`.
  - **Dirty worktrees:** warn/refuse deciding a code unit with uncommitted or untracked changes unless explicitly overridden.
  - **CAS reconciliation:** on exit 4 (`DecisionHeadsConflictError`), re-read current heads via `mu decision show --json` and reconcile rather than overwriting.
  - **Decide ≠ Promote ≠ Relay ≠ Merge:** recording a decision never closes tasks or merges code. Promote runs `mu task add … --blocks <goal>` (no auto-dispatch); Relay sends a digest via `mu agent send` / `murmur prompt`.
- **Visual starting point:** Compact candidate roster (short ID, status, verdict badge, report length, dirty flag) + 2 pinned side-by-side preview panes + client-side Keep/Drop/Defer toggles, rationale input, and **Copy reply** button.

### 6.5 `recipes/land.md` — 4-Rung Landing Ladder, Attest & Close Guard
- **Data:** Goal's blocking tasks (`mu task list -w <ws> --all --json` + `task_edges`), `mu landing list --json`, live `worktrees` (`path, agent, workstream, root, base, target_ref`). For closed units whose `worktrees` row was deleted on close, check `mu log --all --intent agent.close --json` (payload has `repo_root, target_ref, base_sha, head_sha, preserved_ref`); if the close event cannot be unambiguously matched to the unit's claimant incarnation, treat it as rung 4 (Unverified) rather than guessing. Verify ancestry with read-only git (`git --no-replace-objects -C <repo>` with `GIT_*` scrubbed): `merge-base --is-ancestor`, `git cherry`.
- **Invariants:**
  - **4-rung ladder** (only git-verified ancestry draws solid):
    1. **Landed (solid):** `source_sha` is ancestor of exact `refs/heads/<target>` with known base and non-empty `base..source`.
    2. **Attested (solid):** cherry-pick/squash `landed_sha` verified with `--is-ancestor`, recorded via `mu landing record`.
    3. **Patch-matched (dashed):** `git cherry` match only — hint, not proof.
    4. **Unverified (dashed):** `CLOSED/done` in `mu`, no git proof yet.
  - **Close Guard:** refuse closing if any required blocker is rejected (`mu task close <goal> -w <ws> --if-ready --evidence "<summary>"`), a linked wave is still running, or a merge tip is detached. Dropping a rejected blocker in Join Review does not waive it.
- **Visual starting point:** Per-unit landing ladder table (unit, completion, ref/SHA, solid/dashed rung badge, dirty/detached flags) + Close Guard pass/fail checklist.
- **Handoff:** Reply `"attest <unit> as <sha> on <branch>"` (`mu landing record`) or `"close goal: <evidence>"` (`mu task close <goal> -w <ws> --if-ready --evidence "..."`).

---

## 7. Verification & Implementation Checklist

### Automated checks (`test/skill-budget.test.mjs`, `node --test`)
- `SKILL.md` ≤ 500 words; each recipe ≤ 400 words; each prompt ≤ 80 words.
- Valid YAML frontmatter (`name` + `description` on `SKILL.md`; `description` + `argument-hint` on `prompts/*.md`).
- Bidirectional link check: every `recipes/*.md` file is linked from `SKILL.md`, and every recipe referenced in `SKILL.md` or `prompts/*.md` exists.

### Implementation DAG
1. **`pivot-pkg` (mural):** Verify `v0.7.0` tag; remove web-app files (`src/`, `spikes/`, old `test/`, old `docs/` except this spec, build configs, `package-lock.json`); write v1.0 `package.json`, `flake.nix` (`stdenvNoCC.mkDerivation` → `$out/share/pi/mural`), `README.md`, `AGENTS.md`, and `.github/workflows/check.yml`.
2. **`skill-prompts` (mural, after `pivot-pkg`):** Write `skills/mural/SKILL.md`, all 5 recipes (`status.md`, `next.md`, `split.md`, `join.md`, `land.md`), all 5 prompt templates (`prompts/mural-*.md`), and `test/skill-budget.test.mjs`. Verify `node --test`.
3. **`mu-dedup` (mu, parallel):** Remove `mu/skills/mu/recipes/inline-status.md`, `mu/prompts/mu-status.md`, the `inline-status` line in `mu/skills/mu/SKILL.md`, and `RECIPE_CAPS` in `mu/test/prose-budget.test.ts`. Verify `npm run typecheck`, `npm run lint`, and `npx vitest run test/prose-budget.test.ts test/docs-cli-drift.test.ts test/docs-harness.test.ts`.
4. **Adversarial review gates:** Fresh cross-family reviewer on `mural` (`review-mural`) and on `mu` (`review-mu`), followed by merge and final verification.
