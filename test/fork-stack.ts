// Shared setup for the `f` fork tests: the real projector + Hono app (fsj1a-stack) with the
// real session reader over a real pi source session file, and the fork spawner faked at the
// route seam (no panes in tests; its argv is covered in fork-actions.test.ts).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSessionAdapter } from "../src/server/adapters/session/index.js";
import type { SpawnArm } from "../src/server/fork.js";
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
  /** Spawn attempt n (0-based, across requests) fails when this returns true. */
  failSpawn?: (attempt: number) => boolean;
}) {
  const dir = mkTmp("mural-fork-");
  const files = new Map<string, string>();
  const src = join(dir, `2026-11-28T00-00-00-000Z_${SRC}.jsonl`);
  writeFileSync(
    src,
    [
      { type: "session", version: 3, id: SRC, timestamp: T, cwd: dir },
      msg("e1", null, "user", "plan it"),
      msg("e2", "e1", "assistant", "here is a plan"),
      ...(o.tail ? tailEntries("e2") : []),
    ]
      .map(line)
      .join(""),
  );
  files.set(SRC, src);
  let attempts = 0;
  const spawned: SpawnArm[] = [];
  /** Whether a LAUNCH note was on the Goal when each arm launched. */
  const launchedAfterNote: boolean[] = [];
  const s = stack({
    tasks: [{ id: "a", status: "OPEN" }],
    session: createSessionAdapter(),
    resolveSessionFile: (id) => files.get(id),
    app: {
      fork: {
        env: { MU_MUX: "rex" },
        spawn: async (arm): Promise<ActionResult> => {
          if (o.failSpawn?.(attempts++))
            return { ok: false, code: "failed", message: "pane failed" };
          launchedAfterNote.push(
            !!s.tasks.get("g")?.notes.some((n) => n.text.startsWith("LAUNCH [v1]")),
          );
          // pi wrote this arm's transcript as it started (header lineage to the source).
          if (spawned.length === o.writeChildOf) child(arm.uuid);
          spawned.push(arm);
          return {
            ok: true,
            code: "ok",
            data: { agent: { name: "fork" }, send: { delivered: true } },
          };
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
  /** pi wrote a child: header lineage to the source, the source entries copied. */
  const child = (uuid: string) => {
    const f = join(dir, `2026-11-28T00-01-00-000Z_${uuid}.jsonl`);
    writeFileSync(
      f,
      [
        { type: "session", version: 3, id: uuid, timestamp: T, cwd: dir, parentSession: src },
        msg("e1", null, "user", "plan it"),
        msg("e2", "e1", "assistant", "here is a plan"),
        ...(o.tail ? tailEntries("e2") : []),
        msg("c1", o.tail ? "n4" : "e2", "user", "try A"),
        ...(o.answered ? [msg("c2", "c1", "assistant", "arm A's own answer")] : []),
      ]
        .map(line)
        .join(""),
    );
    files.set(uuid, f);
  };
  return { s, dir, spawned, launchedAfterNote, child };
}
