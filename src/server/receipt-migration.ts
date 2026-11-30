// `mural migrate-receipts` (spec docs/design/sync-v3-slice4-spec.md §5 "Explicit migration"):
// one Goal's legacy JOIN [v1] and LANDED [v1] notes as typed mu records. Dry run unless asked to
// apply. Reads go through the SDK (MuAdapter), writes through the mu CLI (CliActions). Every
// original note and label stays; nothing is imported from `ACCEPT:` prose and no action context
// is made up (the imports carry none).
//
// JOIN: all or nothing per (goal, setId). Every attributable JOIN note of the set (mural's,
// whatever its shape) must be a complete review-kind JOIN over the set's one canonical LAUNCH
// roster, with exactly one surviving note put; together they must form one linear chain. A lone
// root needs no further proof. A numeric `supersedes` names a note ordinal on the writer's DB at
// the time, so it is resolved ONLY through the child's retained origin view (`--origin-views`,
// keyed by the child's put HLC: historical ordinal -> note put HLC); a current ordinal, an op
// key suffix, a seq or HLC order is never proof. Without proof the whole set is skipped. Apply
// is mu's `decision record --import-legacy`: the chain oldest first against the note snapshot
// the plan read, all or nothing; an exact earlier import replays.
//
// LANDED: per receipt. A strict mural LANDED note on the exact unit, one surviving put, written
// after the unit's current folded completion, with the writer's retained origin view
// (`--origin-views`, keyed by the note's put HLC: { completion }) naming exactly that completion
// (a later HLC alone is no proof its writer saw it; without the view the note stays dashed until
// re-attested with `L`), its SHAs resolved and its ancestry checked in the selected checkout
// (`--repo`, else the note's own path as a candidate only). Apply is `mu landing record` with
// the note's mode and `--legacy-note`.

import { compareHlc } from "@mu-crew/mu";
import {
  canonicalRef,
  type Join,
  MURAL_AUTHOR,
  parseJoin,
  parseLanded,
  parseLaunch,
} from "../shared/conventions.js";
import type { GoalData, GoalSet, TaskDetail } from "../shared/types.js";
import type { CliActions, LandingSpec } from "./actions.js";
import type { MuAdapter } from "./adapters/mu.js";
import {
  attestSourceProblem,
  checkoutRoot,
  defaultGit,
  type Git,
  isAncestor,
  namedBranch,
  resolveTip,
  revParse,
  type TipInputs,
  unitBase,
} from "./landing.js";
import type { Projector } from "./projector.js";

type TaskKey = `${string}/${string}`;

/** Retained origin views, keyed by a note's put HLC: a child JOIN's { historical ordinal: note
 *  put HLC }, or a LANDED note's { completion: the unit's completion HLC its writer saw }. */
export type OriginViews = Record<string, Record<string, string>>;

export interface MigrationOptions {
  /** `<workstream>/<id>` of the Goal. */
  goal: string;
  /** Write (default: dry run). */
  apply: boolean;
  /** The checkout LANDED notes are verified in; default each note's own path (a candidate). */
  repo?: string;
  originViews?: OriginViews;
}

export type MigrationStatus = "planned" | "imported" | "already-imported" | "skipped" | "failed";

export interface DecisionMigration {
  setId: string;
  status: MigrationStatus;
  reason?: string;
  /** The set's JOIN notes (Goal note ordinals), chain order when planned. */
  notes: number[];
  /** Their note put HLCs (the revisions' `legacyNote`), when planned. */
  legacyNotes?: string[];
  /** The typed revision ids, oldest first, once imported or found imported. */
  ids?: string[];
}

export interface LandingMigration {
  unit: string;
  /** The unit's note ordinal. */
  note: number;
  status: MigrationStatus;
  reason?: string;
  legacyNote?: string;
  mode?: "ancestor" | "attested";
  /** The typed receipt id, once imported or found imported. */
  receipt?: string;
}

export interface MigrationReport {
  goal: string;
  apply: boolean;
  /** Why nothing was written although --apply was given. */
  refused?: string;
  decisions: DecisionMigration[];
  landings: LandingMigration[];
}

export interface MigrationDeps {
  mu: Pick<
    MuAdapter,
    | "readTaskDetail"
    | "readRecordCapabilities"
    | "readDecisionSet"
    | "readGoalNoteSnapshot"
    | "readNoteOpRefs"
    | "readLandingCompletion"
    | "readLandingReceipts"
  >;
  actions: Pick<CliActions, "decisionCapabilities" | "importLegacyDecision" | "recordLanding">;
  projector: Pick<Projector, "goal" | "task" | "agentWorktree" | "closeRecord">;
  git?: Git;
}

const NAME = /^[a-z0-9_][a-z0-9_-]*$/;
const HLC = /^\d{15}\.\d{6}\.[^\s.]+$/;

/** Parse an `--origin-views` file; a string says why it is refused. */
export function parseOriginViews(text: string): OriginViews | string {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return "origin views are not valid JSON";
  }
  const isObj = (x: unknown): x is Record<string, unknown> =>
    typeof x === "object" && x !== null && !Array.isArray(x);
  if (!isObj(v))
    return "origin views are an object { <note put HLC>: { <ordinal>: <put HLC> } | { completion: <HLC> } }";
  const out: OriginViews = {};
  for (const [child, view] of Object.entries(v)) {
    if (!HLC.test(child)) return `origin view key ${JSON.stringify(child)} is not an op HLC`;
    if (!isObj(view)) return `the origin view of ${child} is not an object`;
    const m: Record<string, string> = {};
    for (const [ord, hlc] of Object.entries(view)) {
      if (ord !== "completion" && !/^[1-9]\d*$/.test(ord))
        return `origin view ${child}: ${ord} is not a note ordinal or "completion"`;
      if (typeof hlc !== "string" || !HLC.test(hlc))
        return `origin view ${child}: ${ord} does not name an op HLC`;
      m[ord] = hlc;
    }
    out[child] = m;
  }
  return out;
}

const short = (sha: string) => sha.slice(0, 12);
const headOf = (text: string) => text.replace(/^\n+/, "");
const joinSetOf = (text: string) => /^JOIN \[v1\] set=(\S+)/.exec(headOf(text))?.[1];
const launchSetOf = (text: string) => /^LAUNCH \[v1\] set=(\S+)/.exec(headOf(text))?.[1];
const rosterKey = (refs: readonly string[]) => JSON.stringify(refs.map(canonicalRef).sort());

type Note = TaskDetail["notes"][number];
interface JoinRev {
  seq: number;
  hlc: string;
  join: Join;
}

export async function migrateReceipts(
  deps: MigrationDeps,
  opts: MigrationOptions,
): Promise<MigrationReport> {
  const [ws, id, ...rest] = opts.goal.split("/");
  if (!ws || !id || rest.length > 0 || !NAME.test(ws) || !NAME.test(id))
    throw new Error(`--goal is <workstream>/<id>, not ${opts.goal}`);
  const goal: TaskKey = `${ws}/${id}`;
  const report: MigrationReport = { goal, apply: opts.apply, decisions: [], landings: [] };
  /** The verified canonical DB every write targets; null: a dry run, or writes refused. */
  let write: string | null = null;
  if (opts.apply) {
    const caps = await deps.mu.readRecordCapabilities?.();
    const mode = caps ? await deps.actions.decisionCapabilities(caps) : null;
    if (!mode) report.refused = "mu's typed-record capability is unknown";
    else if (mode.mode !== "typed")
      report.refused = `typed records are not writable: ${mode.reason}`;
    else write = mode.dbPath;
  }
  // The plan's note snapshot is read before anything it covers.
  const snap = await deps.mu.readGoalNoteSnapshot?.(goal);
  const g = await deps.projector.goal(ws, id);
  if (!g.ok) {
    report.refused ??= `cannot read goal ${goal}: ${g.message}`;
    return report;
  }
  report.decisions = await migrateJoins(deps, g.data, ws, id, opts, write, snap);
  report.landings = await migrateLandings(deps, g.data, opts, write);
  return report;
}

// ---- JOIN [v1] -----------------------------------------------------------------

async function migrateJoins(
  deps: MigrationDeps,
  data: GoalData,
  ws: string,
  id: string,
  opts: MigrationOptions,
  write: string | null,
  snap: Awaited<ReturnType<NonNullable<MuAdapter["readGoalNoteSnapshot"]>>> | undefined,
): Promise<DecisionMigration[]> {
  const goal: TaskKey = `${ws}/${id}`;
  const detail = await deps.mu.readTaskDetail(ws, id);
  const notes = detail.data?.notes;
  if (!notes) return [];
  const attributable = notes.filter((n) => n.author === MURAL_AUTHOR && joinSetOf(n.text));
  const setIds = [...new Set(attributable.map((n) => joinSetOf(n.text) as string))];
  const out: DecisionMigration[] = [];
  const planned: { m: DecisionMigration; revisions: unknown[] }[] = [];
  for (const setId of setIds) {
    const joins = attributable.filter((n) => joinSetOf(n.text) === setId);
    const m: DecisionMigration = { setId, status: "skipped", notes: joins.map((n) => n.seq) };
    out.push(m);
    const plan = await planSet(deps, data, notes, joins, goal, setId, opts.originViews ?? {});
    if (typeof plan === "string") {
      m.reason = plan;
      continue;
    }
    m.notes = plan.chain.map((r) => r.seq);
    m.legacyNotes = plan.chain.map((r) => r.hlc);
    if (plan.imported) {
      m.status = "already-imported";
      m.ids = plan.imported;
      if (!write) continue;
    } else m.status = "planned";
    if (snap?.health.status !== "ok" || !snap.data) {
      m.status = "skipped";
      m.reason = `cannot read ${goal}'s note snapshot (${snap?.health.message ?? snap?.health.status ?? "no reader"})`;
      continue;
    }
    if (write) planned.push({ m, revisions: plan.revisions });
  }
  if (!planned.length || !snap?.data || write === null) return out;
  // Nothing moved under the plan: the snapshot still holds after every read it covers.
  const again = await deps.mu.readGoalNoteSnapshot?.(goal);
  for (const { m, revisions } of planned) {
    if (again?.data !== snap.data) {
      m.status = "failed";
      m.reason = `${goal}'s notes changed while planning; nothing written, run again`;
      continue;
    }
    const r = await deps.actions.importLegacyDecision(
      ws,
      id,
      { setId: m.setId, revisions, expectedNoteSnapshot: snap.data },
      write,
    );
    if (!r.ok) {
      m.status = "failed";
      m.reason = r.message ?? r.code;
      continue;
    }
    const d = r.data as { records?: { id: string }[]; replayed?: boolean } | undefined;
    m.status = d?.replayed === true ? "already-imported" : "imported";
    if (d?.records) m.ids = d.records.map((x) => x.id);
  }
  return out;
}

async function planSet(
  deps: MigrationDeps,
  data: GoalData,
  notes: readonly Note[],
  joins: readonly Note[],
  goal: TaskKey,
  setId: string,
  views: OriginViews,
): Promise<string | { chain: JoinRev[]; revisions: unknown[]; imported?: string[] }> {
  const set: GoalSet | undefined = data.sets?.find((s) => s.id === setId);
  if (!set) return `no LAUNCH [v1] roster for set ${setId} on ${goal}`;
  const roster = set.slots.map((s) => s.ref);
  for (const l of notes.filter((n) => n.author === MURAL_AUTHOR && launchSetOf(n.text) === setId)) {
    const p = parseLaunch(l, () => true);
    if (!p || rosterKey(p.slots) !== rosterKey(roster))
      return `LAUNCH note #${l.seq} disagrees with set ${setId}'s roster: no one canonical roster`;
  }
  const refs = new Set(roster);
  const revs: JoinRev[] = [];
  for (const n of joins) {
    if (n.kind !== "review") return `JOIN note #${n.seq} is not a review note`;
    const j = parseJoin(n, (r) => refs.has(r));
    if (!j || j.set !== setId || j.entries.length !== refs.size)
      return `JOIN note #${n.seq} is malformed or not a complete partition of set ${setId}`;
    const puts = await deps.mu.readNoteOpRefs?.(goal, n.seq);
    if (puts?.health.status !== "ok" || !puts.data)
      return `cannot read the puts of note #${n.seq} (${puts?.health.message ?? puts?.health.status ?? "no reader"})`;
    if (puts.data.length !== 1)
      return `JOIN note #${n.seq} has ${puts.data.length} surviving puts (needs exactly one)`;
    revs.push({ seq: n.seq, hlc: puts.data[0] as string, join: j });
  }
  const chain = linkChain(revs, views, setId);
  if (typeof chain === "string") return chain;

  const read = await deps.mu.readDecisionSet?.(goal, setId, { expectedCandidates: roster });
  if (read?.health.status !== "ok" || !read.data)
    return `cannot read set ${setId}'s typed history (${read?.health.message ?? read?.health.status ?? "no reader"})`;
  const existing = [...read.data.revisions, ...read.data.foreign];
  let imported: string[] | undefined;
  if (existing.length) {
    const byNote = new Map(existing.map((r) => [r.legacyNote, r.id]));
    const exact = existing.length === chain.length && chain.every((r) => byNote.has(r.hlc));
    if (!exact) {
      const late = chain.filter((r) => !byNote.has(r.hlc)).map((r) => `#${r.seq}`);
      return `set ${setId} already has typed history (${existing.length} revision(s)); not filled around${late.length ? `: JOIN note(s) ${late.join(", ")} never imported (shown as dashed divergence)` : ""}`;
    }
    imported = chain.map((r) => byNote.get(r.hlc) as string);
  }
  const revisions = chain.map((r) => ({
    candidates: roster.map(canonicalRef),
    dispositions: r.join.entries.map((e) => ({
      ref: canonicalRef(e.ref),
      verdict: e.verdict,
      reason: e.reason,
    })),
    evidence: r.join.evidence.map((e) => ({ ref: canonicalRef(e.ref), sha256: e.sha256 })),
    rationale: r.join.rationale,
    legacyNote: r.hlc,
  }));
  return { chain, revisions, ...(imported ? { imported } : {}) };
}

/** The set's revisions as one linear chain, root first, or why they are not one. */
function linkChain(
  revs: readonly JoinRev[],
  views: OriginViews,
  setId: string,
): JoinRev[] | string {
  const roots = revs.filter((r) => r.join.supersedes === undefined);
  if (roots.length !== 1)
    return roots.length === 0
      ? `set ${setId} has no root JOIN (every note supersedes another)`
      : `set ${setId} has ${roots.length} root JOINs (notes ${roots.map((r) => `#${r.seq}`).join(", ")}): ambiguous`;
  const childOf = new Map<JoinRev, JoinRev>();
  for (const c of revs) {
    const k = c.join.supersedes;
    if (k === undefined) continue;
    const view = views[c.hlc];
    if (!view)
      return `JOIN note #${c.seq} supersedes=${k} needs its origin view (--origin-views, keyed by its put ${c.hlc})`;
    const hlcs = Object.entries(view)
      .filter(([ord]) => ord !== "completion")
      .map(([, h]) => h);
    if (new Set(hlcs).size !== hlcs.length)
      return `the origin view of note #${c.seq} names one note under two ordinals`;
    const at = view[String(k)];
    if (!at) return `the origin view of note #${c.seq} has no ordinal ${k}`;
    const p = revs.find((r) => r.hlc === at);
    if (!p)
      return `the origin view of note #${c.seq} maps ${k} to ${at}, no surviving JOIN of set ${setId}`;
    if (compareHlc(p.hlc, c.hlc) >= 0)
      return `the origin view of note #${c.seq} names a predecessor that is not older than it`;
    if (childOf.has(p)) return `JOIN note #${p.seq} is superseded twice: not one chain`;
    childOf.set(p, c);
  }
  const chain = [roots[0] as JoinRev];
  for (let c = childOf.get(chain[0] as JoinRev); c; c = childOf.get(c)) {
    if (chain.includes(c)) return `set ${setId}'s supersedes links form a cycle`;
    chain.push(c);
  }
  if (chain.length !== revs.length)
    return `set ${setId}'s JOIN notes are not one complete chain from its root`;
  return chain;
}

// ---- LANDED [v1] ---------------------------------------------------------------

async function migrateLandings(
  deps: MigrationDeps,
  data: GoalData,
  opts: MigrationOptions,
  write: string | null,
): Promise<LandingMigration[]> {
  const out: LandingMigration[] = [];
  for (const node of data.nodes) {
    if (node.kind !== "task") continue;
    const [ws, id] = node.key.split("/") as [string, string];
    const unit: TaskKey = `${ws}/${id}`;
    const detail = await deps.mu.readTaskDetail(ws, id);
    const landed = (detail.data?.notes ?? []).filter((n) => /^LANDED \[v1\]/.test(headOf(n.text)));
    if (!landed.length) continue;
    const ctx = await unitContext(deps, ws, id);
    for (const n of landed) {
      const m: LandingMigration = { unit, note: n.seq, status: "skipped" };
      out.push(m);
      const r = await planLanding(deps, opts, ctx, unit, n, m);
      if (typeof r === "string") {
        m.reason = r;
        continue;
      }
      if (r === null || write === null) continue;
      const res = await deps.actions.recordLanding({ ...r, dbPath: write });
      if (!res.ok) {
        m.status = "failed";
        m.reason = res.message ?? res.code;
        continue;
      }
      const d = res.data as { record?: { id: string }; replayed?: boolean } | undefined;
      m.status = d?.replayed === true ? "already-imported" : "imported";
      if (d?.record) m.receipt = d.record.id;
    }
  }
  return out;
}

interface UnitContext {
  completion: Awaited<ReturnType<NonNullable<MuAdapter["readLandingCompletion"]>>> | undefined;
  receipts: Awaited<ReturnType<NonNullable<MuAdapter["readLandingReceipts"]>>> | undefined;
  /** The unit's tip inputs (live worktree, else close record), or why they are unknown. */
  tip: TipInputs | string;
}

async function unitContext(deps: MigrationDeps, ws: string, id: string): Promise<UnitContext> {
  const unit: TaskKey = `${ws}/${id}`;
  const completion = await deps.mu.readLandingCompletion?.(unit);
  const receipts = await deps.mu.readLandingReceipts?.(unit);
  const t = await deps.projector.task(ws, id);
  let tip: TipInputs | string;
  if (!t.ok) tip = `cannot read ${unit}: ${t.message}`;
  else if (t.data.owner && !t.data.ownerWorkstream)
    tip = `the owner ${t.data.owner} of ${unit} has no exact identity`;
  else if (t.data.owner && t.data.ownerWorkstream)
    tip = {
      worktree: await deps.projector.agentWorktree(
        t.data.ownerWorkstream,
        t.data.owner,
        t.data.ownerIncarnation,
      ),
    };
  else tip = { close: await deps.projector.closeRecord(ws, id) };
  return { completion, receipts, tip };
}

/** The `mu landing record` call for one note, null when it is already imported (`m` says so),
 *  else why it is skipped. */
async function planLanding(
  deps: MigrationDeps,
  opts: MigrationOptions,
  ctx: UnitContext,
  unit: TaskKey,
  n: Note,
  m: LandingMigration,
): Promise<string | Omit<LandingSpec, "dbPath"> | null> {
  const git = deps.git ?? defaultGit;
  if (n.author !== MURAL_AUTHOR) return `not written by mural (author ${n.author || "none"})`;
  const l = parseLanded(n);
  if (!l) return "not a strict LANDED [v1] line";
  if (l.unit !== unit) return `names unit ${l.unit}, not ${unit}`;
  const puts = await deps.mu.readNoteOpRefs?.(unit, n.seq);
  if (puts?.health.status !== "ok" || !puts.data)
    return `cannot read the note's puts (${puts?.health.message ?? puts?.health.status ?? "no reader"})`;
  if (puts.data.length !== 1)
    return `${puts.data.length} surviving puts of this note (needs exactly one): ambiguous`;
  const hlc = puts.data[0] as string;
  m.legacyNote = hlc;
  m.mode = l.verified;
  const prior = ctx.receipts?.data?.find((r) => r.legacyNote === hlc);
  if (prior) {
    m.status = "already-imported";
    m.receipt = prior.id;
    return null;
  }
  const c = ctx.completion;
  if (c?.health.status !== "ok")
    return `cannot read ${unit}'s completion (${c?.health.message ?? c?.health.status ?? "no reader"})`;
  if (!c.data) return `${unit} has no current completion (not CLOSED/done)`;
  if (compareHlc(hlc, c.data) <= 0)
    return `stale: written at ${hlc}, before ${unit}'s current completion ${c.data}`;
  // A later note HLC (even on the completion's machine) is no proof: the legacy writer resolved
  // the source and wrote the note separately, so a reopen/reclose in between leaves a newer
  // note over older evidence. Only the writer's retained view of the completion it saw counts.
  const saw = opts.originViews?.[hlc]?.completion;
  if (saw === undefined)
    return `no origin view of the completion this note's writer saw (--origin-views { "${hlc}": { "completion": <HLC> } }); stays dashed: re-attest it with L`;
  if (saw !== c.data)
    return `its writer saw completion ${saw}, not ${unit}'s current completion ${c.data}; stays dashed: re-attest it with L`;
  if (typeof ctx.tip === "string") return ctx.tip;

  const named = opts.repo ?? l.repo;
  const repo = named.startsWith("/") ? await checkoutRoot(git, named) : null;
  if (!repo) return `${named} is not a readable git checkout`;
  const target = await namedBranch(git, repo, l.ref);
  const targetSha = target ? await revParse(git, repo, target) : null;
  if (!target || !targetSha) return `${l.ref} is not a named branch in ${repo}`;
  const landedSha = await revParse(git, repo, l.landed);
  if (!landedSha) return `landed ${l.landed} is not one commit in ${repo}`;
  const sourceSha = await revParse(git, repo, l.sourceSha);
  if (!sourceSha) return `source ${l.sourceSha} is not one commit in ${repo}`;
  if ((await isAncestor(git, repo, landedSha, target)) !== true)
    return `landed ${short(landedSha)} is not on ${target} in ${repo}`;
  const tip = await resolveTip(git, ctx.tip);
  if (tip && tip.sha !== sourceSha)
    return `the note's source ${short(sourceSha)} is not ${unit}'s current tip ${short(tip.sha)}`;
  const base = unitBase(tip, ctx.tip);
  const baseSha = base ? await revParse(git, repo, base) : null;
  if (base && !baseSha) return `${unit}'s base ${short(base)} is not in ${repo}`;
  if (l.verified === "ancestor") {
    if (sourceSha !== landedSha) return "ancestor mode needs source = landed";
    if (!baseSha) return `ancestor mode needs ${unit}'s base, which mu does not know`;
    if ((await isAncestor(git, repo, sourceSha, baseSha)) !== false)
      return `base..source is empty in ${repo}`;
  } else {
    const problem = await attestSourceProblem(git, repo, {
      source: sourceSha,
      landed: landedSha,
      base: baseSha ?? undefined,
    });
    if (problem) return problem;
  }
  m.status = "planned";
  const [ws, id] = unit.split("/") as [string, string];
  return {
    workstream: ws,
    unit: id,
    repo,
    target,
    targetSha,
    completion: c.data,
    sourceSha,
    landedSha,
    mode: l.verified,
    ...(baseSha ? { baseSha } : {}),
    legacyNote: hlc,
  };
}

/** The report as lines for a terminal. */
export function formatReport(r: MigrationReport): string {
  const out = [`${r.apply ? "apply" : "dry run"}: ${r.goal}`];
  if (r.refused) out.push(`refused: ${r.refused}`);
  for (const d of r.decisions)
    out.push(
      `JOIN set=${d.setId} (notes ${d.notes.map((n) => `#${n}`).join(", ")}): ${d.status}${d.reason ? `: ${d.reason}` : ""}`,
    );
  for (const l of r.landings)
    out.push(`LANDED ${l.unit} note #${l.note}: ${l.status}${l.reason ? `: ${l.reason}` : ""}`);
  if (!r.decisions.length && !r.landings.length) out.push("no JOIN [v1] or LANDED [v1] notes");
  return out.join("\n");
}
