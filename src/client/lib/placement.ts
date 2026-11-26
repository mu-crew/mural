import type { AgentPlacement } from "../../shared/types";

const HOST_KIND: Partial<Record<NonNullable<AgentPlacement["hostKind"]>, string>> = {
  provisioned_host: "provisioned",
};

/** e.g. `local`, `remote workspace · dev0`, `remote loop · dev0 [lease]`. */
export function placementLabel(p: AgentPlacement | undefined): string {
  if (!p) return "local";
  const base = p.placement.replace("_", " ");
  if (p.placement === "local") return base;
  const host = p.hostName ?? "";
  const tag =
    p.transport && p.transport !== "none" ? p.transport : HOST_KIND[p.hostKind ?? "local"];
  return [base, host].filter(Boolean).join(" · ") + (tag ? ` [${tag}]` : "");
}
