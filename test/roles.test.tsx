import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addNote, addTask, ensureWorkstream, openDb, withOpContext } from "@mu-crew/mu";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RoleBadge } from "../src/client/components/Vocab";
import { AgentsView, orderAgents } from "../src/client/views/AgentsView";
import { createMuAdapter, type SessionOpsRoles } from "../src/server/adapters/mu";
import { classifyRole } from "../src/server/roles";
import type { AgentRoleInfo, AgentSummary } from "../src/shared/types";

const ops = (o: Partial<SessionOpsRoles>): SessionOpsRoles => ({
  orchestrates: [],
  recorded: [],
  unrecorded: false,
  ...o,
});

describe("classifyRole", () => {
  it("pane / registry roles win; otherwise the role mu recorded on the session's ops", () => {
    expect(classifyRole({ muAgent: true, paneRole: "orchestrator" })).toMatchObject({
      role: "orchestrator",
      source: "murmur:@mu_role",
    });
    expect(classifyRole({ muAgent: true })).toMatchObject({ role: "worker", source: "mu:agents" });
    expect(classifyRole({ muAgent: false, delegateTask: "ws/t" })).toMatchObject({
      role: "delegate",
    });
    expect(
      classifyRole({
        muAgent: false,
        ops: ops({ orchestrates: ["crew-rex"], recorded: ["orchestrator"] }),
      }),
    ).toEqual({ role: "orchestrator", source: "mu:ops", orchestrates: ["crew-rex"] });
    expect(classifyRole({ muAgent: false, ops: ops({ recorded: ["worker"] }) })).toEqual({
      role: "worker",
      source: "mu:ops",
    });
    // A mu worker that also issued ops stays a worker.
    const orchOps = ops({ orchestrates: ["ws"], recorded: ["orchestrator"] });
    expect(classifyRole({ muAgent: true, ops: orchOps }).role).toBe("worker");
    expect(classifyRole({ muAgent: false })).toEqual({ role: "standalone", source: "none" });
  });

  it("ops without a recorded actor_role are 'unrecorded', never 'standalone'", () => {
    expect(classifyRole({ muAgent: false, ops: ops({ unrecorded: true }) })).toEqual({
      role: "unrecorded",
      source: "mu:ops",
    });
    // Any recorded role beats the untagged history.
    expect(
      classifyRole({
        muAgent: false,
        ops: ops({ unrecorded: true, orchestrates: ["w"], recorded: ["orchestrator"] }),
      }).role,
    ).toBe("orchestrator");
  });

  it("over a real mu DB: a session with untagged ops is unrecorded, one with none standalone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mural-roles-"));
    const path = join(dir, "mu.db");
    const db = openDb({ path });
    try {
      ensureWorkstream(db, "w");
      addTask(db, { localId: "a", workstream: "w", title: "A" });
      withOpContext(db, { actor: "old", actorSession: "pi:old" }, () =>
        addNote(db, "a", "untagged", { workstream: "w" }),
      );
      const a = createMuAdapter({ dbPath: path });
      const by = (await a.readSessionRoles?.())?.data ?? {};
      a.close();
      expect(classifyRole({ muAgent: false, ops: by["pi:old"] }).role).toBe("unrecorded");
      expect(classifyRole({ muAgent: false, ops: by["pi:none"] }).role).toBe("standalone");
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const role = (r: AgentRoleInfo["role"]): AgentRoleInfo => ({
  role: r,
  source: r === "orchestrator" || r === "unrecorded" ? "mu:ops" : "mu:agents",
});
const ag = (id: string, r: AgentRoleInfo["role"]): AgentSummary => ({
  id,
  name: id,
  source: "murmur",
  harness: "pi",
  state: "idle",
  role: role(r),
  updatedAt: "2026-01-01T00:00:00Z",
});

describe("orderAgents", () => {
  const list = [
    ag("w1", "worker"),
    ag("s1", "standalone"),
    ag("o1", "orchestrator"),
    ag("w2", "worker"),
  ];
  it("puts orchestrators first and workers last, stable within a role", () => {
    expect(orderAgents(list, false).map((a) => a.id)).toEqual(["o1", "s1", "w1", "w2"]);
  });
  it("can hide workers", () => {
    expect(orderAgents(list, true).map((a) => a.id)).toEqual(["o1", "s1"]);
  });
});

describe("RoleBadge / AgentsView", () => {
  it("draws recorded roles solid and hides standalone by default", () => {
    expect(renderToStaticMarkup(<RoleBadge role={role("orchestrator")} />)).toContain(
      "recorded by mu (ops actor_role)",
    );
    expect(renderToStaticMarkup(<RoleBadge role={role("orchestrator")} />)).not.toContain(
      "border-dashed",
    );
    expect(renderToStaticMarkup(<RoleBadge role={role("worker")} />)).not.toContain(
      "border-dashed",
    );
    expect(renderToStaticMarkup(<RoleBadge role={role("standalone")} />)).toBe("");
  });
  it("draws a role mu did not record dashed, labelled as such, and never hides it", () => {
    const h = renderToStaticMarkup(<RoleBadge role={role("unrecorded")} />);
    expect(h).toContain('data-role="unrecorded"');
    expect(h).toContain("border-dashed");
    expect(h).toContain("role not recorded by mu");
    expect(h).not.toContain("recorded by mu (");
  });
  it("renders role-tinted cards and the workers toggle", () => {
    const h = renderToStaticMarkup(
      <AgentsView
        agents={[ag("w1", "worker"), ag("o1", "orchestrator")]}
        onOpen={() => {}}
        keysEnabled={false}
      />,
    );
    expect(h.indexOf('data-role="orchestrator"')).toBeLessThan(h.indexOf('data-role="worker"'));
    expect(h).toContain('data-action="toggle-workers"');
    expect(h).toContain("bg-violet-950/40");
  });
});
