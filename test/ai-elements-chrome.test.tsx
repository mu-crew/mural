// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Context } from "../src/client/components/ai-elements/context";
import { FileTree } from "../src/client/components/ai-elements/file-tree";
import { TelemetryStrip } from "../src/client/components/TelemetryStrip";
import { ArtifactsPanel } from "../src/client/components/ThreadDrawer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

it("Context shows percentage pill and TelemetryStrip embeds it", () => {
  const h = renderToStaticMarkup(
    <TelemetryStrip telemetry={{ model: "m", contextPct: 41.6 } as never} />,
  );
  expect(h).toContain("42% context");
  expect(h).toContain('data-t="context"');
});

it("Context hover card shows progress bar and token/cost breakdown", async () => {
  act(() =>
    root.render(
      <Context
        usage={{
          pct: 42,
          tokens: 84000,
          window: 200000,
          cacheRead: 1500,
          cacheWrite: 300,
          cost: 1.234,
        }}
      />,
    ),
  );
  const trigger = host.querySelector("[data-t=context]") as HTMLElement;
  expect(trigger.textContent).toContain("42% context");
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    trigger.dispatchEvent(new MouseEvent("mouseenter"));
    trigger.dispatchEvent(new FocusEvent("focus"));
    trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 800));
  });
  const card = document.body.querySelector("[data-context-card]");
  expect(card).not.toBeNull();
  expect(card?.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow")).toBe("42");
  const t = (k: string) => card?.querySelector(`[data-context-row=${k}]`)?.textContent;
  expect(t("tokens")).toContain("84k / 200k");
  expect(t("cache-read")).toContain("1.5k");
  expect(t("cache-write")).toContain("300");
  expect(t("cost")).toContain("$1.23");
});

const items = [
  { path: "src/a.ts", attrs: { "data-file": "src/a.ts" }, trailing: <span>+1</span> },
  { path: "src/lib/b.ts" },
  { path: "README.md" },
];

it("FileTree nests, collapses folders and selects files", async () => {
  const onSelect = vi.fn();
  act(() => root.render(<FileTree items={items} onSelect={onSelect} />));
  const folder = (p: string) => host.querySelector(`[data-tree-folder="${p}"]`);
  expect(folder("src")).not.toBeNull();
  expect(folder("src")?.querySelector('[data-tree-folder="src/lib"]')).not.toBeNull();
  expect(host.querySelector('[data-file="src/a.ts"]')?.textContent).toContain("a.ts");
  expect(host.querySelector('[data-file="src/a.ts"]')?.textContent).toContain("+1");

  await act(async () => {
    (host.querySelector('[data-tree-file="src/lib/b.ts"]') as HTMLElement).click();
  });
  expect(onSelect).toHaveBeenCalledWith("src/lib/b.ts");

  await act(async () => {
    (folder("src")?.querySelector("button") as HTMLElement | null)?.click();
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(host.querySelector('[data-tree-file="src/a.ts"]')).toBeNull();
  expect(host.querySelector('[data-tree-file="README.md"]')).not.toBeNull();
});

it("FileTree renders a single file flat", () => {
  act(() => root.render(<FileTree items={[{ path: "src/only.ts" }]} />));
  expect(host.querySelector("[data-tree-folder]")).toBeNull();
  expect(host.querySelector("[data-tree-file]")?.textContent).toContain("src/only.ts");
});

it("ArtifactsPanel pins HTML above the file tree with a readable label", () => {
  act(() =>
    root.render(
      <ArtifactsPanel
        artifacts={[
          { path: "src/a/b.ts", kind: "code", source: "write", turnId: "t1" },
          { path: "docs/x.md", kind: "markdown", source: "edit", turnId: "t1" },
          { path: "html-block:t4#0", kind: "html", source: "html_block", turnId: "t4" },
        ]}
      />,
    ),
  );
  const pinned = host.querySelector("[data-artifacts-pinned]");
  const tree = host.querySelector("[data-file-tree]");
  expect(pinned?.textContent).toContain("HTML block");
  expect(host.textContent).not.toContain("html-block:t4#0");
  expect(tree?.getAttribute("role")).toBeNull();
  expect(tree?.querySelector('[data-artifact-kind="html"]')).toBeNull();
  expect(pinned?.compareDocumentPosition(tree as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(tree?.querySelector("[data-tree-folder]")).not.toBeNull();
});
