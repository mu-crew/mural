import type { AgentRoleInfo } from "../shared/types.js";

export interface RoleEvidence {
  /** In mu's agent registry (spawned by `mu agent spawn`). */
  muAgent: boolean;
  /** murmur's `@mu_role` pane option, as mu recorded it at spawn. */
  paneRole?: string | null | undefined;
  /** Session file lives under mu's delegate-sessions root (a `mu_delegate` call). */
  delegateTask?: string | undefined;
  /** Workstreams mu recorded this session as orchestrator of (ops `actor_role`). */
  orchestrates?: string[] | undefined;
}

/** Every role is recorded: pane / registry / delegate facts first, then mu's ops `actor_role`. */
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
    return {
      role: "orchestrator",
      source: "mu:ops",
      inferred: false,
      orchestrates: e.orchestrates,
    };
  return { role: "standalone", source: "none", inferred: false };
}
