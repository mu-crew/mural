import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],
    passWithNoTests: false,
    // HTTP/integration tests take ~0.3 s alone but share this host with other crews' builds;
    // the 5 s default times them out under load (load average ~20) without any real failure.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
