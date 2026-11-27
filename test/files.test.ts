import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFiles } from "../src/server/files.js";
import { type RunningServer, startServer } from "../src/server/http.js";
import type { Projector } from "../src/server/projector.js";
import type { FileInfo } from "../src/shared/types.js";

let tmp: string;
let cwd: string;
let outside: string;
let server: RunningServer;

const get = (p: string) => fetch(server.url + p);
const info = async (path: string, session = "s1") =>
  get(`/api/files?path=${encodeURIComponent(path)}&session=${session}`);

beforeAll(async () => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), "mural-files-")));
  cwd = join(tmp, "work");
  outside = join(tmp, "outside");
  for (const d of [cwd, join(cwd, "report"), outside, join(tmp, "pi"), join(tmp, "state")])
    mkdirSync(d, { recursive: true });
  writeFileSync(join(outside, "secret.txt"), "secret");
  for (const d of ["sessions", "skills"]) mkdirSync(join(tmp, "pi", d), { recursive: true });
  mkdirSync(join(tmp, "state", "worktrees"), { recursive: true });
  mkdirSync(join(cwd, ".git"), { recursive: true });
  writeFileSync(join(cwd, ".git", "config"), "x");
  for (const n of [
    ".env",
    ".env.local",
    "k.pem",
    "t.key",
    "id_rsa",
    "auth.json",
    "mcp.json",
    "x.db",
    "x.db-wal",
    "x.db-shm",
  ])
    writeFileSync(join(cwd, n), "s");
  writeFileSync(join(tmp, "pi", "auth.json"), "tok");
  writeFileSync(join(tmp, "pi", "sessions", "s.jsonl"), "{}");
  writeFileSync(join(tmp, "state", "mu.db"), "db");
  writeFileSync(join(tmp, "state", "worktrees", "w.txt"), "w");
  writeFileSync(join(cwd, "a.ts"), "export const a = 1;\n");
  writeFileSync(join(cwd, "README.md"), "# hi\n");
  writeFileSync(join(cwd, "pic.png"), "PNG");
  writeFileSync(join(cwd, "blob.bin"), "xx");
  writeFileSync(join(cwd, "big.txt"), "");
  truncateSync(join(cwd, "big.txt"), 21 * 1024 * 1024);
  writeFileSync(join(cwd, "long.md"), "a".repeat(1024 * 1024 + 10));
  writeFileSync(join(cwd, "report", "index.html"), '<link rel="stylesheet" href="style.css">');
  writeFileSync(join(cwd, "report", "style.css"), "body{}");
  mkdirSync(join(cwd, "docs"), { recursive: true });
  writeFileSync(join(cwd, "docs", "spec.md"), "see [peer](./peer.md)");
  writeFileSync(join(cwd, "docs", "peer.md"), "# peer\n");
  symlinkSync(join(outside, "secret.txt"), join(cwd, "link.txt"));
  symlinkSync(outside, join(cwd, "linkdir"));
  const projector = {
    sessionCwd: async (k: string) =>
      k === "s1" ? cwd : k === "root" ? "/" : k === "home" ? tmp : k === "up" ? dirname(tmp) : null,
  } as unknown as Projector;
  const files = createFiles({
    piAgentDir: join(tmp, "pi"),
    stateDir: join(tmp, "state"),
    env: {},
    home: tmp,
  });
  server = await startServer({ projector, port: 0, files });
});
afterAll(async () => {
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe("GET /api/files doc-relative base", () => {
  const withBase = (path: string, base: string) =>
    get(`/api/files?path=${encodeURIComponent(path)}&session=s1&base=${encodeURIComponent(base)}`);
  it("resolves ./ and ../ against the referring doc's directory first", async () => {
    const peer = (await (await withBase("./peer.md", join(cwd, "docs"))).json()) as FileInfo;
    expect(peer.path).toBe(join(cwd, "docs", "peer.md"));
    const up = (await (await withBase("../a.ts", join(cwd, "docs"))).json()) as FileInfo;
    expect(up.path).toBe(join(cwd, "a.ts"));
  });
  it("falls back to the session cwd when the doc-relative path does not exist", async () => {
    const f = (await (await withBase("README.md", join(cwd, "docs"))).json()) as FileInfo;
    expect(f.path).toBe(join(cwd, "README.md"));
  });
  it("still enforces the allowed roots for doc-relative paths", async () => {
    const r = await withBase("../outside/secret.txt", cwd);
    expect(r.status).toBe(403);
  });
  it("an outside base is no existence oracle: existing and missing look the same", async () => {
    const hit = await withBase("secret.txt", outside); // exists, outside roots
    const miss = await withBase("nope.txt", outside); // does not exist
    expect([hit.status, miss.status]).toEqual([404, 404]);
    expect(await hit.json()).toEqual(await miss.json());
  });
});

describe("GET /api/files", () => {
  it("resolves relative to the session cwd", async () => {
    const r = await info("a.ts");
    expect(r.status).toBe(200);
    const f = (await r.json()) as FileInfo;
    expect(f).toMatchObject({
      path: join(cwd, "a.ts"),
      kind: "code",
      lang: "typescript",
      truncated: false,
    });
    expect(f.text).toContain("export const a");
    expect(f.rawUrl).toMatch(/^\/artifact\/[0-9a-f]{24}\/a\.ts$/);
  });
  it("accepts absolute paths and classifies kinds", async () => {
    expect(((await (await info(join(cwd, "README.md"))).json()) as FileInfo).kind).toBe("markdown");
    expect(((await (await info("pic.png")).json()) as FileInfo).kind).toBe("image");
    const bin = (await (await info("blob.bin")).json()) as FileInfo;
    expect(bin.kind).toBe("binary");
    expect(bin.text).toBeUndefined();
  });
  it("truncates text at 1 MB", async () => {
    const f = (await (await info("long.md")).json()) as FileInfo;
    expect(f.truncated).toBe(true);
    expect(f.text?.length).toBe(1024 * 1024);
  });
  it("relative path without a session cwd is 404", async () => {
    expect((await info("a.ts", "nope")).status).toBe(404);
  });
  it("rejects traversal and absolute paths outside roots", async () => {
    expect((await info("../outside/secret.txt")).status).toBe(403);
    expect((await info(join(outside, "secret.txt"))).status).toBe(403);
  });
  it("rejects symlink escapes", async () => {
    expect((await info("link.txt")).status).toBe(403);
    expect((await info("linkdir/secret.txt")).status).toBe(403);
  });
  it("rejects oversize and non-regular files", async () => {
    expect((await info("big.txt")).status).toBe(403);
    expect((await info("report")).status).toBe(404);
  });
  it("missing file is 404", async () => {
    expect((await info("nope.ts")).status).toBe(404);
  });
});

describe("GET /artifact/:rootId/*", () => {
  it("serves bytes with CSP sandbox, nosniff and no-store", async () => {
    const f = (await (await info("report/index.html")).json()) as FileInfo;
    const r = await get(f.rawUrl);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-security-policy")).toBe("sandbox allow-scripts");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(await r.text()).toContain("style.css");
  });
  it("resolves relative assets under the same root", async () => {
    const f = (await (await info("report/index.html")).json()) as FileInfo;
    const asset = new URL("style.css", `${server.url}${f.rawUrl}`);
    const r = await get(asset.pathname);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("body{}");
    expect(r.headers.get("content-type")).toContain("text/css");
  });
  it("rejects traversal, symlink escape and unknown roots", async () => {
    const f = (await (await info("a.ts")).json()) as FileInfo;
    const root = f.rawUrl.split("/")[2];
    for (const p of [
      `/artifact/${root}/..%2Foutside%2Fsecret.txt`,
      `/artifact/${root}/%2e%2e/outside/secret.txt`,
      `/artifact/${root}/link.txt`,
      `/artifact/${root}/linkdir/secret.txt`,
    ])
      expect([403, 404], p).toContain((await get(p)).status);
    expect((await get("/artifact/deadbeef0000/a.ts")).status).toBe(404);
  });
});

describe("root and deny-list hardening", () => {
  it("drops roots that are /, $HOME or an ancestor of $HOME", async () => {
    expect((await info(join(cwd, "a.ts"), "root")).status).toBe(403);
    expect((await info(join(cwd, "a.ts"), "home")).status).toBe(403);
    expect((await info(join(cwd, "a.ts"), "up")).status).toBe(403);
  });
  it("denies secret-looking files and .git/.ssh segments", async () => {
    for (const n of [
      ".env",
      ".env.local",
      "k.pem",
      "t.key",
      "id_rsa",
      "auth.json",
      "mcp.json",
      "x.db",
      "x.db-wal",
      "x.db-shm",
      ".git/config",
    ])
      expect((await info(n)).status, n).toBe(403);
  });
  it("exposes only non-secret pi-agent and mu-state subtrees", async () => {
    expect((await info(join(tmp, "pi", "sessions", "s.jsonl"))).status).toBe(200);
    expect((await info(join(tmp, "pi", "auth.json"))).status).toBe(403);
    writeFileSync(join(tmp, "pi", "AUTH.JSON"), "tok");
    expect((await info(join(tmp, "pi", "AUTH.JSON"))).status).toBe(403);
    expect((await info(join(tmp, "state", "mu.db"))).status).toBe(403);
    expect((await info(join(tmp, "state", "worktrees", "w.txt"))).status).toBe(200);
  });
  it("artifact denies deny-listed files and hardens errors", async () => {
    const f = (await (await info("a.ts")).json()) as FileInfo;
    const root = f.rawUrl.split("/")[2];
    for (const p of [
      `/artifact/${root}/.env`,
      `/artifact/${root}/nope`,
      "/artifact/deadbeef0000/a.ts",
    ]) {
      const r = await get(p);
      expect(r.status).toBeGreaterThanOrEqual(403);
      expect(r.headers.get("content-security-policy")).toBe("sandbox allow-scripts");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  });
  it("root ids are random per process and stable per root", async () => {
    const a = (await (await info("a.ts")).json()) as FileInfo;
    const b = (await (await info("README.md")).json()) as FileInfo;
    expect(a.rawUrl.split("/")[2]).toBe(b.rawUrl.split("/")[2]);
    const other = createFiles({
      piAgentDir: join(tmp, "pi"),
      stateDir: join(tmp, "state"),
      env: {},
      home: tmp,
    });
    const o = other.info("a.ts", cwd);
    expect(o.ok && o.data.rawUrl.split("/")[2]).not.toBe(a.rawUrl.split("/")[2]);
  });
});

describe("sub-repo fallback (relative path under a multi-repo cwd)", () => {
  beforeAll(() => {
    for (const d of ["sub/lib", ".hid", "node_modules"])
      mkdirSync(join(cwd, d), { recursive: true });
    writeFileSync(join(cwd, "sub", "lib", "x.ts"), "export const x = 1;\n");
    writeFileSync(join(cwd, "sub", "a.ts"), "export const shadowed = 1;\n");
    writeFileSync(join(cwd, "sub", ".env"), "SECRET");
    writeFileSync(join(cwd, ".hid", "h.ts"), "h");
    writeFileSync(join(cwd, "node_modules", "n.ts"), "n");
    writeFileSync(join(cwd, ".git", "g.ts"), "g");
  });

  it("finds a file one level down in a child dir", async () => {
    const r = await info("lib/x.ts");
    expect(r.status).toBe(200);
    expect(((await r.json()) as FileInfo).path).toBe(join(cwd, "sub", "lib", "x.ts"));
  });
  it("prefers the direct path over a child-dir match", async () => {
    expect(((await (await info("a.ts")).json()) as FileInfo).path).toBe(join(cwd, "a.ts"));
  });
  it("skips hidden dirs, .git and node_modules", async () => {
    for (const n of ["h.ts", "n.ts", "g.ts"]) expect((await info(n)).status, n).toBe(404);
  });
  it("still applies the deny-list to fallback hits", async () => {
    expect((await info(".env")).status).toBe(403); // direct hit, for contrast
    expect((await info("sub/.env")).status).toBe(403);
    rmSync(join(cwd, ".env"));
    expect((await info(".env")).status).toBe(403); // fallback hit sub/.env
  });
});
