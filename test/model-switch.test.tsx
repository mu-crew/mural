// @vitest-environment happy-dom
// ModelSelector switches a running mu pi agent's model through POST /api/actions/model
// (server side: `mu agent model`, see test/cli-actions.test.ts).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ModelSelector } from "../src/client/components/ModelSelector";
import type { ActionResult, ActionTarget, ModelsResponse } from "../src/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const target: ActionTarget = { kind: "mu", workstream: "ws", agent: "w1", harness: "pi" };
const models: ModelsResponse = {
  models: [
    { provider: "anthropic", model: "opus", id: "anthropic/opus", thinking: true },
    { provider: "anthropic", model: "haiku", id: "anthropic/haiku", thinking: true },
  ],
  efforts: ["low", "high"],
};
let calls: { path: string; body: unknown }[] = [];
const post = async (path: string, body: unknown): Promise<ActionResult> => {
  calls.push({ path, body });
  return { ok: true, code: "ok" };
};

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  calls = [];
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
});

const pick = async (label: string, value: string) => {
  const s = el.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
  await act(async () => {
    s.value = value;
    s.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

it("picking a model + effort and Apply posts the switch and reports it", async () => {
  await act(async () =>
    root.render(
      <ModelSelector
        target={target}
        models={models}
        post={post}
        telemetry={{ model: "opus", provider: "anthropic" }}
      />,
    ),
  );
  await pick("Model", "anthropic/haiku");
  await pick("Effort", "low");
  const apply = el.querySelector('[data-action="apply-model"]') as HTMLButtonElement;
  expect(apply.disabled).toBe(false);
  await act(async () => apply.click());
  expect(calls).toEqual([
    { path: "model", body: { target, model: "anthropic/haiku", effort: "low" } },
  ]);
  expect(el.querySelector('[role="status"]')?.textContent).toBe("Switched");
});
