import { describe, expect, it } from "vitest";
import { buildProgram } from "./cli.js";

describe("cli", () => {
  it("is named mural with a default port", () => {
    const p = buildProgram();
    expect(p.name()).toBe("mural");
    expect(p.opts().port).toBe("4317");
  });
});
