import { useEffect, useState } from "react";

export type Loaded<T> =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; data: T };

export function useJson<T>(url: string | null): Loaded<T> {
  const [r, setR] = useState<Loaded<T>>({ state: "loading" });
  useEffect(() => {
    if (!url) return;
    const ctl = new AbortController();
    setR({ state: "loading" });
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
  }, [url]);
  return r;
}
