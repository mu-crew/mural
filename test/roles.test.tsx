import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RoleBadge } from "../src/client/components/Vocab";
import { AgentsView, orderAgents } from "../src/client/views/AgentsView";
import { classifyRole } from "../src/server/roles";
import type { AgentRoleInfo, AgentSummary } from "../src/shared/types";

describe("classifyRole", () => {
  it("recorded roles win; orchestrator is otherwise only inferred from mu ops", () => {
    expect(classifyRole({ muAgent: true, paneRole: "orchestrator" })).toMatchObject({
      role: "orchestrator",
      source: "murmur:@mu_role",
      inferred: false,
    });
    expect(classifyRole({ muAgent: true })).toMatchObject({ role: "worker", source: "mu:agents" });
    expect(classifyRole({ muAgent: false, delegateTask: "ws/t" })).toMatchObject({
      role: "delegate",
    });
    expect(classifyRole({ muAgent: false, orchestrates: ["crew-rex"] })).toEqual({
      role: "orchestrator",
      source: "mu:ops",
      inferred: true,
      orchestrates: ["crew-rex"],
    });
    // A mu worker that also issued ops stays a worker.
    expect(classifyRole({ muAgent: true, orchestrates: ["ws"] }).role).toBe("worker");
    expect(classifyRole({ muAgent: false })).toMatchObject({ role: "standalone", source: "none" });
  });
});

const role = (r: AgentRoleInfo["role"], inferred = false): AgentRoleInfo => ({
  role: r,
  source: inferred ? "mu:ops" : "mu:agents",
  inferred,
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
  it("dashes inferred roles and hides standalone by default", () => {
    expect(renderToStaticMarkup(<RoleBadge role={role("orchestrator", true)} />)).toContain(
      "border-dashed",
    );
    expect(renderToStaticMarkup(<RoleBadge role={role("worker")} />)).not.toContain(
      "border-dashed",
    );
    expect(renderToStaticMarkup(<RoleBadge role={role("standalone")} />)).toBe("");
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
