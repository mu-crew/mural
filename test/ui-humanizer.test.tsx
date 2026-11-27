import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HumanizedNote } from "../src/client/components/HumanizedNote";
import { chipPaths, humanize, isStructured } from "../src/client/lib/humanize";
import { TaskDetailView } from "../src/client/views/TaskDetailView";
import { beautifyTask, buildPrompt, cacheKey, clearBeautifyCache } from "../src/server/beautify";
import type { TaskDetail } from "../src/shared/types";

const detail = (notes: TaskDetail["notes"] = []): TaskDetail => ({
  key: "ws/t1",
  workstream: "ws",
  id: "t1",
  title: "T",
  status: "open",
  substate: "ready",
  owner: null,
  notes,
  verdicts: [],
  delegates: [],
  hints: [],
});
const note = (seq: number, text: string) => ({ seq, author: "a", at: "now", kind: "brief", text });

describe("humanize", () => {
  it("returns unlabeled text unchanged", () => {
    const t = "just some prose; with a semicolon";
    expect(humanize(t)).toBe(t);
    expect(isStructured(t)).toBe(false);
  });

  it("turns labels into headings", () => {
    const out = humanize("GOAL: do it\nDONE WHEN: green\nFINAL ACTION: git commit");
    expect(out).toContain("### Goal\n\ndo it");
    expect(out).toContain("### Done when\n\ngreen");
    expect(out).toContain("### Final action\n\ngit commit");
  });

  it("splits inline labels and chips paths", () => {
    const out = humanize("GOAL: fix src/a/b.ts now. VERIFY: npm run check");
    expect(out).toContain("### Verify\n\nnpm run check");
    expect(out).toContain("`src/a/b.ts`");
  });

  it("renders FILES as bullets of chips", () => {
    expect(humanize("FILES: src/a.ts, test/b.test.ts")).toBe(
      "### Files\n\n- `src/a.ts`\n- `test/b.test.ts`",
    );
  });

  it("renders key=value packed evidence as a table", () => {
    const out = humanize("EVIDENCE: tests=12 pass; lint=0 warnings; commit=abc123");
    expect(out).toContain("| Key | Value |");
    expect(out).toContain("| tests | 12 pass |");
    expect(out).toContain("| commit | abc123 |");
  });

  it("renders non-kv packed evidence as bullets", () => {
    expect(humanize("VERDICT: confirmed; root cause is X; fix in Y")).toBe(
      "### Verdict\n\n- confirmed\n- root cause is X\n- fix in Y",
    );
  });

  it("keeps multi-line bodies and fenced code intact", () => {
    const out = humanize("DETAILS:\n1. one\n2. two\n```\nGOAL: not a label; x\n```");
    expect(out).toContain("1. one\n2. two");
    expect(out).toContain("GOAL: not a label; x");
    expect(out.match(/### Goal/g)).toBeNull();
  });

  it("keeps preamble and does not double-wrap code spans", () => {
    const out = humanize("hello\nFIX: edit `src/x.ts`");
    expect(out.startsWith("hello\n\n### Fix")).toBe(true);
    expect(out).toContain("`src/x.ts`");
    expect(out).not.toContain("``");
    expect(chipPaths("v1.2.3 and a.ts")).toBe("v1.2.3 and `a.ts`");
  });

  it("does not mutate input and escapes pipes", () => {
    const t = "CLOSE: a=x|y; b=2";
    const copy = t;
    expect(humanize(t)).toContain("x\\|y");
    expect(t).toBe(copy);
  });
});

describe("HumanizedNote", () => {
  it("defaults to Formatted with a toggle", () => {
    const html = renderToStaticMarkup(<HumanizedNote text={"GOAL: ship"} />);
    expect(html).toContain("Goal");
    expect(html).toContain('data-mode="raw"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toContain("data-raw");
  });
  it("shows raw text when forced", () => {
    const html = renderToStaticMarkup(<HumanizedNote text={"GOAL: ship"} mode="raw" />);
    expect(html).toContain("data-raw");
    expect(html).toContain("GOAL: ship");
    expect(html).not.toContain("data-mode-toggle");
  });
});

describe("TaskDetailView", () => {
  it("renders formatted notes and a Beautify button", () => {
    const html = renderToStaticMarkup(
      <TaskDetailView workstream="ws" id="t1" detail={detail([note(1, "GOAL: ship")])} />,
    );
    expect(html).toContain("data-beautify");
    expect(html).toContain("✨ Beautify");
    expect(html).toContain("Goal");
    expect(html).not.toContain('data-mode="beautified"');
  });
});

describe("beautifyTask", () => {
  beforeEach(() => clearBeautifyCache());

  it("keys by the exact prompt + model and caches", async () => {
    const d = detail([note(1, "a"), note(3, "b")]);
    expect(cacheKey(buildPrompt(d), "m")).not.toBe(cacheKey(buildPrompt(d), "m2"));
    const run = vi.fn(async () => " # Nice \n");
    const a = await beautifyTask(d, run);
    const b = await beautifyTask(d, run);
    expect(a).toEqual({ ok: true, markdown: "# Nice", cached: false });
    expect(b).toEqual({ ok: true, markdown: "# Nice", cached: true });
    expect(run).toHaveBeenCalledTimes(1);
    await beautifyTask(detail([note(4, "c")]), run);
    expect(run).toHaveBeenCalledTimes(2);
    // A title edit with no new note is a cache miss (it was stale before).
    await beautifyTask({ ...d, title: "renamed" }, run);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("refuses review-only and oversized tasks with a clear message, without running", async () => {
    const run = vi.fn(async () => "x");
    const reviewOnly = detail([{ ...note(1, "nit"), kind: "review" }]);
    expect(await beautifyTask(reviewOnly, run)).toMatchObject({
      ok: false,
      message: expect.stringContaining("only has review comments"),
    });
    const huge = detail([note(1, "x".repeat(300 * 1024))]);
    expect(await beautifyTask(huge, run)).toMatchObject({
      ok: false,
      message: expect.stringContaining("too large"),
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("dedupes concurrent calls", async () => {
    const run = vi.fn(async () => "x");
    const d = detail([note(1, "a")]);
    await Promise.all([beautifyTask(d, run), beautifyTask(d, run)]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("reports failures and empty output without caching", async () => {
    const d = detail([note(1, "a")]);
    expect(await beautifyTask(d, async () => Promise.reject(new Error("boom")))).toEqual({
      ok: false,
      message: "boom",
    });
    expect(await beautifyTask(d, async () => "  ")).toMatchObject({ ok: false });
    expect(await beautifyTask(d, async () => "ok")).toMatchObject({ ok: true, cached: false });
  });

  it("builds a read-only prompt containing the notes", () => {
    const p = buildPrompt(detail([note(1, "GOAL: ship")]));
    expect(p).toContain("read-only");
    expect(p).toContain("GOAL: ship");
  });
});
