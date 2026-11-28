import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  createProjector,
  jumpTargetOf,
  samePane,
  sortNext,
  URGENCY,
} from "../src/server/projector.js";
import type { NextItem } from "../src/shared/types.js";
import { fakes, muOverview, pane } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

const muAgent = (name: string, o: Record<string, unknown> = {}) => ({
  id: `mu:w/${name}`,
  name,
  source: "mu" as const,
  harness: "pi",
  state: "working",
  workstream: "w",
  taskKey: "w/a",
  target: { kind: "mu" as const, workstream: "w", agent: name, harness: "pi" },
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...o,
});

const mkOpts = (f: ReturnType<typeof fakes>) => ({
  mu: f.mu,
  murmur: f.murmur,
  session: f.session,
  actions: f.actions,
  now: () => 5_000,
  env: {},
  resolveSessionFile: () => undefined,
  listClients: async () => [
    { name: "c1", activity: 1 },
    { name: "c2", activity: 9 },
  ],
});

const mk = (f: ReturnType<typeof fakes>) => createProjector(mkOpts(f));

describe("projector merge", () => {
  it("dedupes a mu agent and its murmur pane by (host, pane) into one 'both' agent", async () => {
    const p = pane({ pane: "%7", agent_name: "worker-1", workstream: "w", pane_title: "s1" });
    const f = fakes({
      ov: muOverview({
        agents: [muAgent("worker-1")],
        panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: null } },
      }),
      panes: [p],
    });
    const snap = await mk(f).tick();
    expect(snap.agents).toHaveLength(1);
    expect(snap.agents[0]).toMatchObject({
      source: "both",
      workstream: "w",
      jumpTarget: jumpTargetOf(p),
    });
  });

  it("names a murmur-only agent from the murmur 3.0 pane_title", async () => {
    const f = fakes({ panes: [pane({ pane: "%9", pane_title: "Brainstorm", harness: "pi" })] });
    const snap = await mk(f).tick();
    expect(snap.agents).toHaveLength(1);
    expect(snap.agents[0]).toMatchObject({ source: "murmur", name: "Brainstorm" });
  });

  it("does not merge same pane id on another host or with a different agent", () => {
    const a = { name: "worker-1", workstream: "w" };
    const mu = { paneId: "%7", host: null, cwd: null };
    expect(samePane(a, mu, pane({ pane: "%7" }))).toBe(true);
    expect(samePane(a, mu, pane({ pane: "%7", local: false, host: "other" }))).toBe(false);
    expect(samePane(a, mu, pane({ pane: "%7", agent_name: "worker-2" }))).toBe(false);
    expect(samePane(a, mu, pane({ pane: "%8" }))).toBe(false);
  });

  it("keeps unmatched murmur panes as murmur-only agents with jump only", async () => {
    const f = fakes({
      panes: [
        pane({
          pane: "%2",
          agent_name: "solo",
          attention: [{ kind: "blocked", requested_at: 1000, message: "need ok" }],
        }),
      ],
    });
    const snap = await mk(f).tick();
    expect(snap.agents).toMatchObject([{ source: "murmur", target: { kind: "murmur" } }]);
    expect(snap.next).toHaveLength(1);
    expect(snap.next[0]).toMatchObject({
      source: "murmur",
      kind: "blocked",
      actions: ["reply", "abort", "jump"],
    });
  });

  it("does not double a murmur 'blocked' when mu reports permission for the same agent", async () => {
    const p = pane({
      pane: "%7",
      agent_name: "worker-1",
      attention: [{ kind: "blocked", requested_at: 1000, message: "perm" }],
    });
    const f = fakes({
      ov: muOverview({
        agents: [muAgent("worker-1")],
        panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: null } },
        attention: [
          {
            key: "permission:w/worker-1",
            workstream: "w",
            kind: "permission",
            text: "worker-1 permission 2m",
            target: "w/worker-1",
          },
        ],
      }),
      panes: [p],
    });
    const snap = await mk(f).tick();
    expect(snap.next.map((n) => n.kind)).toEqual(["permission"]);
    expect(snap.next[0]).toMatchObject({
      source: "both",
      actions: ["reply", "answer", "abort", "jump", "open_task"],
    });
  });

  it("includes mu-only human_needed and refused delegates, with open_task and no jump", async () => {
    const f = fakes({
      ov: muOverview({
        humanNeeds: [{ key: "w/h", workstream: "w", id: "h", reason: "pick a name" }],
        delegates: [
          {
            callId: "c1",
            task: "d",
            workstream: "w",
            state: "refused",
            updatedAt: "2026-01-01T00:00:00.000Z",
            error: null,
          } as never,
        ],
        attention: [
          { key: "human:w/h", workstream: "w", kind: "human", text: "pick a name", target: "w/h" },
          {
            key: "delegate:w/d",
            workstream: "w",
            kind: "delegate",
            text: "refused",
            target: "w/d",
          },
        ],
      }),
    });
    const kinds = (await mk(f).tick()).next.map((n) => [n.kind, n.actions]);
    expect(kinds).toEqual(
      expect.arrayContaining([
        ["human_needed", ["open_task"]],
        ["refused_delegate", ["open_task"]],
      ]),
    );
    // each exactly once despite arriving via attention and the dedicated rows
    expect(kinds).toHaveLength(2);
  });
});

describe("urgency ordering", () => {
  const item = (kind: NextItem["kind"], updatedAt: string, id: string = kind): NextItem => ({
    id,
    source: "mu",
    kind,
    urgency: URGENCY[kind],
    title: id,
    summary: "",
    actions: [],
    updatedAt,
  });
  it("orders tiers, then most recent first", () => {
    const sorted = sortNext([
      item("done", "2026-01-03"),
      item("stalled", "2026-01-01"),
      item("crashed", "2026-01-01"),
      item("human_needed", "2026-01-01"),
      item("blocked", "2026-01-01", "b-old"),
      item("permission", "2026-01-02", "p-new"),
      item("refused_delegate", "2026-01-02"),
    ]).map((n) => n.id);
    expect(sorted).toEqual([
      "p-new",
      "b-old",
      "human_needed",
      "crashed",
      "refused_delegate",
      "stalled",
      "done",
    ]);
  });
});

describe("projector lifecycle + actions", () => {
  it("polls only while subscribed and emits only on change", async () => {
    const f = fakes({ panes: [] });
    let reads = 0;
    const orig = f.mu.readOverview;
    f.mu.readOverview = async () => {
      reads++;
      return orig();
    };
    const p = createProjector({
      mu: f.mu,
      murmur: f.murmur,
      session: f.session,
      actions: f.actions,
      pollMs: 10,
      env: {},
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(reads).toBe(0);
    const seen: unknown[] = [];
    const off = p.subscribe((s) => seen.push(s));
    await new Promise((r) => setTimeout(r, 80));
    off();
    const after = reads;
    expect(after).toBeGreaterThan(2);
    expect(seen).toHaveLength(1); // unchanged state => single emission
    await new Promise((r) => setTimeout(r, 50));
    expect(reads).toBe(after);
  });

  it("runs actions through cli-actions, ticks after, and picks the most active client for jump", async () => {
    const f = fakes();
    const p = mk(f);
    const t = { kind: "mu" as const, workstream: "w", agent: "a", harness: "pi" };
    await p.send(t, "hi");
    await p.jump("j1:abc");
    await p.jump("j1:abc", "mine");
    expect(f.calls).toEqual([`send:${JSON.stringify(t)}:hi`, "jump:j1:abc:c2", "jump:j1:abc:mine"]);
  });

  it("jump with no tmux client reports no_client", async () => {
    const f = fakes();
    const p = createProjector({
      mu: f.mu,
      murmur: f.murmur,
      session: f.session,
      actions: f.actions,
      env: {},
      listClients: async () => [],
    });
    expect(await p.jump("j1:abc")).toMatchObject({ ok: false, code: "no_client" });
  });

  it("jump with a Rex session or block skips the tmux client lookup", async () => {
    for (const env of [{ REX_SESSION: "r1" }, { REX_BLOCK: "block:1" }]) {
      const f = fakes();
      const p = createProjector({
        mu: f.mu,
        murmur: f.murmur,
        session: f.session,
        actions: f.actions,
        env,
        listClients: async () => [],
      });
      expect(await p.jump("j1:abc")).toMatchObject({ ok: true });
      expect(f.calls).toEqual(["jump:j1:abc:undefined"]);
    }
  });

  it("populates sessionKey on mu and murmur-only agents, matching /sessions/:key", async () => {
    const f = fakes({
      ov: muOverview({
        agents: [muAgent("worker-1")],
        panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: null } },
      }),
      panes: [pane({ pane: "%7", agent_name: "worker-1", workstream: "w" }), pane({ pane: "%2" })],
    });
    const p = mk(f);
    const snap = await p.tick();
    expect(snap.agents).toHaveLength(2);
    for (const a of snap.agents) {
      expect(a.sessionKey).toBeTruthy();
      expect(await p.session(a.sessionKey as string)).toMatchObject({ ok: true });
    }
  });

  it("standalone local session takes sessionCwd from the transcript header cwd", async () => {
    const f = fakes({ panes: [pane({ pane: "%2", pane_title: "sid", harness: "pi" })] });
    const base = f.session.readSession;
    f.session.readSession = (src) => ({ ...base(src), cwd: "/work/standalone" });
    const p = createProjector({ ...mkOpts(f), resolveSessionFile: () => "/x.jsonl" });
    const snap = await p.tick();
    const key = snap.agents[0]?.sessionKey as string;
    expect(await p.sessionCwd(key)).toBe("/work/standalone");
  });

  it("graph nodes carry branchCount from active bound sessions", async () => {
    const f = fakes({
      ov: muOverview({
        agents: [muAgent("worker-1")],
        panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: null } },
      }),
      panes: [pane({ pane: "%7", agent_name: "worker-1", workstream: "w" })],
    });
    const session = {
      readSession: (src: never) => ({
        ...f.session.readSession(src),
        branchPoints: [{ nodeId: "a", leafIds: ["b", "c"] }],
      }),
    };
    const p = createProjector({ ...mkOpts(f), session });
    const g = await p.graph("w");
    expect(g.ok && g.data.nodes[0]?.branchCount).toBe(2);
  });
});

describe("projector 7577 resolution + remote isolation", () => {
  const codexHome = () => {
    const home = mkTmp("mural-cx-");
    const d = join(home, "sessions/2026/01/02");
    mkdirSync(d, { recursive: true });
    for (const sid of ["sid-a", "sid-b"])
      writeFileSync(join(d, `rollout-2026-01-02T00-00-00-${sid}.jsonl`), "");
    return { home, d };
  };

  it("resolves a codex pane from its resume_command", async () => {
    const { home, d } = codexHome();
    const f = fakes({
      ov: muOverview({
        agents: [muAgent("worker-1", { harness: "codex" })],
        panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: null } },
      }),
      panes: [pane({ pane: "%7", agent_name: "worker-1", resume_command: "codex resume sid-b" })],
    });
    const p = createProjector({ ...mkOpts(f), env: { CODEX_HOME: home } });
    const key = (await p.snapshot()).agents[0]?.sessionKey as string;
    const live = await p.liveSession(key);
    expect(live.ok && live.data.sessionFile).toBe(
      join(d, "rollout-2026-01-02T00-00-00-sid-b.jsonl"),
    );
  });

  it("never lets a remote agent pick up local resume_command, session file or cwd", async () => {
    const { home } = codexHome();
    const f = fakes({
      ov: muOverview({
        agents: [muAgent("worker-1", { harness: "codex" })],
        panes: {
          "mu:w/worker-1": {
            paneId: "%7",
            host: "box",
            cwd: "/remote/cwd",
            sessionFile: "/x.jsonl",
          },
        },
      }),
      panes: [
        pane({
          pane: "%7",
          agent_name: "worker-1",
          runs_on: "box",
          resume_command: "codex resume sid-a",
        }),
      ],
    });
    const p = createProjector({ ...mkOpts(f), env: { CODEX_HOME: home } });
    const key = (await p.snapshot()).agents[0]?.sessionKey as string;
    const live = await p.liveSession(key);
    expect(live.ok && live.data.sessionFile).toBeUndefined();
    expect(await p.agentCwd("w", "worker-1")).toBeNull();
  });
});

describe("projector blob()", () => {
  const T = "2026-01-01T00:00:00Z";
  const jl = (...o: unknown[]) => `${o.map((x) => JSON.stringify(x)).join("\n")}\n`;
  async function blobOf(harness: string, content: string, nodeId: string, n = 0) {
    const file = join(mkTmp("mural-blob-"), "s.jsonl");
    writeFileSync(file, content);
    const f = fakes({
      ov: muOverview({
        agents: [muAgent("worker-1", { harness })],
        panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd: null, sessionFile: file } },
      }),
      panes: [pane({ pane: "%7", agent_name: "worker-1" })],
    });
    const p = mk(f);
    const key = (await p.snapshot()).agents[0]?.sessionKey as string;
    return p.blob(key, nodeId, n);
  }

  it("serves pi image blobs", async () => {
    const r = await blobOf(
      "pi",
      jl({
        type: "message",
        id: "a1",
        message: { content: [{ type: "image", data: "QUJD", mimeType: "image/png" }] },
      }),
      "a1",
    );
    expect(r.ok && r.data.mime).toBe("image/png");
    expect(r.ok && r.data.data.toString()).toBe("ABC");
  });

  it("serves pi toolResult images folded onto the owning assistant turn", async () => {
    const r = await blobOf(
      "pi",
      jl(
        {
          type: "message",
          id: "a1",
          message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "read" }] },
        },
        {
          type: "message",
          id: "t1",
          message: {
            role: "toolResult",
            toolCallId: "c1",
            content: [{ type: "image", data: "QUJD", mimeType: "image/png" }],
          },
        },
      ),
      "a1",
    );
    expect(r.ok && r.data.data.toString()).toBe("ABC");
  });

  it("serves claude image blobs (uuid + source.data)", async () => {
    const r = await blobOf(
      "claude",
      jl({
        uuid: "u1",
        timestamp: T,
        message: {
          content: [
            { type: "text", text: "x" },
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } },
            { type: "image", source: { type: "base64", media_type: "image/gif", data: "REVG" } },
          ],
        },
      }),
      "u1",
      1,
    );
    expect(r.ok && r.data.mime).toBe("image/gif");
    expect(r.ok && r.data.data.toString()).toBe("DEF");
  });

  it("serves codex image blobs (synthesized ordinal id + data URL)", async () => {
    const r = await blobOf(
      "codex",
      jl(
        { type: "session_meta", ordinal: 0, payload: { id: "cx1" } },
        {
          type: "response_item",
          ordinal: 4,
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_image", image_url: "data:image/png;base64,QUJD" }],
          },
        },
      ),
      "cx1:4",
    );
    expect(r.ok && r.data.mime).toBe("image/png");
    expect(r.ok && r.data.data.toString()).toBe("ABC");
    expect(
      (await blobOf("codex", jl({ type: "session_meta", payload: { id: "cx1" } }), "cx1:9")).ok,
    ).toBe(false);
  });
});

describe("projector resolution provenance", () => {
  it("labels a cwd hit as cwd, a resume hit as resume_command", async () => {
    const home = mkTmp("mural-prov-");
    const d = join(home, "sessions/2026/01/02");
    mkdirSync(d, { recursive: true });
    writeFileSync(
      join(d, "rollout-2026-01-02T00-00-00-sid-a.jsonl"),
      `${JSON.stringify({ payload: { cwd: "/w" } })}\n`,
    );
    const mk = async (cwd: string | null, resume?: string) => {
      const f = fakes({
        ov: muOverview({
          agents: [muAgent("worker-1", { harness: "codex" })],
          panes: { "mu:w/worker-1": { paneId: "%7", host: null, cwd } },
        }),
        panes: [pane({ pane: "%7", agent_name: "worker-1", resume_command: resume })],
      });
      const p = createProjector({ ...mkOpts(f), env: { CODEX_HOME: home } });
      const key = (await p.snapshot()).agents[0]?.sessionKey as string;
      const t = await p.session(key);
      return t.ok ? t.data.resolution : undefined;
    };
    expect(await mk("/w")).toBe("cwd");
    expect(await mk(null, "codex resume sid-a")).toBe("resume_command");
    expect(await mk("/nowhere")).toBe("heuristic");
  });
});
