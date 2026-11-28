// mu's process boundary for tests: the verbs that would start a pane, faked as mu would answer
// them, with every mu state change written through the real SDK on the test's disposable DB.
import { claimTask, type Db, getAgent, getTask, insertAgent } from "@mu-crew/mu";
import type { ExecOutcome } from "../src/server/actions.js";

/**
 * `mu agent spawn <name> -w <ws> --next-free --task <id> …` with only the pane faked: the
 * agent row and the claim are written through the real SDK (insertAgent / claimTask), and
 * the receipt rules are mu's (../mu/src/agents/task-spawn.ts `run`): one receipt per
 * attempt key (`manual:<task>`, no --attempt); a fresh attempt refuses an owned or closed
 * task, else registers the agent, claims the task and sends; a "sent" receipt whose agent
 * is live REPLAYS (exit 0, `task.replay: true`) without claiming anything; one whose agent
 * is gone exits 4 and names the next key.
 */
export function taskSpawnPane(db: Db, o: { loopCap?: number } = {}) {
  const receipts = new Map<string, { agent: string }>();
  const spawned = new Map<string, number>();
  return async (a: string[]): Promise<ExecOutcome> => {
    const flag = (f: string) => a[a.indexOf(f) + 1] as string;
    const ws = flag("-w");
    const task = flag("--task");
    const key = `manual:${task}`;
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
    const saved = receipts.get(key);
    if (saved) {
      if (!getAgent(db, saved.agent, ws))
        return {
          code: 4,
          stdout: JSON.stringify({
            ok: false,
            error: "SpawnAttemptEndedError",
            message: `attempt ${key} was delivered to ${saved.agent}, which is gone; next: --attempt ${task}-2`,
          }),
          stderr: "",
        };
      return json({
        agent: { name: saved.agent, workstream: ws },
        send: { ok: true, delivered: true },
        task: { id: task, attempt: key, state: "sent", replay: true, brief: "kept", claimed: true },
        delivery: "delivered",
      });
    }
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
    insertAgent(db, { name, workstream: ws, paneId: `%fake-${name}` });
    await claimTask(db, task, { workstream: ws, agentName: name });
    receipts.set(key, { agent: name });
    return json({
      agent: { name, workstream: ws },
      send: { ok: true, delivered: true },
      task: {
        id: task,
        attempt: key,
        state: "sent",
        replay: false,
        brief: "recorded",
        claimed: true,
      },
      delivery: "delivered",
    });
  };
}
