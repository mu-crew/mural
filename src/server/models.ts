// `GET /api/models`: cached parse of `pi --list-models` plus the thinking-effort levels.
import { execFile } from "node:child_process";
import type { ModelInfo, ModelsResponse } from "../shared/types.js";
import { EFFORTS } from "./actions.js";

export const MODELS_TTL_MS = 5 * 60_000;
export type ModelsRunner = () => Promise<string>;

// provider model context max-out thinking images
const ROW = /^(\S+)\s+(\S+)\s+\S+\s+\S+\s+(yes|no)\s+(yes|no)\s*$/;

export function parseModels(stdout: string): ModelInfo[] {
  const out: ModelInfo[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = ROW.exec(line.trim());
    if (!m || m[1] === "provider") continue;
    out.push({
      provider: m[1] as string,
      model: m[2] as string,
      id: `${m[1]}/${m[2]}`,
      thinking: m[3] === "yes",
    });
  }
  return out;
}

// pi prints the table on stderr or stdout depending on version: read both.
export const piModelsRunner: ModelsRunner = () =>
  new Promise((resolve, reject) => {
    execFile(
      "pi",
      ["--list-models"],
      { timeout: 30_000, maxBuffer: 1024 * 1024, encoding: "utf8" },
      (err, stdout, stderr) => (err ? reject(err) : resolve(`${stdout}\n${stderr}`)),
    );
  });

export interface Models {
  list(): Promise<ModelsResponse>;
}

export function createModels(
  runner: ModelsRunner = piModelsRunner,
  now: () => number = Date.now,
): Models {
  let cached: { at: number; models: ModelInfo[] } | null = null;
  let inflight: Promise<ModelInfo[]> | null = null;
  return {
    async list() {
      if (!cached || now() - cached.at > MODELS_TTL_MS) {
        inflight ??= runner()
          .then(parseModels)
          .finally(() => {
            inflight = null;
          });
        cached = { at: now(), models: await inflight };
      }
      return { models: cached.models, efforts: [...EFFORTS] };
    },
  };
}
