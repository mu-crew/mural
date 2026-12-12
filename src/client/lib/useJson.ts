import { useEffect, useState } from "react";
import type { WorkstreamSummary } from "../../shared/types";

/**
 * A refresh key over every workstream's latestSeq: it moves when mu moves anywhere. Views whose
 * data spans workstreams (a Goal's waves, delegates and close records live in scratch and other
 * workstreams) key on this, not on their own workstream's seq.
 */
export function muSeqKey(workstreams: readonly WorkstreamSummary[] | undefined): string {
  return (workstreams ?? [])
    .map((w) => `${w.name}:${w.latestSeq}`)
    .sort()
    .join(",");
}

export type Loaded<T> =
  | { state: "loading" }
  | { state: "error"; message: string; status?: number }
  | { state: "ok"; data: T };

/**
 * Fetch JSON from `url`. Results are tied to the URL they came from, so a previous URL's
 * error or data never leaks into the next one (and `url = null` reads as loading).
 * When `refreshKey` changes for the same `url`, re-fetches silently: no flash back to
 * `loading`, and a failed background refresh keeps the last good data.
 */
export function useJson<T>(url: string | null, refreshKey?: string | number): Loaded<T> {
  const [r, setR] = useState<{ url: string; loaded: Loaded<T> } | null>(null);
  useEffect(() => {
    void refreshKey;
    if (!url) {
      // Forget the last result: re-picking the same URL later must load, not replay it.
      setR(null);
      return;
    }
    const ctl = new AbortController();
    fetch(url, { signal: ctl.signal })
      .then(async (res) => {
        if (!res.ok) {
          const err = new Error(`${res.status} ${res.statusText}`) as Error & { status?: number };
          err.status = res.status;
          throw err;
        }
        return (await res.json()) as T;
      })
      .then((data) => {
        if (!ctl.signal.aborted) setR({ url, loaded: { state: "ok", data } });
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        const status = (e as { status?: number }).status;
        const error: Loaded<T> = {
          state: "error",
          message: e instanceof Error ? e.message : String(e),
          ...(status !== undefined ? { status } : {}),
        };
        // Background refresh of the same URL: keep showing the last good data.
        setR((prev) =>
          prev?.url === url && prev.loaded.state === "ok" ? prev : { url, loaded: error },
        );
      });
    return () => {
      ctl.abort();
    };
  }, [url, refreshKey]);
  if (!url || r?.url !== url) return { state: "loading" };
  return r.loaded;
}
