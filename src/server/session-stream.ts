// Per-session live stream behind `GET /api/sessions/:key/events`.
// Local JSONL: fs.watch (250ms debounce) + 1s stat safety poll. pane_only: 1s glance poll.
// Everything is ref-counted per session key and torn down at 0 subscribers.
import { type FSWatcher, watch } from "node:fs";
import { stat } from "node:fs/promises";
import type { SessionStreamEvent } from "../shared/types.js";
import type { Projector } from "./projector.js";

export interface SessionStreamOptions {
  projector: Pick<Projector, "liveSession" | "getRunningTool">;
  debounceMs?: number;
  pollMs?: number;
  glanceMs?: number;
  /** Test seam. */
  watch?: typeof watch;
}

export interface SessionStreams {
  /** null = unknown session. The listener gets the current event first, then each change. */
  subscribe(key: string, listener: (e: SessionStreamEvent) => void): Promise<(() => void) | null>;
  /** Live watchers + timers across all sessions (0 when idle). */
  resourceCount(): number;
  /** Tear down every session stream (server shutdown). */
  close(): void;
}

interface Entry {
  subs: Set<(e: SessionStreamEvent) => void>;
  closed: boolean;
  last?: SessionStreamEvent;
  sig: string;
  ready: Promise<boolean>;
  cleanups: (() => void)[];
}

const sigOf = (e: SessionStreamEvent) =>
  JSON.stringify({
    t: e.tree,
    r: e.runningTool && { n: e.runningTool.name, s: e.runningTool.since },
  });

const sigOfTool = (t?: { name: string; since: number }) => (t ? `${t.name}:${t.since}` : "");

export function createSessionStreams(o: SessionStreamOptions): SessionStreams {
  const debounceMs = o.debounceMs ?? 250;
  const pollMs = o.pollMs ?? 1000;
  const glanceMs = o.glanceMs ?? 1000;
  const doWatch = o.watch ?? watch;
  const entries = new Map<string, Entry>();
  let resources = 0;

  function track(e: Entry, undo: () => void) {
    resources++;
    let done = false;
    e.cleanups.push(() => {
      if (done) return;
      done = true;
      resources--;
      undo();
    });
  }

  function teardown(key: string, e: Entry) {
    e.closed = true;
    for (const c of e.cleanups.splice(0)) c();
    if (entries.get(key) === e) entries.delete(key);
  }

  async function init(key: string, e: Entry): Promise<boolean> {
    let first: Awaited<ReturnType<Projector["liveSession"]>>;
    try {
      first = await o.projector.liveSession(key);
    } catch {
      teardown(key, e);
      return false;
    }
    if (!first.ok) {
      teardown(key, e);
      return false;
    }
    if (e.closed) return true;
    const { tree, sessionFile } = first.data;
    const push = (d: {
      tree: SessionStreamEvent["tree"];
      runningTool?: SessionStreamEvent["runningTool"];
    }) => {
      const ev: SessionStreamEvent = {
        tree: d.tree,
        ...(d.runningTool ? { runningTool: d.runningTool } : {}),
      };
      const sig = sigOf(ev);
      if (sig === e.sig && e.last) return;
      e.sig = sig;
      e.last = ev;
      for (const l of [...e.subs]) l(ev);
    };
    let busy = false;
    let again = false;
    const refresh = async () => {
      if (e.closed) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        do {
          again = false;
          const r = await o.projector.liveSession(key, { refresh: true });
          if (e.closed) return;
          if (r.ok) push(r.data);
        } while (again);
      } catch {
        // transient read failure: next trigger retries
      } finally {
        busy = false;
      }
    };
    push(first.data);

    if (sessionFile) {
      let deb: ReturnType<typeof setTimeout> | null = null;
      const kick = () => {
        if (e.closed) return;
        if (deb) clearTimeout(deb);
        deb = setTimeout(() => {
          deb = null;
          void refresh();
        }, debounceMs);
      };
      track(e, () => {
        if (deb) clearTimeout(deb);
      });
      try {
        const w: FSWatcher = doWatch(sessionFile, { persistent: false }, kick);
        w.on("error", () => {});
        track(e, () => w.close());
      } catch {
        // missing file: the stat poll below picks it up
      }
      let statSig = "";
      let toolSig = sigOfTool(first.data.runningTool);
      const poll = async () => {
        if (e.closed) return;
        const s = await stat(sessionFile).catch(() => null);
        if (e.closed) return;
        const sig = s ? `${s.size}:${s.mtimeMs}` : "missing";
        // The running tool changes without the JSONL changing (start/clear are mu state).
        const tool = await o.projector.getRunningTool(key).catch(() => undefined);
        if (e.closed) return;
        const ts = sigOfTool(tool);
        const toolChanged = ts !== toolSig;
        toolSig = ts;
        // First poll only sets the baseline; a write landing between the initial read and
        // that async stat would be absorbed into it, so re-read once (deduped by sig).
        if (!statSig || sig !== statSig || toolChanged) kick();
        statSig = sig;
      };
      void poll();
      const t = setInterval(() => void poll(), pollMs);
      track(e, () => clearInterval(t));
    }
    if (tree.capability === "pane_only") {
      const t = setInterval(() => void refresh(), glanceMs);
      track(e, () => clearInterval(t));
    }
    return true;
  }

  return {
    async subscribe(key, listener) {
      let e = entries.get(key);
      if (!e) {
        const created: Entry = {
          subs: new Set(),
          closed: false,
          sig: "",
          ready: Promise.resolve(false),
          cleanups: [],
        };
        created.subs.add(listener);
        created.ready = init(key, created);
        entries.set(key, created);
        e = created;
      } else {
        e.subs.add(listener);
        if (e.last) listener(e.last); // late joiner; pending entries deliver via push()
      }
      const entry = e;
      const unsub = () => {
        if (!entry.subs.delete(listener)) return;
        if (entry.subs.size === 0) teardown(key, entry);
      };
      if (!(await entry.ready)) {
        entry.subs.delete(listener);
        return null;
      }
      return unsub;
    },
    resourceCount: () => resources,
    close() {
      for (const [key, e] of [...entries]) {
        e.subs.clear();
        teardown(key, e);
      }
    },
  };
}
