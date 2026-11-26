import { useEffect, useState } from "react";
import type { MuralSnapshot } from "../../shared/types";

export const RECONNECT_PILL_MS = 2000;
export const SNAPSHOT_EVENT = "snapshot";

export interface SnapshotState {
  snapshot: MuralSnapshot | null;
  /** True once the stream has been down for more than RECONNECT_PILL_MS. */
  reconnecting: boolean;
}

type Source = Pick<EventSource, "addEventListener" | "close"> & {
  removeEventListener?: EventSource["removeEventListener"];
  onopen: ((e: Event) => void) | null;
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: Event) => void) | null;
};

/** Wires an EventSource to snapshot/reconnecting callbacks. Returns a disposer. */
export function subscribeSnapshots(
  es: Source,
  onSnapshot: (s: MuralSnapshot) => void,
  onReconnecting: (r: boolean) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const live = () => {
    clearTimeout(timer);
    timer = undefined;
    onReconnecting(false);
  };
  // The server sends named `event: snapshot` frames, which `onmessage` never sees.
  const onFrame = (e: MessageEvent) => {
    try {
      onSnapshot(JSON.parse(e.data) as MuralSnapshot);
      live();
    } catch {
      // malformed frame: keep last good snapshot
    }
  };
  es.addEventListener(SNAPSHOT_EVENT, onFrame as EventListener);
  es.onmessage = onFrame;
  es.onopen = live;
  es.onerror = () => {
    timer ??= setTimeout(() => onReconnecting(true), RECONNECT_PILL_MS);
  };
  return () => {
    clearTimeout(timer);
    es.removeEventListener?.(SNAPSHOT_EVENT, onFrame as EventListener);
    es.onopen = null;
    es.onmessage = null;
    es.onerror = null;
    es.close();
  };
}

/** Subscribes to /api/events (SSE). Releases the connection while the tab is hidden so background tabs cannot exhaust HTTP/1.1's 6-connection per-origin pool. */
export function useMuralSnapshot(url = "/api/events"): SnapshotState {
  const [snapshot, setSnapshot] = useState<MuralSnapshot | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let dispose: (() => void) | null = null;
    const connect = () => {
      if (dispose) return;
      dispose = subscribeSnapshots(new EventSource(url), setSnapshot, setReconnecting);
    };
    const disconnect = () => {
      dispose?.();
      dispose = null;
    };
    const sync = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") disconnect();
      else connect();
    };
    sync();
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", sync);
    return () => {
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", sync);
      disconnect();
    };
  }, [url]);

  return { snapshot, reconnecting };
}
