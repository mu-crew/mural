// Thread Actions registry (Spike 0.2-A §6). v0.2.0 has no write paths: fork/split are disabled with a reason.
import type { ConversationTree } from "../../shared/types";
import type { ThreadAnchor } from "./work-runs";

export interface ThreadActionContext extends ThreadAnchor {
  item: { kind: "turn" | "work_run" | "thread"; id: string };
  capability: ConversationTree["capability"];
  harness: string;
}

export type ThreadActionId = "copy_link" | "copy_session_key" | "fork_branch" | "split_to_task";

export interface ThreadAction {
  id: ThreadActionId;
  label: string;
  enabled: (c: ThreadActionContext) => { ok: true } | { ok: false; reason: string };
  run?: (c: ThreadActionContext) => void | Promise<void>;
}

const FUTURE = { ok: false, reason: "Fork/Split arrive in v0.4.0" } as const;
const copy = (text: string) => navigator.clipboard?.writeText(text);

export const THREAD_ACTIONS: ThreadAction[] = [
  {
    id: "copy_link",
    label: "Copy link",
    enabled: () => ({ ok: true }),
    run: (c) =>
      void copy(
        `${location.origin}${location.pathname}#/thread/${encodeURIComponent(c.sessionKey)}${
          c.item.kind === "thread" ? "" : `?item=${encodeURIComponent(c.item.id)}`
        }`,
      ),
  },
  {
    id: "copy_session_key",
    label: "Copy session key",
    enabled: () => ({ ok: true }),
    run: (c) => void copy(c.sessionKey),
  },
  { id: "fork_branch", label: "Fork branch from here", enabled: () => FUTURE },
  { id: "split_to_task", label: "Split to task…", enabled: () => FUTURE },
];
