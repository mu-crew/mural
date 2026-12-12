import { spawn } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { createCliActions } from "./server/actions.js";
import { createMuAdapter } from "./server/adapters/mu.js";
import { createMurmurAdapter } from "./server/adapters/murmur.js";
import { createSessionAdapter } from "./server/adapters/session/index.js";
import { startServer } from "./server/http.js";
import { muralCaller } from "./server/identity.js";
import { createProjector } from "./server/projector.js";
import {
  formatReport,
  migrateReceipts,
  type OriginViews,
  parseOriginViews,
} from "./server/receipt-migration.js";
import { createSplitLauncher, SPLIT_CAP_DEFAULT } from "./server/split.js";

export interface MigrateCliOptions {
  goal: string;
  originViews?: string;
  apply?: boolean;
  repo?: string;
  json?: boolean;
}

/** murmur is never read by the migration: no pane state, no collect. */
const NO_MURMUR = {
  readStatus: async () => ({
    health: { status: "not_initialized" as const, message: "not read by migrate-receipts" },
    status: null,
  }),
  readGlance: () => null,
  maybeCollect: async () => null,
  health: () => ({ status: "not_initialized" as const }),
  close: () => {},
};

/**
 * `mural migrate-receipts` (slice 4 §5): one Goal's legacy JOIN [v1] / LANDED [v1] notes as
 * typed mu records, a dry run unless `apply`. Exit 0 when nothing failed, 1 when an import
 * failed or `--apply` was refused, 2 for bad arguments. `env` is the mu CLI's and the SDK's.
 */
export async function runMigrateReceipts(
  o: MigrateCliOptions,
  io: { env?: NodeJS.ProcessEnv; out?: (s: string) => void; err?: (s: string) => void } = {},
): Promise<number> {
  const env = io.env ?? process.env;
  const out = io.out ?? ((s: string) => console.log(s));
  const err = io.err ?? ((s: string) => console.error(s));
  let originViews: OriginViews | undefined;
  if (o.originViews !== undefined) {
    let v: OriginViews | string;
    try {
      v = parseOriginViews(readFileSync(o.originViews, "utf8"));
    } catch (e) {
      v = `cannot read ${o.originViews}: ${(e as Error).message}`;
    }
    if (typeof v === "string") {
      err(`mural: --origin-views: ${v}`);
      return 2;
    }
    originViews = v;
  }
  if (o.repo !== undefined && !isAbsolute(o.repo)) {
    err("mural: --repo must be an absolute checkout path");
    return 2;
  }
  const mu = createMuAdapter(env.MU_DB_PATH ? { dbPath: env.MU_DB_PATH } : {});
  const actions = createCliActions({ env });
  const projector = createProjector({
    mu,
    murmur: NO_MURMUR,
    session: createSessionAdapter(),
    actions,
    env,
  });
  try {
    const report = await migrateReceipts(
      { mu, actions, projector },
      {
        goal: o.goal,
        apply: o.apply === true,
        ...(o.repo !== undefined ? { repo: o.repo } : {}),
        ...(originViews ? { originViews } : {}),
      },
    );
    out(o.json ? JSON.stringify(report, null, 2) : formatReport(report));
    const failed =
      report.refused !== undefined ||
      [...report.decisions, ...report.landings].some((x) => x.status === "failed");
    return failed ? 1 : 0;
  } catch (e) {
    err(`mural: ${(e as Error).message}`);
    return 2;
  } finally {
    projector.close();
  }
}

export function buildProgram(): Command {
  const program = new Command("mural")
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
  program
    .command("migrate-receipts")
    .description(
      "import one Goal's legacy JOIN [v1] / LANDED [v1] notes as typed mu records (dry run unless --apply)",
    )
    .requiredOption("--goal <ws/id>", "the Goal, <workstream>/<id>")
    .option(
      "--origin-views <file>",
      "JSON { <child JOIN put HLC>: { <historical ordinal>: <note put HLC> } } proving numeric supersedes, and { <LANDED put HLC>: { completion: <HLC> } } naming the completion a LANDED note's writer saw",
    )
    .option("--apply", "write the imports (default: dry run)")
    .option("--repo <path>", "the checkout LANDED notes are verified in (default: each note's own)")
    .option("--json", "print the report as JSON")
    .action(async (o: MigrateCliOptions) => {
      process.exitCode = await runMigrateReceipts(o);
    });
  return program;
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
