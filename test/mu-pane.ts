// mu's process boundary for tests: the verbs that would start a pane, faked as mu would answer
// them, with every mu state change written through the real SDK on the test's disposable DB.
import { claimTask, type Db, getAgent, getTask, insertAgent } from "@mu-crew/mu";
import type { ExecOutcome } from "../src/server/actions.js";

/**
 * `mu agent spawn <name> -w <ws> --next-free --task <id> … --action-id <uuid> …` (mural always
 * tags it) with only the pane faked: the agent row and the claim are written through the real
 * SDK (insertAgent / claimTask), and the journal rules are mu's tagged spawn (slice 4 §1,
 * ../mu/src/action-receipts.ts): one receipt per action id; a `done` one REPLAYS (exit 0,
 * `replayed: true`, the saved receipt) without checking whether its agent still exists and
 * claims nothing; a fresh id refuses an owned or closed task, else registers the agent, claims
 * the task and sends its brief.
 */
export function taskSpawnPane(db: Db, o: { loopCap?: number } = {}) {
  const receipts = new Map<string, { agent: string; agentId: number }>();
  const spawned = new Map<string, number>();
  return async (a: string[]): Promise<ExecOutcome> => {
    const flag = (f: string) => a[a.indexOf(f) + 1] as string;
    const ws = flag("-w");
    const task = flag("--task");
    const actionId = a.includes("--action-id") ? flag("--action-id") : undefined;
    if (!actionId) throw new Error(`test: an untagged spawn ${a.join(" ")}`);
    const n = (spawned.get(task) ?? 0) + 1;
    spawned.set(task, n);
    // A runner that re-spawns in a loop would never yield: stop it here, loudly.
    if (n > (o.loopCap ?? 5))
      return { code: 1, stdout: "", stderr: `test: ${task} spawned ${n} times` };
    const json = (data: unknown): ExecOutcome => ({
      code: 0,
      stdout: JSON.stringify({ ok: true, data }),
      stderr: "",
    });
    const receipt = (r: { agent: string; agentId: number }) => ({
      context: {
        actionId,
        initiator: flag("--initiator"),
        onBehalfOf: null,
        origin: { kind: "task", task: flag("--action-origin").slice("task:".length) },
      },
      verb: "agent.spawn",
      target: `${ws}/${a[2]}`,
      state: "done",
      phase: null,
      result: { kind: "spawn", agent: `${ws}/${r.agent}`, agentId: r.agentId, delivery: "sent" },
      errorCode: null,
      createdAt: "",
      updatedAt: "",
    });
    const saved = receipts.get(actionId);
    if (saved) return json({ actionReceipt: receipt(saved), replayed: true, delivery: "sent" });
    const t = getTask(db, task, ws);
    if (!t) return { code: 3, stdout: "", stderr: `task ${task} not found` };
    if (t.ownerId !== null)
      return {
        code: 4,
        stdout: JSON.stringify({
          ok: false,
          error: "TaskAlreadyOwnedError",
          message: `task ${task} is owned by ${t.ownerName}`,
        }),
        stderr: "",
      };
    let name = a[2] as string;
    for (let i = 2; getAgent(db, name, ws); i++) name = `${a[2]}-${i}`;
    const row = insertAgent(db, { name, workstream: ws, paneId: `%fake-${name}` });
    await claimTask(db, task, { workstream: ws, agentName: name });
    const done = { agent: name, agentId: row.incarnation };
    receipts.set(actionId, done);
    return json({
      actionReceipt: receipt(done),
      replayed: false,
      agent: { name, workstream: ws },
      delivery: "sent",
    });
  };
}
