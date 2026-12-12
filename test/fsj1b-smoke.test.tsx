// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// fsj1b smoke (w2fix2): Slice 1b's four cross-seam flows on the mounted <App/>, the real
// projector + Hono app and a REAL disposable mu DB. Every mu write is the real `mu` CLI (task
// note, delegates register, task add, task close) or, for what a worker / delegate / pi does
// on its own, the real SDK; only the processes mural starts are faked at the exec boundary
// (`delegates run`'s foreground pi, a worker pane, a fork arm's pane and pi).
//   (a) s wave -> per-part Join Review -> R one part -> JOIN
//   (b) s subtasks -> a worker releases its task -> no spawn loop -> C refused while
//       launching, allowed after
//   (c) f from a source ending on a namesession tail -> defer -> an arm answers -> Next card
//       resurfaces -> J
//   (d) partial fork failure -> the recovery path (retry the failed arm, same uuid)
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { closeTask, finishDelegate, getTask, markDelegate, releaseTask } from "@mu-crew/mu";
import { act } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { ThreadView } from "../src/client/views/ThreadView";
import { defaultExec, type Exec, type ExecOutcome } from "../src/server/actions.js";
import { createSessionAdapter } from "../src/server/adapters/session/index.js";
import { createForkNavigator, createForkNoter, createForkSpawner } from "../src/server/fork.js";
import { defaultGit } from "../src/server/landing.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import type { ForkResultData } from "../src/shared/fork.js";
import type { GoalData } from "../src/shared/types";
import {
  click,
  key,
  keys,
  landingRepo,
  mount,
  q,
  settle,
  stack,
  stubEventSource,
  type,
  unmount,
  until,
} from "./fsj1a-stack.js";
import { taskSpawnPane } from "./mu-pane.js";
import { forkPane, muWorld } from "./real-mu.js";
import { cleanupTmp } from "./tmp.js";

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

const CALLER = "mural:fsj1b";
const ok = (data: unknown = {}): ExecOutcome => ({
  code: 0,
  stdout: JSON.stringify({ ok: true, data }),
  stderr: "",
});
const typeArea = (label: string, value: string) =>
  act(async () => {
    const el = q(`[aria-label="${label}"]`) as HTMLTextAreaElement | null;
    if (!el) throw new Error(`no textarea ${label}`);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const tally = (set: string) => q(`[data-set="${set}"] [data-set-tally]`)?.textContent ?? "";
const row = (ref: string) => q(`[data-join-row="${ref}"]`);
const card = (id: string) => q(`[data-set-card="${id}"]`);
const closeDialog = () => q("[data-write-modal=close]");
const sha = async (t: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** Record the routed fetch's POST bodies by path. */
function tapPosts() {
  const routed = globalThis.fetch;
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (init?.method === "POST")
      posts.push({ path: String(input), body: JSON.parse(String(init.body ?? "{}")) });
    return routed(input, init);
  });
  return posts;
}

async function splitFromGoal(o: { mode: "wave" | "subtasks"; label: string; repo: string }) {
  await key("s");
  await until(() => !!q("[data-write-modal=split-launch]"));
  if (o.mode === "subtasks") await click('[data-split-mode="subtasks"]');
  await type("Set label", o.label);
  await type("Repo", o.repo);
  await typeArea("Parts", "a: angle A\nb: angle B");
  await click("[data-write-modal=split-launch] [data-submit]");
}

describe("(a) s wave -> per-part Join Review -> R one part -> JOIN", () => {
  it("one delegate: slot per part: own rows, decisions, a selective R, tallies, JOIN evidence", async () => {
    const m = muWorld(closers);
    const repo = landingRepo().repo;
    const running = new Map<string, (o: ExecOutcome) => void>();
    // `delegates run` is a foreground pi: faked; it marks the call running as mu would.
    const exec: Exec = async (file, a, opts) => {
      if (a[0] === "delegates" && a[1] === "run") {
        const id = a[2] as string;
        markDelegate(m.db, id, "starting");
        markDelegate(m.db, id, "running", { agent: `d-${id}` });
        return new Promise<ExecOutcome>((resolve) => {
          running.set(id, resolve);
          opts.signal?.addEventListener("abort", () =>
            resolve({ code: null, stdout: "", stderr: "", errorCode: "ABORT_ERR" }),
          );
        });
      }
      return defaultExec(file, a, opts); // task note, delegates register: the real mu CLI
    };
    let launcher = null as SplitLauncher | null;
    const s = stack({
      tasks: [],
      mu: m.mu,
      muEnv: m.env,
      split: (mu) => {
        launcher = createSplitLauncher({
          mu,
          exec,
          git: defaultGit,
          caller: CALLER,
          env: m.env,
          cap: 2,
          pollMs: 0,
        });
        return launcher;
      },
    });
    closers.push(async () => {
      await launcher?.stop();
      s.projector.close();
    });
    s.route();
    await mount(<App />);
    await s.tick();
    await until(() => !!q("[data-goal-view]"));

    await splitFromGoal({ mode: "wave", label: "w1", repo });
    await until(() => !!q("[data-write-modal=split-launch] [role=status]"), 30_000);
    await key("Escape");
    await until(() => running.size === 2);
    const answers = {
      "w-w1-a": "VERDICT: CONFIRMED\nangle A holds",
      "w-w1-b": "angle B: no verdict line here",
    };
    for (const [id, text] of Object.entries(answers)) {
      finishDelegate(m.db, id, { outcome: "done", text, author: `d-${id}` });
      running.get(id)?.(ok({ outcome: "done" }));
    }
    await s.tick();
    await until(() => tally("w1").startsWith("2 available"));
    expect(q('[data-set="w1"]')?.textContent).toContain("❐ ×2");
    expect(tally("w1")).toContain("1 ● answered");

    await key("v");
    await until(() => !!q('[data-join-review="w1"]'));
    const A = "delegate:w-w1-a";
    const B = "delegate:w-w1-b";
    expect(
      [...document.querySelectorAll("[data-join-row]")].map((e) => e.getAttribute("data-join-row")),
    ).toEqual([A, B]);
    expect(row(A)?.querySelector("[data-state]")?.textContent).toBe("confirmed");
    expect(row(B)?.querySelector("[data-verdict-label]")?.textContent).toBe("no verdict");
    expect(row(A)?.querySelector("[data-report-length]")?.textContent).toBe(
      `${answers["w-w1-a"].length} chars`,
    );
    expect(q("[data-join-progress]")?.textContent).toContain("0/2 decided");

    // Enter pins part a: its own report, frozen (hashed into the JOIN).
    await key("Enter");
    await until(() => !!q(`[data-join-preview="${A}"] [data-preview-body]`));
    expect(q(`[data-join-preview="${A}"] [data-preview-body]`)?.textContent).toBe(
      answers["w-w1-a"],
    );
    // keep a, drop b: two decisions, one per part.
    await keys("y", "j", "n");
    expect(q("[data-join-progress]")?.textContent).toContain("2/2 decided");

    // R relays the kept part only. An `s` set's source is the Goal task, not a thread: there
    // is no asking turn, so the server refuses honestly and sends nothing.
    const posts = tapPosts();
    await key("R");
    await until(
      () =>
        !!q("[data-relay-result]") &&
        !q("[data-relay-result]")?.textContent?.startsWith("relaying"),
    );
    const relays = posts.filter((p) => p.path.endsWith("/api/actions/relay"));
    expect(relays.map((p) => p.body.refs)).toEqual([[A]]);
    expect(q("[data-relay-result]")?.getAttribute("role")).toBe("alert");
    expect(q("[data-relay-result]")?.textContent).toMatch(/not a thread/);

    // A decision needs a rationale (slice 4).
    await type("Rationale", "a is the one");
    await key("a");
    await until(() => !!q("[data-join-result]"));
    expect(q("[data-join-result]")?.getAttribute("role")).toBe("status");
    // Structured (slice 4): every part's disposition and the frozen excerpt's digest.
    const join = posts.find((p) => p.path.endsWith("/api/actions/join"))?.body;
    expect(join?.text).toBeUndefined();
    expect(join).toMatchObject({ parents: [], rationale: "a is the one" });
    expect(
      ((join?.dispositions ?? []) as { verdict: string; ref: string }[]).map((e) => [
        e.verdict,
        e.ref,
      ]),
    ).toEqual([
      ["keep", A],
      ["drop", B],
    ]);
    expect(join?.evidence).toEqual([{ ref: A, sha256: await sha(answers["w-w1-a"]) }]);
    // mu here records typed decisions (the real v15 CLI and SDK agree): it reads back as the
    // set's decision, solid, by its content id.
    await s.tick();
    await until(() => tally("w1").includes("2 decided"));
    const g = (await (await fetch("/api/goals/w/g")).json()) as GoalData;
    expect(g.sets?.[0]?.decision).toMatchObject({ kind: "typed", receipt: "mu:decision_sets" });
    expect(g.sets?.[0]?.decision?.entries.map((e) => e.verdict)).toEqual(["keep", "drop"]);
  }, 90_000);
});

describe("(b) s subtasks -> a worker releases its task -> no spawn loop -> C", () => {
  it("C refused while the split launches; one replayed spawn after the release, no loop; C closes once the parts are done", async () => {
    const m = muWorld(closers);
    const repo = landingRepo().repo;
    const pane = taskSpawnPane(m.db);
    const spawns: string[] = [];
    let releaseAdd = () => {};
    const addGate = new Promise<void>((r) => {
      releaseAdd = r;
    });
    let addReached = false;
    const exec: Exec = async (file, a, opts) => {
      if (a[0] === "agent" && a[1] === "spawn") {
        spawns.push(a[2] as string);
        return pane(a);
      }
      if (a[0] === "task" && a[1] === "add" && a[2] === "b") {
        addReached = true;
        await addGate;
      }
      return defaultExec(file, a, opts); // task note, task add: the real mu CLI
    };
    let launcher = null as SplitLauncher | null;
    const s = stack({
      tasks: [],
      mu: m.mu,
      muEnv: m.env,
      split: (mu) => {
        launcher = createSplitLauncher({
          mu,
          exec,
          git: defaultGit,
          caller: CALLER,
          env: m.env,
          cap: 2,
          pollMs: 0,
        });
        return launcher;
      },
    });
    closers.push(async () => {
      await launcher?.stop();
      s.projector.close();
    });
    s.route();
    await mount(<App />);
    await s.tick();
    await until(() => !!q("[data-goal-view]"));

    await splitFromGoal({ mode: "subtasks", label: "s1", repo });
    await until(() => addReached, 30_000);
    await key("Escape");
    await until(() => !q("[data-write-modal=split-launch]"));
    // Mid-launch (LAUNCH written, a added, b not yet): the Goal page and the server refuse C.
    await s.tick();
    await until(() => q("[data-close-refused]")?.textContent?.includes("still launching") === true);
    await key("C");
    expect(closeDialog()?.querySelector("[data-close-refused]")?.textContent).toMatch(
      /split s1 is still launching/,
    );
    await key("Escape");
    const refused = (await s.post("close", { workstream: "w", task: "g", evidence: "x" })) as {
      ok: boolean;
      message?: string;
    };
    expect(refused).toMatchObject({ ok: false });
    expect(refused.message).toMatch(/still launching/);
    expect(getTask(m.db, "g", "w")?.status).not.toBe("CLOSED");

    releaseAdd();
    await until(() => spawns.length === 2, 30_000);
    expect(spawns).toEqual(["a", "b"]);
    expect(getTask(m.db, "a", "w")).toMatchObject({ status: "IN_PROGRESS", ownerName: "a" });

    // Worker a hands its task back (its pane still live): mu replays the task's action id
    // (its done receipt) and claims nothing.
    releaseTask(m.db, "a", { workstream: "w" });
    await launcher?.pump();
    await until(() => spawns.length === 3);
    for (let i = 0; i < 3; i++) await launcher?.pump();
    await settle();
    expect(spawns).toEqual(["a", "b", "a"]);
    await s.tick();
    await until(
      () => q("[data-goal-split-errors]")?.textContent?.includes("already ran") === true,
      20_000,
    );
    expect(q("[data-goal-split-errors]")?.textContent).toContain("w/a");

    // The parts finish (the workers close them in mu): C is allowed and the real close lands.
    closeTask(m.db, "a", { workstream: "w", evidence: "done" });
    closeTask(m.db, "b", { workstream: "w", evidence: "done" });
    await s.tick();
    await until(() => !q("[data-close-refused]"));
    await key("C");
    await until(() => !!closeDialog()?.querySelector('[aria-label="Evidence"]'));
    await type("Evidence", "both parts done");
    await click("[data-write-modal=close] [data-submit]");
    await until(() => !!closeDialog()?.querySelector("[role=status], [role=alert]"), 30_000);
    expect(closeDialog()?.querySelector("[role=status]")).not.toBeNull();
    expect(getTask(m.db, "g", "w")?.status).toBe("CLOSED");
    expect(spawns).toEqual(["a", "b", "a"]);
  }, 90_000);
});

// ---- f: a real pi source transcript, the real session reader, the pane faked at exec ------

const SRC = "11111111-2222-4333-8444-555555555555";
const T = "2026-11-28T00:00:00Z";
const msg = (id: string, parentId: string | null, role: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role, content: [{ type: "text", text }] },
});

/** A pinned source session ending on pi's session_info + custom:namesession tail. */
function forkWorld(o: { fail?: (n: number) => boolean } = {}) {
  const m = muWorld(closers);
  const files = new Map<string, string>();
  const src = join(m.dir, `2026-11-28T00-00-00-000Z_${SRC}.jsonl`);
  writeFileSync(
    src,
    [
      { type: "session", version: 3, id: SRC, timestamp: T, cwd: m.dir },
      msg("e1", null, "user", "plan it"),
      msg("e2", "e1", "assistant", "here is a plan"),
      { type: "session_info", id: "s3", parentId: "e2", timestamp: T, name: "Plan It" },
      {
        type: "custom",
        customType: "namesession",
        data: { name: "Plan It", prompts: 1 },
        id: "n4",
        parentId: "s3",
        timestamp: T,
      },
    ]
      .map((x) => `${JSON.stringify(x)}\n`)
      .join(""),
  );
  files.set(SRC, src);
  m.link(`pi:${SRC}`);
  const pane = forkPane(m.db, files, m.dir, o);
  const s = stack({
    tasks: [],
    mu: m.mu,
    muEnv: m.env,
    session: createSessionAdapter(),
    resolveSessionFile: (id) => files.get(id),
    app: {
      fork: {
        env: { MU_MUX: "rex" },
        initiator: "mural:test",
        // The tagged LAUNCH (slice 4) through the real mu CLI on this disposable DB.
        note: createForkNoter({ env: m.env }),
        spawn: createForkSpawner({ exec: (_f, a, opts) => pane.spawn(a, opts.input), env: {} }),
        navigate: createForkNavigator({
          exec: (_f, a, opts) => pane.navigate(a, opts.input),
          env: {},
        }),
      },
    },
  });
  closers.push(() => s.projector.close());
  s.route();
  localStorage.setItem("mural.goal", JSON.stringify({ workstream: "w", id: "g" }));
  return { m, s, pane };
}

async function forkFromThread() {
  const posts = tapPosts();
  await mount(<ThreadView sessionKey={`pi:${SRC}`} />);
  await until(() => !!q("[data-fork-open]"));
  await click("[data-fork-open]");
  await until(() => !!q("[data-fork-mux]")?.textContent?.includes("rex"));
  await typeArea("Arm 1 prompt", "try A");
  await typeArea("Arm 2 prompt", "try B");
  await until(() => !(q("[data-fork-submit]") as HTMLButtonElement | null)?.disabled);
  await click("[data-fork-submit]");
  await until(() => !!q("[data-fork-result]"));
  return posts;
}
const forkData = async (posts: ReturnType<typeof tapPosts>, s: ReturnType<typeof stack>) => {
  const body = posts.find((p) => p.path.endsWith("/api/actions/fork"))?.body;
  // The retry-safe route answers the same request id with its progress (no new spawn).
  return ((await s.post("fork", body)) as { data?: ForkResultData }).data as ForkResultData;
};

describe("(c) f from a namesession-tail source -> defer -> an arm answers -> Next -> J", () => {
  it("the deferred fork set resurfaces on Next once an arm answers, and J reopens its review", async () => {
    const { s, pane } = forkWorld();
    const posts = await forkFromThread();
    expect(q('[data-fork-arm="failed"]')).toBeNull();
    const d = await forkData(posts, s);
    const set = d.set;
    const [a1, a2] = d.arms.map((a) => a.uuid) as [string, string];
    await unmount();

    window.location.hash = "#/goal/w/g";
    await mount(<App />);
    await s.tick();
    await until(() => !!q(`[data-set="${set}"]`));
    // Both arms observed by header lineage at the TurnNode @e2 (not the tail entry n4).
    expect(q(`[data-set="${set}"] [data-launch-requested]`)).toBeNull();
    expect(tally(set).startsWith("0 available")).toBe(true);

    // Defer both arms: the set is decided, its card leaves Next.
    await key("v");
    await until(() => !!q(`[data-join-review="${set}"]`));
    await type("Rationale", "wait for answers");
    await keys("d", "j", "d", "a");
    await until(() => !!q("[data-join-result]"));
    expect(q("[data-join-result]")?.getAttribute("role")).toBe("status");
    await s.tick();
    await until(() => tally(set).includes("2 decided"));
    await key("Escape");
    await keys("g", "n");
    await until(() => !!q('section[aria-label="Next"]'));
    await settle();
    expect(card(set)).toBeNull();

    // Arm 1's pi answers its prompt: no mu state moves, the fork poll re-reads the Goal.
    pane.answer(a1, "arm A's own answer");
    await until(() => !!card(set), 20_000);
    expect(card(set)?.getAttribute("data-reason")).toBe("new_evidence");
    await key("J");
    await until(() => !!q(`[data-join-review="${set}"]`));
    expect(row(`thread:pi:${a1}`)?.querySelector("[data-state]")?.textContent).toBe("● answered");
    expect(row(`thread:pi:${a1}`)?.querySelector("[data-report-length]")?.textContent).toBe(
      `${"arm A's own answer".length} chars`,
    );
    expect(row(`thread:pi:${a2}`)?.querySelector("[data-state]")?.textContent).toBe("forked");
    expect(tally(set).startsWith("1 available")).toBe(true);
  }, 90_000);
});

describe("(d) partial fork failure -> recovery", () => {
  it("arm 2's pane fails: its slot holds C inside the launch window; Retry re-spawns only it under its uuid, then C is free", async () => {
    forkWorld({ fail: (n) => n === 1 });
    const posts = await forkFromThread();
    expect(q('[data-fork-arm="failed"]')).not.toBeNull();
    expect((q("[data-fork-submit]") as HTMLButtonElement).disabled).toBe(true);
    const first = posts.find((p) => p.path.endsWith("/api/actions/fork"))?.body;

    const goal = async () => (await (await fetch("/api/goals/w/g")).json()) as GoalData;
    const guard = async () =>
      (
        (await (await fetch("/api/goals/w/g/landing")).json()) as {
          guard: { ok: boolean; reasons?: string[] };
        }
      ).guard;
    const g1 = await goal();
    expect(g1.sets?.[0]?.slots.map((x) => x.observed)).toEqual([true, false]);
    // The failed arm's slot is younger than the launch window: C refuses on the server.
    expect((await guard()).reasons?.join("; ")).toMatch(
      /1 slot\(s\) launched \d+s ago, not observed yet/,
    );

    await until(() => !!q("[data-fork-retry]"));
    await click("[data-fork-retry]");
    await until(() => !q('[data-fork-arm="failed"]'));
    const forks = posts.filter((p) => p.path.endsWith("/api/actions/fork"));
    expect(forks).toHaveLength(2);
    expect(forks[1]?.body).toEqual({ ...first, retry: true });
    // The retried arm's transcript exists now; the projector re-probes a missed session after
    // its negative-lookup TTL (5s).
    let g2 = await goal();
    for (let end = Date.now() + 15_000; !g2.sets?.[0]?.slots[1]?.observed && Date.now() < end; ) {
      await act(async () => new Promise((r) => setTimeout(r, 250)));
      g2 = await goal();
    }
    expect(g2.sets).toHaveLength(1);
    expect(g2.sets?.[0]?.slots.map((x) => x.observed)).toEqual([true, true]);
    expect(g2.sets?.[0]?.slots.map((x) => x.ref)).toEqual(g1.sets?.[0]?.slots.map((x) => x.ref));
    expect(await guard()).toEqual({ ok: true });
  }, 90_000);
});
