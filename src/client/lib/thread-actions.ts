// Thread Actions registry (Spike 0.2-A §6). v0.2.0 has no write paths: fork/split are disabled with a reason.
import type { ConversationTree } from "../../shared/types";
import { copyText } from "./clipboard";
import { formatRoute } from "./history";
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

export const THREAD_ACTIONS: ThreadAction[] = [
  {
    id: "copy_link",
    label: "Copy link",
    enabled: () => ({ ok: true }),
    run: async (c) => {
      const route = formatRoute({
        kind: "thread",
        sessionKey: c.sessionKey,
        ...(c.item.kind === "thread" ? {} : { turn: c.item.id }),
      });
      await copyText(`${location.origin}${location.pathname}#${route}`);
    },
  },
  {
    id: "copy_session_key",
    label: "Copy session key",
    enabled: () => ({ ok: true }),
    run: async (c) => {
      await copyText(c.sessionKey);
    },
  },
  { id: "fork_branch", label: "Fork branch from here", enabled: () => FUTURE },
  { id: "split_to_task", label: "Split to task…", enabled: () => FUTURE },
];
