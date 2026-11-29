// A disposable real mu world for tests: a fresh mu DB with the Goal w/g, the real read adapter,
// the env the real `mu` CLI writes it with, and fakes for the two process boundaries mural
// drives (a worker pane, a fork arm's pi) that answer as mu / pi would while every mu state
// change goes through the real SDK on that DB.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addBlockEdge,
  addNote,
  addTask,
  type Db,
  ensureWorkstream,
  getAgent,
  insertAgent,
  openDb,
  withOpContext,
} from "@mu-crew/mu";
import { defaultExec, type ExecOutcome } from "../src/server/actions.js";
import { createMuAdapter } from "../src/server/adapters/mu.js";
import { mkTmp } from "./tmp.js";

export function muWorld(closers: (() => void | Promise<void>)[]) {
  const dir = mkTmp("mural-real-mu-");
  const path = `${dir}/mu.db`;
  const db = openDb({ path });
  ensureWorkstream(db, "w");
  addTask(db, { localId: "g", workstream: "w", title: "Goal g" });
  const mu = createMuAdapter({ dbPath: path });
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    MU_DB_PATH: path,
    MU_STATE_DIR: dir,
  };
  closers.push(() => {
    mu.close();
    db.close();
  });
  /** The real `mu` CLI on this DB. */
  const cli = (args: string[], input?: string) =>
    defaultExec("mu", args, { timeout: 30_000, maxBuffer: 1 << 20, env, input });
  /** Task `id` blocks the Goal w/g. */
  const blocker = (id: string, title = id) => {
    addTask(db, { localId: id, workstream: "w", title });
    addBlockEdge(db, "w", "g", id);
  };
  /** `session` (`pi:<uuid>`) wrote a note on w/g: mu's exact provenance links it to the Goal. */
  const link = (session: string) =>
    withOpContext(db, { actor: "me", actorSession: session, workstream: "w" }, () =>
      addNote(db, "g", "working on it", { workstream: "w" }),
    );
  return { dir, path, db, mu, env, cli, blocker, link };
}

const PI_FORK = /^pi --fork '([^']+)' --session-id ([0-9a-f-]{36})$/;
const T = "2026-11-28T00:00:00Z";

/**
 * `mu agent spawn fork -w <ws> --next-free --cli pi --command "pi --fork '<src>' --session-id
 * <uuid>" … --json` (bare) then `mu agent navigate <arm> -w <ws> --entry <id> --send -`: the
 * pane and its pi are faked. mu registers the agent (real SDK insertAgent); pi copies the source
 * transcript under the new uuid with the source header as parentSession; the navigate appends
 * the prompt read from stdin on the entry's branch (a user entry: before it). `fail(n)` refuses
 * spawn n (0-based). `answer(uuid, text)` is the arm's pi answering its prompt.
 */
export function forkPane(
  db: Db,
  files: Map<string, string>,
  dir: string,
  o: {
    fail?: (n: number) => boolean;
    /**
     * Arm n's pane starts (agent row, pi transcript), then: `ctl` is mu's exit-1
     * AgentCtlUnreachableError failure document on the spawn (the spawn evidence in `data`; its
     * navigate fails the same way), `timeout` is the spawn outliving mural's exec timeout (no
     * output at all), `unknown` is mu's exit-1 AgentSendIndeterminateError on the navigate (the
     * prompt was written, no reply: `delivery: "unknown"`).
     */
    after?: (n: number) => "ctl" | "timeout" | "unknown" | undefined;
  } = {},
) {
  let n = 0;
  const last = new Map<string, string>();
  /** `<ws>/<agent>` -> its arm: uuid, spawn index. */
  const arms = new Map<string, { uuid: string; at: number }>();
  const spawn = async (a: string[], input?: string): Promise<ExecOutcome> => {
    if (a[1] === "navigate") return navigate(a, input);
    const flag = (f: string) => a[a.indexOf(f) + 1] as string;
    const m = PI_FORK.exec(flag("--command"));
    if (a[0] !== "agent" || a[1] !== "spawn" || !m || a.includes("--send"))
      throw new Error(`unexpected ${a.join(" ")}`);
    const at = n++;
    if (o.fail?.(at))
      return {
        code: 1,
        stdout: JSON.stringify({ ok: false, error: "PaneError", message: "pane refused" }),
        stderr: "",
      };
    const [, src, uuid] = m as unknown as [string, string, string];
    const ws = flag("-w");
    let name = a[2] as string;
    for (let i = 2; getAgent(db, name, ws); i++) name = `${a[2]}-${i}`;
    // mu records the pane's --command on the agent row (spawn.ts: `command = opts.command`).
    const row = insertAgent(db, {
      name,
      workstream: ws,
      paneId: `%fork-${uuid.slice(0, 8)}`,
      cli: "pi",
      command: flag("--command"),
    });
    const lines = readFileSync(src, "utf8").trim().split("\n");
    const header = { ...JSON.parse(lines[0] as string), id: uuid, parentSession: src };
    const body = lines.slice(1).map((l) => JSON.parse(l) as { id: string });
    const f = join(dir, `2026-11-28T00-01-00-000Z_${uuid}.jsonl`);
    writeFileSync(f, [header, ...body].map((x) => `${JSON.stringify(x)}\n`).join(""));
    files.set(uuid, f);
    last.set(uuid, body.at(-1)?.id ?? "");
    arms.set(`${ws}/${name}`, { uuid, at });
    const after = o.after?.(at);
    if (after === "timeout") return { code: null, stdout: "", stderr: "", errorCode: "ETIMEDOUT" };
    if (after === "ctl") {
      const message = ctlMissing(name);
      // mu cli/agents.ts: a failed spawn is ONE failure document, the spawn evidence in data.
      return {
        code: 1,
        stdout: JSON.stringify({
          ok: false,
          error: "AgentCtlUnreachableError",
          message,
          exit: 1,
          data: {
            agent: {
              id: row.incarnation,
              name,
              workstream: ws,
              cli: "pi",
              pane_id: row.paneId,
              command: flag("--command"),
              ctl: "missing",
            },
            resolvedCommand: flag("--command"),
            commandOverridden: true,
            ctl: "missing",
            ctlSocket: `/tmp/${name}.sock`,
          },
          next: null,
        }),
        stderr: "",
      };
    }
    return {
      code: 0,
      stdout: JSON.stringify({ ok: true, data: { agent: { name, workstream: ws }, ctl: "ok" } }),
      stderr: "",
    };
  };
  const ctlMissing = (name: string) =>
    `agent ${name} is up but its control socket is missing (/tmp/${name}.sock)`;
  const navigate = async (a: string[], input?: string): Promise<ExecOutcome> => {
    const flag = (f: string) => a[a.indexOf(f) + 1] as string;
    const name = a[2] as string;
    const arm = arms.get(`${flag("-w")}/${name}`);
    const fail = (error: string, message: string, extra: Record<string, unknown> = {}) => ({
      code: 1,
      stdout: JSON.stringify({ ok: false, error, message, exit: 1, ...extra, next: null }),
      stderr: "",
    });
    if (!arm) return fail("AgentNotFoundError", `no agent ${name}`);
    const after = o.after?.(arm.at);
    if (after === "ctl") return fail("AgentCtlUnreachableError", ctlMissing(name));
    const f = files.get(arm.uuid) as string;
    const entries = readFileSync(f, "utf8")
      .trim()
      .split("\n")
      .map(
        (l) =>
          JSON.parse(l) as { id?: string; parentId?: string | null; message?: { role?: string } },
      );
    const e = entries.find((x) => x.id === flag("--entry"));
    if (!e) return fail("AgentNavigateRefusedError", `entry ${flag("--entry")} not found`);
    const from = e.message?.role === "user" ? (e.parentId ?? null) : (e.id as string);
    const prompt = {
      type: "message",
      id: `p-${arm.uuid.slice(0, 4)}`,
      parentId: from,
      timestamp: T,
      message: { role: "user", content: [{ type: "text", text: input ?? "" }] },
    };
    writeFileSync(f, `${readFileSync(f, "utf8")}${JSON.stringify(prompt)}\n`);
    last.set(arm.uuid, prompt.id);
    if (after === "unknown") {
      const msgId = `m-${arm.uuid.slice(0, 8)}`;
      return fail(
        "AgentSendIndeterminateError",
        `agent ${name}: navigate was written to its control socket but no reply arrived (timeout); delivery unknown, msgId ${msgId}. Never resend blindly`,
        { msgId, delivery: "unknown" },
      );
    }
    return {
      code: 0,
      stdout: JSON.stringify({
        ok: true,
        data: { agent: name, workstream: flag("-w"), entryId: flag("--entry"), state: "busy" },
      }),
      stderr: "",
    };
  };
  const answer = (uuid: string, text: string) => {
    const f = files.get(uuid);
    if (!f) throw new Error(`no arm ${uuid}`);
    const id = `r-${uuid.slice(0, 4)}`;
    const entry = {
      type: "message",
      id,
      parentId: last.get(uuid) ?? null,
      timestamp: T,
      message: { role: "assistant", content: [{ type: "text", text }] },
    };
    writeFileSync(f, `${readFileSync(f, "utf8")}${JSON.stringify(entry)}\n`);
    last.set(uuid, id);
    return id;
  };
  return { spawn, navigate, answer };
}
