import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { piRunner } from "../src/server/beautify";

const dir = mkdtempSync(join(tmpdir(), "mural-fakepi-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("piRunner against a real child process", () => {
  it("a pi that exits before reading stdin rejects; it never crashes the server (EPIPE)", async () => {
    writeFileSync(join(dir, "pi"), "#!/bin/sh\nexit 3\n");
    chmodSync(join(dir, "pi"), 0o755);
    const crashes: unknown[] = [];
    const onCrash = (e: unknown) => crashes.push(e);
    process.on("uncaughtException", onCrash);
    const path = process.env.PATH;
    process.env.PATH = `${dir}:${path}`;
    try {
      await expect(piRunner("x".repeat(250_000), "m")).rejects.toBeTruthy();
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      process.env.PATH = path;
      process.off("uncaughtException", onCrash);
    }
    expect(crashes).toEqual([]);
  });

  it("delivers the whole prompt on stdin", async () => {
    writeFileSync(join(dir, "pi"), "#!/bin/sh\nwc -c\n");
    chmodSync(join(dir, "pi"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${dir}:${path}`;
    try {
      expect(Number((await piRunner("x".repeat(250_000), "m")).trim())).toBe(250_000);
    } finally {
      process.env.PATH = path;
    }
  });
});
