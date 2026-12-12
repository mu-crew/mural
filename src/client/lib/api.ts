import type { ActionResult } from "../../shared/types";

export async function postAction(path: string, body: unknown): Promise<ActionResult> {
  try {
    const res = await fetch(`/api/actions/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as ActionResult;
  } catch (e) {
    return { ok: false, code: "timeout", message: e instanceof Error ? e.message : String(e) };
  }
}

export type Tone = "success" | "warning" | "error" | "note";
/** Map an ActionResult to how it must be surfaced (undelivered=error, unconfirmed=warning, already_idle=note). */
export function describeResult(r: ActionResult): { tone: Tone; text: string } {
  const msg = r.message ? `: ${r.message}` : "";
  const hint = r.hint ? ` — ${r.hint}` : "";
  switch (r.code) {
    case "ok":
      return { tone: "success", text: r.client ? `Jumped (client ${r.client})` : "Done" };
    case "undelivered":
      return { tone: "error", text: `Not delivered${msg}` };
    case "unconfirmed":
      return { tone: "warning", text: `Sent, but not confirmed${msg}` };
    case "already_idle":
      return { tone: "note", text: `Agent was already idle${msg}` };
    case "no_client":
      return {
        tone: "warning",
        text: `No tmux client attached${msg}${hint}`,
      };
    case "peer_unreachable":
      return { tone: "warning", text: `Remote host unreachable${msg}${hint}` };
    case "no_tmux":
      return { tone: "warning", text: `No tmux server running${msg}${hint}` };
    case "rex_host_unset":
      return { tone: "warning", text: `Rex host not set for that peer${msg}${hint}` };
    case "rex_app":
      return {
        tone: "warning",
        text: `Rex.app could not show the pane${msg}${hint}`,
      };
    case "rex_no_peer":
      return {
        tone: "warning",
        text: `Remote Rex pane unreachable${msg}${hint}`,
      };
    default:
      return {
        tone: r.ok ? "success" : "error",
        text: `${r.code}${msg}${hint}`,
      };
  }
}
