// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingPanel, useGoalLanding } from "../src/client/components/LandingPanel";

/** LandingPanel over its own landing read, as GoalBody wires it. */
function Panel(p: Omit<React.ComponentProps<typeof LandingPanel>, "landing">) {
  return <LandingPanel {...p} landing={useGoalLanding(p.workstream, p.id)} />;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class MemStorage {
  #m = new Map<string, string>();
  getItem(k: string) {
    return this.#m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.#m.set(k, String(v));
  }
}
Object.defineProperty(globalThis, "localStorage", { value: new MemStorage(), configurable: true });

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});

async function mount(post?: never) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(<Panel workstream="w" id="g" brushed="w/a" post={post} />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}
const key = (k: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
const type = (label: string, value: string) =>
  act(async () => {
    const el = document.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const unitEl = (k: string) => document.querySelector(`[data-landing-unit="${k}"]`) as HTMLElement;

const landing = {
  units: [
    { key: "w/a", title: "a", rung: "landed", solid: true, label: "landed (main)", tip: "abc" },
    { key: "w/b", title: "b", rung: "patch-matched", solid: false, label: "patch-matched (main)" },
    {
      key: "w/c",
      title: "c",
      rung: "unverified",
      solid: false,
      label: "closed (mu) · landing unverified",
    },
  ],
  detached: [],
  guard: { ok: false, reasons: ["required blocker w/m is closed as rejected"] },
};

describe("LandingPanel", () => {
  it("draws solid only for verified rungs and states the guard refusal", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(landing)));
    await mount();
    expect(unitEl("w/a").className).toContain("border-emerald");
    expect(unitEl("w/b").className).toContain("border-dashed");
    expect(unitEl("w/c").className).toContain("border-dashed");
    expect(unitEl("w/c").textContent).toContain("landing unverified");
    expect(document.querySelector("[data-close-refused]")?.textContent).toContain(
      "client-side guard",
    );
    await key("C");
    expect(document.querySelector("[data-write-modal=close]")).not.toBeNull();
    expect(document.querySelector("[data-write-modal=close] [data-submit]")).toBeNull();
  });

  it("no selected target shows landing unknown; the server's guard decides C", async () => {
    const refused = {
      target: null,
      units: [],
      detached: [],
      guard: { ok: false, reasons: ["landing unknown: no repo / target ref selected"] },
    };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(refused)));
    await mount();
    expect(document.querySelector("[data-landing-target]")?.textContent).toContain(
      "landing unknown",
    );
    await key("C");
    expect(document.querySelector("[data-write-modal=close]")?.textContent).toContain(
      "landing unknown",
    );
    expect(document.querySelector("[data-write-modal=close] [data-submit]")).toBeNull();
  });

  it("never overrides a server guard.ok: a no-code goal with no target can close", async () => {
    const noCode = { target: null, units: [], merges: [], detached: [], guard: { ok: true } };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(noCode)));
    await mount();
    expect(document.querySelector("[data-landing] [data-close-refused]")).toBeNull();
    await key("C");
    expect(document.querySelector("[data-write-modal=close] [data-close-refused]")).toBeNull();
    expect(document.querySelector("[data-write-modal=close] [data-submit]")).not.toBeNull();
  });

  it("unreadable landing evidence blocks C; a server-selected target is shown and allows it", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    await mount();
    await key("C");
    expect(document.querySelector("[data-write-modal=close] [data-submit]")).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    const ok = {
      target: { repo: "/r", ref: "main", source: "worktree" },
      units: [],
      detached: [],
      guard: { ok: true },
    };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(ok)));
    await mount();
    expect(document.querySelector("[data-landing-target]")?.textContent).toContain("/r:main");
    await key("C");
    expect(document.querySelector("[data-write-modal=close] [data-submit]")).not.toBeNull();
  });

  it("L opens the attest dialog and a refusal is shown", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(landing)));
    const post = vi.fn(async () => ({ ok: false, code: "refused", message: "not an ancestor" }));
    await mount(post as never);
    await key("L");
    await type("Repo", "/r");
    await type("Target ref", "main");
    await type("Landed sha", "abcdef1");
    await act(async () => {
      (document.querySelector("[data-write-modal=attest] [data-submit]") as HTMLElement).click();
    });
    expect(post).toHaveBeenCalledWith(
      "attest-landed",
      expect.objectContaining({ task: "a", landed_sha: "abcdef1", source_sha: "abc" }),
    );
    expect(document.querySelector("[data-write-modal=attest]")?.textContent).toContain(
      "not an ancestor",
    );
  });
});
