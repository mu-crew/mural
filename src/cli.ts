import { Command } from "commander";

export function buildProgram(): Command {
  return new Command("mural")
    .description("Localhost web control plane over mu and murmur")
    .option("-p, --port <port>", "port to bind on 127.0.0.1", "4317")
    .action((opts: { port: string }) => {
      console.log(`mural: server not implemented yet (would bind 127.0.0.1:${opts.port})`);
    });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  buildProgram().parse();
}
