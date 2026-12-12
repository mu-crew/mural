// @vitest-environment happy-dom
import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { useDismiss, useEscapeCapture } from "../src/client/lib/useEscapeCapture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const esc = () =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });

function Layer({ name, open, close }: { name: string; open: boolean; close: () => void }) {
  useEscapeCapture(open, close);
  return open ? <div data-layer={name} /> : null;
}

function Popup({ open, close }: { open: boolean; close: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useDismiss(open, root, close);
  return open ? <div ref={root} data-popup /> : null;
}

let set: (s: { a: boolean; b: boolean }) => void = () => {};
function Harness() {
  const [s, setS] = useState({ a: false, b: false });
  set = setS;
  return (
    <>
      <Layer name="a" open={s.a} close={() => setS((x) => ({ ...x, a: false }))} />
      <Layer name="b" open={s.b} close={() => setS((x) => ({ ...x, b: false }))} />
    </>
  );
}

describe("escape stack", () => {
  it("Esc closes the most recently opened layer first, and App never sees it", async () => {
    let appSaw = 0;
    const appEsc = (e: KeyboardEvent) => e.key === "Escape" && appSaw++;
    window.addEventListener("keydown", appEsc);
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(<Harness />));
    await act(async () => set({ a: true, b: false })); // a opened first (e.g. branch popup)
    await act(async () => set({ a: true, b: true })); // b opened on top (e.g. ⌘K)
    await esc();
    expect([
      !!el.querySelector('[data-layer="a"]'),
      !!el.querySelector('[data-layer="b"]'),
    ]).toEqual([true, false]);
    await esc();
    expect(el.querySelector("[data-layer]")).toBeNull();
    expect(appSaw).toBe(0);
    await esc(); // nothing open: App handles Esc again
    expect(appSaw).toBe(1);
    window.removeEventListener("keydown", appEsc);
    await act(async () => root.unmount());
  });

  it("useDismiss closes on an outside pointerdown, not an inside one", async () => {
    let open = true;
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    const render = () =>
      act(async () =>
        root.render(
          <Popup
            open={open}
            close={() => {
              open = false;
            }}
          />,
        ),
      );
    await render();
    const inside = el.querySelector("[data-popup]") as HTMLElement;
    await act(async () => {
      inside.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(open).toBe(true);
    await act(async () => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(open).toBe(false);
    await act(async () => root.unmount());
    el.remove();
  });
});
