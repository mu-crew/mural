import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/http.js";
import type { Projector } from "../src/server/projector.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

const repo = mkTmp("mural-lhttp-");
const sh = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
sh("init", "-q", "-b", "main");
sh("config", "user.email", "t@t");
sh("config", "user.name", "t");
sh("config", "commit.gpgsign", "false");
const c = (f: string) => {
  writeFileSync(join(repo, f), f);
  sh("add", f);
  sh("commit", "-q", "-m", f);
  return sh("rev-parse", "HEAD");
};
c("a");
const onMain = c("b");
sh("checkout", "-q", "-b", "side");
const off = c("c");
sh("checkout", "-q", "main");

const calls: string[] = [];
const running = {
  goalKey: "w/g",
  workstream: "w",
  id: "g",
  nodes: [
    { key: "w/g", id: "g", kind: "task", status: "OPEN", substate: "ready", owner: null },
    { key: "w/m", id: "m", kind: "task", status: "CLOSED", substate: "done", owner: null },
  ],
  edges: [{ from: "w/m", to: "w/g", kind: "blocks" }],
  waves: [{ id: "x", workstream: "w", wave: "wave-1", calls: [], tally: { pending: 1 } }],
};
const projector = {
  goal: async () => ({ ok: true, data: running }),
  task: async () => ({
    ok: true,
    data: { owner: null, status: "CLOSED", substate: "done", notes: [] },
  }),
  agentWorktree: async () => null,
  closeRecord: async () => null,
  landingWriteMode: async () => ({ mode: "legacy", reason: "a v14 test pair" }),
  landed: async (...a: unknown[]) => {
    calls.push(`landed:${JSON.stringify(a)}`);
    return { ok: true, code: "ok" };
  },
  closeTask: async () => {
    calls.push("close");
    return { ok: true, code: "ok" };
  },
} as unknown as Projector;
const app = createApp({ projector });
const post = (path: string, body: unknown) =>
  app.request(path, {
    method: "POST",
    headers: { host: "127.0.0.1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("landing http", () => {
  it("attest: verified sha is recorded, a non-ancestor is refused and never written", async () => {
    const base = { workstream: "w", task: "m", repo, target: "main", source_sha: off };
    const bad = await (
      await post("/api/actions/attest-landed", { ...base, landed_sha: off })
    ).json();
    expect(bad).toMatchObject({ ok: false, code: "refused" });
    expect(calls).toEqual([]);
    const ok = await (
      await post("/api/actions/attest-landed", { ...base, landed_sha: onMain })
    ).json();
    expect(ok).toMatchObject({ ok: true });
    expect(calls[0]).toContain("attested");
  });

  it("close: refused server-side by the guard, never reaching mu", async () => {
    const r = await (
      await post("/api/actions/close", { workstream: "w", task: "g", evidence: "x" })
    ).json();
    expect(r.code).toBe("refused");
    expect(r.message).toContain("mural guard");
    expect(calls).not.toContain("close");
  });

  it("GET landing reports the guard", async () => {
    const r = await app.request("/api/goals/w/g/landing", { headers: { host: "127.0.0.1" } });
    const j = (await r.json()) as { guard: { ok: boolean } };
    expect(j.guard.ok).toBe(false);
  });
});
