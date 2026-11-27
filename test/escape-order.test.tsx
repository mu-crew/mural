// @vitest-environment happy-dom
// Own file on purpose: the module must be fresh, with no layer ever opened before the view's
// listener registers (the capture-order bug only shows on a first layer).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { useEscapeCapture } from "../src/client/lib/useEscapeCapture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const esc = () =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });

function Layer({ name, open, close }: { name: string; open: boolean; close: () => void }) {
  useEscapeCapture(open, close);
  return open ? <div data-layer={name} /> : null;
}

describe("escape stack runs before view listeners registered earlier", () => {
  it("a layer opened after a view's capture listener still gets Esc first", async () => {
    // Like ThreadView: a view registers its own capture listener before any layer has opened.
    let viewSaw = 0;
    const view = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      viewSaw++;
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", view, true);
    let open = true;
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () =>
      root.render(
        <Layer
          name="late"
          open={open}
          close={() => {
            open = false;
          }}
        />,
      ),
    );
    await esc();
    expect(open).toBe(false);
    expect(viewSaw).toBe(0);
    window.removeEventListener("keydown", view, true);
    await act(async () => root.unmount());
  });
});
