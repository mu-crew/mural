import { useEffect, useState } from "react";

export type Loaded<T> =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; data: T };

export function useJson<T>(url: string | null): Loaded<T> {
  const [r, setR] = useState<Loaded<T>>({ state: "loading" });
  useEffect(() => {
    if (!url) return;
    let live = true;
    setR({ state: "loading" });
    fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        return (await res.json()) as T;
      })
      .then((data) => live && setR({ state: "ok", data }))
      .catch(
        (e) =>
          live && setR({ state: "error", message: e instanceof Error ? e.message : String(e) }),
      );
    return () => {
      live = false;
    };
  }, [url]);
  return r;
}
