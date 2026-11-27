/** mu op intents only an orchestrating session issues (workers note / claim / close their own task). */
export const ORCHESTRATION_INTENTS: ReadonlySet<string> = new Set([
  "task.add",
  "agent.spawn",
  "agent.send",
  "agent.close",
  "workstream.init",
  "task.reap",
]);
