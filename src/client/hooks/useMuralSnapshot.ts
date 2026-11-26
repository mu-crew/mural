import { useEffect, useState } from "react";
import type { MuralSnapshot } from "../../shared/types";

export const RECONNECT_PILL_MS = 2000;

export interface SnapshotState {
  snapshot: MuralSnapshot | null;
  /** True once the stream has been down for more than RECONNECT_PILL_MS. */
  reconnecting: boolean;
}

/** Subscribes to /api/events (SSE). EventSource auto-reconnects; we only surface the pill. */
export function useMuralSnapshot(url = "/api/events"): SnapshotState {
  const [snapshot, setSnapshot] = useState<MuralSnapshot | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    const es = new EventSource(url);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const live = () => {
      clearTimeout(timer);
      timer = undefined;
      setReconnecting(false);
    };
    es.onopen = live;
    es.onmessage = (e) => {
      try {
        setSnapshot(JSON.parse(e.data) as MuralSnapshot);
        live();
      } catch {
        // malformed frame: keep last good snapshot
      }
    };
    es.onerror = () => {
      timer ??= setTimeout(() => setReconnecting(true), RECONNECT_PILL_MS);
    };
    return () => {
      clearTimeout(timer);
      es.close();
    };
  }, [url]);

  return { snapshot, reconnecting };
}
