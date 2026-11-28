import type { AgentRoleInfo } from "../shared/types.js";
import type { SessionOpsRoles } from "./adapters/mu.js";

export interface RoleEvidence {
  /** In mu's agent registry (spawned by `mu agent spawn`). */
  muAgent: boolean;
  /** murmur's `@mu_role` pane option, as mu recorded it at spawn. */
  paneRole?: string | null | undefined;
  /** Session file lives under mu's delegate-sessions root (a `mu_delegate` call). */
  delegateTask?: string | undefined;
  /** What mu's ops record about the session (`actor_role`); absent when it has no mu ops. */
  ops?: SessionOpsRoles | undefined;
}

/**
 * Pane / registry / delegate facts first, then the role mu recorded on the session's ops.
 * Ops without any recorded role are "unrecorded" (no guess); "standalone" means no mu ops.
 */
export function classifyRole(e: RoleEvidence): AgentRoleInfo {
  const orchestrates = e.ops?.orchestrates.length ? { orchestrates: e.ops.orchestrates } : {};
  if (e.paneRole === "orchestrator")
    return { role: "orchestrator", source: "murmur:@mu_role", ...orchestrates };
  if (e.delegateTask) return { role: "delegate", source: "delegate-sessions" };
  if (e.muAgent) return { role: "worker", source: "mu:agents" };
  if (e.paneRole === "worker") return { role: "worker", source: "murmur:@mu_role" };
  const rec = e.ops?.recorded ?? [];
  if (rec.includes("orchestrator"))
    return { role: "orchestrator", source: "mu:ops", ...orchestrates };
  if (rec.includes("delegate")) return { role: "delegate", source: "mu:ops" };
  if (rec.includes("worker")) return { role: "worker", source: "mu:ops" };
  if (e.ops?.unrecorded) return { role: "unrecorded", source: "mu:ops" };
  return { role: "standalone", source: "none" };
}
