import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { createCliActions } from "./server/actions.js";
import { createMuAdapter } from "./server/adapters/mu.js";
import { createMurmurAdapter } from "./server/adapters/murmur.js";
import { createSessionAdapter } from "./server/adapters/session/index.js";
import { startServer } from "./server/http.js";
import { muralCaller } from "./server/identity.js";
import { createProjector } from "./server/projector.js";
import { createSplitLauncher, SPLIT_CAP_DEFAULT } from "./server/split.js";

export function buildProgram(): Command {
  return new Command("mural")
    .description("Localhost web control plane over mu and murmur")
    .option("-p, --port <port>", "port to bind on 127.0.0.1", "4317")
    .option("--no-open", "do not open the browser")
    .option(
      "--split-cap <n>",
      "at most this many `mu delegates run` children (and subtask workers) at a time",
      String(SPLIT_CAP_DEFAULT),
    )
    .action(async (opts: { port: string; open: boolean; splitCap: string }) => {
      const port = /^\d+$/.test(opts.port) ? Number(opts.port) : Number.NaN;
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error(`mural: invalid port: ${opts.port}`);
        process.exitCode = 2;
        return;
      }
      const cap = /^\d+$/.test(opts.splitCap) ? Number(opts.splitCap) : Number.NaN;
      if (!Number.isInteger(cap) || cap < 1) {
        console.error(`mural: invalid --split-cap: ${opts.splitCap}`);
        process.exitCode = 2;
        return;
      }
      const mu = createMuAdapter();
      const split = createSplitLauncher({ mu, caller: muralCaller(), cap });
      const projector = createProjector({
        mu,
        murmur: createMurmurAdapter(),
        session: createSessionAdapter(),
        actions: createCliActions(),
      });
      const server = await startServer({
        projector,
        split,
        port,
        staticDir: fileURLToPath(new URL("./client", import.meta.url)),
      });
      console.log(`mural listening on ${server.url}`);
      void split.start();
      const stop = () => {
        // The runner's children get SIGINT (mu cancels their calls) before mu's DB closes.
        void split
          .stop()
          .then(() => projector.close())
          .then(() => server.close())
          .then(() => process.exit(0));
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      if (opts.open) {
        const bin = process.platform === "darwin" ? "open" : "xdg-open";
        spawn(bin, [server.url], { stdio: "ignore", detached: true })
          .on("error", () => {})
          .unref();
      }
    });
}

const real = (p: string | undefined): string => {
  try {
    return p ? realpathSync(p) : "";
  } catch {
    return "";
  }
};
const entry = real(process.argv[1]);
if (entry && real(fileURLToPath(import.meta.url)) === entry) {
  buildProgram()
    .parseAsync()
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
