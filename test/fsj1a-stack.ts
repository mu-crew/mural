// Shared harness for test/fsj1a-smoke.test.tsx: DOM helpers, and a real projector + Hono app
// over in-memory mu/murmur fakes, with the client's fetch routed into `app.request`.
import { execFileSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DecisionInput } from "@mu-crew/mu";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import { type CloseSpec, createCliActions } from "../src/server/actions.js";
import type { MuAdapter, MuResult } from "../src/server/adapters/mu.js";
import type { SessionTreeReader } from "../src/server/adapters/session/index.js";
import { type AppOptions, createApp } from "../src/server/http.js";
import type { CloseRecord, Landed, WorktreeFact } from "../src/server/landing.js";
import { createProjector, type Projector } from "../src/server/projector.js";
import type { SplitLauncher } from "../src/server/split.js";
import { formatLanded } from "../src/shared/conventions.js";
import type { ActionResult, TaskDetail, WorkEdge, WorkNode } from "../src/shared/types.js";
import { fakes, muOverview, OK } from "./fakes.js";
import { mkTmp } from "./tmp.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class MemStorage {
  #m = new Map<string, string>();
  get length() {
    return this.#m.size;
  }
  key(i: number) {
    return [...this.#m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.#m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.#m.set(k, String(v));
  }
  removeItem(k: string) {
    this.#m.delete(k);
  }
  clear() {
    this.#m.clear();
  }
}
Object.defineProperty(globalThis, "localStorage", { value: new MemStorage(), configurable: true });

// ---- DOM ---------------------------------------------------------------------

let root: Root | null = null;
let host: HTMLElement | null = null;

type Frame = (e: MessageEvent) => void;
const sources = new Set<{ frames: Set<Frame> }>();

/** A fake EventSource; `emitSnapshot` pushes a frame to every open one (as /api/events would). */
export function stubEventSource() {
  sources.clear();
  vi.stubGlobal(
    "EventSource",
    class {
      frames = new Set<Frame>();
      onmessage: Frame | null = null;
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        sources.add(this);
      }
      addEventListener(_t: string, f: Frame) {
        this.frames.add(f);
      }
      removeEventListener(_t: string, f: Frame) {
        this.frames.delete(f);
      }
      close() {
        sources.delete(this);
      }
    },
  );
}

export async function emitSnapshot(s: unknown) {
  await act(async () => {
    const e = new MessageEvent("snapshot", { data: JSON.stringify(s) });
    for (const src of sources) for (const f of src.frames) f(e);
  });
  await settle();
}

export async function mount(el: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(el);
  });
  await settle();
}

/** Re-render the mounted root with new props (no remount). */
export async function rerender(el: React.ReactNode) {
  await act(async () => {
    root?.render(el);
  });
  await settle();
}

export async function unmount() {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  host = null;
}

export const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
/** Settle until `pred` holds: landing reads run real git, which takes wall-clock time. */
export async function until(pred: () => boolean, ms = 15_000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("until: timed out");
    await act(async () => new Promise((r) => setTimeout(r, 10)));
  }
  await settle();
}
export const key = (k: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
export const keys = async (...ks: string[]) => {
  for (const k of ks) await key(k);
};
export const q = (s: string) => document.querySelector(s) as HTMLElement | null;
export const click = (s: string) =>
  act(async () => {
    const el = q(s);
    if (!el) throw new Error(`no element ${s}`);
    el.click();
  });
export const type = (label: string, value: string) =>
  act(async () => {
    const el = q(`[aria-label="${label}"]`) as HTMLInputElement | null;
    if (!el) throw new Error(`no input ${label}`);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

// ---- git ---------------------------------------------------------------------

/** main: base ── M (merge --no-ff of feat); feat: base ── feat. */
export function landingRepo() {
  const repo = realpathSync(mkTmp("mural-smoke-"));
  const sh = (...a: string[]) =>
    execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@t");
  sh("config", "user.name", "t");
  sh("config", "commit.gpgsign", "false");
  const commit = (f: string) => {
    writeFileSync(join(repo, f), f);
    sh("add", f);
    sh("commit", "-q", "-m", f);
    return sh("rev-parse", "HEAD");
  };
  const base = commit("base");
  sh("checkout", "-q", "-b", "feat");
  const feat = commit("feat");
  sh("checkout", "-q", "main");
  sh("merge", "-q", "--no-ff", "-m", "merge feat", "feat");
  const merged = sh("rev-parse", "HEAD");
  const worktree = join(realpathSync(mkTmp("mural-smoke-wt-")), "wt");
  sh("worktree", "add", "-q", "--detach", worktree, feat);
  return { repo, base, feat, merged, worktree: realpathSync(worktree) };
}

// ---- real projector + app over fakes ----------------------------------------

type Note = TaskDetail["notes"][number];
export interface StackTask {
  id: string;
  status: string;
  substate?: string;
  owner?: string | null;
  /** The owner's own workstream (mu: from its incarnation); defaults to `w`. */
  ownerWorkstream?: string | null;
  notes?: Note[];
}

/**
 * Goal w/g blocked by every other task. mu reads come from `s.tasks`; CLI writes (task-note,
 * landed, close) append to them as mu would, so the next read sees the write.
 */
export function stack(o: {
  tasks: StackTask[];
  goalNotes?: Note[];
  worktrees?: Record<string, WorktreeFact>;
  closeRecord?: (ws: string, id: string) => Promise<MuResult<CloseRecord | null>>;
  /** mu delegate_calls rows (the overview's `delegates`): mutate them, then `s.bump(ws)`. */
  delegates?: unknown[];
  /**
   * A real mu DB: every mu read (overview, graph, task detail, report lengths, worktrees,
   * close records) is the real adapter's, with no in-memory fallback, and the Goal w/g and
   * its tasks must be in that DB (`tasks`, `goalNotes`, `worktrees`, `closeRecord` refuse).
   * mural's writes (task note, LANDED, close) run the real `mu` CLI with `muEnv`.
   */
  mu?: MuAdapter;
  /** With `mu`: the env the real `mu` CLI writes that DB with (MU_DB_PATH, MU_STATE_DIR). */
  muEnv?: NodeJS.ProcessEnv;
  /** The `s` gesture's launcher, built over the stack's mu reads. */
  split?: (mu: MuAdapter) => SplitLauncher;
  /** Real session files: pi uuid -> path (the projector's closed-session lookup). */
  resolveSessionFile?: (sessionId: string) => string | undefined;
  /** A real session reader instead of the pane-only fake. */
  session?: SessionTreeReader;
  /** Extra app seams (e.g. the fork route's spawner). */
  app?: Omit<AppOptions, "projector">;
}) {
  const f = fakes({ ov: muOverview({ delegates: (o.delegates ?? []) as never }) });
  if (o.mu) return realStack(o, o.mu, f);
  const tasks = new Map<string, StackTask & { notes: Note[] }>();
  tasks.set("g", { id: "g", status: "IN_PROGRESS", substate: "", notes: o.goalNotes ?? [] });
  for (const t of o.tasks) tasks.set(t.id, { ...t, notes: t.notes ?? [] });
  let seq = 10;
  // The fake mu's other workstreams (without `o.mu`): their latestSeq, moved by `s.bump(ws)`.
  const seqs = new Map<string, number>();
  f.mu.readOverview = async () => {
    const ov = f.state.ov ?? muOverview();
    const workstreams = [
      { name: "w", latestSeq: seq, openTasks: 0, closedTasks: 0 },
      ...[...seqs].map(([name, latestSeq]) => ({ name, latestSeq, openTasks: 0, closedTasks: 0 })),
    ];
    return { health: OK, data: { ...ov, workstreams } };
  };
  const node = (t: StackTask): WorkNode => ({
    key: `w/${t.id}`,
    id: t.id,
    title: t.id,
    kind: "task",
    status: t.status,
    substate: t.substate ?? "",
    owner: t.owner ?? null,
    ...(t.owner
      ? {
          ownerWorkstream: t.ownerWorkstream === undefined ? "w" : t.ownerWorkstream,
          ...(t.ownerWorkstream === null ? {} : { ownerIncarnation: 1 }),
        }
      : {}),
    model: null,
    unblocksCount: 0,
    sessionBindings: [],
    branchCount: 0,
  });
  f.mu.readWorkstreamGraph = async (ws) => ({
    health: OK,
    data:
      ws === "w"
        ? {
            workstream: "w",
            latestSeq: seq,
            nodes: [...tasks.values()].map(node),
            edges: o.tasks.map((t): WorkEdge => ({ from: `w/${t.id}`, to: "w/g", kind: "blocks" })),
          }
        : null,
  });
  f.mu.readTaskDetail = async (ws, id) => {
    const t = ws === "w" ? tasks.get(id) : undefined;
    return {
      health: OK,
      data: t
        ? {
            key: `w/${id}`,
            workstream: "w",
            id,
            title: id,
            status: t.status,
            substate: t.substate ?? "",
            owner: t.owner ?? null,
            ...(t.owner
              ? {
                  ownerWorkstream: t.ownerWorkstream === undefined ? "w" : t.ownerWorkstream,
                  ...(t.ownerWorkstream === null ? {} : { ownerIncarnation: 1 }),
                }
              : {}),
            notes: t.notes.map((n) => ({ current: true, ...n })),
            verdicts: [],
            delegates: [],
            hints: [],
          }
        : null,
    };
  };
  f.mu.readWorktree = async (_ws, agent) => ({ health: OK, data: o.worktrees?.[agent] ?? null });
  f.mu.readCloseRecord = o.closeRecord ?? (async () => ({ health: OK, data: null }));
  const append = (id: string, text: string, kind: string) => {
    const t = tasks.get(id);
    if (!t) throw new Error(`no task ${id}`);
    t.notes.push({ seq: t.notes.length + 1, kind, author: "mural", at: "", text });
    seq++;
  };
  f.actions.taskNote = async (ws, id, text, opt) => {
    f.calls.push(`taskNote:${ws}/${id}:${opt?.review ? "review:" : ""}${text}`);
    append(id, text.replace(/\n+$/, ""), opt?.review ? "review" : "note");
    return { ok: true, code: "ok" };
  };
  f.actions.landed = async (ws, id, l) => {
    f.calls.push(`landed:${ws}/${id}`);
    append(id, formatLanded(l), "note");
    return { ok: true, code: "ok" };
  };
  f.actions.close = async (p) => {
    f.calls.push(`close:${JSON.stringify(p)}`);
    return { ok: true, code: "ok" };
  };
  const wired = wire(o, f.mu, f);
  /** The fake mu moved in `ws` (as a write there would): its latestSeq advances. */
  const bump = (ws: string) => {
    if (ws === "w") seq++;
    else seqs.set(ws, (seqs.get(ws) ?? 0) + 1);
  };
  return { f, tasks, ...wired, bump };
}

type StackOptions = Parameters<typeof stack>[0];

/** The real projector + Hono app over `mu`, with the browser's fetch routed into it. */
function wire(o: StackOptions, mu: MuAdapter, f: ReturnType<typeof fakes>) {
  const projector: Projector = createProjector({
    mu,
    murmur: f.murmur,
    session: o.session ?? f.session,
    actions: f.actions,
    env: {},
    ...(o.resolveSessionFile ? { resolveSessionFile: o.resolveSessionFile } : {}),
  });
  const app = createApp({
    ...o.app,
    projector,
    ...(o.split ? { split: o.split(mu) } : {}),
  });
  /** The browser's fetch, answered by the real Hono app (same-origin, loopback Host). */
  const request = async (input: string, init?: RequestInit) => {
    const { signal: _signal, ...rest } = init ?? {};
    const req = new Request(`http://127.0.0.1${input}`, rest);
    // happy-dom's Request drops the forbidden `host` header; the guard needs a loopback one.
    const headers = new Headers(req.headers);
    headers.set("host", "127.0.0.1");
    Object.defineProperty(req, "headers", { value: headers });
    return app.fetch(req);
  };
  const route = () =>
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => request(String(input), init));
  const post = async (path: string, body: unknown) =>
    (
      await request(`/api/actions/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).json() as Promise<{ ok: boolean; code: string; message?: string }>;
  /** Push the projector's real snapshot (every workstream's real latestSeq) to the mounted App. */
  const tick = async () => emitSnapshot(await projector.tick());
  return { projector, app, route, post, tick };
}

/**
 * The stack over a real mu DB: reads from `real` only; mural's mu writes through the real CLI
 * on that DB (each one also logged to `f.calls` in the fake's format).
 */
function realStack(o: StackOptions, real: MuAdapter, f: ReturnType<typeof fakes>) {
  if (o.tasks.length || o.goalNotes || o.worktrees || o.closeRecord || o.delegates)
    throw new Error("stack: with a real mu, tasks / notes / worktrees / calls live in its DB");
  const env = o.muEnv;
  const cli = createCliActions(env ? { env } : {});
  const write =
    <A extends unknown[]>(name: string, fn: (...a: A) => Promise<ActionResult>) =>
    (...a: A) => {
      if (!env) throw new Error(`stack: ${name} on a real mu needs muEnv (MU_DB_PATH)`);
      return fn(...a);
    };
  f.actions.taskNote = write(
    "taskNote",
    async (ws: string, id: string, text: string, opt?: { review?: boolean }) => {
      f.calls.push(`taskNote:${ws}/${id}:${opt?.review ? "review:" : ""}${text}`);
      return cli.taskNote(ws, id, text, opt);
    },
  );
  f.actions.landed = write("landed", async (ws: string, id: string, l: Landed) => {
    f.calls.push(`landed:${ws}/${id}`);
    return cli.landed(ws, id, l);
  });
  f.actions.close = write("close", async (p: CloseSpec) => {
    f.calls.push(`close:${JSON.stringify(p)}`);
    return cli.close(p);
  });
  // Decisions (slice 4): the real CLI's capability probe pairs with the real SDK, so a v15 mu
  // records typed decisions here.
  f.actions.decisionCapabilities = (sdk) => {
    if (!env) throw new Error("stack: decisionCapabilities on a real mu needs muEnv (MU_DB_PATH)");
    return cli.decisionCapabilities(sdk);
  };
  f.actions.recordDecision = write(
    "recordDecision",
    async (ws: string, goal: string, input: DecisionInput, dbPath: string) => {
      f.calls.push(`recordDecision:${ws}/${goal}:${JSON.stringify(input)}`);
      return cli.recordDecision(ws, goal, input, dbPath);
    },
  );
  const wired = wire(o, real, f);
  return {
    f,
    /** Unused with a real mu: its tasks are in the DB. */
    tasks: new Map<string, StackTask & { notes: Note[] }>(),
    ...wired,
    /** A real mu moves its own latestSeq. */
    bump: (_ws: string) => {},
  };
}
