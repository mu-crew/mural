// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// s1b_split on the real stack: the mounted <App/>, the real projector + Hono app, and a real mu
// DB the fake CLI writes through the real SDK (registerDelegateCall / markDelegate /
// finishDelegate), as `mu` would. `s` on the Goal launches a wave: its set shows at once with a
// dashed "launch requested" slot (LAUNCH is written before any register), then the slot is
// observed from mu, runs through mural's bounded runner, and ends available.

import {
  addNote,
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
import type { Exec, ExecOutcome } from "../src/server/actions.js";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import type { Git } from "../src/server/landing.js";
import { createSplitLauncher, type SplitLauncher } from "../src/server/split.js";
import {
  click,
  key,
  mount,
  q,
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

const CALLER = "mural:s1b-test";
const REPO = "/tmp/s1b-repo";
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
const git: Git = async (_r, args) =>
  args[1] === "--show-toplevel" ? { code: 0, stdout: `${REPO}\n` } : { code: 1, stdout: "" };

describe("s on the Goal: Split -> wave on the real stack", () => {
  it("the wave set appears with a dashed slot, then the observed wave runs (cap 1) and ends available", async () => {
    const path = `${mkTmp("mural-s1b-mu-")}/mu.db`;
    const db = openDb({ path });
    ensureWorkstream(db, "w");
    addTask(db, { localId: "g", workstream: "w", title: "g" });
    const mu = createMuAdapter({ dbPath: path });
    closers.push(() => {
      mu.close();
      db.close();
    });

    let releaseRegister = () => {};
    const registerGate = new Promise<void>((r) => {
      releaseRegister = r;
    });
    const argv: string[][] = [];
    const running = new Map<string, (o: ExecOutcome) => void>();
    let s: ReturnType<typeof stack> | null = null;
    const flag = (a: string[], f: string) => a[a.indexOf(f) + 1] as string;
    // The fake `mu` CLI: each verb writes what mu writes, through the real SDK.
    const exec: Exec = async (_file, a, opts) => {
      argv.push(a);
      if (a[0] === "task" && a[1] === "note") {
        const text = (opts.input ?? "").replace(/\n+$/, "");
        addNote(db, a[2] as string, text, { workstream: "w", author: flag(a, "--author") });
        const g = s?.tasks.get("g");
        g?.notes.push({ seq: g.notes.length + 1, kind: "note", author: "mural", at: "", text });
        return ok();
      }
      if (a[0] === "delegates" && a[1] === "register") {
        await registerGate;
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
        const id = a[2] as string;
        markDelegate(db, id, "starting");
        markDelegate(db, id, "running", { agent: `d-${id}` });
        return new Promise<ExecOutcome>((resolve) => {
          running.set(id, resolve);
          opts.signal?.addEventListener("abort", () =>
            resolve({ code: null, stdout: "", stderr: "", errorCode: "ABORT_ERR" }),
          );
        });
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
          cap: 1,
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

    // LAUNCH is on the Goal; the registers are still held: the slot is drawn dashed.
    await until(() => argv.some((a) => a[1] === "note"));
    await st.tick();
    await until(() => !!q('[data-set="w1"] [data-launch-requested]'));
    const requested = q('[data-set="w1"] [data-launch-requested]');
    expect(requested?.textContent).toContain("1 launch requested");
    expect(requested?.className).toContain("border-dashed");
    expect((await mu.readOverview()).data?.delegates).toEqual([]);

    releaseRegister();
    await until(() => !!q("[data-write-modal=split-launch] [role=status]"));
    expect(q("[data-write-modal=split-launch] [role=status]")?.getAttribute("data-result")).toBe(
      "success",
    );
    await until(() => running.size === 1);
    // Bounded: one run at a time; the other call waits as a queued row in mu.
    expect([...running.keys()]).toEqual(["w-w1-a"]);
    await key("Escape");
    await st.tick();
    await until(() => !q('[data-set="w1"] [data-launch-requested]'));
    expect(q('[data-set="w1"] [data-set-pending]')?.textContent).toContain("1 pending");
    const g = await st.projector.goal("w", "g");
    const slot = g.ok ? g.data.sets?.[0]?.slots[0] : undefined;
    expect(slot).toMatchObject({ ref: `wave:${CALLER}/w/w1`, observed: true, via: "delegate" });
    expect(slot?.members?.map((m) => m.callId)).toEqual(["w-w1-a", "w-w1-b"]);

    // Each answer is recorded by mu; the runner then starts the queued call.
    const finish = (id: string) => {
      finishDelegate(db, id, {
        outcome: "done",
        text: "VERDICT: CONFIRMED\nfine",
        author: `d-${id}`,
      });
      running.get(id)?.(ok({ outcome: "done" }));
      running.delete(id);
    };
    finish("w-w1-a");
    await until(() => running.has("w-w1-b"));
    finish("w-w1-b");
    await st.tick();
    await until(
      () => q('[data-set="w1"] [data-set-tally]')?.textContent?.startsWith("1 available") === true,
    );
    expect(argv.filter((a) => a[1] === "run").map((a) => a[2])).toEqual(["w-w1-a", "w-w1-b"]);
    expect(argv.find((a) => a[1] === "register")).toContain(CALLER);
  });
});
