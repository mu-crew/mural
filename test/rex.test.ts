// Rex panes end to end (spec 2026-11-27-rex-first-class §4.3): jump, prompt, stop and
// glance for local and remote Rex blocks, local OSC 7577 session resolution with vtmux
// parity, and the pane identity (`serverName`, `jumpTargetOf`) a Rex pane gets.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { asPaneId, type PaneView } from "@mu-crew/murmur";
import { afterAll, describe, expect, it, vi } from "vitest";
import { describeResult } from "../src/client/lib/api.js";
import { createCliActions, type Exec, type ExecOutcome } from "../src/server/actions.js";
import { createMurmurAdapter, type MurmurDeps } from "../src/server/adapters/murmur.js";
import {
  paneSessionKey,
  parseSessionKey,
  uuidSessionKey,
} from "../src/server/adapters/session/identity.js";
import { parseResumeCommand } from "../src/server/adapters/session/resolve.js";
import { createProjector, jumpTargetOf } from "../src/server/projector.js";
import { fakes, muOverview, OK, pane } from "./fakes.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);

const BLOCK = "block:01a21c8c-4513-746c-ba80-18f875bea56a";
const rexPane = (o: Partial<PaneView> = {}) =>
  pane({
    pane: BLOCK,
    session: "session:01a21c8c-4513-72d6-92ad-7ef60985ddac",
    window: "window:01a21c8c-4548-7cf8-8e78-d72cff648844",
    server: { kind: "rex" },
    ...o,
  });
const localRex = rexPane();
const remoteRex = rexPane({ host_id: "h2", host: "linuxpc", local: false });

const mkOpts = (f: ReturnType<typeof fakes>, env: NodeJS.ProcessEnv = {}) => ({
  mu: f.mu,
  murmur: f.murmur,
  session: f.session,
  actions: f.actions,
  now: () => 5_000,
  env,
  resolveSessionFile: () => undefined,
  listClients: async () => [{ name: "tmux-c1", activity: 9 }],
});

/** murmur/src/rex.ts `shellCommand`: how the Rex collector writes `resume_command`. */
const RESERVED = new Set(
  "if then else elif fi do done case esac while until for in { } ! function select time [[ ]] coproc".split(
    " ",
  ),
);
const rexShellCommand = (argv: readonly string[]) =>
  argv
    .map((arg, i) => {
      if (i === 0 && RESERVED.has(arg)) return `'${arg}'`;
      if (arg !== "" && /^[A-Za-z0-9_@%+:,./-]+$/.test(arg)) return arg;
      return `'${arg.replaceAll("'", `'\\''`)}'`;
    })
    .join(" ");

describe("Rex pane identity", () => {
  it("jumpTargetOf matches murmur's published token and prefers it", () => {
    // A live `murmur status --json` jump_target for a local Rex block.
    const live =
      "j1:WyI5OGNjN2ZjZS00M2IzLTQxZWQtODc0Ny03ZmFkNDkzYTc5MmMiLHsia2luZCI6InJleCJ9LCJibG9jazowMWEyMWM4Yy00NTEzLTc0NmMtYmE4MC0xOGY4NzViZWE1NmEiXQ";
    const p = rexPane({ host_id: "98cc7fce-43b3-41ed-8747-7fad493a792c" });
    expect(jumpTargetOf(p)).toBe(live);
    expect(jumpTargetOf({ ...p, jump_target: "j1:published" })).toBe("j1:published");
    expect(jumpTargetOf({ ...p, jump_target: "bogus" })).toBe(live);
  });

  it("a Rex pane session key round-trips its block id", () => {
    for (const host of ["h1", "h2"])
      expect(parseSessionKey(paneSessionKey(host, "rex", BLOCK))).toEqual({
        kind: "pane",
        hostId: host,
        server: "rex",
        paneId: BLOCK,
      });
    expect(parseSessionKey(paneSessionKey("h1", "label:rex", "%3"))).toEqual({
      kind: "pane",
      hostId: "h1",
      server: "label:rex",
      paneId: "%3",
    });
  });

  it("keeps a local and a remote Rex block with the same id apart", async () => {
    const f = fakes({ panes: [localRex, remoteRex] });
    const snap = await createProjector(mkOpts(f)).snapshot();
    expect(snap.agents.map((a) => a.sessionKey)).toEqual([
      `pane:h1:rex:${BLOCK}`,
      `pane:h2:rex:${BLOCK}`,
    ]);
    expect(snap.agents.map((a) => a.jumpTarget)).toEqual([
      jumpTargetOf(localRex),
      jumpTargetOf(remoteRex),
    ]);
    expect(snap.agents[0]?.placement).toEqual({
      placement: "local",
      transport: "none",
      hostKind: "local",
    });
    expect(snap.agents[1]?.placement).toMatchObject({
      placement: "remote_workspace",
      hostName: "linuxpc",
    });
  });

  it("merges a mu agent placed in Rex with its block", async () => {
    const p = rexPane({ agent_name: "worker-1", workstream: "w", driver: "orchestrated" });
    const f = fakes({
      ov: muOverview({
        agents: [
          {
            id: "mu:w/worker-1",
            name: "worker-1",
            source: "mu",
            harness: "codex",
            state: "working",
            workstream: "w",
            target: { kind: "mu", workstream: "w", agent: "worker-1", harness: "codex" },
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        panes: { "mu:w/worker-1": { paneId: BLOCK, host: null, cwd: null } },
      }),
      panes: [p],
    });
    const snap = await createProjector(mkOpts(f)).snapshot();
    expect(snap.agents).toHaveLength(1);
    expect(snap.agents[0]).toMatchObject({ source: "both", jumpTarget: jumpTargetOf(p) });
  });
});

describe("Rex jump through the projector", () => {
  it.each([
    ["local", localRex],
    ["remote", remoteRex],
  ])("a %s Rex jump never picks or passes a tmux client", async (_, p) => {
    const f = fakes({ panes: [p] });
    const proj = createProjector(mkOpts(f));
    const jt = jumpTargetOf(p);
    expect(await proj.jump(jt)).toMatchObject({ ok: true });
    expect(await proj.jump(jt, "tmux-c1")).toMatchObject({ ok: true });
    expect(f.calls).toEqual([`jump:${jt}:undefined`, `jump:${jt}:undefined`]);
  });

  it("knows a Rex pane by its server kind, not by decoding its opaque token", async () => {
    const p = { ...localRex, jump_target: "j1:opaque-rex" };
    const twin = { ...pane(), jump_target: "j1:opaque-tmux" };
    const f = fakes({ panes: [p, twin] });
    const proj = createProjector(mkOpts(f));
    await proj.jump("j1:opaque-rex", "mine");
    await proj.jump("j1:opaque-tmux");
    expect(f.calls).toEqual(["jump:j1:opaque-rex:undefined", "jump:j1:opaque-tmux:tmux-c1"]);
  });

  it("a vtmux jump still picks the most active tmux client", async () => {
    const f = fakes({ panes: [pane()] });
    const proj = createProjector(mkOpts(f));
    const jt = jumpTargetOf(pane());
    await proj.jump(jt);
    await proj.jump(jt, "mine");
    expect(f.calls).toEqual([`jump:${jt}:tmux-c1`, `jump:${jt}:mine`]);
  });

  it("a vtmux jump with no tmux client still reports no_client", async () => {
    const f = fakes({ panes: [pane()] });
    const proj = createProjector({ ...mkOpts(f), listClients: async () => [] });
    expect(await proj.jump(jumpTargetOf(pane()))).toMatchObject({ ok: false, code: "no_client" });
    expect(f.calls).toEqual([]);
  });

  it("routes prompt and stop for a Rex pane to its murmur token", async () => {
    const f = fakes({ panes: [remoteRex] });
    const snap = await createProjector(mkOpts(f)).snapshot();
    expect(snap.agents[0]?.target).toEqual({ kind: "murmur", jumpTarget: jumpTargetOf(remoteRex) });
  });
});

const out = (o: Partial<ExecOutcome> = {}): ExecOutcome => ({
  code: 0,
  stdout: "",
  stderr: "",
  ...o,
});
const refused = (reason: string, message: string) =>
  out({ code: 1, stdout: JSON.stringify({ ok: false, reason, message }) });

function cli(result: ExecOutcome) {
  const exec = vi.fn<Exec>(async () => result);
  return { exec, a: createCliActions({ exec, env: { PATH: "/bin", REX_CLIENT: "mac" } }) };
}

describe("Rex jump / prompt / stop through the murmur CLI", () => {
  it.each([
    ["local", localRex],
    ["remote", remoteRex],
  ])("%s: same argv as vtmux, $REX_CLIENT passed through", async (_, p) => {
    const jt = jumpTargetOf(p);
    const { exec, a } = cli(out({ stdout: JSON.stringify({ ok: true }) }));
    expect(await a.jump(jt)).toMatchObject({ ok: true, code: "ok" });
    expect(await a.send({ kind: "murmur", jumpTarget: jt }, "hi")).toMatchObject({ ok: true });
    expect(await a.abort({ kind: "murmur", jumpTarget: jt })).toMatchObject({ ok: true });
    expect(exec.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["murmur", ["jump", jt, "--json"]],
      ["murmur", ["prompt", jt, "-", "--json"]],
      ["murmur", ["stop", jt, "--json"]],
    ]);
    expect(exec.mock.calls[1]?.[2].input).toBe("hi");
    expect(exec.mock.calls[0]?.[2].env?.REX_CLIENT).toBe("mac");
  });

  it("a gone Rex block is pane_gone, for jump, prompt and stop", async () => {
    const jt = jumpTargetOf(localRex);
    const { a } = cli(refused("not_found", `${BLOCK} is no longer here.`));
    expect((await a.jump(jt)).code).toBe("pane_gone");
    expect((await a.send({ kind: "murmur", jumpTarget: jt }, "hi")).code).toBe("pane_gone");
    expect((await a.abort({ kind: "murmur", jumpTarget: jt })).code).toBe("pane_gone");
  });

  it("Rex.app not connected (session.select exit 3) is rex_app with a Rex hint", async () => {
    const { a } = cli(
      refused(
        "attach_failed",
        `focused shell, but Rex.app client "mac.local" is not connected to this machine's Rex server (is Rex.app open with Remote Control on? set $REX_CLIENT to name it).`,
      ),
    );
    const r = await a.jump(jumpTargetOf(localRex));
    expect(r).toMatchObject({ ok: false, code: "rex_app" });
    expect(r.hint).toMatch(/Rex\.app/);
    expect(r.hint).not.toMatch(/tmux attach/);
  });

  it("a remote Rex host the app does not show is rex_app with a rex-host hint", async () => {
    const { a } = cli(
      refused(
        "attach_failed",
        "focused shell on linuxpc, but Rex.app does not show that machine's Rex server; connect it in Rex.app (`rex hosts`).",
      ),
    );
    const r = await a.jump(jumpTargetOf(remoteRex));
    expect(r).toMatchObject({ ok: false, code: "rex_app" });
    expect(r.hint).toMatch(/--rex-host/);
  });

  it("a Rex.app failure only on stderr is still rex_app", async () => {
    const { a } = cli(
      out({
        code: 1,
        stderr: "focused shell on linuxpc, but Rex.app does not show that machine's Rex server.",
        stdout: JSON.stringify({ ok: false, message: "jump failed" }),
      }),
    );
    expect(await a.jump(jumpTargetOf(remoteRex))).toMatchObject({ ok: false, code: "rex_app" });
  });

  it("a remote Rex pane no peer reaches is rex_no_peer with a peer hint", async () => {
    const { a } = cli(
      refused("no_peer", "shell is a Rex pane on linuxpc, and no peer reaches that host."),
    );
    const r = await a.jump(jumpTargetOf(remoteRex));
    expect(r).toMatchObject({ ok: false, code: "rex_no_peer" });
    expect(r.hint).toMatch(/murmur peer add/);
  });

  it("the client shows Rex failures with murmur's message and hint, never tmux/v1 copy", async () => {
    const app = await cli(
      refused(
        "attach_failed",
        "focused shell, but Rex.app does not show that machine's Rex server.",
      ),
    ).a.jump(jumpTargetOf(remoteRex));
    const peer = await cli(
      refused("no_peer", "shell is a Rex pane on linuxpc, and no peer reaches that host."),
    ).a.jump(jumpTargetOf(remoteRex));
    for (const r of [app, peer]) {
      const d = describeResult(r);
      expect(d.tone).toBe("warning");
      expect(d.text).toContain(r.message as string);
      expect(d.text).toContain(r.hint as string);
      expect(d.text).not.toMatch(/tmux|in v1/);
    }
  });

  it("a failed focus is plain failed; tmux no_client keeps its tmux hint", async () => {
    const focus = cli(
      refused(
        "attach_failed",
        "could not focus shell in Rex on linuxpc (session.focus_block failed).",
      ),
    );
    expect((await focus.a.jump(jumpTargetOf(remoteRex))).code).toBe("failed");
    const tmux = cli(out({ code: 1, stderr: "no current client" }));
    expect((await tmux.a.jump(jumpTargetOf(pane()))).hint).toMatch(/tmux attach/);
  });
});

describe("Rex glance", () => {
  it.each([
    ["local", localRex],
    ["remote", remoteRex],
  ])("the projector glances a %s Rex pane through murmur", async (_, p) => {
    const f = fakes({ panes: [p] });
    const seen: unknown[] = [];
    f.murmur.readGlance = (t) => {
      seen.push(t);
      return "rex screen";
    };
    const proj = createProjector(mkOpts(f));
    const key = (await proj.snapshot()).agents[0]?.sessionKey as string;
    const t = await proj.session(key);
    expect(t.ok && t.data.fallbackGlance).toBe("rex screen");
    expect(t.ok && t.data.resolution).toBe(p.local ? "heuristic" : "remote");
    expect(seen).toEqual([p]);
  });

  it("the adapter picks the Rex pane by (host_id, server, pane) and hands it to sdk.glance", async () => {
    const tmuxTwin = pane({ pane: BLOCK });
    const panes = [tmuxTwin, localRex, remoteRex];
    const glance = vi.fn<MurmurDeps["glance"]>(
      (_s, p) => `screen of ${p.host_id}/${p.server.kind}`,
    );
    const m = createMurmurAdapter({
      openStore: () => ({}) as never,
      readIdentity: () => ({ host_id: "h1", display_name: "n" }),
      readStatus: async () => ({ panes, peers: [] }) as never,
      glance,
    });
    expect((await m.readStatus()).health).toEqual(OK);
    expect(m.readGlance(localRex)).toBe("screen of h1/rex");
    expect(m.readGlance(remoteRex, 5)).toBe("screen of h2/rex");
    expect(m.readGlance(tmuxTwin)).toBe("screen of h1/default");
    expect(m.readGlance(rexPane({ pane: asPaneId("block:gone") }))).toBeNull();
    expect(glance.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      [localRex, undefined],
      [remoteRex, 5],
      [tmuxTwin, undefined],
    ]);
  });

  it("an unreachable Rex glance (sdk.glance null) is null, not a failure", async () => {
    const m = createMurmurAdapter({
      openStore: () => ({}) as never,
      readIdentity: () => ({ host_id: "h1", display_name: "n" }),
      readStatus: async () => ({ panes: [remoteRex], peers: [] }) as never,
      glance: () => null,
    });
    await m.readStatus();
    expect(m.readGlance(remoteRex)).toBeNull();
    expect(m.health()).toEqual(OK);
  });
});

describe("Rex OSC 7577 session resolution (vtmux parity)", () => {
  const U = "01a216a7-30ad-71c7-a551-ffc2af6e74de";
  const piSession = () => {
    // A cwd with a space and a quote: Rex's argv join must quote it as vtmux does.
    const root = mkTmp("mural-rex-7577-");
    const dir = join(root, "it's a dir");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `2026-11-26T06-59-45-454Z_${U}.jsonl`);
    writeFileSync(file, `${JSON.stringify({ type: "session", id: U })}\n`);
    return { root, file };
  };

  it("Rex's argv quoting round-trips through mural's resume parser", () => {
    const { file } = piSession();
    const cmd = rexShellCommand(["pi", "--session", file]);
    expect(cmd).toContain("'\\''");
    expect(parseResumeCommand("pi", cmd)).toEqual({ sessionFile: file });
    expect(parseResumeCommand("codex", rexShellCommand(["codex", "resume", "sid-a"]))).toEqual({
      sessionId: "sid-a",
    });
    expect(
      parseResumeCommand("claude", rexShellCommand(["/usr/bin/claude", "--resume", U])),
    ).toEqual({ sessionId: U });
  });

  const resolved = async (p: PaneView, root: string) => {
    const f = fakes({ panes: [p] });
    const proj = createProjector(mkOpts(f, { PI_SESSIONS_DIR: root }));
    const key = (await proj.snapshot()).agents[0]?.sessionKey as string;
    const live = await proj.liveSession(key);
    const tree = await proj.session(key);
    return {
      key,
      file: live.ok ? live.data.sessionFile : undefined,
      resolution: tree.ok ? tree.data.resolution : undefined,
    };
  };

  it("a local Rex pane resolves its 7577 record exactly as a vtmux pane does", async () => {
    const { root, file } = piSession();
    const resume_command = rexShellCommand(["pi", "--session", file]);
    const rex = await resolved(rexPane({ harness: "pi", resume_command }), root);
    const vtmux = await resolved(pane({ pane: "%4", harness: "pi", resume_command }), root);
    expect(rex).toEqual({
      key: uuidSessionKey("pi", U),
      file: realpathSync(file),
      resolution: "resume_command",
    });
    expect(vtmux).toEqual(rex);
  });

  it("a remote Rex pane never resolves a 7577 record locally", async () => {
    const { root, file } = piSession();
    const resume_command = rexShellCommand(["pi", "--session", file]);
    const remote = { harness: "pi", resume_command, host_id: "h2", host: "linuxpc", local: false };
    const rex = await resolved(rexPane(remote), root);
    expect(rex).toEqual({
      key: `pane:h2:rex:${BLOCK}`,
      file: undefined,
      resolution: "remote",
    });
    const vtmux = await resolved(pane({ pane: "%4", ...remote }), root);
    expect(vtmux).toMatchObject({ file: undefined, resolution: "remote" });
  });
});
