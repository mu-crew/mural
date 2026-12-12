import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/http.js";
import type { Projector } from "../src/server/projector.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

const repo = mkTmp("mural-join-");
const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
sh("init", "-q", "-b", "main");
sh("config", "user.email", "t@t");
sh("config", "user.name", "t");
writeFileSync(join(repo, "f"), "x");
sh("add", "f");
sh("commit", "-q", "-m", "c");

// The projector owns the JOIN checks; the route hands it a read-only `git status` probe.
const seen: string[] = [];
const projector = {
  join: async (_w: string, _i: string, _text: string, checkout: (p: string) => Promise<string>) => {
    for (const p of [repo, "/nonexistent/mural-join"]) seen.push(await checkout(p));
    return { ok: true, code: "ok" };
  },
} as unknown as Projector;
const app = createApp({ projector });
const post = (body: unknown) =>
  app.request("/api/actions/join", {
    method: "POST",
    headers: { host: "127.0.0.1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("POST /api/actions/join", () => {
  it("validates the shape, then probes worktrees: clean, dirty, could not check", async () => {
    expect((await post({ workstream: "w", task: "g" })).status).toBe(400);
    expect((await post({ workstream: "W!", task: "g", text: "x" })).status).toBe(400);
    await post({ workstream: "w", task: "g", text: "JOIN [v1] set=s1" });
    writeFileSync(join(repo, "dirty"), "x");
    await post({ workstream: "w", task: "g", text: "JOIN [v1] set=s1" });
    expect(seen).toEqual(["clean", "unknown", "dirty", "unknown"]);
  });
});
