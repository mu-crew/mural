// murmur-adapter: every read is in process through the SDK on a read-only store (version
// check, status, glance); no raw SQL, no writable SDK handle. Status is murmur 3.1's pure
// `readStatus` (`peekLocal`: the tmux / Rex collectors plus the recorded ages, nothing synced,
// cached or migrated; docs/upstream-asks.md #5). The one write, `murmur collect`, stays on the
// CLI: its local read is what records sightings and crashes, and it creates or upgrades the
// store on a fresh `murmur init` / after a murmur upgrade.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as sdk from "@mu-crew/murmur";
import type { AdapterHealth } from "../../shared/types.js";
import { buildEnv } from "../actions.js";
import { keepSgrOnly } from "./session/glance.js";

export const COLLECT_FLOOR_MS = 15_000;

type Store = ReturnType<typeof sdk.openStore>;

/**
 * This node's identity, or null when it has none. `loadIdentity` alone would migrate a
 * legacy (murmur2) identity into place when identity.json is missing; that is a write, so
 * it is only called once the file exists (then it is a plain read). UPSTREAM GAP (murmur):
 * no pure identity read; see docs/upstream-asks.md #5.
 */
export function readIdentity(): sdk.NodeIdentity | null {
  return existsSync(join(sdk.stateDir(), "identity.json")) ? sdk.loadIdentity() : null;
}

export interface MurmurDeps {
  openStore: () => Store;
  readIdentity: () => sdk.NodeIdentity | null;
  /** The pure status read; default `sdk.readStatus` (never writes, never reaches a peer). */
  readStatus: (store: Store, identity: sdk.NodeIdentity, now: number) => Promise<sdk.ReadStatus>;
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
  readStatus(): Promise<{ health: AdapterHealth; status: sdk.ReadStatus | null }>;
  readGlance(target: GlanceTarget, lines?: number): string | null;
  /** Resolves true when a collect ran, null when skipped (inactive, floored, or in flight). */
  maybeCollect(active?: boolean): Promise<true | null>;
  health(): AdapterHealth;
  close(): void;
}

const defaults: MurmurDeps = {
  openStore: () => sdk.openStore({ readonly: true }),
  readIdentity,
  readStatus: (store, identity, now) => sdk.readStatus(store, identity, now),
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
  let identity: sdk.NodeIdentity | null = null;
  let lastStatus: sdk.ReadStatus | null = null;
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

  const dropStore = () => {
    const broken = store as (Store & { close?: () => void }) | null;
    store = null;
    try {
      broken?.close?.();
    } catch {
      // already unusable
    }
  };

  async function readStatus(): Promise<{ health: AdapterHealth; status: sdk.ReadStatus | null }> {
    lastStatus = null;
    try {
      identity = d.readIdentity();
      if (!identity) {
        lastHealth = {
          status: "not_initialized",
          message: "murmur is not initialised; run `murmur init`",
        };
        return { health: lastHealth, status: null };
      }
      if (!store) {
        try {
          // Read-only, opened once and reused: no migration, no reset, no journal change.
          store = d.openStore();
        } catch (e) {
          const code = (e as NodeJS.ErrnoException | null)?.code;
          lastHealth =
            code === "ENOENT" || code === "SQLITE_CANTOPEN"
              ? {
                  status: "not_initialized",
                  message: "murmur store not created yet; the next `murmur collect` creates it",
                }
              : fail(e);
          return { health: lastHealth, status: null };
        }
      }
      lastStatus = await d.readStatus(store, identity, d.now());
      lastHealth = { status: "ok" };
      return { health: lastHealth, status: lastStatus };
    } catch (e) {
      lastHealth = fail(e);
      // Drop a possibly broken handle so the next tick reopens cleanly.
      dropStore();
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
      // The CLI creates a missing store and upgrades an older one; it cannot help a node
      // with no identity or a store from a newer murmur.
      if (!active || !identity || lastHealth.status === "version_mismatch" || collecting)
        return null;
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
