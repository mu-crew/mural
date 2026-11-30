// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// S4d: LandingPanel draws a verified typed LandingReceipt solid and a legacy LANDED [v1] note
// on a typed-records DB dashed, and says which evidence each badge rests on.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingPanel, useGoalLanding } from "../src/client/components/LandingPanel";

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

function Panel() {
  return <LandingPanel workstream="w" id="g" brushed="w/a" landing={useGoalLanding("w", "g")} />;
}

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.unstubAllGlobals();
});

const RID = "ab12cd34ef56".padEnd(64, "0");
const landing = {
  target: { repo: "/r", ref: "main", source: "explicit" },
  units: [
    {
      key: "w/a",
      title: "a",
      rung: "attested",
      solid: true,
      label: "landed (attested receipt, main)",
      evidence: "receipt",
      receipt: { id: RID, mode: "attested" },
    },
    {
      key: "w/b",
      title: "b",
      rung: "attested",
      solid: false,
      label: "legacy LANDED note (main) · no typed receipt",
      evidence: "legacy-note",
      why: "a legacy LANDED [v1] note is not a typed landing receipt",
    },
  ],
  detached: [],
  guard: { ok: false, reasons: ["merge task w/b: landing unknown"] },
};

describe("S4d LandingPanel evidence", () => {
  it("solid badge for a verified receipt, dashed for a legacy note in typed mode", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(landing)));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root?.render(<Panel />));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const a = document.querySelector('[data-landing-unit="w/a"]') as HTMLElement;
    const b = document.querySelector('[data-landing-unit="w/b"]') as HTMLElement;
    expect(a.className).toContain("border-emerald");
    expect(a.className).not.toContain("border-dashed");
    expect(a.dataset.evidence).toBe("receipt");
    expect(a.title).toContain(`receipt ${RID.slice(0, 12)}`);
    expect(a.querySelector("[data-evidence-tag]")?.textContent).toBe("receipt");
    expect(b.className).toContain("border-dashed");
    expect(b.dataset.evidence).toBe("legacy-note");
    expect(b.querySelector("[data-evidence-tag]")?.textContent).toBe("legacy note");
  });
});
