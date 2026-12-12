// Slice 1b review gestures (spec §3): `p` Promote an arm (the origin note for the existing
// /api/actions/promote) and `R` relay results to the asking turn. Reads go through the
// projector (mu / murmur SDKs, pi transcripts); the one write is `projector.send`
// (`mu agent send` / `murmur prompt`, digest on stdin). Nothing is recorded as a return.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { isRef } from "../shared/conventions.js";
import { formatRelay, latestAnswerNode, type RelayItem } from "../shared/relay.js";
import type { ActionResult, ActionTarget, GoalSet, SetSlot } from "../shared/types.js";
import type { Projector } from "./projector.js";

const NAME = /^[a-z0-9_][a-z0-9_-]*$/;
const MAX_REFS = 20;
const refuse = (message: string): ActionResult => ({ ok: false, code: "refused", message });

/** `thread:pi:<uuid>[@entry]` -> lower-cased session key and entry. */
function threadOf(ref: string): { key: string; entry?: string } | null {
  const m = /^thread:(pi:[^@]+)(?:@(.+))?$/.exec(ref);
  return m ? { key: (m[1] as string).toLowerCase(), ...(m[2] ? { entry: m[2] } : {}) } : null;
}

/** A candidate ref may be promoted (the immutable arm), never anything else. */
export const isOriginRef = (v: unknown): v is string => typeof v === "string" && isRef(v);

/**
 * The Promote note: line 1 names the arm, line 2 the LAUNCH set it was a slot of, else says
 * the record is made after launch (spec §2.3). Promotion never dispatches a worker.
 */
export async function promoteNote(
  projector: Projector,
  ws: string,
  goal: string,
  origin: string,
  note?: string,
): Promise<string> {
  const g = await projector.goal(ws, goal);
  const t = threadOf(origin);
  const holds = (s: SetSlot) =>
    s.ref === origin || (!!t && threadOf(s.ref)?.key === t.key && !threadOf(s.ref)?.entry);
  const set = g.ok ? g.data.sets?.find((x) => x.slots.some(holds)) : undefined;
  const launch = set
    ? `launch: set ${set.id} (LAUNCH [v1] note #${set.noteSeq} on ${ws}/${goal})`
    : g.ok && !g.data.setsUnreadable
      ? `launch: none on ${ws}/${goal} · recorded after launch`
      : `launch: unknown (the notes of ${ws}/${goal} are unreadable) · recorded after launch`;
  return [
    `origin: ${origin}`,
    launch,
    "promoted by mural; not dispatched",
    ...(note?.trim() ? ["", note.trim()] : []),
  ].join("\n");
}

/** The live agent of a session, by exact session key. */
async function targetOf(projector: Projector, sessionKey: string): Promise<ActionTarget | null> {
  const snap = await projector.tick();
  const a = snap.agents.find((x) => x.sessionKey?.toLowerCase() === sessionKey && x.target);
  return a?.target ?? null;
}

async function slotItems(projector: Projector, slot: SetSlot): Promise<RelayItem[] | string> {
  const taskKeys = slot.members?.length
    ? slot.members.map((m) => m.taskKey)
    : slot.taskKey
      ? [slot.taskKey]
      : [];
  const out: RelayItem[] = [];
  for (const k of taskKeys) {
    const [ws, id] = [k.slice(0, k.indexOf("/")), k.slice(k.indexOf("/") + 1)];
    const t = await projector.task(ws, id);
    if (!t.ok) return `cannot read ${k}`;
    const notes = [...t.data.notes].reverse();
    const n = notes.find((x) => x.kind === "report") ?? notes.find((x) => x.kind === "close");
    if (!n) return `${slot.ref}: no report or close note on ${k}`;
    out.push({ ref: slot.ref, from: `${n.kind} note #${n.seq} on ${k}`, text: n.text });
  }
  if (out.length) return out;
  const th = threadOf(slot.ref);
  const key = slot.sessionKey ?? th?.key;
  if (!key) return `${slot.ref}: no source to relay`;
  const s = await projector.session(key);
  if (!s.ok) return `${slot.ref}: transcript unreadable`;
  const a = latestAnswerNode(s.data, th?.entry);
  if (!a) return `${slot.ref}: no assistant answer`;
  return [{ ref: `thread:${key}@${a.id}`, from: `answer at entry ${a.id}`, text: a.text }];
}

export function registerReviewRoutes(
  app: Hono,
  projector: Projector,
  newId: () => string = () => randomUUID().replace(/-/g, "").slice(0, 12),
): void {
  app.post("/api/actions/relay", async (c) => {
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const send = async (asker: string, items: RelayItem[], context: string) => {
      const target = await targetOf(projector, asker);
      if (!target) return refuse(`the asking thread ${asker} has no live agent; nothing sent`);
      const id = newId();
      const r = await projector.send(target, formatRelay(id, items, context));
      return r.ok ? { ...r, data: { ...(r.data ?? {}), relayId: id, to: asker } } : r;
    };

    // A thread: its latest answer, to the thread it was forked from.
    if (b && typeof b.sessionKey === "string" && b.sessionKey) {
      const key = b.sessionKey.toLowerCase();
      const s = await projector.session(key);
      if (!s.ok) return c.json(refuse(`cannot read ${key}`));
      const asker = s.data.forkedFrom?.sessionKey?.toLowerCase();
      if (!asker) return c.json(refuse(`${key} records no fork parent: no asking thread`));
      const a = latestAnswerNode(s.data);
      if (!a) return c.json(refuse(`${key} has no assistant answer to relay`));
      const ref = `thread:${key}@${a.id}`;
      return c.json(
        await send(asker, [{ ref, from: `answer at entry ${a.id}`, text: a.text }], `from: ${ref}`),
      );
    }

    // Join Review rows: candidates of one set, to the set's source thread.
    const refs = b?.refs;
    if (
      !b ||
      typeof b.workstream !== "string" ||
      typeof b.goal !== "string" ||
      typeof b.set !== "string" ||
      !NAME.test(b.workstream) ||
      !NAME.test(b.goal) ||
      !Array.isArray(refs) ||
      refs.length === 0 ||
      refs.length > MAX_REFS ||
      !refs.every(isOriginRef)
    )
      return c.json({ error: "need { sessionKey } or { workstream, goal, set, refs[] }" }, 400);
    const g = await projector.goal(b.workstream, b.goal);
    if (!g.ok) return c.json(refuse(`cannot read goal ${b.workstream}/${b.goal}`));
    const set: GoalSet | undefined = g.data.sets?.find((s) => s.id === b.set);
    if (!set) return c.json(refuse(`no set ${b.set} on ${b.workstream}/${b.goal}`));
    const asker = threadOf(set.source)?.key;
    if (!asker)
      return c.json(refuse(`set ${set.id}'s source ${set.source} is not a thread: no asking turn`));
    const items: RelayItem[] = [];
    for (const ref of refs as string[]) {
      const slot = set.slots.find((s) => s.ref === ref);
      if (!slot) return c.json(refuse(`${ref} is not a candidate of set ${set.id}`));
      if (!slot.observed) return c.json(refuse(`${ref} was never observed: nothing to relay`));
      const got = await slotItems(projector, slot);
      if (typeof got === "string") return c.json(refuse(`${got}; nothing sent`));
      items.push(...got);
    }
    return c.json(
      await send(asker, items, `set: ${set.id} on ${b.workstream}/${b.goal} (from ${set.source})`),
    );
  });
}
