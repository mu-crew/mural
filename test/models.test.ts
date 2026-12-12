import { describe, expect, it, vi } from "vitest";
import { createModels, MODELS_TTL_MS, parseModels } from "../src/server/models.js";

const OUT = `Pi at Meta (https://www.npmjs.com/package/@earendil-works/pi-coding-agent)
Using AI Gateway (Anthropic upstream)
provider   model                      context  max-out  thinking  images
anthropic  claude-haiku-4-5           1M       64K      yes       yes   
openai     gpt-mini                   200K     16K      no        no
`;

describe("models", () => {
  it("parses the table, skipping banner and header", () => {
    expect(parseModels(OUT)).toEqual([
      {
        provider: "anthropic",
        model: "claude-haiku-4-5",
        id: "anthropic/claude-haiku-4-5",
        thinking: true,
      },
      { provider: "openai", model: "gpt-mini", id: "openai/gpt-mini", thinking: false },
    ]);
    expect(parseModels("garbage")).toEqual([]);
  });
  it("caches within the TTL, refetches after, and does not cache failures", async () => {
    let t = 0;
    const run = vi.fn(async () => OUT);
    const m = createModels(run, () => t);
    const r = await m.list();
    expect(r.efforts).toContain("high");
    await m.list();
    expect(run).toHaveBeenCalledTimes(1);
    t = MODELS_TTL_MS + 1;
    await m.list();
    expect(run).toHaveBeenCalledTimes(2);

    const bad = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(OUT);
    const m2 = createModels(bad, () => 0);
    await expect(m2.list()).rejects.toThrow("boom");
    expect((await m2.list()).models).toHaveLength(2);
  });
});
