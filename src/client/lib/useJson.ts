import { useEffect, useRef, useState } from "react";

export type Loaded<T> =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; data: T };

/**
 * Fetch JSON from `url`. When `refreshKey` changes for the same `url`,
 * re-fetches silently in the background without flashing back to `loading`.
 */
export function useJson<T>(url: string | null, refreshKey?: string | number): Loaded<T> {
  const [r, setR] = useState<Loaded<T>>({ state: "loading" });
  const prevUrl = useRef<string | null>(null);
  useEffect(() => {
    void refreshKey;
    if (!url) return;
    const ctl = new AbortController();
    if (prevUrl.current !== url) {
      prevUrl.current = url;
      setR({ state: "loading" });
    }
    fetch(url, { signal: ctl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        return (await res.json()) as T;
      })
      .then((data) => !ctl.signal.aborted && setR({ state: "ok", data }))
      .catch(
        (e) =>
          !ctl.signal.aborted &&
          setR({ state: "error", message: e instanceof Error ? e.message : String(e) }),
      );
    return () => {
      ctl.abort();
    };
  }, [url, refreshKey]);
  return r;
}
