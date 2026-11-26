import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startServer } from "../src/server/http.js";
import { createProjector } from "../src/server/projector.js";
import { createSessionStreams } from "../src/server/session-stream.js";
import type { ConversationTree, SessionStreamEvent } from "../src/shared/types.js";
import { fakes, muOverview, pane } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn() && Date.now() < end) await sleep(10);
  expect(fn()).toBe(true);
}

function setup(opts: { file?: string; tool?: boolean } = {}) {
  const f = fakes({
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
          ...(opts.tool ? { runningTool: { name: "bash", since: 1000 } } : {}),
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      panes: {
        "mu:w/worker-1": {
          paneId: "%7",
          host: null,
          cwd: "/tmp",
          ...(opts.file ? { sessionFile: opts.file } : {}),
        },
      },
    }),
    panes: [pane({ pane: "%7", agent_name: "worker-1", workstream: "w" })],
  });
  // JSONL-ish reader: tree reflects the file's line count.
  if (opts.file) {
    const file = opts.file;
    f.session.readSession = (src) =>
      ({
        sessionKey: src.sessionKey,
        harness: "pi",
        capability: "full",
        resolution: src.resolution,
        rootIds: [],
        activeLeafId: String(readLines(file)),
        nodes: {},
        branchPoints: [],
      }) as unknown as ConversationTree;
  }
  const projector = createProjector({
    mu: f.mu,
    murmur: f.murmur,
    session: f.session,
    actions: f.actions,
    pollMs: 50,
    now: () => 5000,
    env: {},
    resolveSessionFile: () => undefined,
    listClients: async () => [],
  });
  return { f, projector };
}

afterAll(cleanupTmp);

const readLines = (p: string) => readFileSync(p, "utf8").split("\n").filter(Boolean).length;

async function keyOf(projector: ReturnType<typeof setup>["projector"]) {
  const key = (await projector.snapshot()).agents[0]?.sessionKey;
  expect(key).toBeTruthy();
  return key as string;
}

describe("projector: runningTool + sessionFile wiring", () => {
  it("carries runningTool to AgentSummary, WorkNode (with elapsedMs) and live session", async () => {
    const file = join(mkTmp("mural-ss-"), "s.jsonl");
    writeFileSync(file, "{}\n");
    const { projector } = setup({ file, tool: true });
    const snap = await projector.snapshot();
    expect(snap.agents[0]?.runningTool).toEqual({ name: "bash", since: 1000 });
    const g = await projector.graph("w");
    expect(g.ok && g.data.nodes[0]?.runningTool).toEqual({
      name: "bash",
      since: 1000,
      elapsedMs: 4000,
    });
    const live = await projector.liveSession(await keyOf(projector));
    expect(live.ok && live.data.sessionFile).toBe(file);
    expect(live.ok && live.data.runningTool?.elapsedMs).toBe(4000);
  });
});

describe("session stream hub", () => {
  it("pushes on JSONL append and tears down at 0 subscribers", async () => {
    const file = join(mkTmp("mural-ss-"), "s.jsonl");
    writeFileSync(file, "{}\n");
    const { projector } = setup({ file });
    const hub = createSessionStreams({ projector, debounceMs: 20, pollMs: 50 });
    const key = await keyOf(projector);
    const got: SessionStreamEvent[] = [];
    const unsub = await hub.subscribe(key, (e) => got.push(e));
    expect(unsub).toBeTruthy();
    expect(got[0]?.tree.activeLeafId).toBe("1");
    expect(hub.resourceCount()).toBeGreaterThan(0);
    appendFileSync(file, "{}\n");
    await until(() => got.at(-1)?.tree.activeLeafId === "2");
    // second subscriber shares the watcher and gets current state
    const got2: SessionStreamEvent[] = [];
    const unsub2 = await hub.subscribe(key, (e) => got2.push(e));
    const n = hub.resourceCount();
    expect(got2[0]?.tree.activeLeafId).toBe("2");
    unsub?.();
    expect(hub.resourceCount()).toBe(n);
    unsub2?.();
    expect(hub.resourceCount()).toBe(0);
    const before = got.length;
    appendFileSync(file, "{}\n");
    await sleep(150);
    expect(got.length).toBe(before);
  });

  it("stat poll catches changes when fs.watch is silent", async () => {
    const file = join(mkTmp("mural-ss-"), "s.jsonl");
    writeFileSync(file, "{}\n");
    const { projector } = setup({ file });
    const hub = createSessionStreams({
      projector,
      debounceMs: 10,
      pollMs: 30,
      watch: (() => ({ on() {}, close() {} })) as never,
    });
    const got: SessionStreamEvent[] = [];
    const unsub = await hub.subscribe(await keyOf(projector), (e) => got.push(e));
    await sleep(80);
    appendFileSync(file, "{}\n");
    await until(() => got.at(-1)?.tree.activeLeafId === "2");
    unsub?.();
    expect(hub.resourceCount()).toBe(0);
  });

  it("emits when runningTool starts, changes and clears without the JSONL changing", async () => {
    const file = join(mkTmp("mural-ss-"), "s.jsonl");
    writeFileSync(file, "{}\n");
    const { projector, f } = setup({ file });
    const hub = createSessionStreams({
      projector,
      debounceMs: 10,
      pollMs: 20,
      watch: (() => ({ on() {}, close() {} })) as never,
    });
    const got: SessionStreamEvent[] = [];
    const unsub = await hub.subscribe(await keyOf(projector), (e) => got.push(e));
    expect(got[0]?.runningTool).toBeUndefined();
    const agent = f.state.ov?.agents[0] as { runningTool?: unknown };
    agent.runningTool = { name: "bash", since: 1000 };
    await until(() => got.at(-1)?.runningTool?.name === "bash");
    agent.runningTool = { name: "bash", since: 2000 };
    await until(() => got.at(-1)?.runningTool?.since === 2000);
    agent.runningTool = undefined;
    await until(() => got.at(-1)?.runningTool === undefined && got.length >= 4);
    unsub?.();
  });

  it("pane_only: emits glance only when it changes; stops at 0", async () => {
    const { projector, f } = setup();
    let text = "one";
    f.murmur.readGlance = () => text;
    const hub = createSessionStreams({ projector, glanceMs: 20 });
    const got: SessionStreamEvent[] = [];
    const unsub = await hub.subscribe(await keyOf(projector), (e) => got.push(e));
    expect(got[0]?.tree.fallbackGlance).toBe("one");
    await sleep(100);
    expect(got).toHaveLength(1);
    text = "two";
    await until(() => got.at(-1)?.tree.fallbackGlance === "two");
    expect(got).toHaveLength(2);
    unsub?.();
    expect(hub.resourceCount()).toBe(0);
  });

  it("unknown session -> null, nothing left running", async () => {
    const { projector } = setup();
    const hub = createSessionStreams({ projector });
    expect(await hub.subscribe("nope", () => {})).toBeNull();
    expect(hub.resourceCount()).toBe(0);
  });

  it("includes runningTool in events", async () => {
    const { projector } = setup({ tool: true });
    const hub = createSessionStreams({ projector, glanceMs: 1000 });
    const got: SessionStreamEvent[] = [];
    const unsub = await hub.subscribe(await keyOf(projector), (e) => got.push(e));
    expect(got[0]?.runningTool).toMatchObject({ name: "bash", since: 1000, elapsedMs: 4000 });
    unsub?.();
  });
});

describe("GET /api/sessions/:key/events", () => {
  it("streams `event: session` over SSE, 404 for unknown, cleans up on abort", async () => {
    const { projector } = setup({ tool: true });
    const hub = createSessionStreams({ projector, glanceMs: 20 });
    const server = await startServer({ projector, port: 0, sessionStreams: hub });
    try {
      const key = await keyOf(projector);
      expect((await fetch(`${server.url}/api/sessions/nope/events`)).status).toBe(404);
      const ac = new AbortController();
      const res = await fetch(`${server.url}/api/sessions/${encodeURIComponent(key)}/events`, {
        signal: ac.signal,
      });
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      const reader = res.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>;
      const dec = new TextDecoder();
      let buf = "";
      while (!buf.includes("\n\n")) {
        const { value, done } = await reader.read();
        if (done) throw new Error("SSE stream closed before the first frame");
        buf += dec.decode(value, { stream: true });
      }
      expect(buf).toContain("event: session");
      const data = JSON.parse(/data: (.*)/.exec(buf)?.[1] ?? "{}");
      expect(data.tree.sessionKey).toBe(key);
      expect(data.runningTool.name).toBe("bash");
      expect(hub.resourceCount()).toBeGreaterThan(0);
      ac.abort();
      await until(() => hub.resourceCount() === 0);
    } finally {
      await server.close();
    }
  });
});
