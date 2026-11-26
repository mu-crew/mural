// murmur-adapter: SDK-only (openStore readonly, status, glance, collect). No raw SQL.
import * as sdk from "@mu-crew/murmur";
import type { AdapterHealth } from "../../shared/types.js";

export const COLLECT_FLOOR_MS = 15_000;

type Store = ReturnType<typeof sdk.openStore>;

export interface MurmurDeps {
  openStore: (options: { readonly: boolean }) => Store;
  loadIdentity: typeof sdk.loadIdentity;
  status: typeof sdk.status;
  glance: typeof sdk.glance;
  collect: typeof sdk.collect;
  channel: sdk.Channel;
  StoreTooNewError: typeof sdk.StoreTooNewError;
  now: () => number;
}

export interface MurmurAdapter {
  readStatus(): { health: AdapterHealth; status: sdk.Status | null };
  readGlance(target: string, lines?: number): string | null;
  maybeCollect(active?: boolean): Promise<sdk.CollectResult[] | null>;
  health(): AdapterHealth;
  close(): void;
}

const defaults: MurmurDeps = {
  openStore: (o) => sdk.openStore(o),
  loadIdentity: sdk.loadIdentity,
  status: sdk.status,
  glance: sdk.glance,
  collect: sdk.collect,
  channel: sdk.ssh,
  StoreTooNewError: sdk.StoreTooNewError,
  now: () => Date.now(),
};

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI escapes
const ANSI_SGR = /\x1b\[[0-9;:]*m/g;
export const stripAnsi = (s: string): string => s.replace(ANSI_SGR, "");

export function createMurmurAdapter(overrides: Partial<MurmurDeps> = {}): MurmurAdapter {
  const d: MurmurDeps = { ...defaults, ...overrides };
  let store: Store | null = null;
  let lastHealth: AdapterHealth = { status: "ok" };
  let lastCollectAt = Number.NEGATIVE_INFINITY;
  let collecting: Promise<sdk.CollectResult[]> | null = null;

  const fail = (e: unknown): AdapterHealth => {
    if (e instanceof d.StoreTooNewError) {
      return { status: "version_mismatch", message: e.message };
    }
    const message = e instanceof Error ? e.message : String(e);
    return { status: "io_error", message };
  };

  // Opened once per server and reused; a failed open is retried on the next call.
  function ensureStore(): Store | null {
    if (store) return store;
    try {
      store = d.openStore({ readonly: true });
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

  function readStatus() {
    try {
      const identity = d.loadIdentity();
      if (!identity) {
        lastHealth = {
          status: "not_initialized",
          message: "no murmur identity; run `murmur init`",
        };
        return { health: lastHealth, status: null };
      }
      const s = ensureStore();
      if (!s) return { health: lastHealth, status: null };
      const status = d.status(s, identity, d.now());
      lastHealth = { status: "ok" };
      return { health: lastHealth, status };
    } catch (e) {
      lastHealth = fail(e);
      return { health: lastHealth, status: null };
    }
  }

  return {
    readStatus,
    readGlance(target, lines) {
      const { status } = readStatus();
      const s = store;
      if (!status || !s) return null;
      const pane = status.panes.find((p) => p.pane === target);
      if (!pane) return null;
      try {
        const out = d.glance(s, pane, lines);
        return out === null ? null : stripAnsi(out);
      } catch (e) {
        lastHealth = fail(e);
        return null;
      }
    },
    async maybeCollect(active = true) {
      const s = store;
      if (!active || !s || collecting) return null;
      const now = d.now();
      if (now - lastCollectAt < COLLECT_FLOOR_MS) return null;
      lastCollectAt = now;
      collecting = d.collect(s, d.channel, now);
      try {
        return await collecting;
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
