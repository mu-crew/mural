// Shared setup for the `f` fork tests: the real projector + Hono app (fsj1a-stack) with the
// real session reader over a real pi source session file, and the fork spawner faked at the
// route seam (no panes in tests; its argv is covered in fork-actions.test.ts).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MuAdapter } from "../src/server/adapters/mu.js";
import { createSessionAdapter } from "../src/server/adapters/session/index.js";
import type { NavigateArm, SpawnArm } from "../src/server/fork.js";
import type { SplitLauncher } from "../src/server/split.js";
import type { ActionResult } from "../src/shared/types";
import { stack } from "./fsj1a-stack.js";
import { mkTmp } from "./tmp.js";

export const SRC = "11111111-2222-4333-8444-555555555555";
export const T = "2026-11-28T00:00:00Z";
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const msg = (id: string, parentId: string | null, role: string, text: string) => ({
  type: "message",
  id,
  parentId,
  timestamp: T,
  message: { role, content: [{ type: "text", text }] },
});

/** pi's namesession extension (and /model, effort changes) append non-turn entries at EOF. */
const tailEntries = (parent: string) => [
  { type: "session_info", id: "s3", parentId: parent, timestamp: T, name: "Plan It" },
  {
    type: "custom",
    customType: "namesession",
    data: { name: "Plan It", prompts: 1 },
    id: "n4",
    parentId: "s3",
    timestamp: T,
  },
];

export function forkStack(o: {
  linked: boolean;
  writeChildOf?: number;
  /** The source ends on pi's session_info + custom:namesession entries (copied by --fork). */
  tail?: boolean;
  /** The child arm answered its prompt (an assistant entry after c1). */
  answered?: boolean;
  /** The source goes on past e2: e3 (user) -> e4 (assistant, the active leaf). */
  deep?: boolean;
  /** Insert two tool-call turns in a work run before e4. */
  workRun?: boolean;
  /** A historical /tree branch off e2 (b3 user -> b4 assistant), written before e3. */
  branch?: boolean;
  /** A historical /tree branch off e2 ending on an unanswered prompt (b3 user), before e3. */
  branchUser?: boolean;
  /** A mu-return custom message r5 (a `system` turn) off e2, written before e3. */
  custom?: boolean;
  /** Spawn attempt n (0-based, across requests) fails when this returns true. */
  failSpawn?: (attempt: number) => boolean;
  /** The split launcher (its Close fence and shutdown signal reach the fork route). */
  split?: (mu: MuAdapter) => SplitLauncher;
}) {
  const dir = mkTmp("mural-fork-");
  const files = new Map<string, string>();
  const src = join(dir, `2026-11-28T00-00-00-000Z_${SRC}.jsonl`);
  const relayEntry = {
    type: "custom_message",
    customType: "mu-return",
    content: "a relayed result",
    display: true,
    id: "r5",
    parentId: "e2",
    timestamp: T,
  };
  const toolTurn = (id: string, parentId: string) => ({
    ...msg(id, parentId, "assistant", "Checking the plan"),
    message: {
      role: "assistant",
      content: [{ type: "toolCall", id: `${id}-read`, name: "read", arguments: { path: "plan" } }],
    },
  });
  const srcEntries: {
    id: string;
    parentId: string | null;
    type?: string;
    message?: { role: string };
  }[] = [
    msg("e1", null, "user", "plan it"),
    msg("e2", "e1", "assistant", "here is a plan"),
    ...(o.branch
      ? [msg("b3", "e2", "user", "other idea"), msg("b4", "b3", "assistant", "other answer")]
      : []),
    ...(o.branchUser ? [msg("b3", "e2", "user", "unanswered idea")] : []),
    ...(o.custom ? [relayEntry] : []),
    ...(o.deep
      ? [
          msg("e3", "e2", "user", "refine it"),
          ...(o.workRun ? [toolTurn("r1", "e3"), toolTurn("r2", "r1")] : []),
          msg("e4", o.workRun ? "r2" : "e3", "assistant", "refined plan"),
        ]
      : []),
    ...(o.tail ? tailEntries(o.deep ? "e4" : "e2") : []),
  ];
  writeFileSync(
    src,
    [{ type: "session", version: 3, id: SRC, timestamp: T, cwd: dir }, ...srcEntries]
      .map(line)
      .join(""),
  );
  files.set(SRC, src);
  let attempts = 0;
  const spawned: SpawnArm[] = [];
  const navigated: NavigateArm[] = [];
  /** Whether a LAUNCH note was on the Goal when each arm launched. */
  const launchedAfterNote: boolean[] = [];
  const s = stack({
    tasks: [{ id: "a", status: "OPEN" }],
    session: createSessionAdapter(),
    resolveSessionFile: (id) => files.get(id),
    ...(o.split ? { split: o.split } : {}),
    app: {
      fork: {
        env: { MU_MUX: "rex" },
        initiator: "mural:test",
        // The tagged LAUNCH writer (slice 4): mural's note, with the request's action context.
        note: (ws, id, text, ctx) => s.f.actions.taskNote(ws, id, text, { actionContext: ctx }),
        spawn: async (arm): Promise<ActionResult> => {
          if (o.failSpawn?.(attempts++))
            return { ok: false, code: "failed", message: "pane failed" };
          launchedAfterNote.push(
            !!s.tasks.get("g")?.notes.some((n) => n.text.startsWith("LAUNCH [v1]")),
          );
          // Spawned bare: the arm's prompt goes with `navigate` (pi writes the child then).
          spawned.push(arm);
          return { ok: true, code: "ok", data: { agent: { name: "fork" } } };
        },
        // `mu agent navigate` on the arm just spawned: pi's navigateTree moves the leaf (a user
        // or custom message entry: to its parent, prompt 1's: to the root), then the prompt.
        navigate: async (n): Promise<ActionResult> => {
          navigated.push(n);
          const arm = spawned[spawned.length - 1];
          const e = srcEntries.find((x) => x.id === n.entryId);
          if (!arm || !e) return { ok: false, code: "failed", message: "entry not found" };
          if (spawned.length - 1 === o.writeChildOf)
            child(
              arm.uuid,
              e.message?.role === "user" || e.type === "custom_message" ? e.parentId : e.id,
              n.prompt,
            );
          return { ok: true, code: "ok", data: { entryId: n.entryId, state: "busy" } };
        },
      },
    },
  });
  // mu's agent rows: one per arm this fake spawned, its pane running `--session-id <uuid>`.
  s.f.mu.readSessionAgents = async (id) => ({
    health: { status: "ok" },
    data: spawned.filter((a) => a.uuid === id).map(() => ({ name: "fork", workstream: "w" })),
  });
  // The thread's recorded link to the Goal (an exact-provenance op on w/g).
  if (o.linked)
    s.f.state.provenance = [
      {
        sessionKey: `pi:${SRC}`,
        taskKey: "w/g",
        verb: "task.note",
        at: T,
        receipt: { source: "mu:ops", precision: "entity", durability: "durable" },
      },
    ];
  s.route();
  /**
   * pi wrote a child: header lineage to the source, every source entry copied (pi --fork copies
   * the whole tree), then the arm's prompt `c1` on the branch hanging off `from` (null: root).
   */
  const child = (uuid: string, from: string | null, prompt: string) => {
    const f = join(dir, `2026-11-28T00-01-00-000Z_${uuid}.jsonl`);
    writeFileSync(
      f,
      [
        { type: "session", version: 3, id: uuid, timestamp: T, cwd: dir, parentSession: src },
        ...srcEntries,
        msg("c1", from, "user", prompt),
        ...(o.answered ? [msg("c2", "c1", "assistant", "arm A's own answer")] : []),
      ]
        .map(line)
        .join(""),
    );
    files.set(uuid, f);
  };
  return { s, dir, spawned, navigated, launchedAfterNote, child };
}
