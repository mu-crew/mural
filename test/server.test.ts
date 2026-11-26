import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningServer, startServer } from "../src/server/http.js";
import { createProjector, type Projector } from "../src/server/projector.js";
import { fakes, muOverview, pane } from "./fakes.js";

let server: RunningServer;
let projector: Projector;
let f: ReturnType<typeof fakes>;
let base: string;
let dir: string;
let sessionKey: string;

const json = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "mural-srv-"));
  writeFileSync(join(dir, "index.html"), "<html>spa</html>");
  writeFileSync(join(dir, "pic.png"), "PNGDATA");
  writeFileSync(join(dir, "secret.txt"), "x");
  f = fakes({
    ov: muOverview({
      agents: [
        {
          id: "mu:w/worker-1",
          name: "worker-1",
          source: "mu",
          harness: "pi",
          state: "working",
          workstream: "w",
          taskKey: "w/a",
          target: { kind: "mu", workstream: "w", agent: "worker-1", harness: "pi" },
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: dir } },
      humanNeeds: [{ key: "w/h", workstream: "w", id: "h", reason: "decide" }],
    }),
    panes: [pane({ pane: "%7", agent_name: "worker-1", workstream: "w" })],
  });
  projector = createProjector({
    mu: f.mu,
    murmur: f.murmur,
    session: f.session,
    actions: f.actions,
    pollMs: 50,
    env: { TMUX: "/tmp/tmux-1/default,1,0" },
    resolveSessionFile: () => undefined,
    listClients: async () => [{ name: "c1", activity: 1 }],
  });
  server = await startServer({ projector, port: 0, staticDir: dir });
  base = server.url;
  sessionKey =
    (await projector.snapshot()) &&
    (await (await json("/api/graphs/w")).json()).nodes[0].sessionBindings[0].sessionKey;
});

afterAll(async () => {
  projector.close();
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("http server", () => {
  it("binds to 127.0.0.1 only", () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("GET /api/health", async () => {
    const b = await (await json("/api/health")).json();
    expect(b).toMatchObject({
      mu: { status: "ok" },
      murmur: { status: "ok" },
      launch: { insideTmux: true, tmuxSocket: "/tmp/tmux-1/default" },
    });
  });

  it("graph (with session bindings), task, 404s", async () => {
    const g = await (await json("/api/graphs/w")).json();
    expect(g.nodes[0].sessionBindings[0]).toMatchObject({ taskKey: "w/a", paneId: "%7" });
    expect((await json("/api/graphs/nope")).status).toBe(404);
    expect((await (await json("/api/tasks/w/a")).json()).title).toBe("Task A");
    expect((await json("/api/tasks/w/zzz")).status).toBe(404);
  });

  it("session tree falls back to glance; unknown key 404; blob 404", async () => {
    const t = await (await json(`/api/sessions/${sessionKey}`)).json();
    expect(t).toMatchObject({ capability: "pane_only", fallbackGlance: "glance text" });
    expect((await json("/api/sessions/bogus")).status).toBe(404);
    expect((await json(`/api/sessions/${sessionKey}/blob/n1/0`)).status).toBe(404);
  });

  it("assets: image under agent cwd ok; non-image and outside roots refused", async () => {
    const ok = await json(`/api/assets?path=${encodeURIComponent(join(dir, "pic.png"))}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(await ok.text()).toBe("PNGDATA");
    expect(
      (await json(`/api/assets?path=${encodeURIComponent(join(dir, "secret.txt"))}`)).status,
    ).toBe(404);
    expect((await json(`/api/assets?path=${encodeURIComponent("/etc/hosts.png")}`)).status).toBe(
      404,
    );
    expect((await json("/api/assets")).status).toBe(400);
  });

  it("assets: symlink to non-image and oversized/non-regular files refused", async () => {
    writeFileSync(join(dir, "env.txt"), "SECRET");
    symlinkSync(join(dir, "env.txt"), join(dir, "evil.png"));
    const r = await json(`/api/assets?path=${encodeURIComponent(join(dir, "evil.png"))}`);
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain("SECRET");
    writeFileSync(join(dir, "big.png"), "");
    truncateSync(join(dir, "big.png"), 20 * 1024 * 1024 + 1); // sparse
    expect(
      (await json(`/api/assets?path=${encodeURIComponent(join(dir, "big.png"))}`)).status,
    ).toBe(404);
    mkdirSync(join(dir, "d.png"));
    expect((await json(`/api/assets?path=${encodeURIComponent(join(dir, "d.png"))}`)).status).toBe(
      404,
    );
  });

  it("search finds tasks, agents, next items", async () => {
    const r = await (await json("/api/search?q=task%20a")).json();
    expect(r.results.map((x: { kind: string }) => x.kind)).toContain("task");
    const h = await (await json("/api/search?q=decide")).json();
    expect(h.results[0]).toMatchObject({ kind: "next" });
    const s = await (await json(`/api/search?q=zzz&scope=session&target=${sessionKey}`)).json();
    expect(s.results).toEqual([]);
  });

  it("actions: send/answer/abort/jump/feedback + validation", async () => {
    const target = { kind: "mu", workstream: "w", agent: "worker-1", harness: "claude" };
    expect(await (await json("/api/actions/send", { target, text: "hi" })).json()).toMatchObject({
      ok: true,
    });
    expect(await (await json("/api/actions/answer", { target, keys: ["1"] })).json()).toMatchObject(
      { ok: true },
    );
    expect(await (await json("/api/actions/abort", { target })).json()).toMatchObject({ ok: true });
    expect(await (await json("/api/actions/jump", { jumpTarget: "j1:x" })).json()).toMatchObject({
      ok: true,
    });
    expect(
      await (await json("/api/actions/feedback", { target, comments: [], note: "n" })).json(),
    ).toMatchObject({ ok: true });
    expect(f.calls.map((c) => c.split(":")[0])).toEqual([
      "send",
      "answer",
      "abort",
      "jump",
      "feedback",
    ]);
    expect((await json("/api/actions/send", { target, text: 5 })).status).toBe(400);
    expect((await json("/api/actions/nope", {})).status).toBe(404);
  });

  it("rejects foreign Host, foreign Origin and non-JSON writes", async () => {
    const hostStatus = await new Promise<number>((resolve, reject) => {
      const u = new URL(base);
      const req = httpRequest(
        { host: u.hostname, port: u.port, path: "/api/health", headers: { host: "evil.example" } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject).end();
    });
    expect(hostStatus).toBe(403);
    expect((await json("/api/actions/abort", {}, { origin: "http://evil.example" })).status).toBe(
      403,
    );
    for (const origin of ["null", "not a url"])
      expect((await json("/api/actions/abort", {}, { origin })).status).toBe(403);
    const r = await fetch(`${base}/api/actions/abort`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    expect(r.status).toBe(415);
  });

  it("serves the SPA with index fallback and blocks traversal", async () => {
    expect(await (await fetch(`${base}/`)).text()).toContain("spa");
    expect(await (await fetch(`${base}/some/client/route`)).text()).toContain("spa");
    expect((await fetch(`${base}/missing.js`)).status).toBe(404);
    const raw = await fetch(`${base}/..%2f..%2fetc/passwd`);
    expect(await raw.text()).not.toContain("root:");
  });

  it("SSE: snapshot on connect, pushes on change, polling pauses at 0 clients", async () => {
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api/events`, { signal: ctrl.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const dec = new TextDecoder();
    let buf = "";
    const frames = async (n: number) => {
      while ((buf.match(/event: snapshot/g) ?? []).length < n) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value);
      }
    };
    await frames(1);
    expect(buf).toContain("event: snapshot");
    expect(buf).toContain('"kind":"human_needed"');
    // change state -> a new frame arrives
    f.state.ov = muOverview({
      humanNeeds: [{ key: "w/z", workstream: "w", id: "z", reason: "later" }],
    });
    await frames(2);
    expect(buf).toContain("later");
    expect(projector.clientCount()).toBe(1);
    ctrl.abort();
    for (let i = 0; i < 40 && projector.clientCount() > 0; i++)
      await new Promise((r) => setTimeout(r, 25));
    expect(projector.clientCount()).toBe(0);
  });
});
