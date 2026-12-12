// @vitest-environment happy-dom
// AI Elements composer: PromptInput (IME-safe Enter, attachments, Send/Stop), Confirmation, ModelSelector.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Confirmation } from "../src/client/components/ai-elements/confirmation";
import { groupModels } from "../src/client/components/ai-elements/model-selector";
import { PromptInput } from "../src/client/components/ai-elements/prompt-input";
import { Composer } from "../src/client/components/Composer";
import { ModelSelector } from "../src/client/components/ModelSelector";
import type { PastedImage } from "../src/client/lib/clipboard";
import type { ActionResult, ActionTarget, ModelsResponse } from "../src/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const muPi: ActionTarget = { kind: "mu", workstream: "ws", agent: "w1", harness: "pi" };
const muClaude: ActionTarget = { kind: "mu", workstream: "ws", agent: "w1", harness: "claude" };
const models: ModelsResponse = {
  models: [
    { provider: "anthropic", model: "opus", id: "anthropic/opus", thinking: true },
    { provider: "openai", model: "gpt", id: "openai/gpt", thinking: false },
    { provider: "anthropic", model: "haiku", id: "anthropic/haiku", thinking: true },
  ],
  efforts: ["low", "medium", "high"],
};

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
});

const keyDown = async (target: Element, init: KeyboardEventInit & { keyCode?: number }) => {
  const ev = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  if (init.keyCode !== undefined) Object.defineProperty(ev, "keyCode", { value: init.keyCode });
  await act(async () => {
    target.dispatchEvent(ev);
  });
  return ev;
};

const img: PastedImage = {
  name: "a.png",
  mimeType: "image/png",
  dataUrl: "data:image/png;base64,AA",
};

function Harness({ onSubmit }: { onSubmit: () => void }) {
  const [value, setValue] = useState("hi");
  const [images, setImages] = useState<PastedImage[]>([img]);
  return (
    <PromptInput
      value={value}
      onChange={setValue}
      onSubmit={onSubmit}
      canSubmit
      attachments={images}
      onRemoveAttachment={(i) => setImages((c) => c.filter((_, j) => j !== i))}
    />
  );
}

it("Enter submits, Shift+Enter and IME composition Enter do not", async () => {
  const onSubmit = vi.fn();
  await act(async () => root.render(<Harness onSubmit={onSubmit} />));
  const box = el.querySelector("textarea") as HTMLTextAreaElement;
  await keyDown(box, { key: "Enter", shiftKey: true });
  await keyDown(box, { key: "Enter", isComposing: true });
  await keyDown(box, { key: "Enter", keyCode: 229 });
  expect(onSubmit).not.toHaveBeenCalled();
  const ev = await keyDown(box, { key: "Enter" });
  expect(ev.defaultPrevented).toBe(true);
  expect(onSubmit).toHaveBeenCalledTimes(1);
  await keyDown(box, { key: "Enter", metaKey: true });
  expect(onSubmit).toHaveBeenCalledTimes(2);
});

it("attachments render as pills and can be removed", async () => {
  await act(async () => root.render(<Harness onSubmit={() => {}} />));
  expect(el.querySelector('[data-slot="attachment"][data-pasted-image="a.png"]')).toBeTruthy();
  await act(async () => el.querySelector<HTMLElement>("[aria-label='Remove a.png']")?.click());
  expect(el.querySelector("[data-pasted-image]")).toBeNull();
});

it("shows Stop instead of Send while working with nothing to send", async () => {
  const onStop = vi.fn();
  await act(async () =>
    root.render(
      <PromptInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        canSubmit={false}
        working
        onStop={onStop}
      />,
    ),
  );
  expect(el.querySelector('[data-action="send"]')).toBeNull();
  await act(async () => el.querySelector<HTMLElement>('[data-action="stop"]')?.click());
  expect(onStop).toHaveBeenCalled();
});

it("Confirmation renders Approve/Deny and fires them", async () => {
  const onApprove = vi.fn();
  const onDeny = vi.fn();
  await act(async () => root.render(<Confirmation onApprove={onApprove} onDeny={onDeny} />));
  await act(async () => el.querySelector<HTMLElement>('[data-action="approve"]')?.click());
  await act(async () => el.querySelector<HTMLElement>('[data-action="deny"]')?.click());
  expect(onApprove).toHaveBeenCalledTimes(1);
  expect(onDeny).toHaveBeenCalledTimes(1);
});

it("blocked hook-harness Composer shows Confirmation; Approve/Deny post answer keys", async () => {
  const calls: { path: string; body: unknown }[] = [];
  const post = async (path: string, body: unknown): Promise<ActionResult> => {
    calls.push({ path, body });
    return { ok: true, code: "ok" };
  };
  await act(async () => root.render(<Composer target={muClaude} blocked post={post} />));
  expect(el.querySelector("[data-confirmation]")).toBeTruthy();
  expect(el.querySelector('[aria-label="Keys to answer"]')).toBeTruthy();
  await act(async () => el.querySelector<HTMLElement>('[data-action="approve"]')?.click());
  await act(async () => el.querySelector<HTMLElement>('[data-action="deny"]')?.click());
  expect(calls).toEqual([
    { path: "answer", body: { target: muClaude, keys: ["y", "Enter"] } },
    { path: "answer", body: { target: muClaude, keys: ["n", "Enter"] } },
  ]);
});

it("unblocked Composer has no Confirmation", () => {
  const html = renderToStaticMarkup(<Composer target={muPi} />);
  expect(html).not.toContain("data-confirmation");
});

it("groupModels groups by provider in first-seen order", () => {
  expect(groupModels(models.models)).toEqual([
    { provider: "anthropic", ids: ["anthropic/opus", "anthropic/haiku"] },
    { provider: "openai", ids: ["openai/gpt"] },
  ]);
  expect(groupModels(models.models, "local/x").at(-1)).toEqual({
    provider: "local",
    ids: ["local/x"],
  });
});

it("ModelSelector menus list provider groups and pick model + effort", async () => {
  const calls: { path: string; body: unknown }[] = [];
  const post = async (path: string, body: unknown): Promise<ActionResult> => {
    calls.push({ path, body });
    return { ok: true, code: "ok" };
  };
  await act(async () =>
    root.render(
      <ModelSelector
        target={muPi}
        models={models}
        post={post}
        telemetry={{ model: "opus", provider: "anthropic" }}
      />,
    ),
  );
  const open = async (sel: string) => {
    const t = el.querySelector<HTMLElement>(sel);
    await act(async () => {
      t?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      t?.click();
    });
    await act(async () => {});
  };
  await open("[data-model-picker]");
  const groups = [...document.querySelectorAll("[data-provider-group]")].map((g) => [
    g.getAttribute("data-provider-group"),
    [...g.querySelectorAll("[data-model-option]")].map((o) => o.getAttribute("data-model-option")),
  ]);
  expect(groups).toEqual([
    ["anthropic", ["anthropic/opus", "anthropic/haiku"]],
    ["openai", ["openai/gpt"]],
  ]);
  await act(async () =>
    document.querySelector<HTMLElement>('[data-model-option="openai/gpt"]')?.click(),
  );
  await open("[data-effort-picker]");
  const efforts = [...document.querySelectorAll("[data-effort-option]")].map((o) => o.textContent);
  expect(efforts).toEqual(["Low", "Medium", "High"]);
  await act(async () =>
    document.querySelector<HTMLElement>('[data-effort-option="medium"]')?.click(),
  );
  await act(async () => el.querySelector<HTMLElement>('[data-action="apply-model"]')?.click());
  expect(calls).toEqual([
    { path: "model", body: { target: muPi, model: "openai/gpt", effort: "medium" } },
  ]);
});

it("Composer: pasting an image adds a pill that can be removed", async () => {
  await act(async () => root.render(<Composer target={muPi} models={models} />));
  const box = el.querySelector("textarea") as HTMLTextAreaElement;
  const file = new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" });
  const ev = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "clipboardData", {
    value: { files: [file], items: [], getData: () => "" },
  });
  await act(async () => {
    box.dispatchEvent(ev);
  });
  await vi.waitFor(() =>
    expect(el.querySelector('[data-slot="attachment"][data-pasted-image="shot.png"]')).toBeTruthy(),
  );
  await act(async () => el.querySelector<HTMLElement>("[aria-label='Remove shot.png']")?.click());
  expect(el.querySelector("[data-pasted-image]")).toBeNull();
});

it("Composer shows Stop while working and abortable; Stop posts abort", async () => {
  const calls: { path: string; body: unknown }[] = [];
  const post = async (path: string, body: unknown): Promise<ActionResult> => {
    calls.push({ path, body });
    return { ok: true, code: "ok" };
  };
  await act(async () =>
    root.render(<Composer target={muPi} agentState="busy" post={post} models={models} />),
  );
  expect(el.querySelector('[data-action="send"]')).toBeNull();
  await act(async () => el.querySelector<HTMLElement>('[data-action="stop"]')?.click());
  expect(calls).toEqual([{ path: "abort", body: { target: muPi } }]);
});

it("Composer has no Stop when idle or not abortable", async () => {
  await act(async () => root.render(<Composer target={muPi} agentState="idle" models={models} />));
  expect(el.querySelector('[data-action="stop"]')).toBeNull();
  await act(async () => root.render(<Composer agentState="busy" models={models} />));
  expect(el.querySelector('[data-action="stop"]')).toBeNull();
});

const App = ({ blocked }: { blocked: boolean }) => (
  <PromptInput
    value={"a\nb\nc\nd"}
    onChange={() => {}}
    onSubmit={() => {}}
    canSubmit
    field={blocked ? <input aria-label="keys" /> : undefined}
  />
);

it("auto-grow re-measures a multiline draft when the textarea remounts", async () => {
  const heights: string[] = [];
  const spy = vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(120);
  try {
    await act(async () => root.render(<App blocked={false} />));
    heights.push(el.querySelector("textarea")?.style.height ?? "");
    await act(async () => root.render(<App blocked />));
    expect(el.querySelector("textarea")).toBeNull();
    await act(async () => root.render(<App blocked={false} />));
    heights.push(el.querySelector("textarea")?.style.height ?? "");
  } finally {
    spy.mockRestore();
  }
  expect(heights).toEqual(["120px", "120px"]);
});
