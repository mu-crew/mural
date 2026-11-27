import type { AgentRoleInfo } from "../shared/types.js";

export interface RoleEvidence {
  /** In mu's agent registry (spawned by `mu agent spawn`). */
  muAgent: boolean;
  /** murmur's `@mu_role` pane option, as mu recorded it at spawn. */
  paneRole?: string | null | undefined;
  /** Session file lives under mu's delegate-sessions root (a `mu_delegate` call). */
  delegateTask?: string | undefined;
  /** Workstreams this session issued orchestration ops in (from mu ops provenance). */
  orchestrates?: string[] | undefined;
}

/** Recorded roles win; an orchestrator is only ever *inferred* from mu ops provenance. */
export function classifyRole(e: RoleEvidence): AgentRoleInfo {
  if (e.paneRole === "orchestrator")
    return {
      role: "orchestrator",
      source: "murmur:@mu_role",
      inferred: false,
      ...(e.orchestrates?.length ? { orchestrates: e.orchestrates } : {}),
    };
  if (e.delegateTask) return { role: "delegate", source: "delegate-sessions", inferred: false };
  if (e.muAgent) return { role: "worker", source: "mu:agents", inferred: false };
  if (e.paneRole === "worker")
    return { role: "worker", source: "murmur:@mu_role", inferred: false };
  if (e.orchestrates?.length)
    return { role: "orchestrator", source: "mu:ops", inferred: true, orchestrates: e.orchestrates };
  return { role: "standalone", source: "none", inferred: false };
}
