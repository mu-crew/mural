import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningServer, startServer } from "../src/server/http.js";
import { createProjector } from "../src/server/projector.js";
import { readWorktreeDiff } from "../src/server/worktree-diff.js";
import { fakes, muOverview } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

// Isolated from the developer's git config (gpg signing, hooks, templates).
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const g = (cwd: string, ...a: string[]) =>
  execFileSync(
    "git",
    ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a],
    { stdio: "pipe", env: GIT_ENV },
  );

let main: string;
let wt: string;
beforeAll(() => {
  const root = mkTmp("mural-wt-");
  main = join(root, "main");
  wt = join(root, "wt");
  mkdirSync(main);
  g(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, "a.txt"), "one\ntwo\n");
  writeFileSync(join(main, "gone.txt"), "x\n");
  writeFileSync(join(main, "old.txt"), "same\ncontent\nhere\nfor\nrename\n");
  g(main, "add", ".");
  g(main, "commit", "-qm", "init");
  g(main, "worktree", "add", "-q", "-b", "feat", wt);
  writeFileSync(join(wt, "a.txt"), "one\nTWO\nthree\n");
  g(wt, "rm", "-q", "gone.txt");
  g(wt, "mv", "old.txt", "new.txt");
  writeFileSync(join(wt, "added.txt"), "hi\n");
  g(wt, "add", "added.txt");
  writeFileSync(join(wt, "untracked.txt"), "u\n");
});

describe("readWorktreeDiff", () => {
  it("lists status, counts, hunks and untracked names", async () => {
    const r = await readWorktreeDiff(wt);
    if (!r.ok) throw new Error(r.message);
    const by = Object.fromEntries(r.data.files.map((f) => [f.path, f]));
    expect(by["a.txt"]).toMatchObject({ status: "modified", additions: 2, deletions: 1 });
    expect(by["a.txt"]?.hunks).toMatch(/^@@ /);
    expect(by["a.txt"]?.hunks).toContain("+TWO");
    expect(by["gone.txt"]?.status).toBe("deleted");
    expect(by["added.txt"]?.status).toBe("added");
    expect(by["new.txt"]).toMatchObject({ status: "renamed", oldPath: "old.txt" });
    expect(r.data.untracked).toEqual(["untracked.txt"]);
    expect(r.data.truncated).toBeUndefined();
    expect(r.data.base).toBe("HEAD");
  });

  it("summary mode omits hunks", async () => {
    const r = await readWorktreeDiff(wt, { summary: true });
    expect(r.ok && r.data.files.every((f) => f.hunks === "")).toBe(true);
    expect(r.ok && r.data.files.length).toBe(4);
  });

  it("caps by file count and by bytes", async () => {
    const f = await readWorktreeDiff(wt, { maxFiles: 2 });
    expect(f.ok && f.data.files).toHaveLength(2);
    expect(f.ok && f.data.truncated).toEqual({ reason: "files", shown: 2, total: 4 });
    const b = await readWorktreeDiff(wt, { maxBytes: 200 });
    expect(b.ok && b.data.truncated?.reason).toBe("bytes");
    expect(b.ok && b.data.truncated?.total).toBe(4);
    expect(b.ok && b.data.files.length).toBeLessThan(4);
  });

  it("404 for a non-worktree checkout and a non-git dir", async () => {
    const m = await readWorktreeDiff(main);
    expect(m).toMatchObject({ ok: false, status: 404, message: "not a mu worktree" });
    const n = await readWorktreeDiff(mkTmp("mural-nogit-"));
    expect(n).toMatchObject({ ok: false, status: 404 });
  });
});

describe("GET /api/worktrees/:ws/:agent/diff", () => {
  let server: RunningServer;
  beforeAll(async () => {
    const agent = (name: string) => ({
      id: `mu:w/${name}`,
      name,
      source: "mu" as const,
      harness: "pi",
      state: "working",
      workstream: "w",
      target: { kind: "mu" as const, workstream: "w", agent: name, harness: "pi" },
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const f = fakes({
      ov: muOverview({
        agents: [agent("wt-agent"), agent("main-agent")],
        panes: {
          "mu:w/wt-agent": { paneId: "%1", host: null, cwd: wt },
          "mu:w/main-agent": { paneId: "%2", host: null, cwd: main },
        },
      }),
    });
    const projector = createProjector({
      mu: f.mu,
      murmur: f.murmur,
      session: f.session,
      actions: f.actions,
      env: {},
      resolveSessionFile: () => undefined,
      listClients: async () => [],
    });
    server = await startServer({ projector, port: 0 });
  });
  afterAll(() => server.close());

  it("200 with structured diff; 404 unknown agent; 404 non-worktree", async () => {
    const ok = await fetch(`${server.url}/api/worktrees/w/wt-agent/diff`);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.files.map((x: { path: string }) => x.path).sort()).toEqual([
      "a.txt",
      "added.txt",
      "gone.txt",
      "new.txt",
    ]);
    expect((await fetch(`${server.url}/api/worktrees/w/ghost/diff`)).status).toBe(404);
    expect((await fetch(`${server.url}/api/worktrees/w/main-agent/diff`)).status).toBe(404);
  });
});
