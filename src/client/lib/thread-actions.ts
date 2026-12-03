// Thread Actions registry. Write actions open a WriteModal; fork opens the thread’s ForkDialog.
import type { ConversationTree } from "../../shared/types";
import type { WriteKind } from "../components/WriteModals";
import { copyText } from "./clipboard";
import { formatRoute } from "./history";
import type { ThreadAnchor } from "./work-runs";

export interface ThreadActionContext extends ThreadAnchor {
  item: { kind: "turn" | "work_run" | "thread"; id: string };
  capability: ConversationTree["capability"];
  harness: string;
}

export type ThreadActionId =
  | "copy_link"
  | "copy_session_key"
  | "fork_branch"
  | "promote_to_task"
  | "split_to_task"
  | "accept_join";

export interface ThreadAction {
  id: ThreadActionId;
  label: string;
  enabled: (c: ThreadActionContext) => { ok: true } | { ok: false; reason: string };
  run?: (c: ThreadActionContext) => void | Promise<void>;
  /** Opens this write modal instead of running. */
  write?: WriteKind;
}

const needsWorkstream: ThreadAction["enabled"] = (c) =>
  c.workstream ? { ok: true } : { ok: false, reason: "This thread is not bound to a workstream" };

/** What a write modal is told about the thread item it was opened from. */
export function writeContext(c: ThreadActionContext, title?: string) {
  const turn = c.item.kind === "thread" ? "" : ` @ ${c.item.id}`;
  return {
    workstream: c.workstream ?? undefined,
    goal: c.taskKey?.split("/").pop(),
    parent: c.taskKey?.split("/").pop(),
    source: `${c.sessionKey}${turn}`,
    title,
  };
}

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
  {
    id: "fork_branch",
    label: "Fork branch from here",
    enabled: (c) =>
      c.harness === "pi" && c.capability !== "pane_only"
        ? { ok: true }
        : { ok: false, reason: "Forking requires a pi transcript" },
  },
  {
    id: "promote_to_task",
    label: "Promote branch → task…",
    enabled: needsWorkstream,
    write: "promote",
  },
  { id: "split_to_task", label: "Split to tasks…", enabled: needsWorkstream, write: "split" },
  { id: "accept_join", label: "Accept / Join…", enabled: needsWorkstream, write: "accept" },
];
