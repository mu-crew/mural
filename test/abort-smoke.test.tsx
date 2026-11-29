// @vitest-environment happy-dom
// Smoke test of Abort and Abort & edit through the real Composer (posting is mocked; the live
// mu ctl abort was smoke-tested against a running agent: busy -> idle in ~36 ms).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/client/components/Composer";
import type { ActionResult, ActionTarget } from "../src/shared/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const target: ActionTarget = { kind: "mu", workstream: "ws", agent: "w1", harness: "pi" };
let calls: { path: string; body: unknown }[] = [];
let abortResult: ActionResult = { ok: true, code: "ok" };
const post = async (path: string, body: unknown): Promise<ActionResult> => {
  calls.push({ path, body });
  return path === "abort" ? abortResult : { ok: true, code: "ok" };
};

/** The Composer's ModelSelector reads GET /api/models; no other fetch is expected here. */
const offlineFetch = async (input: unknown) => {
  if (String(input) === "/api/models") return new Response("{}", { status: 404 });
  throw new Error(`unexpected fetch ${String(input)}`);
};

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("fetch", offlineFetch);
  calls = [];
  abortResult = { ok: true, code: "ok" };
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

const $ = (s: string) => el.querySelector(s) as HTMLElement | null;
const box = () => $('textarea[aria-label="Message"]') as HTMLTextAreaElement;
const render = (agentState = "busy", t: ActionTarget = target) =>
  act(async () => root.render(<Composer target={t} post={post} agentState={agentState} />));
const type = async (text: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const click = async (sel: string) => {
  const b = $(sel);
  expect(b, sel).toBeTruthy();
  await act(async () => b?.click());
};
const sendPrompt = async (text: string) => {
  await type(text);
  await click('[data-action="send"]');
  expect(calls.at(-1)).toMatchObject({ path: "send", body: { target, text } });
  expect(box().value).toBe("");
};

describe("abort smoke test", () => {
  it("Abort & edit: aborts the run and puts the prompt back to edit", async () => {
    await render();
    await sendPrompt("refactor the auth module");
    await click('[data-action="abort-edit"]');
    expect(calls.at(-1)).toMatchObject({ path: "abort", body: { target } });
    expect(box().value).toBe("refactor the auth module");
    expect($('[data-action="abort-edit"]')).toBeNull(); // one-shot until the next send
    expect($('[role="status"]')?.textContent).toContain("Done");
  });

  it("Esc in the box does Abort & edit, and keeps anything typed since", async () => {
    await render();
    await sendPrompt("first prompt");
    await type("also this");
    await act(async () => {
      box().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(calls.at(-1)?.path).toBe("abort");
    expect(box().value).toBe("first prompt\n\nalso this");
  });

  it("already idle: still puts the prompt back and says so", async () => {
    abortResult = { ok: true, code: "already_idle" };
    await render();
    await sendPrompt("p");
    await click('[data-action="abort-edit"]');
    expect(box().value).toBe("p");
    expect($('[role="status"]')?.textContent).toContain("already idle");
  });

  it("a failed abort keeps the prompt out of the box (the run may still be going)", async () => {
    abortResult = { ok: false, code: "substrate", message: "AgentAbortTimeoutError" };
    await render();
    await sendPrompt("p");
    await click('[data-action="abort-edit"]');
    expect(box().value).toBe("");
    expect($('[role="status"]')?.getAttribute("data-status")).toBe("error");
  });

  it("plain Abort asks for confirmation first, then aborts", async () => {
    await render();
    await click('[data-action="abort"]');
    expect(calls).toEqual([]);
    await click('[data-action="abort-confirm"]');
    expect(calls).toEqual([{ path: "abort", body: { target } }]);
  });

  it("murmur stop is reported as unconfirmed, not Done", async () => {
    abortResult = { ok: true, code: "unconfirmed", message: "Escape sent; murmur cannot confirm" };
    await render("busy", { kind: "murmur", jumpTarget: "j1:x" });
    await click('[data-action="abort"]');
    await click('[data-action="abort-confirm"]');
    const s = $('[role="status"]');
    expect(s?.getAttribute("data-status")).toBe("warning");
    expect(s?.textContent).toContain("not confirmed");
  });

  it("the run finishing ends the Abort & edit offer (never stops an unrelated run)", async () => {
    await render("busy");
    await sendPrompt("p");
    expect($('[data-action="abort-edit"]')).toBeTruthy();
    await render("idle");
    expect($('[data-action="abort-edit"]')).toBeNull();
  });
});
