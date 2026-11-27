import { useCallback, useEffect, useState } from "react";
import type { CommentAnchor, InlineComment } from "../../shared/types";
import {
  migrateLegacy,
  OUTBOX_EVENT,
  OUTBOX_KEY,
  type OutboxItem,
  parseItems,
  saveOutbox,
  toInline,
} from "./outbox";

const readAll = (): OutboxItem[] =>
  migrateLegacy(parseItems(globalThis.localStorage?.getItem(OUTBOX_KEY)));

/**
 * Thread tray view of an outbox item: `sent` stays sent; `draft` and `failed` are drafts the tray
 * may send. `sending` / `indeterminate` are excluded from the tray (see useComments): resending
 * them needs the Review Outbox's explicit confirmation, never a one-click "Send review".
 */
export const asComment = (i: OutboxItem): InlineComment => ({
  ...toInline(i),
  state: i.state === "sent" ? "sent" : "draft",
});

/**
 * Review tray state for one session. Backed by the global outbox store (`mural:outbox:v1`), so
 * drafts show in the TopBar badge and Review Outbox at once, and survive closing the thread.
 */
export function useComments(sessionKey: string, branchHeadId?: string) {
  const read = useCallback(
    () => readAll().filter((i) => i.sessionKey === sessionKey),
    [sessionKey],
  );
  const [items, setItems] = useState<OutboxItem[]>(read);
  useEffect(() => {
    const sync = () => setItems(read());
    sync();
    window.addEventListener(OUTBOX_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(OUTBOX_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [read]);
  const commit = useCallback(
    (fn: (mine: OutboxItem[]) => OutboxItem[]) => {
      const all = readAll();
      const next = fn(all.filter((i) => i.sessionKey === sessionKey));
      const merged = [...all.filter((i) => i.sessionKey !== sessionKey), ...next];
      if (!saveOutbox(merged)) setItems(next); // storage unavailable: tray stays in memory
    },
    [sessionKey],
  );
  const add = (anchor: CommentAnchor, quote: string, body: string, kind: InlineComment["kind"]) =>
    commit((c) => [
      ...c,
      {
        id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        sessionKey,
        ...(branchHeadId ? { branchHeadId } : {}),
        anchor,
        quote,
        body,
        kind,
        createdAt: new Date().toISOString(),
        state: "draft",
      },
    ]);
  const remove = (id: string) => commit((c) => c.filter((x) => x.id !== id));
  const markSent = (ids: string[]) =>
    commit((c) =>
      c.map((x) =>
        ids.includes(x.id)
          ? { ...x, state: "sent", via: "agent", sentAt: new Date().toISOString() }
          : x,
      ),
    );
  const inFlight = (i: OutboxItem) => i.state === "sending" || i.state === "indeterminate";
  return { comments: items.filter((i) => !inFlight(i)).map(asComment), add, remove, markSent };
}
