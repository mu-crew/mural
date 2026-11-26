# Spike 0 — Harness session, branching & pane→session map

**Status:** done · **Date:** 2026-11-26 · **Task:** `spike_0_harnesses` (mural-mvp)
**Feeds:** `ConversationTree` / `session-adapter` in `docs/specs/2026-11-26-mural.md` §4–§5.

> Spec §10 names this file `docs/spike-0-harnesses.md`; the task note says `docs/spikes/spike-0-harnesses.md`. This file follows the task note — fix the spec checklist path when the spec is next edited.

All schemas below are **structural** (keys, types, `str(N)` = string of N chars). No prompt/response text, tokens, paths of private projects or secrets are reproduced. Evidence tags: **[observed]** = read from real files on this machine (2026-11-26); **[code]** = read from `mu/src/harnesses.ts`, `murmur/src`, `museum/bin/museum-sync`; **[docs]** = vendor docs/web (cited); **[unverified]** = not seen locally.

## 0. Summary table

| Harness | Store | Format | Tree? | Branch mechanism | Live pane→session | Rating |
| --- | --- | --- | --- | --- | --- | --- |
| **pi** | `~/.pi/agent/sessions/--<cwd>--/<ts>_<uuid>.jsonl` | JSONL, append-only | **Yes** — `id`/`parentId` per entry | `/tree`: new child in same file; `/fork`,`/clone`: new file, header `parentSession` | mu: ctl `status.sessionFile` / env `PI_SESSION_FILE` (verified live); standalone: cwd-dir + header match | **`tree`** |
| **Claude Code** | `~/.claude/projects/<slug(cwd)>/<session_id>.jsonl` | JSONL, mostly append (can be truncated/rewritten) | **Yes** — `uuid`/`parentUuid` (but noisy, see §2) | `/rewind`, resume-retry: in-file siblings; `/branch`, `--fork-session`: new file, `forkedFrom` | hook `session_id` (+cwd) → path | **`tree`** (with sibling filtering) |
| **Codex** | `~/.codex/sessions/YYYY/MM/DD/rollout-<ts>-<id>.jsonl` | JSONL, ordinal-sequenced | **No** (linear) | new file with `session_meta.forked_from_id`; in-file rollback **[unverified]** | hook `session_id` == `<id>` in filename | **`linear`** (+lineage link) |
| **cursor-agent** | `~/.cursor/projects/<slug(cwd)>/agent-transcripts/<id>/<id>.jsonl` (+ private SQLite `~/.cursor/chats/<md5(cwd)>/<id>/store.db`) | JSONL transcript, no ids/timestamps/tool results | **No** | none persisted | hook `session_id`/conversation id == `<id>` | **`linear`** (degraded fidelity) |
| **Muse Code** | `~/.local/share/muse/sessions/YYYY/MM/DD/<session_id>/session.jsonl` (+ `~/.local/share/muse/session-index.db`) | JSONL **event-sourced** log (not messages) | **No** (linear + `run_retracted`) | fork metadata in index DB (`msp_fork_*`), none seen on disk | `route_facts` record in the session's own log carries `pid`, `cwd`, `tmux_pane`, `tmux_socket_path`; hook `session_id` == dir name | **`linear`** (needs an event-folding reader) |

Cross-harness: **murmur's public `status()` snapshot has no session id or file**. `Store.harnessState(pane)` (exposed as `murmur pane --json <pane>` → `agent.session_id`) returns it for **local** panes only and is documented "never in a snapshot" [code: `murmur/src/types.ts:481`, `store.ts:393`]. Remote panes ⇒ `pane_only`. pi rows have `session_id: null` (observed via `murmur pane --json %332`); for pi `pi_session` is the **session name, not a file** [code: `murmur/extension/murmur-pi.ts:100-178`].

Canonical paths agree between `mu/src/harnesses.ts` (`HarnessRow.sessions`) and `museum/bin/museum-sync` (`pi_sessions()`, `harness_sources()`), except **Muse**: both say "not known" (`sessions: null`, "Muse Code's store is not known yet"). **This spike found it** (§5) — worth feeding back to museum/mu.

---

## 1. pi

### 1.1 Path & format [observed][code]
- `~/.pi/agent/sessions/<dir>/<ISO-ts with - for :>_<uuid-v7>.jsonl` (override: `PI_SESSIONS_DIR`). 4,173 files scanned for header shape.
- `<dir>` = `--` + cwd with `/` → `-` + `--` (dots kept): `/Users/me/.local/x` → `--Users-me-.local-x--`. The header's `cwd` is authoritative, not the dir name.
- Line 1 header: `{type:"session", version:3, id:str(36), timestamp, cwd, parentSession?}`; `parentSession` (absolute path of the source file) appears only on `/fork`/`/clone` sessions (1 of 4,173 files had it) [docs: `/usr/local/bin/pi_cli/docs/session-format.md:72`].
- Other roots: `~/.pi/agent/sessions-delegates/<dir>/…` exists (observed; origin unverified). `mu_delegate` results carry `sessionFile` (`mu/src/delegate-process.ts:484-504`), which is the reliable pointer for delegate sessions.

### 1.2 Tree fields [observed]
Every non-header entry: `{type, id:str(8), parentId:str(8)|null, timestamp}`. `parentId` of first entry is `null`.
Entry `type` census (400 files): `message` 38.5k, `custom` 1.3k, `thinking_level_change`, `model_change`, `session_info {name}`, `usage`, `context_edit {targetId, replacement}`, `custom_message {customType, content, display}`, `compaction {summary, firstKeptEntryId, tokensBefore, details}`, `branch_summary {fromId, summary, details}`; `label {targetId, label}` per docs [unseen].
- **Active leaf = the last entry appended to the file.** Validated on all 4 branched files sampled: the last entry's ancestor path always included exactly one of each branch point's children [observed]. No explicit "leaf" record exists.
- **Branch points** = entries with >1 children; in practice the children are **user messages** (parent is an assistant `message` or `custom_message`). 5/400 files (~1%) had any branch.
- `/tree` navigation to a non-leaf entry does **not** rewrite anything; the next append gets `parentId = selected`. If the user asks for a summary, a `branch_summary {fromId = old leaf}` entry is the new branch's first node.
- `/fork` ⇒ new file + header `parentSession` (cross-file lineage; ConversationTree v1 should expose it as `forkedFrom`, not as an in-tree branch).

### 1.3 Block encoding [observed]
`message` entry: `message:{role:"user"|"assistant"|"toolResult"|"system", content, timestamp(ms)}`.
- user: `content:[{type:"text", text}]`.
- assistant: `content:[{type:"text"|"thinking"|"toolCall"}]`; `thinking:{thinking, thinkingSignature}`; `toolCall:{id:str(30), name, arguments:{…}}`; plus `api, provider, model, usage{input,output,cacheRead,cacheWrite,totalTokens,cost{…}}, stopReason, responseId, errorMessage?`.
- toolResult: `{toolCallId, toolName, content:[{type:"text"|"image"}], isError, durationMs?, details?}`.
- **Images**: `{type:"image", data:<base64>, mimeType}` inside **toolResult** content (seen 3×; one block was 634 KB base64). User-attached images use the same block shape per docs.
- **Diffs**: `edit` toolCall `arguments:{path, edits:[{oldText,newText}]}`; its toolResult has `details:{diff:str, patch:str, firstChangedLine:int}` — a ready-made unified patch (`diff` = pi's rendered line-numbered diff; `patch` = unified). `write` has `{path, content}`.
- `role:"system"` messages (283) hold `sections`, `toolsAdded` (huge; skip in rendering).
- Assistant turns with only `thinking` + `errorMessage` and empty `content` exist (aborted/errored); must not crash the reader.

### 1.4 Live pane → session
1. **mu-managed (preferred, verified live)**: connect to the agent's ctl socket `ctlSocketPath(workstream, agent)` = `$MU_STATE_DIR/sock/<ws>/<agent>.sock` (hashed under `/tmp/mu-<uid>/…` when >103 bytes, `mu/src/ctl/path.ts`), send `{"v":1,"op":"status"}\n`, reply contains `sessionFile` (+`incarnation`, `state`, `runs`, `tool`). Observed in this very session: reply `sessionFile` == `$PI_SESSION_FILE`. `/new` changes it, so re-poll per snapshot.
2. **Env fallback** (only for code running *inside* the pi process tree): `PI_SESSION_FILE`, `PI_SESSION_ID`, `MU_CTL_SOCK`, `TMUX_PANE`.
3. **Standalone pi (no mu/ctl)**: murmur gives `pi_session` (name only), `cwd` is not in the murmur snapshot either ⇒ resolve cwd from `tmux display -p -t <pane> '#{pane_current_path}'`, list `…/--<cwd>--/*.jsonl`, choose newest mtime whose header `cwd` matches; disambiguate multiple panes in one cwd by `session_info.name == pi_session`. Mark binding `resolution:"heuristic"`.
4. Remote host ⇒ no file access ⇒ `pane_only`.

### 1.5 Rating & notes
**`tree`.** Reference harness for `PiJsonlReader`. Writes are append-only, so byte-offset incremental parsing is safe; ignore a trailing partial line. Compaction entries mean `firstKeptEntryId` defines the model's visible context but the file still holds all history — show everything, mark the compaction boundary.

---

## 2. Claude Code

### 2.1 Path & format [observed][code][docs]
- `~/.claude/projects/<slug>/<session_id>.jsonl` (`CLAUDE_CONFIG_DIR` overrides root; `CLAUDE_CODE_PROJECT_DIR_NAME` can name `<slug>`) [docs: https://code.claude.com/docs/en/sessions]. `slug` = cwd with every non-`[A-Za-z0-9]` → `-` (`/Users/me/.local/x` → `-Users-me--local-x`); **>200 chars: truncated + hash** [docs] ⇒ resolve by `glob projects/*/<session_id>.jsonl`, not by recomputing the slug.
- Subagents: `<session_id>/subagents/agent-*.jsonl` [code: museum-sync "subagents stay beside their session"].
- Retention: 30 days default (`cleanupPeriodDays`) ⇒ old museum meta records point at files that no longer exist (observed: 12 meta ids, none on disk). Reader must treat "file gone" as `pane_only`/archived.
- Not strictly append-only: queued-UUID removal can truncate/rewrite [docs: genisisiq analysis] ⇒ on `size < cachedOffset` reparse from 0.
- Sample here was small (6 files, 2,679 records) — format details marked [docs] come from a 1,107-transcript audit (https://hieplam.github.io/memo/posts/claude-code-transcript-anatomy/).

### 2.2 Tree fields
- Conversational records (`user`, `assistant`, `system`, `attachment`) have `uuid`, `parentUuid` (null for the first), `isSidechain`, `sessionId`, `cwd`, `gitBranch`, `version`, `timestamp`. **~15% of lines are bookkeeping with no `uuid`**: `queue-operation`, `last-prompt{lastPrompt, leafUuid}`, `custom-title`, `mode`, `permission-mode`, `tools-used`, `cost-state`, `atis-latch`, `file-history-snapshot`, and (large, droppable) `api-request`, `api-request-blob`, `api-request-shape` [observed type census].
- **Records are per content block**: an assistant API message is split into several lines sharing `message.id`/`requestId` (field `apiBlockIndex`). Observed: `thinking` and `text` as separate lines [observed]. Merge by `message.id` into one `TurnNode`.
- **Naive "parent has >1 child ⇒ branch" is wrong.** `tool_result` user records parent off their own `tool_use` line, so every multi-tool message creates sibling leaves (59% of files "branch" this way) [docs: hieplam §10]. Also observed here: sibling `attachment`+`user` children of one parent. A real branch = ≥2 children **that are user prompts** (`type:"user"`, `promptId` differing, not `tool_result`), i.e. resume-and-retype / `/rewind`.
- Canonical call↔result link: `tool_use.id` ↔ `tool_result.tool_use_id` (also `sourceToolAssistantUUID`).
- **Active leaf**: `last-prompt.leafUuid` (latest such record) or, equivalently, newest non-sidechain user/assistant leaf by timestamp [docs: Claude's own loader].
- **Compaction**: `system{subtype:"compact_boundary", compactMetadata{preTokens, postTokens, preservedSegment}}` with `parentUuid:null` and `logicalParentUuid` bridging [docs] — reader must follow `logicalParentUuid` or the tree splits into two roots.
- **`/branch`** (a.k.a. fork; `/fork <directive>` in 2.1.215 is a *different* thing: background-session copy): writes a **new file**, new `sessionId`, linearised `parentUuid` chain, and `forkedFrom:{sessionId, messageUuid}` on records [docs: genisisiq "physical transcript rewriting"; a user issue claims no parent id persists (anthropics/claude-code#60845, closed not-planned) — **conflicting; `forkedFrom` not seen in the 6 local files ⇒ [unverified]**]. Treat `forkedFrom` as optional.
- Subagent sessions: `fork-context-ref{parentSessionId, parentLastUuid, contextLength}` first line [docs].

### 2.3 Block encoding [observed][docs]
- `message.content` is a **string** (plain user prompt) **or** array of blocks `text | thinking{thinking,signature} | tool_use{id,name,input} | tool_result{tool_use_id,content,is_error} | image`.
- user prompt record also: `promptId`, `permissionMode`, `promptSource`, `turnOrigin`, `turnPosition{promptIndex,turnIndex}`.
- **Diffs**: `Edit` `input:{file_path, old_string, new_string, replace_all}`; `Write` `input:{file_path, content}`; `MultiEdit` per docs. Record-level `toolUseResult` for Bash `{stdout,stderr,interrupted,isImage,noOutputExpected}`, Read `{type:"text", file:{filePath,content,numLines,startLine,totalLines}}`; an Edit `structuredPatch` was **not** present in local samples (`toolUseResult` was `null` for Edit/Write) ⇒ **synthesize unified diff from `old_string/new_string`** server-side.
- **Images**: `{type:"image", source:{type:"base64", media_type, data}}` [docs: hieplam §11.4; no local sample]; `toolUseResult.isImage:true` marks image-returning Bash.
- Skip when rendering: `attachment` (hook outputs, 1,067 recs), `system{subtype:"stop_hook_summary"}`, `api-request*`.
- museum-sync drops `api-request*`/`file-history-snapshot` and caps tool results at 64 KiB — mural should do similar *lazily* (truncate `output` in `ConversationTree`, fetch full on demand).

### 2.4 Live pane → session
- Hooks (`UserPromptSubmit`, `SessionStart`, …) carry `session_id`, `cwd`, `transcript_path`. **murmur stores `session_id` (local `HarnessState`) but deliberately never copies `transcript_path`** [code: `hook-rows.ts:18`]. Rule: `session_id` (from `murmur pane --json`/`harnessState`) → `glob ~/.claude/projects/*/<session_id>.jsonl`.
- `/clear` creates a **new** session id and file (SessionStart `source:"clear"`; mu's table: `freshSessionStart: immediate`) ⇒ re-resolve on every `session_start` (use `HarnessState.session_id` changes). `--resume` can reuse an old id.
- `~/.claude/sessions/` was empty with no live claude [observed]; not relied upon.
- No ctl socket (hooks channel). `claude` is the pane's process (`processChain: ["claude","claude"]`); pid from murmur `owner_pid` is not needed for resolution.
- mu worktrees get their own slug dirs [observed: `-Users-…-mu5-worktrees-crew-ladder-reviewer-3`].

### 2.5 Rating & notes
**`tree`** (in-file `parentUuid` tree; real branches rare; separate-file `/branch` ⇒ `forkedFrom`). Needs: block→message merge, tool-sibling filtering, `logicalParentUuid` bridging, skip uuid-less records, tolerate truncate/rewrite. Milestone 2 reader.

---

## 3. Codex

### 3.1 Path & format [observed][code]
- `~/.codex/sessions/YYYY/MM/DD/rollout-<YYYY-MM-DDTHH-MM-SS>-<id>.jsonl` (`CODEX_HOME` overrides). 95 files, all scanned. `<id>` = `session_meta.payload.id` = hook `session_id` (museum meta record for a codex session id matched the filename suffix [observed]).
- `~/.codex/session_index.jsonl`: `{id, thread_name, updated_at}` — cheap title lookup.
- Every line: `{timestamp, ordinal, type, payload}`; `type ∈ response_item | event_msg | turn_context | session_meta | compacted | world_state | token_usage_record | inter_agent_communication_metadata`.
- museum-sync derives the project folder from line 1 `payload.cwd` [code], confirming line 1 = `session_meta`.

### 3.2 Tree fields [observed]
- **No `parentId`; strictly sequential** (`ordinal`). Turns are bounded by `event_msg{task_started{turn_id}}` … `{task_complete{turn_id,last_agent_message}}` or `{turn_aborted{turn_id,reason}}`; `turn_context{turn_id,cwd,model,approval_policy,sandbox_policy,…}` per turn.
- `session_meta.payload` fork/lineage keys: `forked_from_id` (1 file), `parent_thread_id`, `source.subagent.thread_spawn{parent_thread_id,depth,agent_path,agent_nickname,agent_role}` (subagent threads, 4 files), `history_base` (2 files), `subagent_history_start_ordinal` (6). `/fork` ⇒ **new rollout file with `forked_from_id`** [observed + corroborated by anthropics/claude-code#60845 prior-art text]. `compacted{message, replacement_history}` rewrites model context but history remains.
- Esc-Esc rollback / `thread_rolled_back` event: **not present in 95 files ⇒ [unverified]**. Event census (all `event_msg`): `token_count, item_completed, task_started, task_complete, thread_settings_applied, turn_aborted`.

### 3.3 Block encoding [observed]
- user/assistant/developer text: `response_item{payload:{type:"message", role, content:[{type:"input_text"|"output_text", text}], phase?}}`. First user items are injected context (AGENTS.md/env) — mark `system`-like and collapse.
- Reasoning: `response_item{payload:{type:"reasoning", summary:[], content:null, encrypted_content}}` — opaque; show as "thinking" placeholder only.
- Tools: `function_call{name, arguments:str(JSON), call_id}` ↔ `function_call_output{call_id, output}`; `custom_tool_call{name, input:str, status, call_id}` ↔ `custom_tool_call_output{call_id, output}`. Tool names seen: `exec_command`, `write_stdin`, `update_plan`, `spawn_agent`, `wait_agent`, `wait`, `exec`, `apply_patch`, `mcp__<server>__<tool>`.
- **Diffs**: `apply_patch` is a `custom_tool_call` whose `input` is a `*** Begin Patch / *** Update File: <abs path> / @@ …` envelope (not unified diff) ⇒ needs a codex-patch → hunks converter.
- **Images**: `content:[{type:"input_image", image_url:"data:…", detail}]` (`image_url` up to ~865 KB) in message content.
- `agent_message{author, recipient, content}` = inter-agent messages (multi-agent); `item_completed{item…}` duplicates content for the UI — **dedupe: render `response_item` only**.

### 3.4 Live pane → session
- Hook `session_id` (murmur `HarnessState.session_id`) → find `rollout-*-<session_id>.jsonl` by walking `sessions/YYYY/MM/DD` newest-first and caching. Hooks carry `transcript_path` too (not stored).
- **Drop codex's hidden title-generation session**: payloads with `transcript_path: null` fire the full event set from the same process [code: `hook-rows.ts:179-190`, `harnesses.ts` `dropEvents`]. No row/session is created for it, so never bind to it.
- `/new` ⇒ new session only at first prompt (`freshSessionStart: first-prompt`) ⇒ binding may lag until next prompt.
- No ctl socket; app-server daemon is avoided by mu with `--no-daemon` (`launchFlags`), so one process per pane.

### 3.5 Rating & notes
**`linear`**, plus `forkedFrom` (`forked_from_id`) and `parentThreadId`/subagent edges for lineage. ConversationTree: synthesize one `TurnNode` per `turn_id` (user message → assistant messages/tool calls), chain by order. Files are append-only; `ordinal` per line enables incremental parse.

---

## 4. cursor-agent

### 4.1 Path & format [observed][code]
- `~/.cursor/projects/<slug>/agent-transcripts/<id>/<id>.jsonl` (`CURSOR_HOME` overrides `~/.cursor`). `<slug>` = cwd with non-alnum → `-`, **leading/trailing `-` stripped** (`/private/tmp/x` → `private-tmp-x`) — verified for all 19 chats here by recomputing from `meta.json.cwd`. museum-sync copies exactly this layout (`destination()` requires `len(parts)==4`, `parts[1]=="agent-transcripts"`, `parts[3]==<id>.jsonl`).
- Parallel **private SQLite**: `~/.cursor/chats/<md5(cwd)>/<chat_id>/{meta.json, store.db(+wal), prompt_history.json}` — `md5(cwd)` verified 19/19; `meta.json{schemaVersion, createdAtMs, updatedAtMs, hasConversation, title, cwd}`; `store.db` tables `blobs`, `meta`. `<chat_id>` == transcript `<id>` (15/15 transcripts matched). **Do not parse `store.db`** (undocumented; museum also skips it); `meta.json` is a safe title/updated source.

### 4.2 Tree fields
**None.** Records have no id, parent, or timestamp; order = line order. Turn terminator: `{type:"turn_ended", status}` (14 seen) — **no `role`**, so `role`-keyed parsers must skip it (museum-sync filters it) [observed + code].

### 4.3 Block encoding [observed]
- `{role:"user"|"assistant", message:{content:[{type:"text", text} | {type:"tool_use", name, input}]}}`.
- **There is no `tool_result` block and no tool-use id** in 15 transcripts (158 `tool_use`, 0 results) ⇒ results/outputs unavailable from transcript; tool cards show name + input only.
- Tool names/inputs seen: `Shell{command, description, working_directory, block_until_ms}`, `Read{path, limit}`, `Grep{pattern, path, glob, head_limit, -A}`, `Write{path, contents}`, `GetDynamicTools`/`CallDynamicTool{toolName, namespace, arguments}`.
- Diffs: only `Write.contents` (whole file). No edit/patch tool seen ⇒ diff viewer can show "new file" only. Images: none seen **[unverified]**.
- Hooks supply what the transcript lacks: `afterAgentResponse.text` and `generation_id` per turn (murmur `hook-rows.ts` cursor mapping) — a pure-hook fallback gives last text per turn.

### 4.4 Live pane → session
Hook `session_id` (== `conversation_id` == `<id>`) + hook `cwd`/`workspace_roots[0]` → compute `slug(cwd)` → `…/projects/<slug>/agent-transcripts/<id>/<id>.jsonl`; verify file exists, else `glob projects/*/agent-transcripts/<id>/<id>.jsonl`. Process match: `cursor-agent` runs under `node`/`bun`, matched by argv script path (museum `harness_of`, murmur `harnessFromArgv`). Marker env: `CURSOR_AGENT`, `CURSOR_CONVERSATION_ID`. No permission hook ⇒ never `blocked` in murmur.

### 4.5 Rating & notes
**`linear` (degraded)**. Provide `capability:"linear"` plus a `degraded: ["no_tool_results","no_timestamps"]` flag so Thread can show "transcript has no tool output". Synthesize ids as `<sessionId>:<lineIndex>`; timestamps = file mtime bounds / hook times.

---

## 5. Muse Code

### 5.1 Path & format [observed] — *new finding: museum/mu say "unknown"; it is on disk*
- `~/.local/share/muse/sessions/YYYY/MM/DD/<session_id>/session.jsonl` (29 root `session.jsonl` + 53 subagent logs found; `<session_id>` uuid-v7; hook `session_id` == dir name, verified against museum's muse meta record). Subagent/child: `<session_id>/subagent/<child_id>/session.jsonl`; `approval-review/<uuid>.jsonl`; `cron.db`. Skip dot-dirs (`.msp-view-g12/` mirrors sessions) when scanning.
- `~/.local/share/muse/session-index.db` (SQLite, Muse-owned): table `sessions(session_id, session_dir, session_log_path UNIQUE, layout="session_jsonl", workspace_root, workspace_key, provider_id, model_id, git_branch, title, session_name, created_at_us, updated_at_us, prompt_count, status, latest_segment_terminated, msp_kind, msp_parent_session_id, msp_fork_source_session_id, msp_fork_cut_cursor, msp_fork_cut_explicit, msp_fork_command_id, msp_spawned_by_parent_session_id, …)`. 29 rows, all `layout=session_jsonl, msp_kind=root`; **0 rows with fork/parent set** ⇒ fork linkage fields exist but are **unobserved in data**. Undocumented third-party DB: use read-only and optional (spec's "no raw SQL" rule is about mu/murmur DBs, but prefer `session.jsonl` as the source of truth).
- Config/hooks: `~/.config/muse/settings.json` (hooks → `murmur hook muse`, Claude-format plus `Interrupt`).
- **Event-sourced log, not a message list.** Lines are (a) one optional wrapper `{retained_frame, frame_schema_version, outer_log_ordinal, transaction_id, children:[{child_index, record_json}], content_sha256}`, (b) events `{schema_version, id, stream:{kind,id}, sequence, recorded_at(µs), record_type:"event", durability, causation_id, payload_type, payload_schema_version, payload}`, (c) `{retained_marker, position:{id,sequence}, omitted_record{…omission_class}}` placeholders (92 in the sample) for dropped records.

### 5.2 Tree fields
- **No parent pointers.** `sequence` totally orders events; `causation_id` links an event to its command.
- Runs: `payload_type:"runtime.session"`, `payload.kind:"run"`, `payload.event.kind ∈ started{prompt} | model_request_configured | model_response_created | reasoning_committed | assistant_tool_calls_committed{tool_calls:[{id,call_id,name,args:str}]} | tool_result_batch_committed{results:[{tool_call_id,text}]} | assistant_message_committed{message_id,text} | model_completed{usage,finish_reason,model} | terminal{terminal,reason,turn_duration_ms} | run_retracted{reason, retracted_prompt_sequence} | task_stream_linked | hook_run_* (819, noise) | …`.
- **Rewind** = `run_retracted{retracted_prompt_sequence}` (2 in the sample) ⇒ in-file *retraction*, not a branch; a `ConversationTree` should mark the retracted prompt's nodes `retracted:true` (or hide them) rather than model a fork. `runtime.user_intent.materialized.outcome.cut_before` is the matching rewind cut.
- Fork/branch: only via index-DB `msp_fork_source_session_id` + `msp_fork_cut_cursor` (new session) — [unverified, 0 rows].

### 5.3 Block encoding [observed]
- user: `run.started{prompt}` and `runtime.user_intent.accepted{refill_blocks:[{kind:"text",text}], model_messages:[{content:[{kind:"text",text}]}], bindings, surface}` (the latter may carry attachment `bindings` — images **[unverified]**).
- assistant text: `assistant_message_committed{message_id, text}`; reasoning: `reasoning_summary_committed{text}` (`reasoning_committed` is encrypted).
- tools: `assistant_tool_calls_committed.tool_calls[].args` is a **JSON string**; results `tool_result_batch_committed.results[].text`; approvals `payload.kind:"approval"` (`pending_action_id, tool_call_id, tool_name, raw_args, approval_subject`) + `approval_wait.effect.started/terminal` — this is the data behind a Muse "blocked on permission".
- Diffs: no dedicated diff payload seen; edit tool args would be inside `args` **[unverified]** (tool names: `str(4)`/`str(11)`-length names seen, not captured).
- `todo_snapshot_updated{items:[{text,status}]}` — renderable as a checklist card.
- Noise to skip: `hook_run_*`, `context_block_*`, `provider_request_options_configured`, `model_input_trace_recorded`, `goal_usage_attribution`, `resource_usage_sampled`, `reminder_*`, `skill_*`, `task_stream_linked`. Reminder child sessions (`memory_reminder_child_session_linked`) are not user conversation.

### 5.4 Live pane → session — **best of all harnesses**
Each session's own log has (first ~30 lines) `runtime.session.route_facts` (`payload.record`): `{cwd, pid, terminal_kind, terminal_bundle_id, terminal_title_identity, tmux_pane:"$5:@12.%21", tmux_socket_path, local_runtime_command_socket_path?}` (present in 28 of 29 root sessions; the command-socket key in 22 of those). So the exact `(pane_id, tmux socket, cwd, pid, ctl socket)` tuple is recorded:
1. Primary: hook `session_id` (murmur `HarnessState`) → `glob sessions/*/*/*/<id>/session.jsonl`.
2. No-hook/standalone: scan today's `sessions/YYYY/MM/DD/*/session.jsonl` (newest mtime first), read the first 30 lines, match `route_facts.tmux_socket_path` + pane id (text after the last `.` in `tmux_pane`, e.g. `%21`) or `pid` == pane's `owner_pid`/process-chain pid. Confirm no later `session.end` event for the id (`session.end{exit_reason}` marks ended sessions).
3. `local_runtime_command_socket_path` = Muse's own control socket (runtime dir `~/.local/share/muse/runtime/muse/ms-*.sock`, plus `attach/`) — protocol not investigated; **out of scope for v1** (writes stay on `mu`/`murmur` CLI).
Muse hooks run with a cleared env (no `$TMUX`), so murmur uses mu's anchor/process-chain for placement (`hook-rows.ts` muse notes); `transcript_path` is `null` on every Muse payload, **never** treat null as "drop" for Muse (codex's rule must not apply).

### 5.5 Rating & notes
**`linear`**, but requires an **event-folding reader** (not a line→node mapper) and tolerant handling of `retained_marker` omissions and the `retained_frame` wrapper (`children[].record_json` is a JSON string needing a second parse). Large (4.4 MB for 3,061 lines in the sample; resource-usage and hook events dominate) ⇒ index by byte offset; incremental parse by `sequence`. Reader is Milestone 2+; MVP shows `pane_only` (glance) for Muse.

---

## 6. Pane → session resolution (unified algorithm)

```
resolveSession(pane: {host, mux_server, pane_id}, agent: murmur PaneView, mu?: mu agent row): SessionBinding
 1. host is remote                              → capability pane_only (glance)             resolution:"remote"
 2. harness = PaneView.harness (null → cli)     (murmur HarnessRow names/packages; museum harness_of by argv)
 3. pi:
      mu-managed → ctl status.sessionFile (ctlSocketPath(ws, agent))                         resolution:"ctl"
      else       → newest-mtime jsonl in --<pane cwd>-- whose header.cwd matches
                   (tie-break session_info.name == PaneView.pi_session)                     resolution:"heuristic"
 4. claude | codex | cursor-agent | muse:
      sid = murmur.harnessState(pane).session_id   (local only; `murmur pane --json <pane>`)
      sid == null → pane_only until first hook event
      claude        glob  ~/.claude/projects/*/<sid>.jsonl
      codex         walk  ~/.codex/sessions/Y/M/D/rollout-*-<sid>.jsonl (cache)
      cursor-agent  ~/.cursor/projects/<slug(cwd)>/agent-transcripts/<sid>/<sid>.jsonl
      muse          glob  ~/.local/share/muse/sessions/*/*/*/<sid>/session.jsonl            resolution:"hook_session_id"
      (muse, no sid) scan route_facts (tmux_socket_path + %pane / pid)                      resolution:"route_facts"
 5. file missing / unreadable → pane_only + fallbackGlance
 6. Re-resolve when: pi ctl incarnation or sessionFile changes; hook session_start (claude /clear,
    codex first prompt after /new, muse/cursor new session); file disappears.
```

Honor `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `CURSOR_HOME`, `PI_SESSIONS_DIR` the same way museum-sync does (`harness_sources()`); mural runs as the user, so it must read the same env of the *agent* not of the server where they differ — default to museum's resolution, allow `--*-home` overrides in the mural CLI.

**Process-level matching** (fallback when murmur has no row): murmur `harnessFromArgv` / museum `harness_of(args)`; chain walk to tmux pane via `ps -A -o pid=,ppid=,lstart=,args=` (`murmur/src/process-chain.ts`). Not needed when murmur already supplies `(server, pane)`.

---

## 7. Recommended `ConversationTree` changes (spec §5)

Keep: `capability: "tree" | "linear" | "pane_only"`, `nodes` map, `rootIds`, `activeLeafId`, `branchPoints`, `fallbackGlance`. Required/advised changes:

1. **Add lineage across files** (pi `/fork` `parentSession`, Claude `forkedFrom`, Codex `forked_from_id`/`parent_thread_id`, Muse `msp_fork_source_session_id`):
   `forkedFrom?: { sessionKey?: string; sessionRef: string; nodeId?: string }` and `children?: string[]` (spawned/forked sessions). This is **not** an in-tree branch and must not inflate `branchCount`; show as "forked from …" link.
2. **Add `sessionId`, `sourceFile`, `resolution: "ctl"|"hook_session_id"|"route_facts"|"heuristic"|"remote"`, `degraded?: string[]`** to `ConversationTree` (and `resolution` to `SessionBinding`). `degraded` carries e.g. `["no_tool_results","no_timestamps"]` for cursor-agent.
3. **`TurnNode` = logical turn, not file record.** Define a `TurnNode` per user prompt / assistant message and **fold** harness records into it: Claude per-content-block lines merge on `message.id`; Codex `response_item`s group by `turn_id`; Muse events fold by `run_id`/`message_id`; pi is 1:1 for `message` entries, but non-message entries (`model_change`, `thinking_level_change`, `custom`, `usage`, `session_info`, `context_edit`) must not become nodes (attach to nearest node or drop).
2b. **Branch definition**: only siblings that are **user prompts** are branches; never count tool_use/tool_result siblings (Claude) as branches. `activeLeafId` per harness: pi = last appended entry; Claude = `last-prompt.leafUuid`/newest user-assistant leaf; others = last node.
4. **Widen `role`**: `"user" | "assistant" | "system" | "summary"` (pi `compaction`/`branch_summary`, Claude `compact_boundary`, Codex `compacted`) plus `kind?: "compaction" | "branch_summary" | "retracted"` and `retracted?: boolean` (Muse `run_retracted`, pi `context_edit`).
5. **`images`**: do **not** embed base64 in `ConversationTree` (pi tool images up to 634 KB, Codex ~865 KB). Use `{ blobId, mimeType, bytes }` + `GET /api/sessions/:key/blob/:nodeId/:n`; `data:` URLs only below a small cap (~32 KB). Local-path images keep `/api/assets`.
6. **`toolCalls` shape**: add `id`, `isError?`, `input?: string` (capped) and `output?: string` (capped to 64 KiB like museum, full on demand), `truncated?: boolean`. cursor-agent has neither id nor output — leave undefined.
7. **`diff` needs a normalizer, with `source`**:
   | Harness | Source of diff | Server-side conversion |
   | --- | --- | --- |
   | pi | `toolResult.details.patch` (unified) / `diff` | use directly; fall back to `edits[{oldText,newText}]` |
   | Claude | `Edit.input{old_string,new_string,replace_all}`; `Write.input.content`; (`structuredPatch` [unverified]) | synthesize unified diff |
   | Codex | `apply_patch` custom_tool_call `input` (`*** Begin Patch` envelope) | parse envelope → hunks |
   | cursor-agent | `Write.contents` only | "new file" |
   | Muse | not observed | none (show args) |
   Keep `diff: { path; language?; hunks }` but define `hunks` as normalized unified-diff text and add `format: "unified"` so the viewer never sees harness dialects. Allow `diff?: …[]` (one tool call may touch many files; Codex patches can).
8. **Incremental-read contract** (`session-adapter`): `ReaderState { sourceFile, size, mtimeMs, offset, partialTail }`. pi/Codex/cursor append-only ⇒ offset resume. Claude may truncate/rewrite ⇒ if `size < offset` reparse from 0. Muse `retained_frame`/marker lines ⇒ also reparse if a frame's `outer_log_ordinal` regresses. Always drop an unterminated trailing line.
9. **Reader ladder vs spec** (§4, §3): MVP `PiJsonlReader` + `GlanceFallbackReader` stands. Milestone 2 order by value/cost: **Claude** (tree, simple JSON, moderate quirks) → **Codex** (linear, simple, apply_patch parser) → **Muse** (event-fold, high effort, best pane mapping) → **cursor-agent** (trivial reader, low fidelity). Muse is not "no store"; update `mu/harnesses.ts` (`sessions: null`) and museum-sync's "Muse store not known yet" comment as a follow-up (separate repos).
10. **Server contract**: `/api/sessions/:sessionKey` should key on `(host, mux_server, pane_id, sessionId)` so a `/clear`/`/new` yields a new key but the pane's binding history is kept. `SessionBinding.branchHeadId` = `activeLeafId`.
11. **Pipeline dependency for Spike 1**: confirm whether the murmur SDK exposes `Store.harnessState(pane)` (type `HarnessState` is exported from `murmur/src/index.ts:118`); if not, mural calls `murmur pane --json <pane>` (read verb, CLI) per bound pane. Remote panes never have session ids.

### Capability ratings (final)
| Harness | `capability` | MVP | Milestone 2 |
| --- | --- | --- | --- |
| pi | `tree` | `PiJsonlReader` | + cross-file `forkedFrom` |
| Claude Code | `tree` | `pane_only` (glance) | reader |
| Codex | `linear` | `pane_only` | reader |
| cursor-agent | `linear` (degraded) | `pane_only` | reader (optional) |
| Muse Code | `linear` | `pane_only` | event-fold reader |

## 8. Risks & open items
- Claude `/branch` `forkedFrom` persistence conflicting evidence; Codex in-file rollback, Muse fork rows, image block shapes for Claude/Muse/cursor, Claude `structuredPatch` are **unverified locally** (no samples). Sample sizes: pi 4,173 headers/400 deep; Claude 6 files; Codex 95 files; cursor 15; Muse 1 deep + 29 root session heads.
- All formats are internal/unversioned vendor formats (Claude docs say so explicitly) ⇒ readers must be tolerant (unknown record types skipped, never throw) and fixture-tested.
- Privacy: `~/.pi/agent/sessions` etc. contain prompts and secrets; `/api/assets` and `/api/sessions` must stay bound to `127.0.0.1` and `/api/assets` must be restricted to image files under the session's cwd/known roots (spec already localhost-only).
- ctl `status` opens a unix socket to a live agent: read-only op, but mural should rate-limit (once per snapshot change, not per 1s tick) and time-box (≤500 ms).

## Appendix — evidence commands (all read-only)
- `sed -n … mu/src/harnesses.ts` (HarnessRow.sessions for 5 harnesses), `museum/bin/museum-sync` (`pi_sessions`, `harness_sources`, `filter_entry`, `destination`, `write_meta`, `harness_of`), `murmur/src/{hook-rows,process-chain,store,types,view}.ts`, `murmur/extension/murmur-pi.ts`, `mu/src/ctl/{protocol,path}.ts`.
- Python structural walkers over `~/.pi/agent/sessions/*/*.jsonl` (entry-type census, `id/parentId` branch detection, leaf-in-path check), `~/.claude/projects/*/*.jsonl`, `~/.codex/sessions/*/*/*/*.jsonl`, `~/.cursor/projects/*/agent-transcripts/*/*.jsonl`, `~/.local/share/muse/sessions/*/*/*/*/session.jsonl`.
- `echo '{"v":1,"op":"status"}' → $MU_CTL_SOCK` ⇒ `sessionFile` equals `$PI_SESSION_FILE` (live pane `%332`); `murmur pane --json %332` ⇒ `agent.harness:"pi"`, `session_id:null`.
- `sqlite3 -readonly ~/.local/share/muse/session-index.db .schema` + counts (no content selected); md5/slug verification of `~/.cursor/chats` ↔ `projects`.
- Web: https://code.claude.com/docs/en/sessions ; https://github.com/anthropics/claude-code/issues/60845 ; https://claude-code.genisisiq.com/04-sessions-persistence-remote/session-resume-and-transcripts/ ; https://hieplam.github.io/memo/posts/claude-code-transcript-anatomy/ ; local pi docs `/usr/local/bin/pi_cli/docs/session-format.md`, `sessions.md`.
