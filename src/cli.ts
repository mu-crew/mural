import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { createCliActions } from "./server/actions.js";
import { createMuAdapter } from "./server/adapters/mu.js";
import { createMurmurAdapter } from "./server/adapters/murmur.js";
import { createSessionAdapter } from "./server/adapters/session/index.js";
import { startServer } from "./server/http.js";
import { createProjector } from "./server/projector.js";

export function buildProgram(): Command {
  return new Command("mural")
    .description("Localhost web control plane over mu and murmur")
    .option("-p, --port <port>", "port to bind on 127.0.0.1", "4317")
    .option("--no-open", "do not open the browser")
    .action(async (opts: { port: string; open: boolean }) => {
      const port = /^\d+$/.test(opts.port) ? Number(opts.port) : Number.NaN;
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error(`mural: invalid port: ${opts.port}`);
        process.exitCode = 2;
        return;
      }
      const projector = createProjector({
        mu: createMuAdapter(),
        murmur: createMurmurAdapter(),
        session: createSessionAdapter(),
        actions: createCliActions(),
      });
      const server = await startServer({
        projector,
        port,
        staticDir: fileURLToPath(new URL("./client", import.meta.url)),
      });
      console.log(`mural listening on ${server.url}`);
      const stop = () => {
        projector.close();
        void server.close().then(() => process.exit(0));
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
