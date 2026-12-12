// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Attachment } from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Item, ItemContent, ItemTitle } from "@/components/ui/item";
import { Marker } from "@/components/ui/marker";
import { Bubble, Message } from "@/components/ui/message";
import { MessageScroller, MessageScrollerItem } from "@/components/ui/message-scroller";
import { Trace } from "@/components/ui/trace";
import { cn } from "@/lib/utils";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class StubObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
vi.stubGlobal("ResizeObserver", StubObserver);
vi.stubGlobal("IntersectionObserver", StubObserver);

let root: Root | undefined;
let host: HTMLElement | undefined;

async function mount(node: ReactNode): Promise<HTMLElement> {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(node));
  return host;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe("ui primitives", () => {
  it("cn merges conflicting tailwind classes", () => {
    expect(cn("p-2", false, "p-4")).toBe("p-4");
  });

  it("Trace renders running / error / done and toggles its panel", async () => {
    const el = await mount(
      <>
        <Trace title="bash" status="running">
          body-running
        </Trace>
        <Trace title="test" status="error" detail="exit 1">
          body-error
        </Trace>
        <Trace title="read" status="done">
          body-done
        </Trace>
      </>,
    );
    const traces = [...el.querySelectorAll<HTMLElement>("[data-slot=trace-item]")];
    expect(traces.map((t) => t.dataset.status)).toEqual(["running", "error", "done"]);
    expect(el.querySelector(".shimmer")).not.toBeNull();
    expect(el.textContent).toContain("exit 1");
    expect(el.textContent).not.toContain("body-done");
    const trigger = traces[2]?.querySelector<HTMLElement>("[data-slot=collapsible-trigger]");
    await act(async () => trigger?.click());
    expect(el.textContent).toContain("body-done");
    await act(async () => trigger?.click());
    expect(trigger?.getAttribute("aria-expanded")).toBe("false");
  });

  it("CodeBlock renders code, ANSI colour and copies", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const el = await mount(
      <>
        <CodeBlock code="const a = 1;" language="ts" />
        <CodeBlock code={"\u001b[31mfail\u001b[0m"} ansi />
      </>,
    );
    const blocks = el.querySelectorAll("[data-slot=code-block]");
    expect(blocks[0]?.textContent).toContain("const a = 1;");
    const span = blocks[1]?.querySelector<HTMLElement>("code span");
    expect(span?.textContent).toBe("fail");
    expect(span?.style.color).not.toBe("");
    expect(blocks[1]?.textContent).not.toContain("\u001b");
    await act(async () => el.querySelector<HTMLElement>("[data-copy-button]")?.click());
    expect(writeText).toHaveBeenCalledWith("const a = 1;");
    vi.unstubAllGlobals();
    vi.stubGlobal("ResizeObserver", StubObserver);
    vi.stubGlobal("IntersectionObserver", StubObserver);
  });

  it("MessageScroller renders items with messages", async () => {
    const el = await mount(
      <MessageScroller aria-label="chat">
        <MessageScrollerItem messageId="m1">
          <Message from="user">
            <Bubble from="user">hello</Bubble>
          </Message>
        </MessageScrollerItem>
        <MessageScrollerItem messageId="m2">
          <Message from="assistant">
            <Bubble>world</Bubble>
          </Message>
        </MessageScrollerItem>
      </MessageScroller>,
    );
    expect(el.querySelectorAll("[data-slot=message]").length).toBe(2);
    expect(el.querySelector("[data-role=user]")?.textContent).toBe("hello");
    expect(el.textContent).toContain("world");
  });

  it("Marker, Attachment, Button and Item render", async () => {
    const onRemove = vi.fn();
    const el = await mount(
      <>
        <Marker>checkpoint</Marker>
        <Attachment name="shot.png" src="data:image/png;base64,AA==" onRemove={onRemove} />
        <Button variant="outline">go</Button>
        <Item>
          <ItemContent>
            <ItemTitle>title</ItemTitle>
          </ItemContent>
        </Item>
      </>,
    );
    expect(el.querySelector("[data-slot=marker]")?.textContent).toBe("checkpoint");
    expect(el.querySelector("[data-slot=attachment] img")?.getAttribute("alt")).toBe("shot.png");
    await act(async () => el.querySelector<HTMLElement>("[aria-label='Remove shot.png']")?.click());
    expect(onRemove).toHaveBeenCalledOnce();
    expect(el.querySelector("[data-slot=button]")?.textContent).toBe("go");
    expect(el.querySelector("[data-slot=item-title]")?.textContent).toBe("title");
  });

  it("HoverCard mounts its content when open", async () => {
    await mount(
      <HoverCard defaultOpen>
        <HoverCardTrigger render={<button type="button" />}>ctx</HoverCardTrigger>
        <HoverCardContent>card-body</HoverCardContent>
      </HoverCard>,
    );
    expect(document.querySelector("[data-slot=hover-card-trigger]")?.textContent).toBe("ctx");
    expect(document.querySelector("[data-slot=hover-card-content]")?.textContent).toBe("card-body");
  });

  it("HoverCard content is absent while closed", async () => {
    await mount(
      <HoverCard>
        <HoverCardTrigger render={<button type="button" />}>ctx</HoverCardTrigger>
        <HoverCardContent>card-body</HoverCardContent>
      </HoverCard>,
    );
    expect(document.querySelector("[data-slot=hover-card-content]")).toBeNull();
  });

  it("CodeBlock ansi preserves whitespace without nesting <pre>", async () => {
    const code = "\u001b[31ma\u001b[0m\n\n\n    indented   \n";
    const el = await mount(<CodeBlock code={code} ansi />);
    expect(el.querySelectorAll("pre").length).toBe(1);
    expect(el.querySelector("code")?.textContent).toBe("a\n\n\n    indented   \n");
  });

  it("MessageScroller jump button is hidden when inactive", async () => {
    const el = await mount(
      <MessageScroller aria-label="chat">
        <MessageScrollerItem messageId="m1">x</MessageScrollerItem>
      </MessageScroller>,
    );
    const btn = el.querySelector<HTMLElement>("[aria-label='Scroll to latest']");
    expect(btn?.getAttribute("data-active")).toBe("false");
    expect(btn?.hasAttribute("inert")).toBe(true);
    expect(btn?.className).toContain("data-[active=false]:hidden");
    expect(btn?.className).not.toContain("data-[hidden]");
  });

  it("Base UI functional className callbacks are honoured", async () => {
    const el = await mount(
      <>
        <Button className={() => "from-callback"}>b</Button>
        <Collapsible>
          <CollapsibleTrigger className={() => "trigger-callback"}>t</CollapsibleTrigger>
        </Collapsible>
      </>,
    );
    const btn = el.querySelector("[data-slot=button]");
    expect(btn?.className).toContain("from-callback");
    expect(btn?.className).toContain("inline-flex");
    const trig = el.querySelector("[data-slot=collapsible-trigger]");
    expect(trig?.className).toContain("trigger-callback");
    expect(trig?.className).toContain("focus-visible:ring-2");
  });
});
