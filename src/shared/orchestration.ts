/**
 * mu op intents only an orchestrating session issues (workers note / claim / close their own task).
 * Mirrors mu's `ORCHESTRATION_INTENTS` (mu src/provenance.ts, which dropped `task.reap` as a
 * passive reaper op in c4f3f790). The shared client bundle can't import the mu SDK, and the
 * installed mu 5.7.0 doesn't export it: keep in sync until mural reads recorded roles (#3).
 */
export const ORCHESTRATION_INTENTS: ReadonlySet<string> = new Set([
  "task.add",
  "agent.spawn",
  "agent.send",
  "agent.close",
  "workstream.init",
]);
