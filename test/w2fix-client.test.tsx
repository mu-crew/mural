// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// w2fix_client: the wave-2 review's client findings (C2, C4..C10), each on the real projector +
// Hono app (test/fsj1a-stack.ts) over a REAL mu DB (calls registered / finished through the mu
// SDK) or real pi transcripts and the real session reader, with CLI writes faked at the argv
// boundary.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addTask,
  ensureWorkstream,
  finishDelegate,
  markDelegate,
  openDb,
  registerDelegateCall,
} from "@mu-crew/mu";
import { act } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { SHELF_POLL_MS } from "../src/client/components/ForkDialog";
import { ThreadReviewBar } from "../src/client/components/ReviewGestures";
import { ThreadView } from "../src/client/views/ThreadView";
import type { Exec, ExecOutcome } from "../src/server/actions.js";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { createSessionAdapter } from "../src/server/adapters/session/index.js";
import type { SpawnArm } from "../src/server/fork.js";
import type { Git } from "../src/server/landing.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import { formatLaunch, parseJoin } from "../src/shared/conventions.js";
import type { ActionResult } from "../src/shared/types";
import {
  click,
  key,
  keys,
  mount,
  q,
  settle,
  stack,
  stubEventSource,
  type,
  unmount,
  until,
} from "./fsj1a-stack.js";
import { cleanupTmp, mkTmp } from "./tmp.js";

afterAll(cleanupTmp);
const closers: (() => void | Promise<void>)[] = [];
beforeEach(() => {
  localStorage.clear();
  stubEventSource();
  window.location.hash = "#/goal/w/g";
});
afterEach(async () => {
  await unmount();
  for (const c of closers.splice(0).reverse()) await c();
  vi.unstubAllGlobals();
});

const CALLER = "mural:w2fix-test";

function muLive() {
  const path = `${mkTmp("mural-w2fix-")}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  const mu = createMuAdapter({ dbPath: path });
  closers.push(() => {
    mu.close();
    db.close();
  });
  return { db, mu };
}

/** The stack, with mu task reads outside the Goal's fixtures (delegate tasks) from the real DB. */
function realStack(mu: ReturnType<typeof createMuAdapter>, goalNotes: string[]) {
  const s = stack({
    tasks: [],
    goalNotes: goalNotes.map((text, i) => ({
      seq: i + 1,
      kind: "note",
      author: "mural",
      at: "",
      text,
    })),
    mu,
  });
  const fixture = s.f.mu.readTaskDetail;
  s.f.mu.readTaskDetail = (ws, id) =>
    ws === "w" && s.tasks.has(id) ? fixture(ws, id) : mu.readTaskDetail(ws, id);
  if (mu.readReportLengths) s.f.mu.readReportLengths = (k) => mu.readReportLengths?.(k) as never;
  closers.push(() => s.projector.close());
  s.route();
  return s;
}

/** A finished `s` wave in mu: wave `w1` of mural's caller, recorded on the Goal w/g. */
function finishedWave(db: ReturnType<typeof openDb>) {
  const answers: Record<string, string> = {
    "w-w1-a": "VERDICT: CONFIRMED\nangle A holds",
    "w-w1-b": "angle B: no verdict line here",
  };
  for (const [callId, text] of Object.entries(answers)) {
    registerDelegateCall(db, {
      callId,
      caller: CALLER,
      workstream: "w",
      wave: "w1",
      request: { text: `check ${callId}`, label: callId.slice(-1) },
      record: { workstream: "w", task: "g" },
    });
    markDelegate(db, callId, "starting");
    markDelegate(db, callId, "running", { agent: `d-${callId}` });
    finishDelegate(db, callId, { outcome: "done", text, author: `d-${callId}`, record: false });
  }
  return answers;
}
const waveLaunch = () =>
  formatLaunch({
    set: "w1",
    kind: "wave",
    source: "task:w/g",
    checkout: { kind: "none" },
    slots: [`wave:${CALLER}/w/w1`],
  });

describe("C2: Join Review renders a wave: slot's members", () => {
  it("member rows with verdict / no verdict and report length; the preview shows each member's report; evidence per member", async () => {
    const { db, mu } = muLive();
    addTask(db, { localId: "g", workstream: "w", title: "g" });
    const answers = finishedWave(db);
    const s = realStack(mu, [waveLaunch()]);
    await mount(<App />);
    await s.tick();
    await until(() => !!q('[data-set="w1"]'));
    await key("v");
    await until(() => !!q('[data-join-review="w1"]'));

    const ref = `wave:${CALLER}/w/w1`;
    const member = (id: string) =>
      q(`[data-join-row="${ref}"] ~ [data-join-member="${id}"]`) ?? q(`[data-join-member="${id}"]`);
    await until(() => !!member("w-w1-a"));
    expect(member("w-w1-a")?.querySelector("[data-state]")?.textContent).toBe("confirmed");
    expect(member("w-w1-b")?.querySelector("[data-verdict-label]")?.textContent).toBe("no verdict");
    expect(member("w-w1-a")?.querySelector("[data-report-length]")?.textContent).toBe(
      `${answers["w-w1-a"]?.length} chars`,
    );

    // Enter pins the wave: each member's own report, never "no source to show".
    await key("Enter");
    await until(
      () => document.querySelectorAll("[data-member-preview] [data-preview-body]").length === 2,
    );
    expect(q("[data-preview-missing]")).toBeNull();
    const bodies = [...document.querySelectorAll("[data-member-preview] [data-preview-body]")].map(
      (e) => e.textContent,
    );
    expect(bodies).toEqual([answers["w-w1-a"], answers["w-w1-b"]]);

    // Record: one evidence line per member shown (under the set's candidate ref).
    const posted: string[] = [];
    const routed = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (String(input).endsWith("/api/actions/join")) posted.push(String(init?.body));
      return routed(input, init);
    });
    await keys("y", "a");
    await until(() => posted.length === 1);
    const text = JSON.parse(posted[0] as string).text as string;
    const j = parseJoin({ author: "mural", text }, (r) => r === ref);
    expect(j?.evidence.map((e) => e.ref)).toEqual([ref, ref]);
    const sha = async (t: string) =>
      [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    expect(j?.evidence.map((e) => e.sha256)).toEqual([
      await sha(answers["w-w1-a"] as string),
      await sha(answers["w-w1-b"] as string),
    ]);
    await until(() => !!q("[data-join-result]"));
    expect(q("[data-join-result]")?.getAttribute("role")).toBe("status");
    await settle();
  }, 60_000);
});

// ---- shared helpers for the remaining findings -------------------------------------------

/** Wrap the routed fetch: record POST bodies by path; `hold` paths wait for `release()`. */
function tapFetch(hold: string[] = []) {
  const routed = globalThis.fetch;
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const gates: (() => void)[] = [];
  const gets: string[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const path = String(input);
    if (init?.method === "POST") {
      posts.push({ path, body: JSON.parse(String(init.body ?? "{}")) });
      if (hold.some((h) => path.endsWith(h)))
        await new Promise<void>((r) => {
          gates.push(r);
        });
    } else gets.push(path);
    return routed(input, init);
  });
  const release = () => {
    for (const g of gates.splice(0)) g();
  };
  return { posts, gets, release };
}
const repeatKey = (k: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, repeat: true }));
  });
const cancelableKey = async (k: string) => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  await act(async () => {
    window.dispatchEvent(e);
  });
  return e;
};

async function waveGoal() {
  const { db, mu } = muLive();
  addTask(db, { localId: "g", workstream: "w", title: "g" });
  finishedWave(db);
  const s = realStack(mu, [waveLaunch()]);
  return { db, mu, s };
}

describe("C5: closing Join Review clears the App's goal.review", () => {
  it("J on Next, Esc, open a task, Esc back: the review stays closed", async () => {
    const { s } = await waveGoal();
    await mount(<App />);
    await s.tick();
    await until(() => !!q('[data-set="w1"]'));
    await keys("g", "n");
    await until(() => !!q('[data-set-card="w1"]'));
    await key("J");
    await until(() => !!q('[data-join-review="w1"]'));
    await key("Escape");
    await settle();
    expect(q("[data-join-review]")).toBeNull();
    await key("Enter");
    await until(() => window.location.hash.startsWith("#/task/"));
    await key("Escape");
    await until(() => !!q("[data-goal-view]"));
    await settle();
    expect(q("[data-join-review]")).toBeNull();
  }, 60_000);
});

describe("C6: R has an in-flight guard and ignores key repeat", () => {
  it("Join Review: a held or double-tapped R posts one relay until it settles", async () => {
    const { s } = await waveGoal();
    await mount(<App />);
    await s.tick();
    await until(() => !!q('[data-set="w1"]'));
    await key("v");
    await until(() => !!q('[data-join-review="w1"]'));
    const t = tapFetch(["/api/actions/relay"]);
    await key("R");
    await repeatKey("R");
    await key("R");
    await settle();
    expect(t.posts.filter((p) => p.path.endsWith("/relay"))).toHaveLength(1);
    t.release();
    await until(() => !q("[data-relay-result]")?.textContent?.startsWith("relaying"));
    await repeatKey("R");
    await settle();
    expect(t.posts.filter((p) => p.path.endsWith("/relay"))).toHaveLength(1);
    await key("R");
    await settle();
    expect(t.posts.filter((p) => p.path.endsWith("/relay"))).toHaveLength(2);
    t.release();
    await settle();
  }, 60_000);

  it("Thread: a held or double-tapped R posts one relay until it settles", async () => {
    const gates: (() => void)[] = [];
    const sent: unknown[] = [];
    const post = async (_p: string, body: unknown) => {
      sent.push(body);
      await new Promise<void>((r) => {
        gates.push(r);
      });
      return { ok: true, code: "ok" } as const;
    };
    const ARM = "pi:0b0b0b0b-0000-4000-8000-000000000002";
    await mount(
      <ThreadReviewBar
        sessionKey={ARM}
        tree={{
          harness: "pi",
          activeLeafId: null,
          nodes: {},
          forkedFrom: { sessionKey: "pi:0a0a0a0a-0000-4000-8000-000000000001", sessionRef: "/s" },
        }}
        post={post}
      />,
    );
    await key("R");
    await repeatKey("R");
    await key("R");
    await settle();
    expect(sent).toHaveLength(1);
    for (const g of gates.splice(0)) g();
    await settle();
    await repeatKey("R");
    expect(sent).toHaveLength(1);
    await key("R");
    await settle();
    expect(sent).toHaveLength(2);
    for (const g of gates.splice(0)) g();
    await settle();
  });
});

describe("C10: the murmur chip filters set cards", () => {
  it("Next under source=murmur shows no mu Goal set cards", async () => {
    const { s } = await waveGoal();
    await mount(<App />);
    await s.tick();
    await until(() => !!q('[data-set="w1"]'));
    await keys("g", "n");
    await until(() => !!q('[data-set-card="w1"]'));
    const chip = [...document.querySelectorAll("button")].find((b) => b.textContent === "murmur");
    if (!chip) throw new Error("no murmur chip");
    await act(async () => chip.click());
    await settle();
    expect(q('[data-set-card="w1"]')).toBeNull();
  }, 60_000);
});

describe("C7: dialogs take focus on open; f on the Goal board is consumed", () => {
  it("SplitLaunchModal focuses its first control on s", async () => {
    const { s } = await waveGoal();
    await mount(<App />);
    await s.tick();
    await until(() => !!q("[data-goal-view]"));
    const e = await cancelableKey("s");
    await until(() => !!q("[data-write-modal=split-launch]"));
    expect(e.defaultPrevented).toBe(true);
    expect(q("[data-write-modal=split-launch]")?.contains(document.activeElement)).toBe(true);
  }, 60_000);

  it("f on the Goal board calls preventDefault", async () => {
    const { s } = await waveGoal();
    await mount(<App />);
    await s.tick();
    await until(() => !!q("[data-goal-view]"));
    const e = await cancelableKey("f");
    expect(e.defaultPrevented).toBe(true);
  }, 60_000);
});

// ---- fork: a real pi source transcript, the real session reader, the spawner at the seam ----

const SRC = "11111111-2222-4333-8444-555555555555";
const T = "2026-11-28T00:00:00Z";
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const msg = (id: string, parentId: string | null, role: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role, content: [{ type: "text", text }] },
});

function forkSetup(o: { fail?: (arm: SpawnArm) => boolean } = {}) {
  const dir = mkTmp("mural-w2fix-fork-");
  const files = new Map<string, string>();
  const src = join(dir, `2026-11-28T00-00-00-000Z_${SRC}.jsonl`);
  writeFileSync(
    src,
    [
      { type: "session", version: 3, id: SRC, timestamp: T, cwd: dir },
      msg("e1", null, "user", "plan it"),
      msg("e2", "e1", "assistant", "here is a plan"),
    ]
      .map(line)
      .join(""),
  );
  files.set(SRC, src);
  const spawned: SpawnArm[] = [];
  const s = stack({
    tasks: [{ id: "a", status: "OPEN" }],
    session: createSessionAdapter(),
    resolveSessionFile: (id) => files.get(id),
    app: {
      fork: {
        env: { MU_MUX: "rex" },
        spawn: async (arm): Promise<ActionResult> => {
          spawned.push(arm);
          if (o.fail?.(arm)) return { ok: false, code: "failed", message: "pane refused" };
          return {
            ok: true,
            code: "ok",
            data: { agent: { name: "fork" }, send: { delivered: true } },
          };
        },
      },
    },
  });
  closers.push(() => s.projector.close());
  s.route();
  /** pi wrote a child: header lineage to the source, the source entries copied. */
  const child = (uuid: string) => {
    const f = join(dir, `2026-11-28T00-01-00-000Z_${uuid}.jsonl`);
    writeFileSync(
      f,
      [
        { type: "session", version: 3, id: uuid, timestamp: T, cwd: dir, parentSession: src },
        msg("e1", null, "user", "plan it"),
        msg("e2", "e1", "assistant", "here is a plan"),
        msg("c1", "e2", "user", "try A"),
      ]
        .map(line)
        .join(""),
    );
    files.set(uuid, f);
  };
  return { s, spawned, child };
}
const typeArea = (label: string, value: string) =>
  act(async () => {
    const el = q(`[aria-label="${label}"]`) as HTMLTextAreaElement | null;
    if (!el) throw new Error(`no textarea ${label}`);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
async function openForkOnThread() {
  await mount(<ThreadView sessionKey={`pi:${SRC}`} />);
  await until(() => !!q("[data-fork-open]"));
  await click("[data-fork-open]");
  await until(() => !!q("[data-fork-mux]")?.textContent?.includes("rex"));
  await type("Workstream", "w");
  await typeArea("Arm 1 prompt", "try A");
  await typeArea("Arm 2 prompt", "try B");
}

describe("C7: ForkDialog focuses its first control on open", () => {
  it("focus moves into the dialog, never left on the ⑂ button behind it", async () => {
    forkSetup();
    await mount(<ThreadView sessionKey={`pi:${SRC}`} />);
    await until(() => !!q("[data-fork-open]"));
    (q("[data-fork-open]") as HTMLButtonElement).focus();
    await click("[data-fork-open]");
    await until(() => !!q("[data-write-modal=fork]"));
    expect(q("[data-write-modal=fork]")?.contains(document.activeElement)).toBe(true);
  }, 60_000);
});

describe("C4: the Context shelf re-reads an unpinned arm until observed", () => {
  it("an arm whose transcript appears after the fork turns solid without leaving the thread", async () => {
    const { spawned, child } = forkSetup();
    const t = tapFetch();
    await openForkOnThread();
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-result]"));
    await key("Escape");
    await until(() => !q("[data-write-modal=fork]"));
    const uuid = spawned[0]?.uuid as string;
    const row = () => q(`[data-shelf-fork="pi:${uuid}"]`);
    await until(() => !!row()?.querySelector("[data-launch-requested]"));
    // pi flushes the child's transcript only now (after the shelf's first read 404ed).
    child(uuid);
    await until(() => !!row() && !row()?.querySelector("[data-launch-requested]"), 20_000);
    expect(row()?.textContent).toContain(`⑂ pi:${uuid}`);
    const reads = () => t.gets.filter((g) => g.includes(encodeURIComponent(`pi:${uuid}`))).length;
    const n = reads();
    expect(n).toBeGreaterThan(1);
    // Observed: no more re-reads.
    await act(async () => new Promise((r) => setTimeout(r, SHELF_POLL_MS + 200)));
    expect(reads()).toBe(n);
  }, 60_000);
});

describe("C9: Fork is disabled after a submit; a partial failure retries the failed arms", () => {
  it("one submit; retry re-posts the same request id, only when the server echoes it", async () => {
    forkSetup({ fail: (arm) => arm.prompt === "try B" });
    const t = tapFetch();
    // The server half (w2fix_fork) echoes `requestId`; this stack's server may not yet: add it.
    const tapped = globalThis.fetch;
    let echo = false;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const r = await tapped(input, init);
      if (!echo || !String(input).endsWith("/api/actions/fork")) return r;
      const j = await r.json();
      const sent = JSON.parse(String(init?.body)).requestId;
      return new Response(JSON.stringify({ ...j, data: { ...j.data, requestId: sent } }), {
        status: r.status,
        headers: { "content-type": "application/json" },
      });
    });
    await openForkOnThread();
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-result]"));
    expect(q('[data-fork-arm="failed"]')).not.toBeNull();
    expect((q("[data-fork-submit]") as HTMLButtonElement).disabled).toBe(true);
    // No echo: the server does not dedupe by request id, so no retry is offered.
    expect(q("[data-fork-retry]")).toBeNull();
    await key("Escape");
    await until(() => !q("[data-write-modal=fork]"));

    echo = true;
    await click("[data-fork-open]");
    await until(() => !!q("[data-fork-mux]")?.textContent?.includes("rex"));
    await type("Workstream", "w");
    await typeArea("Arm 1 prompt", "try A");
    await typeArea("Arm 2 prompt", "try B");
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-retry]"));
    expect((q("[data-fork-submit]") as HTMLButtonElement).disabled).toBe(true);
    await click("[data-fork-retry]");
    await settle();
    const forks = t.posts.filter((p) => p.path.endsWith("/api/actions/fork"));
    expect(forks).toHaveLength(3);
    const [, first, retry] = forks;
    expect(typeof first?.body.requestId).toBe("string");
    expect(retry?.body).toEqual(first?.body);
    expect(forks[0]?.body.requestId).not.toBe(first?.body.requestId);
  }, 60_000);
});

describe("C8: GoalView shows the split runner's errors for this Goal", () => {
  it("a wave whose runs exit 71 (nested sandbox) shows the error on the Goal after the modal closes", async () => {
    const { db, mu } = muLive();
    addTask(db, { localId: "g", workstream: "w", title: "g" });
    const REPO = "/tmp/w2fix-repo";
    const git: Git = async (_r, args) =>
      args[1] === "--show-toplevel" ? { code: 0, stdout: `${REPO}\n` } : { code: 1, stdout: "" };
    const ok = (data: unknown = {}): ExecOutcome => ({
      code: 0,
      stdout: JSON.stringify({ ok: true, data }),
      stderr: "",
    });
    const flag = (a: string[], f: string) => a[a.indexOf(f) + 1] as string;
    let s: ReturnType<typeof stack> | null = null;
    let releaseRun = () => {};
    const runGate = new Promise<void>((r) => {
      releaseRun = r;
    });
    const exec: Exec = async (_file, a, opts) => {
      if (a[0] === "task" && a[1] === "note") {
        const text = (opts.input ?? "").replace(/\n+$/, "");
        const g = s?.tasks.get("g");
        g?.notes.push({ seq: g.notes.length + 1, kind: "note", author: "mural", at: "", text });
        return ok();
      }
      if (a[0] === "delegates" && a[1] === "register") {
        registerDelegateCall(db, {
          callId: a[2] as string,
          caller: flag(a, "--caller"),
          workstream: flag(a, "-w"),
          wave: flag(a, "--wave"),
          request: { text: opts.input ?? "", label: flag(a, "--label"), cwd: flag(a, "--cwd") },
          record: { workstream: "w", task: "g" },
        });
        return ok({ created: true });
      }
      if (a[0] === "delegates" && a[1] === "run") {
        await runGate;
        return {
          code: 71,
          stdout: "",
          stderr: "sandbox-exec: sandbox_apply: Operation not permitted",
        };
      }
      throw new Error(`unexpected mu ${a.join(" ")}`);
    };
    let launcher: SplitLauncher | null = null;
    s = stack({
      tasks: [],
      mu,
      split: (m) => {
        launcher = createSplitLauncher({
          mu: m,
          exec,
          git,
          caller: CALLER,
          env: {},
          cap: 2,
          pollMs: 0,
        });
        return launcher;
      },
    });
    const st = s;
    closers.push(async () => {
      await launcher?.stop();
      st.projector.close();
    });
    st.route();
    await mount(<App />);
    await st.tick();
    await until(() => !!q("[data-goal-view]"));
    await key("s");
    await until(() => !!q("[data-write-modal=split-launch]"));
    await type("Set label", "w1");
    await type("Repo", REPO);
    await typeArea("Parts", "a: angle A\nb: angle B");
    await click("[data-write-modal=split-launch] [data-submit]");
    await until(() => !!q("[data-write-modal=split-launch] [role=status]"));
    await key("Escape");
    await until(() => !q("[data-write-modal=split-launch]"));
    // The runs fail only after the modal is gone (the runner is asynchronous).
    releaseRun();
    await until(() => launcher?.status().waves.errors["w-w1-a"] !== undefined);
    await until(() => !!q("[data-goal-split-errors]"), 20_000);
    const box = q("[data-goal-split-errors]");
    expect(box?.textContent).toContain("w-w1-a");
    expect(box?.textContent).toContain("nested sandbox");
    expect(box?.getAttribute("role")).toBe("alert");
  }, 60_000);
});
