// Cached agent-powered task beautifier: `pi -p` with a formatting-only prompt, injectable runner.
// The task text goes to pi on stdin (never argv: no E2BIG, not visible in `ps`), bounded in
// size, and pi runs from a neutral cwd with every implicit resource (AGENTS.md, skills,
// prompt templates, MCP, project-local files) disabled, so the model sees only the notes.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import type { TaskDetail } from "../shared/types.js";

export const BEAUTIFY_TIMEOUT_MS = 60_000;
export const DEFAULT_BEAUTIFY_MODEL = "anthropic/claude-haiku-5-5:low";
/** Larger tasks are refused with a clear message rather than silently truncated. */
export const MAX_PROMPT_BYTES = 256 * 1024;
const CACHE_MAX = 200;

export type BeautifyRunner = (prompt: string, model: string) => Promise<string>;

export type BeautifyResult =
  | { ok: true; markdown: string; cached: boolean }
  | { ok: false; message: string };

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

export function clearBeautifyCache(): void {
  cache.clear();
  inflight.clear();
}

export const beautifyModel = (): string =>
  process.env.MURAL_BEAUTIFY_MODEL?.trim() || DEFAULT_BEAUTIFY_MODEL;

/** Keyed by exactly what the model sees (prompt + model): a title edit or new note misses. */
export const cacheKey = (prompt: string, model: string): string =>
  createHash("sha256").update(model).update("\0").update(prompt).digest("hex");

/** The main notes the beautifier reformats; review comments stay in their own cards. */
export const mainNotes = (d: Pick<TaskDetail, "notes">) =>
  d.notes.filter((n) => n.kind !== "review");

export function buildPrompt(d: TaskDetail): string {
  const notes = mainNotes(d).map(
    (n) => `--- note #${n.seq} (${n.kind}, ${n.author}) ---\n${n.text}`,
  );
  return [
    "You are a strict, read-only Markdown formatter. Do NOT run tools, read files, or modify anything.",
    "Reformat the task notes below purely for visual readability in Markdown (headings, bullet lists,",
    "backticks around file paths/commands/identifiers, clean line breaks).",
    "Rules:",
    "- Do NOT add, infer, derive, summarize, or editorialize any information.",
    "- Do NOT inline or merge review comments into the main note.",
    "- Preserve every fact, path, command, identifier, and number verbatim.",
    "- Output Markdown only (no preamble or explanation).",
    "",
    `Task: ${d.key} — ${d.title} [${d.status}/${d.substate}]`,
    ...notes,
  ].join("\n");
}

/** Fixed, tiny argv message; pi prepends piped stdin (the prompt) to it. */
const RUN_MESSAGE = "Reformat the task above exactly as instructed. Output Markdown only.";

export const piRunner: BeautifyRunner = (prompt, model) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      "pi",
      [
        "-p",
        "--no-session",
        "--no-tools",
        "--no-extensions",
        "--no-skills",
        "--no-prompt-templates",
        "--no-context-files",
        "--no-mcp",
        "--no-approve",
        "--model",
        model,
        "--",
        RUN_MESSAGE,
      ],
      {
        cwd: tmpdir(),
        timeout: BEAUTIFY_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
      },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
    // A child that exits before reading stdin makes the write fail with EPIPE: that is the
    // child's error (reported via the exec callback), never an uncaught crash of the server.
    child.stdin?.on("error", () => {});
    child.stdin?.end(prompt);
  });

export async function beautifyTask(
  detail: TaskDetail,
  runner: BeautifyRunner = piRunner,
): Promise<BeautifyResult> {
  if (mainNotes(detail).length === 0)
    return { ok: false, message: "nothing to beautify: this task only has review comments" };
  const prompt = buildPrompt(detail);
  const bytes = Buffer.byteLength(prompt);
  if (bytes > MAX_PROMPT_BYTES)
    return {
      ok: false,
      message: `task too large to beautify (${Math.round(bytes / 1024)} KB > ${MAX_PROMPT_BYTES / 1024} KB)`,
    };
  const model = beautifyModel();
  const key = cacheKey(prompt, model);
  const hit = cache.get(key);
  if (hit !== undefined) return { ok: true, markdown: hit, cached: true };
  try {
    let p = inflight.get(key);
    if (!p) {
      p = runner(prompt, model).finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    const markdown = (await p).trim();
    if (!markdown) return { ok: false, message: "beautifier returned no output" };
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(key, markdown);
    return { ok: true, markdown, cached: false };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
