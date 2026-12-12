import { useEffect, useState } from "react";
import type { ConversationTree, RunningTool, SessionStreamEvent } from "../../shared/types";

export const SESSION_EVENT = "session";

export interface LiveSession {
  tree: ConversationTree | null;
  runningTool: RunningTool | undefined;
  connected: boolean;
  /** Epoch ms of the last event; resyncs the running-tool timer. */
  receivedAt: number;
}

type Source = Pick<EventSource, "addEventListener" | "removeEventListener" | "close"> & {
  onopen: ((e: Event) => void) | null;
  onerror: ((e: Event) => void) | null;
};

/** Wires a per-session EventSource to callbacks (`event: session`). Returns a disposer. */
export function subscribeSession(
  es: Source,
  onEvent: (ev: SessionStreamEvent) => void,
  onConnected: (connected: boolean) => void,
): () => void {
  const onFrame = (e: MessageEvent) => {
    try {
      onEvent(JSON.parse(e.data) as SessionStreamEvent);
      onConnected(true);
    } catch {
      // malformed frame: keep last good tree
    }
  };
  es.addEventListener(SESSION_EVENT, onFrame as EventListener);
  es.onopen = () => onConnected(true);
  es.onerror = () => onConnected(false);
  return () => {
    es.removeEventListener(SESSION_EVENT, onFrame as EventListener);
    es.onopen = null;
    es.onerror = null;
    es.close();
  };
}

export const sessionEventsUrl = (key: string) => `/api/sessions/${encodeURIComponent(key)}/events`;

/** Live `ConversationTree` + running tool for one session; closes the stream on unmount or when tab is hidden. */
export function useLiveSession(sessionKey: string, enabled = true): LiveSession {
  const [state, setState] = useState<LiveSession>({
    tree: null,
    runningTool: undefined,
    connected: false,
    receivedAt: 0,
  });
  useEffect(() => {
    setState({ tree: null, runningTool: undefined, connected: false, receivedAt: 0 });
    if (!enabled || typeof EventSource === "undefined") return;
    let dispose: (() => void) | null = null;
    const connect = () => {
      if (dispose) return;
      dispose = subscribeSession(
        new EventSource(sessionEventsUrl(sessionKey)),
        (ev) =>
          setState((s) => ({
            ...s,
            tree: ev.tree,
            runningTool: ev.runningTool,
            receivedAt: Date.now(),
          })),
        (connected) => setState((s) => (s.connected === connected ? s : { ...s, connected })),
      );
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
  }, [sessionKey, enabled]);
  return state;
}
