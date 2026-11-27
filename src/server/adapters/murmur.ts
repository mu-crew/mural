// murmur-adapter: SDK reads through a read-only store (version check, glance); no raw SQL.
// Anything that may write goes through the murmur CLI: `murmur status --json --cached` (its
// local read syncs pane bookkeeping; --cached never reaches a peer) and `murmur collect`. No
// writable SDK handle, and no in-process `loadIdentity` (it can migrate a legacy identity):
// the CLI reports an uninitialised node itself. Interim until murmur ships a pure read
// (docs/upstream-asks.md #5).
import { execFile } from "node:child_process";
import * as sdk from "@mu-crew/murmur";
import type { AdapterHealth } from "../../shared/types.js";
import { buildEnv } from "../actions.js";
import { keepSgrOnly } from "./session/glance.js";

export const COLLECT_FLOOR_MS = 15_000;

type Store = ReturnType<typeof sdk.openStore>;

export interface MurmurDeps {
  openStore: () => Store;
  /** One local status read out of process; default `murmur status --json`. */
  runStatus: () => Promise<sdk.Status>;
  glance: typeof sdk.glance;
  /** Runs one collection pass out of process; default `murmur collect --quiet --floored`. */
  runCollect: () => Promise<void>;
  StoreTooNewError: typeof sdk.StoreTooNewError;
  now: () => number;
}

/** Murmur 3.0 pane identity; a bare `%N` is only unique within one tmux server. */
export type GlanceTarget = Pick<sdk.PaneView, "host_id" | "server" | "pane">;

const sameServer = (a: sdk.PaneView["server"], b: sdk.PaneView["server"]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export interface MurmurAdapter {
  readStatus(): Promise<{ health: AdapterHealth; status: sdk.Status | null }>;
  readGlance(target: GlanceTarget, lines?: number): string | null;
  /** Resolves true when a collect ran, null when skipped (inactive, floored, or in flight). */
  maybeCollect(active?: boolean): Promise<true | null>;
  health(): AdapterHealth;
  close(): void;
}

const defaults: MurmurDeps = {
  openStore: () => sdk.openStore({ readonly: true }),
  runStatus: () =>
    new Promise<sdk.Status>((resolve, reject) => {
      execFile(
        "murmur",
        ["status", "--json", "--cached"],
        { timeout: 10_000, maxBuffer: 32 * 1024 * 1024, encoding: "utf8", env: buildEnv() },
        (err, stdout, stderr) => {
          if (err) {
            const out = `${stdout ?? ""}${stderr ?? ""}`.trim();
            // murmur exits 4 on a store from a newer murmur (src/cli-main.ts `tooNew`).
            if ((err as { code?: unknown }).code === 4)
              return reject(Object.assign(new Error(out), { code: "MURMUR_STORE_TOO_NEW" }));
            return reject(
              /not initiali[sz]ed/i.test(out)
                ? Object.assign(new Error(out), { code: "MURMUR_NOT_INITIALIZED" })
                : err,
            );
          }
          try {
            resolve(JSON.parse(stdout) as sdk.Status);
          } catch (e) {
            reject(e);
          }
        },
      );
    }),
  glance: sdk.glance,
  runCollect: () =>
    new Promise<void>((resolve, reject) => {
      execFile(
        "murmur",
        ["collect", "--quiet", "--floored"],
        { timeout: 60_000, env: buildEnv() },
        (err) => (err ? reject(err) : resolve()),
      );
    }),
  StoreTooNewError: sdk.StoreTooNewError,
  now: () => Date.now(),
};

export function createMurmurAdapter(overrides: Partial<MurmurDeps> = {}): MurmurAdapter {
  const d: MurmurDeps = { ...defaults, ...overrides };
  let store: Store | null = null;
  let lastStatus: sdk.Status | null = null;
  let lastHealth: AdapterHealth = { status: "ok" };
  let lastCollectAt = Number.NEGATIVE_INFINITY;
  let collecting: Promise<void> | null = null;

  const fail = (e: unknown): AdapterHealth => {
    if (e instanceof d.StoreTooNewError) {
      return { status: "version_mismatch", message: e.message };
    }
    const message = e instanceof Error ? e.message : String(e);
    return { status: "io_error", message };
  };

  // Read-only, opened once and reused (version check + glance). murmur 3.0's in-process
  // `localStatus` would `syncLocal` (a write), so status comes from the CLI instead.
  function ensureStore(): Store | null {
    if (store) return store;
    try {
      store = d.openStore();
      return store;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException | null)?.code;
      lastHealth =
        code === "ENOENT" || code === "SQLITE_CANTOPEN"
          ? { status: "not_initialized", message: "murmur store not found; run `murmur init`" }
          : fail(e);
      return null;
    }
  }

  async function readStatus(): Promise<{ health: AdapterHealth; status: sdk.Status | null }> {
    try {
      // The CLI first: on a fresh `murmur init` it creates the store (or reports "not
      // initialised"); the read-only store is then opened for the version check and glance.
      const status = await d.runStatus();
      const s = ensureStore();
      if (!s && lastHealth.status === "version_mismatch") {
        lastStatus = null;
        return { health: lastHealth, status: null };
      }
      lastStatus = status;
      lastHealth = { status: "ok" };
      return { health: lastHealth, status };
    } catch (e) {
      lastHealth =
        (e as { code?: string }).code === "MURMUR_NOT_INITIALIZED"
          ? { status: "not_initialized", message: "murmur is not initialised; run `murmur init`" }
          : (e as { code?: string }).code === "MURMUR_STORE_TOO_NEW"
            ? { status: "version_mismatch", message: (e as Error).message }
            : fail(e);
      lastStatus = null;
      // Drop a possibly broken handle so the next tick reopens cleanly.
      const broken = store as (Store & { close?: () => void }) | null;
      store = null;
      try {
        broken?.close?.();
      } catch {
        // already unusable
      }
      return { health: lastHealth, status: null };
    }
  }

  return {
    readStatus,
    readGlance(target, lines) {
      const status = lastStatus;
      const s = store;
      if (!status || !s) return null;
      const pane = status.panes.find(
        (p) =>
          p.host_id === target.host_id &&
          p.pane === target.pane &&
          sameServer(p.server, target.server),
      );
      if (!pane) return null;
      try {
        const out = d.glance(s, pane, lines);
        return out === null ? null : keepSgrOnly(out);
      } catch (e) {
        lastHealth = fail(e);
        return null;
      }
    },
    async maybeCollect(active = true) {
      if (!active || !store || collecting) return null;
      const now = d.now();
      if (now - lastCollectAt < COLLECT_FLOOR_MS) return null;
      lastCollectAt = now;
      collecting = d.runCollect();
      try {
        await collecting;
        return true;
      } catch (e) {
        lastHealth = fail(e);
        return null;
      } finally {
        collecting = null;
      }
    },
    health: () => lastHealth,
    close() {
      const s = store as (Store & { close?: () => void }) | null;
      store = null;
      s?.close?.();
    },
  };
}
