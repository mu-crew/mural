import { useCallback, useEffect, useState } from "react";
import type { CommentAnchor, InlineComment } from "../../shared/types";

const key = (sessionKey: string) => `mural:review:${sessionKey}`;

function load(sessionKey: string): InlineComment[] {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(key(sessionKey)) ?? "[]") as InlineComment[];
  } catch {
    return [];
  }
}

/** Review tray state, persisted in localStorage per sessionKey. */
export function useComments(sessionKey: string, branchHeadId?: string) {
  const [comments, setComments] = useState<InlineComment[]>(() => load(sessionKey));
  useEffect(() => setComments(load(sessionKey)), [sessionKey]);
  const commit = useCallback(
    (fn: (c: InlineComment[]) => InlineComment[]) =>
      setComments((prev) => {
        const next = fn(prev);
        try {
          globalThis.localStorage?.setItem(key(sessionKey), JSON.stringify(next));
        } catch {
          // storage unavailable: tray stays in memory
        }
        return next;
      }),
    [sessionKey],
  );
  const add = (anchor: CommentAnchor, quote: string, body: string, kind: InlineComment["kind"]) =>
    commit((c) => [
      ...c,
      {
        id: `c${Date.now().toString(36)}${c.length}`,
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
        ids.includes(x.id) ? { ...x, state: "sent", sentAt: new Date().toISOString() } : x,
      ),
    );
  return { comments, add, remove, markSent };
}
