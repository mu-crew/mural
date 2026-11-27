// Cached agent-powered task beautifier: `pi --print` with a read-only prompt, injectable runner.
import { execFile } from "node:child_process";
import type { TaskDetail } from "../shared/types.js";

export const BEAUTIFY_TIMEOUT_MS = 60_000;
export const DEFAULT_BEAUTIFY_MODEL = "anthropic/claude-haiku-5-5:low";
export type BeautifyRunner = (prompt: string) => Promise<string>;

export type BeautifyResult =
  | { ok: true; markdown: string; cached: boolean }
  | { ok: false; message: string };

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

export function clearBeautifyCache(): void {
  cache.clear();
  inflight.clear();
}

export const cacheKey = (d: Pick<TaskDetail, "key" | "notes">): string =>
  `${d.key}:${d.notes.reduce((n, x) => Math.max(n, x.seq), 0)}`;

export function buildPrompt(d: TaskDetail): string {
  const notes = d.notes.map((n) => `--- note #${n.seq} (${n.kind}, ${n.author}) ---\n${n.text}`);
  return [
    "You are a read-only formatter. Do NOT run tools, read files, or modify anything.",
    "Rewrite the task and ALL of its notes/comments below as clean, concise Markdown:",
    "a one-line summary, then headings and bullet lists for goal, files, steps, verification,",
    "outcome, and a chronological Notes & Review Comments section preserving every note/comment.",
    "Put file paths in backticks. Never invent or omit facts; preserve every path, command,",
    "comment, and number. Output Markdown only.",
    "",
    `Task: ${d.key} — ${d.title} [${d.status}/${d.substate}]`,
    ...notes,
  ].join("\n");
}

export const piRunner: BeautifyRunner = (prompt) =>
  new Promise((resolve, reject) => {
    const model = process.env.MURAL_BEAUTIFY_MODEL?.trim() || DEFAULT_BEAUTIFY_MODEL;
    const child = execFile(
      "pi",
      ["-p", "--no-session", "--no-tools", "--no-extensions", "--model", model, prompt],
      { timeout: BEAUTIFY_TIMEOUT_MS, maxBuffer: 1024 * 1024, encoding: "utf8" },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
    // `pi -p` waits for stdin EOF; nobody will write to it.
    child.stdin?.end();
  });

export async function beautifyTask(
  detail: TaskDetail,
  runner: BeautifyRunner = piRunner,
): Promise<BeautifyResult> {
  const key = cacheKey(detail);
  const hit = cache.get(key);
  if (hit !== undefined) return { ok: true, markdown: hit, cached: true };
  try {
    let p = inflight.get(key);
    if (!p) {
      p = runner(buildPrompt(detail)).finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    const markdown = (await p).trim();
    if (!markdown) return { ok: false, message: "beautifier returned no output" };
    cache.set(key, markdown);
    return { ok: true, markdown, cached: false };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
