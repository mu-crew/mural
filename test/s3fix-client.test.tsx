// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost:4317/"}
// s3fix (reviews delegate_s3-review-client / delegate_s3-review-server, scratch): client side,
// over the real projector + app (test/fork-stack.ts) where a server read is involved.
//   5  "Continue here" always sends: no bare branch switch (pi writes nothing for it)
//   7a a historical branch ending on a user / system entry warns that continuing steps before it
//   7b <ForkMark> of a root-level fork reads "from root", never "fork point unknown"
//   7c ForkDialog: a system entry is "before entry <id>", never "user prompt"; an arm whose
//      prompt was not (or not surely) delivered is never a green "Launched"
//   7d PromptRail: the ⋯ menu and the ⎇ branch popover never stack; help describes `f` per entry
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForkDialog } from "../src/client/components/ForkDialog";
import { SHORTCUT_SECTIONS } from "../src/client/components/ShortcutHelp";
import { ForkMark } from "../src/client/components/Vocab";
import { clearViewState } from "../src/client/lib/view-state";
import { GoalBody } from "../src/client/views/GoalView";
import { ThreadView } from "../src/client/views/ThreadView";
import type { ForkResultData } from "../src/shared/fork";
import type { ActionResult, ActionTarget } from "../src/shared/types";
import { forkStack, SRC } from "./fork-stack.js";
import { click, mount, q, stubEventSource, type, unmount, until } from "./fsj1a-stack.js";
import { cleanupTmp } from "./tmp.js";

afterAll(cleanupTmp);
beforeEach(() => {
  localStorage.clear();
  clearViewState();
  stubEventSource();
});
afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
});

const target: ActionTarget = { kind: "mu", workstream: "w", agent: "boss", harness: "pi" };
const fill = (label: string, v: string) =>
  act(async () => {
    const el = q(`[aria-label="${label}"]`) as HTMLTextAreaElement | null;
    if (!el) throw new Error(`no field ${label}`);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const fillMessage = (v: string) => fill("Message", v);

describe("5: Continue here always sends", () => {
  it("no bare switch: the button is 'Continue here & send', disabled until there is a message", async () => {
    const st = forkStack({ linked: false, deep: true, branch: true });
    const navs: unknown[][] = [];
    st.s.f.actions.navigate = async (t, entryId, text) => {
      navs.push([t, entryId, text]);
      return { ok: true, code: "ok" };
    };
    await mount(
      <ThreadView sessionKey={`pi:${SRC}`} initialLeafId="b4" target={target} agentState="idle" />,
    );
    await until(() => !!q("[data-action=continue-here]"));
    const go = () => q("[data-action=continue-here]") as HTMLButtonElement;
    expect(go().textContent).toBe("Continue here & send");
    expect(go().disabled).toBe(true);
    await click("[data-action=continue-here]");
    expect(navs).toEqual([]);
    await fillMessage("carry on");
    expect(go().disabled).toBe(false);
    await click("[data-action=continue-here]");
    await until(() => navs.length === 1);
    expect(navs[0]).toEqual([target, "b4", "carry on"]);
  });
});

describe("7a: a historical branch ending on a user / system entry", () => {
  it("the banner warns that Continue steps before that entry", async () => {
    forkStack({ linked: false, deep: true, branchUser: true });
    await mount(
      <ThreadView sessionKey={`pi:${SRC}`} initialLeafId="b3" target={target} agentState="idle" />,
    );
    await until(() => !!q("[data-banner=historical]"));
    const warn = q("[data-historical-before]");
    expect(warn?.textContent).toMatch(/ends on a user prompt \(b3\)/);
    expect(warn?.textContent).toMatch(/before it/);
  });

  it("a branch ending on an assistant answer has no such warning", async () => {
    forkStack({ linked: false, deep: true, branch: true });
    await mount(
      <ThreadView sessionKey={`pi:${SRC}`} initialLeafId="b4" target={target} agentState="idle" />,
    );
    await until(() => !!q("[data-banner=historical]"));
    expect(q("[data-historical-before]")).toBeNull();
  });
});

describe("7b: ForkMark", () => {
  it("a root-level fork reads 'from root'", () => {
    expect(renderToStaticMarkup(<ForkMark root />)).toContain("from root");
    expect(renderToStaticMarkup(<ForkMark root />)).not.toContain("unknown");
    expect(renderToStaticMarkup(<ForkMark origin="e2" />)).toContain("e2");
    expect(renderToStaticMarkup(<ForkMark />)).toContain("fork point unknown");
  });

  it("the Goal's context shelf passes originRoot through", () => {
    const html = renderToStaticMarkup(
      <GoalBody
        workstream="w"
        id="g"
        keysEnabled={false}
        data={{
          goalKey: "w/g",
          workstream: "w",
          id: "g",
          title: "g",
          status: "OPEN",
          nodes: [],
          edges: [],
          blocksDownstream: {},
          waves: [],
          returns: [],
          forks: [
            {
              parentSessionKey: `pi:${SRC}`,
              childSessionKey: "pi:child",
              originRoot: true,
              receipt: { source: "pi:header", precision: "entry", durability: "durable" },
            },
          ],
          provenance: [],
          liveOwners: {},
        }}
      />,
    );
    expect(html).toContain("from root");
    expect(html).not.toContain("fork point unknown");
  });
});

describe("7c: ForkDialog", () => {
  const open = async (entryId: string, post?: (p: string, b: unknown) => Promise<ActionResult>) =>
    mount(
      <ForkDialog
        sessionKey={`pi:${SRC}`}
        entryId={entryId}
        workstream="w"
        onClose={() => {}}
        {...(post ? { post } : {})}
      />,
    );

  it("a system (custom message) entry: 'before entry <id>', never 'user prompt'", async () => {
    forkStack({ linked: false, deep: true, custom: true });
    await open("r5");
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("before"));
    expect(q("[data-fork-position]")?.textContent).toMatch(/Fork before entry r5/);
    expect(q("[data-fork-position]")?.textContent).not.toMatch(/user prompt/);
  });

  it("a user entry is still 'before user prompt'", async () => {
    forkStack({ linked: false, deep: true });
    await open("e3");
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("before"));
    expect(q("[data-fork-position]")?.textContent).toMatch(/before user prompt e3/);
  });

  for (const delivered of [false, "unknown"] as const) {
    it(`an arm with delivered ${String(delivered)}: a partial banner, never a green "Launched"`, async () => {
      forkStack({ linked: false, deep: true });
      const data: ForkResultData = {
        set: "fork-x",
        mux: "tmux",
        arms: [
          { index: 0, uuid: "u-0", slot: "thread:pi:u-0", status: "spawned", delivered: true },
          {
            index: 1,
            uuid: "u-1",
            slot: "thread:pi:u-1",
            status: "spawned",
            delivered,
            message: "not sure",
          },
        ],
      };
      await open("e4", async () => ({ ok: true, code: "ok", data }));
      await until(() => !!q("[data-fork-position]")?.textContent?.includes("leaf"));
      await fill("Arm 1 prompt", "a");
      await fill("Arm 2 prompt", "b");
      await click("[data-fork-submit]");
      await until(() => !!q("[data-fork-result]"));
      const banner = q("[data-fork-banner]");
      expect(banner?.dataset.forkBanner).toBe("partial");
      expect(banner?.className).not.toMatch(/emerald/);
      expect(banner?.textContent).not.toBe("Launched");
      expect(banner?.textContent).toMatch(/1 of 2 arms/);
    });
  }

  // s4mural_fix (client review #1): a LAUNCH [v1] write failure carries no arms.
  it("a LAUNCH failure whose data has no arms renders a failed banner, never crashes", async () => {
    forkStack({ linked: false, deep: true });
    await open("e4", async () => ({
      ok: false,
      code: "failed",
      message: "LAUNCH [v1] not written, nothing launched: busy",
      data: { error: "ActionBusyError" },
    }));
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("leaf"));
    await fill("Arm 1 prompt", "a");
    await fill("Arm 2 prompt", "b");
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-result]"));
    expect(q("[data-write-modal=fork]")).not.toBeNull();
    expect(q("[data-fork-banner]")?.dataset.forkBanner).toBe("failed");
    expect(q("[data-fork-banner]")?.textContent).toMatch(/LAUNCH \[v1\] not written/);
    expect(q("[data-fork-retry]")).toBeNull();
  });

  it("a LAUNCH failure naming this request offers Retry: the same request, retry: true", async () => {
    forkStack({ linked: false, deep: true });
    const bodies: Record<string, unknown>[] = [];
    await open("e4", async (_p, b) => {
      const body = b as Record<string, unknown>;
      bodies.push(body);
      const base = { set: "fork-x", mux: "tmux", requestId: body.requestId };
      return bodies.length === 1
        ? {
            ok: false,
            code: "failed",
            message: "LAUNCH [v1] not written, nothing launched: timed out",
            data: { ...base, launch: false, arms: [] },
          }
        : {
            ok: true,
            code: "ok",
            data: {
              ...base,
              launch: { workstream: "w", id: "g" },
              arms: [
                {
                  index: 0,
                  uuid: "u-0",
                  slot: "thread:pi:u-0",
                  status: "spawned",
                  delivered: true,
                },
              ],
            },
          };
    });
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("leaf"));
    await type("Arms", "1");
    await fill("Arm 1 prompt", "a");
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-retry]"));
    expect(q("[data-fork-banner]")?.dataset.forkBanner).toBe("failed");
    await click("[data-fork-retry]");
    await until(() => q("[data-fork-banner]")?.dataset.forkBanner === "ok");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual({ ...bodies[0], retry: true });
  });

  it("every arm delivered: green Launched", async () => {
    forkStack({ linked: false, deep: true });
    const data: ForkResultData = {
      set: "fork-x",
      mux: "tmux",
      arms: [{ index: 0, uuid: "u-0", slot: "thread:pi:u-0", status: "spawned", delivered: true }],
    };
    await open("e4", async () => ({ ok: true, code: "ok", data }));
    await until(() => !!q("[data-fork-position]")?.textContent?.includes("leaf"));
    await type("Arms", "1");
    await fill("Arm 1 prompt", "a");
    await click("[data-fork-submit]");
    await until(() => !!q("[data-fork-result]"));
    expect(q("[data-fork-banner]")?.dataset.forkBanner).toBe("ok");
    expect(q("[data-fork-banner]")?.textContent).toBe("Launched");
  });
});

describe("7d: PromptRail popovers and help", () => {
  it("opening ⋯ closes the ⎇ branch popover, and opening ⎇ closes ⋯", async () => {
    forkStack({ linked: false, deep: true, branch: true });
    await mount(<ThreadView sessionKey={`pi:${SRC}`} />);
    await until(() => !!q('[data-prompt-anchor="b3"], [data-prompt-anchor="e3"]'));
    // The prompt with two branches below e2: its ⎇ button opens the branch popover.
    const anchor = [...document.querySelectorAll("[data-prompt-anchor]")].find((a) =>
      a.textContent?.includes("⎇"),
    ) as HTMLElement;
    const id = anchor.dataset.promptAnchor as string;
    await click(`[data-prompt-anchor="${id}"] > button`);
    await until(() => !!q(`[data-fork-popover="${id}"]`));
    await click(`[data-prompt-anchor="${id}"] [aria-label="Prompt actions"]`);
    expect(q("[data-rail-fork]")).not.toBeNull();
    expect(q(`[data-fork-popover="${id}"]`)).toBeNull();
    await click(`[data-prompt-anchor="${id}"] > button`);
    expect(q(`[data-fork-popover="${id}"]`)).not.toBeNull();
    expect(q("[data-rail-fork]")).toBeNull();
  });

  it("help describes f as a fork from the selected entry", () => {
    const thread = SHORTCUT_SECTIONS.find((x) => x.title === "Thread")?.rows ?? [];
    const f = thread.find(([k]) => k === "f")?.[1] ?? "";
    expect(f).toMatch(/selected/i);
    expect(f).not.toMatch(/whole session/);
  });
});
