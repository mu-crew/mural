// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Loaded, useJson } from "../src/client/lib/useJson";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let seen: Loaded<{ v: string }>[] = [];
function Probe({ url, k }: { url: string | null; k?: number }) {
  seen.push(useJson<{ v: string }>(url, k));
  return null;
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

afterEach(() => {
  vi.unstubAllGlobals();
  seen = [];
});

describe("useJson", () => {
  it("never leaks a previous URL's error into the next URL or into null", async () => {
    const status: Record<string, number> = { "/a": 404, "/b": 200 };
    vi.stubGlobal(
      "fetch",
      async (u: string) => new Response(JSON.stringify({ v: u }), { status: status[u] ?? 500 }),
    );
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Probe url="/a" />));
    await settle();
    expect(seen.at(-1)).toMatchObject({ state: "error", status: 404 });

    await act(async () => root.render(<Probe url={null} />));
    expect(seen.at(-1)).toEqual({ state: "loading" });

    seen = [];
    await act(async () => root.render(<Probe url="/b" />));
    // The very first render for /b must not see /a's error (the old lockout).
    expect(seen[0]).toEqual({ state: "loading" });
    await settle();
    expect(seen.at(-1)).toEqual({ state: "ok", data: { v: "/b" } });

    // Re-picking /a after it recovers loads it again instead of replaying the old 404.
    status["/a"] = 200;
    seen = [];
    await act(async () => root.render(<Probe url="/a" />));
    expect(seen[0]).toEqual({ state: "loading" });
    await settle();
    expect(seen.at(-1)).toEqual({ state: "ok", data: { v: "/a" } });
    await act(async () => root.unmount());
  });

  it("re-picking the SAME url after null never replays its old error (goal pin case)", async () => {
    const status: Record<string, number> = { "/a": 404 };
    vi.stubGlobal(
      "fetch",
      async (u: string) => new Response(JSON.stringify({ v: u }), { status: status[u] ?? 500 }),
    );
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Probe url="/a" />));
    await settle();
    expect(seen.at(-1)).toMatchObject({ state: "error", status: 404 });
    await act(async () => root.render(<Probe url={null} />));
    status["/a"] = 200;
    seen = [];
    await act(async () => root.render(<Probe url="/a" />));
    expect(seen[0]).toEqual({ state: "loading" });
    await settle();
    expect(seen.at(-1)).toEqual({ state: "ok", data: { v: "/a" } });
    await act(async () => root.unmount());
  });

  it("keeps the last good data when a background refresh fails", async () => {
    let fail = false;
    vi.stubGlobal("fetch", async () =>
      fail ? new Response("x", { status: 503 }) : new Response(JSON.stringify({ v: "ok" })),
    );
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Probe url="/t" k={1} />));
    await settle();
    expect(seen.at(-1)).toEqual({ state: "ok", data: { v: "ok" } });
    fail = true;
    await act(async () => root.render(<Probe url="/t" k={2} />));
    await settle();
    expect(seen.at(-1)).toEqual({ state: "ok", data: { v: "ok" } });
    await act(async () => root.unmount());
  });
});
