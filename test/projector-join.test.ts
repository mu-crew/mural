import { describe, expect, it } from "vitest";
import { createProjector } from "../src/server/projector.js";
import { fakes } from "./fakes.js";

describe("projector.join", () => {
  it("is idempotent: a byte-identical mural note is not written again; --review otherwise", async () => {
    const f = fakes();
    const orig = f.mu.readTaskDetail;
    let existing: string | null = null;
    f.mu.readTaskDetail = async (ws, id) => {
      const r = await orig(ws, id);
      if (r.data && existing)
        r.data.notes = [
          ...r.data.notes,
          { seq: 9, kind: "review", author: "mural", at: "", text: existing },
        ];
      return r;
    };
    const p = createProjector({
      mu: f.mu,
      murmur: f.murmur,
      session: f.session,
      actions: f.actions,
      env: {},
    });
    const text = "JOIN [v1] set=s1\nkeep delegate:a — ok\nrationale: r";
    expect(await p.join("w", "a", text)).toMatchObject({ ok: true });
    expect(f.calls.filter((c) => c.startsWith("taskNote"))).toEqual([
      `taskNote:w/a:review:${text}`,
    ]);
    existing = text;
    expect(await p.join("w", "a", text)).toMatchObject({ ok: true, message: "already recorded" });
    expect(f.calls.filter((c) => c.startsWith("taskNote"))).toHaveLength(1);
    p.close();
  });
});
