import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/http.js";
import type { Projector } from "../src/server/projector.js";
import { formatJoin } from "../src/shared/conventions.js";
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

const writes: string[] = [];
const slots = [{ ref: "delegate:a" }, { ref: "delegate:b" }];
const projector = {
  goal: async () => ({ ok: true, data: { sets: [{ id: "s1", slots }] } }),
  join: async (_w: string, _i: string, text: string) => {
    writes.push(text);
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
const text = (refs: string[]) =>
  formatJoin({
    set: "s1",
    entries: refs.map((ref) => ({ verdict: "keep" as const, ref, reason: "ok" })),
    evidence: [],
    rationale: "r",
  });

describe("POST /api/actions/join", () => {
  it("refuses an incomplete or foreign JOIN, and a dirty worktree, without writing", async () => {
    const base = { workstream: "w", task: "g" };
    expect(await (await post({ ...base, text: text(["delegate:a"]) })).json()).toMatchObject({
      ok: false,
      code: "refused",
    });
    expect(
      await (await post({ ...base, text: text(["delegate:a", "delegate:zzz"]) })).json(),
    ).toMatchObject({ ok: false, code: "refused" });
    writeFileSync(join(repo, "dirty"), "x");
    const dirty = await (
      await post({ ...base, text: text(["delegate:a", "delegate:b"]), repo })
    ).json();
    expect(dirty).toMatchObject({ ok: false, code: "refused" });
    expect(dirty.message).toContain("dirty worktree");
    expect(writes).toEqual([]);
  });

  it("writes the complete JOIN once the worktree is clean", async () => {
    sh("add", "dirty");
    sh("commit", "-q", "-m", "d");
    const t = text(["delegate:a", "delegate:b"]);
    const r = await (await post({ workstream: "w", task: "g", text: t, repo })).json();
    expect(r).toMatchObject({ ok: true });
    expect(writes).toEqual([t]);
  });
});
