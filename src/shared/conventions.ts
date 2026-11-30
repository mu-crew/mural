// Strict parse/render of mural's record conventions (spec docs/design/fork-split-join-spec.md
// §4): LAUNCH / JOIN / LANDED [v1]. They live inside untyped `mu` notes (refutation r2), so a
// note counts only when line 1 is the exact sentinel, the author is `mural`, and every ref
// resolves; anything else stays plain prose (parse returns null).

export const MURAL_AUTHOR = "mural";

interface NoteLike {
  author: string;
  text: string;
}

// Schemes and names are lowercase only (`TASK:` is not a ref); only uuid hex takes either case.
const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const NAME = "[a-z0-9_][a-z0-9_-]*";
const REF_RE = new RegExp(
  `^(?:thread:pi:${UUID}(?:@[A-Za-z0-9_-]+)?|task:${NAME}/${NAME}|delegate:\\S+|wave:\\S+)$`,
);
const SET_RE = /^[A-Za-z0-9_-]+$/;
const SHA = "[0-9a-f]{7,40}";

export const isRef = (s: string): boolean => REF_RE.test(s);

/** mu's canonical form of a candidate ref (slice 4 §2): only the uuid of
 *  `thread:pi:<uuid>[@entryId]` is case-folded; the entry id and every other ref keep case. */
export const canonicalRef = (ref: string): string => {
  const m = /^thread:pi:([^@]+)(@.*)?$/.exec(ref);
  return m ? `thread:pi:${(m[1] as string).toLowerCase()}${m[2] ?? ""}` : ref;
};

/** Line 1 is a convention sentinel: only mural's dedicated routes may write such a note. */
export const isReservedNote = (text: string): boolean =>
  /^(?:LAUNCH|JOIN|LANDED) \[v1\]/.test(text.replace(/^\n+/, ""));

/** mu stores stdin notes without trailing newlines: compare and write the stored form. */
export const canonicalNote = (text: string): string => text.replace(/\n+$/, "");
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

function lines(text: string): string[] | null {
  const l = text.replace(/\n+$/, "").split("\n");
  return l.every((x) => !x.includes("\r")) ? l : null;
}

// ---- LAUNCH [v1] -------------------------------------------------------------

export type LaunchKind = "fork" | "wave" | "subtasks";
export type Checkout = { kind: "none" } | { kind: "worktree"; root: string; base: string };
export interface Launch {
  set: string;
  kind: LaunchKind;
  source: string;
  checkout: Checkout;
  slots: string[];
}

export function formatLaunch(l: Launch): string {
  if (!SET_RE.test(l.set)) throw new Error(`bad set id: ${l.set}`);
  for (const r of [l.source, ...l.slots]) if (!isRef(r)) throw new Error(`bad ref: ${r}`);
  if (l.slots.length === 0) throw new Error("a set needs at least one slot");
  if (l.kind === "fork" && !l.source.startsWith("thread:"))
    throw new Error("a fork set's source must be a thread ref");
  return [
    `LAUNCH [v1] set=${l.set} kind=${l.kind}`,
    `source: ${l.source}`,
    `checkout: ${l.checkout.kind === "none" ? "none" : `worktree root=${l.checkout.root} base=${l.checkout.base}`}`,
    ...l.slots.map((s, i) => `slot ${i + 1}: ${s}`),
  ].join("\n");
}

const LAUNCH_HEAD = /^LAUNCH \[v1\] set=(\S+) kind=(fork|wave|subtasks)$/;
const CHECKOUT = new RegExp(`^checkout: (?:(none)|worktree root=(/\\S+) base=(${SHA}))$`);

/** `resolves` vets the source and every `task:` slot (Goal cone); other slots define the set. */
export function parseLaunch(n: NoteLike, resolves: (ref: string) => boolean): Launch | null {
  if (n.author !== MURAL_AUTHOR) return null;
  const l = lines(n.text);
  const head = LAUNCH_HEAD.exec(l?.[0] ?? "");
  if (!l || !head || !SET_RE.test(head[1] as string) || l.length < 4) return null;
  const source = /^source: (\S+)$/.exec(l[1] as string)?.[1];
  const co = CHECKOUT.exec(l[2] as string);
  if (!source || !co || !isRef(source) || !resolves(source)) return null;
  // Spec §4: a fork set is forked from a thread turn; a task source cannot vouch for lineage.
  if (head[2] === "fork" && !source.startsWith("thread:")) return null;
  const slots: string[] = [];
  for (let i = 3; i < l.length; i++) {
    const ref = new RegExp(`^slot ${i - 2}: (\\S+)$`).exec(l[i] as string)?.[1];
    if (!ref || !isRef(ref) || slots.includes(ref)) return null;
    if (ref.startsWith("task:") && !resolves(ref)) return null;
    slots.push(ref);
  }
  return {
    set: head[1] as string,
    kind: head[2] as LaunchKind,
    source,
    checkout: co[1]
      ? { kind: "none" }
      : { kind: "worktree", root: co[2] as string, base: co[3] as string },
    slots,
  };
}

// ---- JOIN [v1] ---------------------------------------------------------------

export type Verdict = "keep" | "drop" | "defer";
export interface JoinEntry {
  verdict: Verdict;
  ref: string;
  reason: string;
}
export interface Join {
  set: string;
  supersedes?: number;
  entries: JoinEntry[];
  evidence: { ref: string; sha256: string }[];
  rationale: string;
}

export function formatJoin(j: Join): string {
  if (!SET_RE.test(j.set)) throw new Error(`bad set id: ${j.set}`);
  const out = [
    `JOIN [v1] set=${j.set}${j.supersedes !== undefined ? ` supersedes=${j.supersedes}` : ""}`,
  ];
  for (const e of j.entries) {
    if (!isRef(e.ref)) throw new Error(`bad ref: ${e.ref}`);
    out.push(`${e.verdict} ${e.ref} — ${oneLine(e.reason) || "no reason given"}`);
  }
  for (const v of j.evidence) {
    if (!isRef(v.ref) || !/^[0-9a-f]{64}$/.test(v.sha256)) throw new Error("bad evidence");
    out.push(`evidence ${v.ref} sha256=${v.sha256}`);
  }
  out.push(`rationale: ${j.rationale.trim() || "none given"}`);
  return out.join("\n");
}

const JOIN_HEAD = /^JOIN \[v1\] set=(\S+)(?: supersedes=(\d+))?$/;
const ENTRY = /^(keep|drop|defer) (\S+) — (.+)$/;
const EVIDENCE = /^evidence (\S+) sha256=([0-9a-f]{64})$/;

/** `resolves` must accept exactly the set's candidates (and Goal-cone refs); an unknown ref rejects. */
export function parseJoin(n: NoteLike, resolves: (ref: string) => boolean): Join | null {
  if (n.author !== MURAL_AUTHOR) return null;
  const l = lines(n.text);
  const head = JOIN_HEAD.exec(l?.[0] ?? "");
  if (!l || !head || !SET_RE.test(head[1] as string)) return null;
  const entries: JoinEntry[] = [];
  const evidence: Join["evidence"] = [];
  let rationale: string | null = null;
  for (let i = 1; i < l.length && rationale === null; i++) {
    const line = l[i] as string;
    if (line.startsWith("rationale: ")) {
      rationale = l.slice(i).join("\n").slice("rationale: ".length);
      break;
    }
    const e = ENTRY.exec(line);
    const ev = EVIDENCE.exec(line);
    if (e && evidence.length === 0) {
      if (!isRef(e[2] as string) || !resolves(e[2] as string)) return null;
      if (entries.some((x) => x.ref === e[2])) return null;
      entries.push({ verdict: e[1] as Verdict, ref: e[2] as string, reason: e[3] as string });
    } else if (ev) {
      if (!resolves(ev[1] as string)) return null;
      evidence.push({ ref: ev[1] as string, sha256: ev[2] as string });
    } else return null;
  }
  if (rationale === null || entries.length === 0) return null;
  return {
    set: head[1] as string,
    ...(head[2] !== undefined ? { supersedes: Number(head[2]) } : {}),
    entries,
    evidence,
    rationale,
  };
}

// ---- LANDED [v1] -------------------------------------------------------------

export interface Landed {
  unit: string;
  sourceSha: string;
  repo: string;
  ref: string;
  landed: string;
  verified: "ancestor" | "attested";
}

export function formatLanded(l: Landed): string {
  return `LANDED [v1] unit=${l.unit}@${l.sourceSha} target=${l.repo}:${l.ref} landed=${l.landed} verified=${l.verified}`;
}

const LANDED_RE = new RegExp(
  `^LANDED \\[v1\\] unit=(\\S+)@(${SHA}) target=(\\S+):(\\S+) landed=(${SHA}) verified=(ancestor|attested)$`,
);

/** Parsed only when line 1 is the exact sentinel form and the author is `mural`. */
export function parseLanded(
  n: NoteLike,
  resolves: (unit: string) => boolean = () => true,
): Landed | null {
  if (n.author !== MURAL_AUTHOR) return null;
  const l = lines(n.text);
  const m = l && l.length === 1 ? LANDED_RE.exec(l[0] as string) : null;
  if (!m || !resolves(m[1] as string)) return null;
  return {
    unit: m[1] as string,
    sourceSha: m[2] as string,
    repo: m[3] as string,
    ref: m[4] as string,
    landed: m[5] as string,
    verified: m[6] as Landed["verified"],
  };
}

/**
 * The launch window (spec Amendments 2026-11-28, w2fix2): a LAUNCH [v1] set with a slot not
 * observed yet refuses Close while its note is younger than this. Every launcher writes LAUNCH
 * before it registers, adds or spawns (D7), and its slots are observed within seconds (a
 * register / task add) or within a fork spawn's 120s timeout; past the window an unobserved
 * slot is a launch that never happened (its first write failed, or mural restarted) and no
 * longer holds the Goal open.
 */
export const LAUNCH_WINDOW_MS = 10 * 60_000;
