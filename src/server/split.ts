// The Goal's `s` gesture (spec docs/design/fork-split-join-spec.md §3, §8 Slice 1b): Split ->
// wave and Split -> subtasks, plus the bounded runners that drain what they queue.
//
// Both write a LAUNCH [v1] note on the Goal BEFORE launching (D7), then act only through the mu
// CLI (argv, prose on stdin, mural's scrubbed env). The runners keep no queue of their own: a
// wave's queue is mural's `queued` delegate rows in mu, a subtask split's queue is its LAUNCH
// note plus the tasks' states. A restart re-reads both and carries on; memory only holds the
// children this process runs and the errors it saw.

import { formatLaunch, isReservedNote, type Launch, parseLaunch } from "../shared/conventions.js";
import type { ActionResult, TaskDetail, WorkGraph } from "../shared/types.js";
import { buildEnv, createCliActions, defaultExec, type Exec, mapMu } from "./actions.js";
import type { MuAdapter } from "./adapters/mu.js";
import { dependencyCone } from "./goals.js";
import { checkoutRoot, defaultGit, type Git, revParse } from "./landing.js";

export const SPLIT_CAP_DEFAULT = 2;
const NAME_RE = /^[a-z0-9_][a-z0-9_-]*$/;
const SHA_RE = /^[0-9a-f]{7,40}$/i;
const MAX_PARTS = 50;
const T_WRITE = 30_000;
const T_SPAWN = 120_000;
/** `mu delegates run` waits for the answer in the foreground; mu's own --timeout bounds it. */
const T_RUN = 6 * 60 * 60_000;
const RUN_BUFFER = 16 * 1024 * 1024;
const MAX_BUFFER = 1024 * 1024;
const IN_FLIGHT = new Set(["starting", "running", "recording"]);

export interface SplitPart {
  id: string;
  text: string;
  /** Subtasks only: ids of other parts this one waits for. */
  after?: string[];
}
export interface SplitLaunchSpec {
  mode: "wave" | "subtasks";
  workstream: string;
  goal: string;
  /** The set id; for a wave also its `--wave` label. */
  label: string;
  /** Absolute path in a git checkout: the delegates' --cwd, the workers' --root. */
  repo: string;
  /** Prepended to every part's prompt / brief. */
  brief?: string;
  /** Subtasks: the worktrees' base commit (default: the repo's HEAD). */
  base?: string;
  parts: SplitPart[];
}

export interface SplitRunnerStatus {
  cap: number;
  waves: { running: string[]; errors: Record<string, string> };
  subtasks: { spawning: string[]; errors: Record<string, string>; watched: string[] };
}

export interface SplitLauncherOptions {
  mu: Pick<MuAdapter, "readOverview" | "readWorkstreamGraph" | "readTaskDetail">;
  /** `mural:<installation-id>`: the --caller of every wave mural registers. */
  caller: string;
  exec?: Exec;
  env?: NodeJS.ProcessEnv;
  muBin?: string;
  git?: Git;
  /** At most this many `delegates run` children, and as many live subtask workers. */
  cap?: number;
  /** Runner poll interval; 0 = no timer (tests pump by hand). */
  pollMs?: number;
}

export interface SplitLauncher {
  /** Validate and launch a `/api/actions/split` body with `mode: wave | subtasks`. */
  launch(body: unknown): Promise<ActionResult>;
  /** One runner pass: start queued wave calls and ready subtask workers up to the cap. */
  pump(): Promise<void>;
  /** Find mural's subtask splits in mu, pump once, then poll. */
  start(): Promise<void>;
  status(): SplitRunnerStatus;
  /** SIGINT every child (mu cancels the call), wait for them, start nothing new. */
  stop(): Promise<void>;
}

type Parsed = { ok: true; spec: SplitLaunchSpec } | { ok: false; message: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export function parseSplitLaunch(b: unknown): Parsed {
  const no = (message: string): Parsed => ({ ok: false, message });
  if (!isObj(b) || (b.mode !== "wave" && b.mode !== "subtasks"))
    return no("need { mode: wave | subtasks, workstream, goal, label, repo, parts }");
  for (const k of ["workstream", "goal", "label"] as const)
    if (!str(b[k]) || !NAME_RE.test(b[k] as string)) return no(`${k} must match ^[a-z0-9_-]+$`);
  if (!str(b.repo) || !b.repo.startsWith("/")) return no("repo must be an absolute path");
  if (b.brief !== undefined && typeof b.brief !== "string") return no("brief must be text");
  // A part's prompt / brief becomes a mural-authored note: never a convention sentinel.
  const reserved = (t: unknown) => typeof t === "string" && isReservedNote(t.trim());
  if (reserved(b.brief))
    return no("line 1 is a reserved mural convention (LAUNCH/JOIN/LANDED [v1])");
  if (b.base !== undefined && (!str(b.base) || !SHA_RE.test(b.base)))
    return no("base must be a hex sha");
  if (!Array.isArray(b.parts) || b.parts.length < 2 || b.parts.length > MAX_PARTS)
    return no(`a split needs 2..${MAX_PARTS} parts`);
  const parts: SplitPart[] = [];
  for (const p of b.parts) {
    if (!isObj(p) || !str(p.id) || !NAME_RE.test(p.id) || !str(p.text))
      return no("each part needs { id (^[a-z0-9_-]+$), text }");
    if (reserved(p.text))
      return no(`part ${p.id}: line 1 is a reserved mural convention (LAUNCH/JOIN/LANDED [v1])`);
    const after = p.after === undefined ? [] : p.after;
    if (!Array.isArray(after) || !after.every((x) => str(x) && NAME_RE.test(x)))
      return no(`part ${p.id}: after must be part ids`);
    if (b.mode === "wave" && after.length) return no("wave parts run in parallel: no after");
    if (b.mode === "subtasks" && /[\r\n]/.test(p.text.trim().split("\n")[0] ?? ""))
      return no(`part ${p.id}: bad title`);
    parts.push({ id: p.id, text: p.text, ...(after.length ? { after: after as string[] } : {}) });
  }
  const ids = new Set(parts.map((p) => p.id));
  if (ids.size !== parts.length) return no("duplicate part ids");
  for (const p of parts)
    for (const a of p.after ?? [])
      if (!ids.has(a) || a === p.id) return no(`part ${p.id}: after names unknown part ${a}`);
  return {
    ok: true,
    spec: {
      mode: b.mode,
      workstream: b.workstream as string,
      goal: b.goal as string,
      label: b.label as string,
      repo: b.repo,
      parts,
      ...(str(b.brief) ? { brief: b.brief.trim() } : {}),
      ...(str(b.base) ? { base: b.base } : {}),
    },
  };
}

/** Parts in dependency order (input order among the ready ones); null on a cycle. */
export function topoOrder(parts: readonly SplitPart[]): SplitPart[] | null {
  const out: SplitPart[] = [];
  const placed = new Set<string>();
  while (out.length < parts.length) {
    const next = parts.find(
      (p) => !placed.has(p.id) && (p.after ?? []).every((a) => placed.has(a)),
    );
    if (!next) return null;
    out.push(next);
    placed.add(next.id);
  }
  return out;
}

const fail = (code: ActionResult["code"], message: string, data?: unknown): ActionResult => ({
  ok: false,
  code,
  message,
  ...(data === undefined ? {} : { data }),
});

/** `delegates run` forks a foreground pi; inside an agent sandbox that pi cannot start. */
function runFailure(stdout: string, stderr: string, code: number | null, fallback: string) {
  const text = `${stderr}\n${stdout}`;
  if (code === 71 || /sandbox_apply|sandbox-exec|nested sandbox/i.test(text)) {
    const line =
      text
        .split("\n")
        .find((l) => /sandbox/i.test(l))
        ?.trim() ?? `exit ${code}`;
    return `mu delegates run could not start its foreground pi: mural is running inside a sandbox that refuses a nested sandbox-exec (${line}). Start mural from a normal terminal (or a Rex tab), outside any agent sandbox.`;
  }
  return fallback;
}

const hasSet = (notes: readonly { text: string }[], set: string) =>
  notes.some((n) => n.text.startsWith(`LAUNCH [v1] set=${set} `));

/** mural's subtask LAUNCH sets on a Goal, strictly parsed against its cone (first per id wins). */
function subtaskSets(notes: TaskDetail["notes"], graph: WorkGraph, goalKey: string): Launch[] {
  const cone = dependencyCone(graph.edges, goalKey);
  const resolves = (r: string) => !r.startsWith("task:") || cone.has(r.slice(5));
  const seen = new Set<string>();
  const out: Launch[] = [];
  for (const n of notes) {
    const l = parseLaunch(n, resolves);
    if (!l || seen.has(l.set)) continue;
    seen.add(l.set);
    if (l.kind === "subtasks" && l.checkout.kind === "worktree") out.push(l);
  }
  return out;
}

export function createSplitLauncher(o: SplitLauncherOptions): SplitLauncher {
  const exec = o.exec ?? defaultExec;
  const mu = o.muBin ?? "mu";
  const git = o.git ?? defaultGit;
  const cap = o.cap ?? SPLIT_CAP_DEFAULT;
  const env = () => buildEnv(o.env ?? process.env);
  const cli = createCliActions({ exec, env: o.env ?? process.env, muBin: mu });
  const write = async (args: string[], input?: string) =>
    mapMu(
      await exec(mu, args, { timeout: T_WRITE, maxBuffer: MAX_BUFFER, env: env(), input }),
      "write",
    );

  const runs = new Map<string, AbortController>();
  const runErrors: Record<string, string> = {};
  const spawns = new Map<string, AbortController>();
  const spawnErrors: Record<string, string> = {};
  /** Goals (`ws/id`) with a mural subtask split still to drive. Rebuilt from mu by start(). */
  const watched = new Set<string>();
  /** Goals mid-launch: their LAUNCH can name tasks not added yet. */
  const launching = new Set<string>();
  const children = new Set<Promise<unknown>>();
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  // Per-Goal serialisation of launches.
  const chains = new Map<string, Promise<unknown>>();
  const serial = <T>(k: string, fn: () => Promise<T>): Promise<T> => {
    const prev = chains.get(k) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    chains.set(
      k,
      next.catch(() => {}),
    );
    return next;
  };

  const track = <T>(p: Promise<T>) => {
    children.add(p);
    void p.finally(() => children.delete(p));
    return p;
  };

  function startRun(callId: string) {
    const ac = new AbortController();
    runs.set(callId, ac);
    track(
      exec(mu, ["delegates", "run", callId, "--json"], {
        timeout: T_RUN,
        maxBuffer: RUN_BUFFER,
        env: env(),
        signal: ac.signal,
        killSignal: "SIGINT",
      }).then((out) => {
        runs.delete(callId);
        if (out.errorCode === "ABORT_ERR") return;
        const r = mapMu(out, "write");
        const outcome = (r.data as { outcome?: unknown } | undefined)?.outcome;
        if (!r.ok)
          runErrors[callId] = runFailure(out.stdout, out.stderr, out.code, r.message ?? "failed");
        else if (typeof outcome === "string" && outcome !== "done")
          runErrors[callId] = `run ended: ${outcome}`;
        if (!stopped) void pump();
      }),
    );
  }

  function startSpawn(ws: string, id: string, root: string, base: string) {
    const key = `${ws}/${id}`;
    const ac = new AbortController();
    spawns.set(key, ac);
    const args = ["agent", "spawn", id, "-w", ws, "--next-free", "--task", id];
    args.push("--worktree", "--root", root, "--from", base, "--json");
    track(
      exec(mu, args, {
        timeout: T_SPAWN,
        maxBuffer: MAX_BUFFER,
        env: env(),
        signal: ac.signal,
        killSignal: "SIGINT",
      }).then((out) => {
        spawns.delete(key);
        if (out.errorCode === "ABORT_ERR") return;
        const r = mapMu(out, "write");
        if (!r.ok) spawnErrors[key] = r.message ?? "spawn failed";
        if (!stopped) void pump();
      }),
    );
  }

  async function pumpWaves() {
    const ov = (await o.mu.readOverview()).data;
    if (!ov) return;
    const mine = ov.delegates.filter((r) => r.caller === o.caller);
    // A call running in another process (a previous mural) holds its slot until mu settles it.
    const elsewhere = mine.filter((r) => IN_FLIGHT.has(r.state) && !runs.has(r.callId)).length;
    let free = cap - runs.size - elsewhere;
    for (const r of mine) {
      if (free <= 0 || stopped) break;
      if (r.state !== "queued" || runs.has(r.callId) || r.callId in runErrors) continue;
      startRun(r.callId);
      free--;
    }
  }

  async function pumpSubtasks() {
    let busy = spawns.size;
    const ready: { ws: string; id: string; root: string; base: string }[] = [];
    for (const goalKey of [...watched]) {
      if (launching.has(goalKey)) continue;
      const [ws = "", id = ""] = goalKey.split("/");
      const [d, g] = await Promise.all([o.mu.readTaskDetail(ws, id), o.mu.readWorkstreamGraph(ws)]);
      if (!d.data || !g.data) continue;
      const graph = g.data;
      const byKey = new Map(graph.nodes.map((n) => [n.key, n]));
      const sets = subtaskSets(d.data.notes, graph, goalKey);
      let open = 0;
      for (const l of sets) {
        if (l.checkout.kind !== "worktree") continue;
        const { root, base } = l.checkout;
        for (const slot of l.slots) {
          const key = slot.slice("task:".length);
          const n = byKey.get(key);
          if (!n || n.status === "CLOSED") continue;
          open++;
          if (spawns.has(key)) continue;
          if (n.owner || n.status === "IN_PROGRESS") {
            busy++;
            continue;
          }
          const waiting = graph.edges.some(
            (e) => e.kind === "blocks" && e.to === key && byKey.get(e.from)?.status !== "CLOSED",
          );
          if (n.status !== "OPEN" || n.substate || waiting || key in spawnErrors) continue;
          if (!ready.some((r) => `${r.ws}/${r.id}` === key))
            ready.push({ ws, id: n.id, root, base });
        }
      }
      if (sets.length > 0 && open === 0) watched.delete(goalKey);
    }
    for (const r of ready) {
      if (busy >= cap || stopped) break;
      startSpawn(r.ws, r.id, r.root, r.base);
      busy++;
    }
  }

  let pumping: Promise<void> | null = null;
  let again = false;
  function pump(): Promise<void> {
    if (stopped || cap <= 0) return Promise.resolve();
    if (pumping) {
      again = true;
      return pumping;
    }
    pumping = (async () => {
      do {
        again = false;
        await pumpWaves().catch(() => {});
        await pumpSubtasks().catch(() => {});
      } while (again && !stopped);
    })().finally(() => {
      pumping = null;
    });
    return pumping;
  }

  async function discover() {
    const ov = (await o.mu.readOverview()).data;
    for (const w of ov?.workstreams ?? []) {
      const graph = (await o.mu.readWorkstreamGraph(w.name)).data;
      if (!graph) continue;
      const blocked = new Set(graph.edges.filter((e) => e.kind === "blocks").map((e) => e.to));
      for (const n of graph.nodes) {
        if (n.kind !== "task" || n.status === "CLOSED" || !blocked.has(n.key)) continue;
        const d = (await o.mu.readTaskDetail(w.name, n.id)).data;
        if (d && subtaskSets(d.notes, graph, n.key).length > 0) watched.add(n.key);
      }
    }
  }

  async function precheck(s: SplitLaunchSpec): Promise<ActionResult | null> {
    const goal = (await o.mu.readTaskDetail(s.workstream, s.goal)).data;
    if (!goal) return fail("not_found", `cannot read goal ${s.workstream}/${s.goal}`);
    if (hasSet(goal.notes, s.label))
      return fail("conflict", `set ${s.label} already has a LAUNCH note on this goal`);
    return null;
  }

  async function launchWave(s: SplitLaunchSpec): Promise<ActionResult> {
    const ov = (await o.mu.readOverview()).data;
    if (!ov) return fail("substrate", "cannot read mu's delegate calls");
    if (
      ov.delegates.some(
        (r) => r.caller === o.caller && r.workstream === s.workstream && r.wave === s.label,
      )
    )
      return fail(
        "conflict",
        `wave ${s.label} already has calls from ${o.caller} in ${s.workstream}`,
      );
    const slot = `wave:${o.caller}/${s.workstream}/${s.label}`;
    const text = formatLaunch({
      set: s.label,
      kind: "wave",
      source: `task:${s.workstream}/${s.goal}`,
      checkout: { kind: "none" },
      slots: [slot],
    });
    const noted = await cli.taskNote(s.workstream, s.goal, text);
    if (!noted.ok)
      return { ...noted, message: `LAUNCH not written: ${noted.message ?? noted.code}` };
    const registered: string[] = [];
    for (const p of s.parts) {
      const callId = `${s.workstream}-${s.label}-${p.id}`;
      const r = await write(
        [
          "delegates",
          "register",
          callId,
          "-w",
          s.workstream,
          "--caller",
          o.caller,
          "--wave",
          s.label,
          "--record",
          `${s.workstream}/${s.goal}`,
          "--cwd",
          s.repo,
          "--label",
          p.id,
          "--text",
          "-",
          "--json",
        ],
        s.brief ? `${s.brief}\n\n${p.text}` : p.text,
      );
      if (!r.ok)
        return {
          ...r,
          message: `registered ${registered.length}/${s.parts.length}; ${callId}: ${r.message ?? r.code}`,
          data: { set: s.label, slot, registered },
        };
      registered.push(callId);
    }
    void pump();
    return { ok: true, code: "ok", data: { set: s.label, slot, registered, cap } };
  }

  async function launchSubtasks(s: SplitLaunchSpec): Promise<ActionResult> {
    const order = topoOrder(s.parts);
    if (!order) return fail("usage", "the parts' after edges form a cycle");
    const graph = (await o.mu.readWorkstreamGraph(s.workstream)).data;
    if (!graph) return fail("substrate", `cannot read workstream ${s.workstream}`);
    const taken = s.parts.filter((p) => graph.nodes.some((n) => n.id === p.id)).map((p) => p.id);
    if (taken.length)
      return fail("conflict", `task ids already in ${s.workstream}: ${taken.join(", ")}`);
    const root = await checkoutRoot(git, s.repo);
    if (!root) return fail("usage", `${s.repo} is not a git checkout`);
    const base = await revParse(git, root, s.base ?? "HEAD");
    if (!base) return fail("usage", `${s.base ?? "HEAD"} is not a commit in ${root}`);
    const goalKey = `${s.workstream}/${s.goal}`;
    const text = formatLaunch({
      set: s.label,
      kind: "subtasks",
      source: `task:${goalKey}`,
      checkout: { kind: "worktree", root, base },
      slots: s.parts.map((p) => `task:${s.workstream}/${p.id}`),
    });
    launching.add(goalKey);
    try {
      const noted = await cli.taskNote(s.workstream, s.goal, text);
      if (!noted.ok)
        return { ...noted, message: `LAUNCH not written: ${noted.message ?? noted.code}` };
      const added: string[] = [];
      for (const p of order) {
        const title = (p.text.trim().split("\n")[0] ?? p.id).trim();
        const args = [
          "task",
          "add",
          p.id,
          `--title=${title}`,
          "-w",
          s.workstream,
          "--blocks",
          s.goal,
        ];
        // The diamond is wired at add time (atomic with the task; rolls back on a cycle), in
        // dependency order, so a dependent part never exists without its edges.
        if (p.after?.length) args.push("--blocked-by", p.after.join(","));
        args.push("--note", "-", "--note-author", "mural", "--json");
        const r = await write(args, s.brief ? `${p.text.trim()}\n\n${s.brief}` : p.text.trim());
        if (!r.ok)
          return {
            ...r,
            message: `added ${added.length}/${s.parts.length}; ${p.id}: ${r.message ?? r.code}`,
            data: { set: s.label, added },
          };
        added.push(p.id);
      }
      watched.add(goalKey);
      return { ok: true, code: "ok", data: { set: s.label, added, root, base, cap } };
    } finally {
      launching.delete(goalKey);
      void pump();
    }
  }

  return {
    async launch(body) {
      const p = parseSplitLaunch(body);
      if (!p.ok) return fail("usage", p.message);
      const s = p.spec;
      if (stopped) return fail("refused", "mural is shutting down");
      if (s.mode === "wave" && !(await checkoutRoot(git, s.repo)))
        return fail("usage", `${s.repo} is not a git checkout`);
      return serial(`${s.workstream}/${s.goal}`, async () => {
        const bad = await precheck(s);
        if (bad) return bad;
        return s.mode === "wave" ? launchWave(s) : launchSubtasks(s);
      });
    },
    pump,
    async start() {
      await discover().catch(() => {});
      await pump();
      if (o.pollMs !== 0 && !stopped) {
        timer = setInterval(() => void pump(), o.pollMs ?? 5_000);
        timer.unref?.();
      }
    },
    status: () => ({
      cap,
      waves: { running: [...runs.keys()], errors: { ...runErrors } },
      subtasks: { spawning: [...spawns.keys()], errors: { ...spawnErrors }, watched: [...watched] },
    }),
    async stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      for (const ac of [...runs.values(), ...spawns.values()]) ac.abort();
      await Promise.allSettled([...children]);
      await pumping?.catch(() => {});
    },
  };
}
