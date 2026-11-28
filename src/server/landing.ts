// Landing evidence (spec docs/design/fork-split-join-spec.md §4/§6). Read-only git via
// execFile argv arrays (never a shell, never a mutating verb) and the pure close guard.
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import type { Landing } from "@mu-crew/mu";
import { type Landed, parseLanded } from "../shared/conventions.js";
import type { GoalData, WorkNode } from "../shared/types.js";
import { SETTLED } from "./goals.js";

export interface GitRun {
  code: number;
  stdout: string;
}
export type Git = (repo: string, args: string[]) => Promise<GitRun>;

/** The env git runs with: every inherited `GIT_*` override (GIT_DIR, GIT_WORK_TREE,
 *  GIT_INDEX_FILE, GIT_CONFIG*, GIT_COMMON_DIR, GIT_OBJECT_DIRECTORY, …) is dropped, so
 *  `-C <repo>` alone selects the repository. */
export function gitEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!k.startsWith("GIT_")) out[k] = v;
  out.GIT_OPTIONAL_LOCKS = "0";
  return out;
}

/** Read-only git. Only verbs used below are ever passed; `-C` pins the repo. */
export const defaultGit: Git = (repo, args) =>
  new Promise((res) => {
    execFile(
      "git",
      ["-C", repo, ...args],
      { timeout: 15_000, maxBuffer: 1024 * 1024, encoding: "utf8", env: gitEnv() },
      (err, stdout) => {
        if (!err) return res({ code: 0, stdout });
        const e = err as { code?: string | number };
        res({ code: typeof e.code === "number" ? e.code : 128, stdout: String(stdout ?? "") });
      },
    );
  });

const SHA_RE = /^[0-9a-f]{7,40}$/;
const FULL_SHA = /^[0-9a-f]{40}$/;
const REF_RE = /^[A-Za-z0-9_][A-Za-z0-9._/@+-]*$/;

export const isSha = (s: string) => SHA_RE.test(s);
export const isRef = (s: string) => REF_RE.test(s) && !s.includes("..");

/** The full name of a named branch (`refs/heads/…`) for `ref`, or null: a raw sha, tag or
 *  any other revision is not a target (a detached commit is trivially "on" itself). */
export async function namedBranch(git: Git, repo: string, ref: string): Promise<string | null> {
  if (!isRef(ref) || !(await revParse(git, repo, ref))) return null;
  const r = await git(repo, ["rev-parse", "--symbolic-full-name", ref]);
  const full = r.stdout.trim();
  return r.code === 0 && /^refs\/heads\/[^\s]+$/.test(full) && !full.includes("..") ? full : null;
}

export async function revParse(git: Git, repo: string, rev: string): Promise<string | null> {
  const r = await git(repo, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);
  const sha = r.stdout.trim();
  return r.code === 0 && FULL_SHA.test(sha) ? sha : null;
}

/** The checkout `path` belongs to (`rev-parse --show-toplevel`); null when it is none. */
export async function checkoutRoot(git: Git, path: string): Promise<string | null> {
  if (!path.startsWith("/")) return null;
  const r = await git(path, ["rev-parse", "--show-toplevel"]);
  const top = r.stdout.trim();
  return r.code === 0 && top.startsWith("/") ? top : null;
}

async function samePath(a: string, b: string): Promise<boolean> {
  const real = (p: string) => realpath(p).catch(() => null);
  const [x, y] = await Promise.all([real(a), real(b)]);
  return x !== null && x === y;
}

/** True/false when git answered, null when it could not (bad repo or ref). */
export async function isAncestor(
  git: Git,
  repo: string,
  sha: string,
  ref: string,
): Promise<boolean | null> {
  if (!isSha(sha) || !isRef(ref)) return null;
  const r = await git(repo, ["merge-base", "--is-ancestor", sha, ref]);
  return r.code === 0 ? true : r.code === 1 ? false : null;
}

export type TipSource = "worktree" | "close";
export interface Tip {
  sha: string;
  source: TipSource;
  /** The commit the unit's worktree was created from, when mu recorded it. */
  base?: string;
}

/** mu's worktree registry row for an agent (SDK `getWorktreeFor`). */
export interface WorktreeFact {
  path: string;
  root: string;
  base: string;
}

/** The `agent.close` op of the task's last owner (SDK `readCloseLanding`, mu 6). */
export interface CloseRecord {
  agent: string;
  /** null: the close handled no local tree. */
  landing: Landing | null;
}

export interface TipInputs {
  /** mu's worktree row for the task's live agent, when it has one. */
  worktree?: WorktreeFact | null;
  /** mu's close record of the task's past owner, when it has one. */
  close?: CloseRecord | null;
}

/** live worktree HEAD (+ mu's base) → the head / base mu recorded at `agent close`. */
export async function resolveTip(git: Git, i: TipInputs): Promise<Tip | null> {
  const wt = i.worktree;
  if (wt?.path) {
    const root = await checkoutRoot(git, wt.path);
    if (root && (await samePath(root, wt.path))) {
      const sha = await revParse(git, wt.path, "HEAD");
      if (sha) return { sha, source: "worktree", ...(wt.base ? { base: wt.base } : {}) };
    }
  }
  const l = i.close?.landing;
  if (!l?.headSha || !FULL_SHA.test(l.headSha)) return null;
  return { sha: l.headSha, source: "close", ...(l.baseSha ? { base: l.baseSha } : {}) };
}

/** The unit's base, when mu knows it: the tip's own, else the live worktree's registry row,
 *  else the agent.close record. */
export function unitBase(tip: Tip | null, i: TipInputs): string | undefined {
  return tip?.base ?? (i.worktree?.base || i.close?.landing?.baseSha || undefined);
}

/** Spec §6 rung 2: a source equal to the landed commit, or at/behind the unit's known base,
 *  is never an attestation. null = acceptable, else why not. Shared by `L` and the ladder. */
export async function attestSourceProblem(
  git: Git,
  repo: string,
  a: { source: string; landed: string; base?: string | undefined },
): Promise<string | null> {
  const source = await revParse(git, repo, a.source);
  if (!source) return `${a.source} is not a commit in ${repo}`;
  if (source === (await revParse(git, repo, a.landed)))
    return "source_sha is the landed commit: name the unit's own tip";
  if (a.base && (await isAncestor(git, repo, source, a.base)) !== false)
    return `source_sha ${a.source.slice(0, 12)} is the unit's base or before it`;
  return null;
}

// LANDED [v1] lives in ../shared/conventions.ts with LAUNCH/JOIN.
export { formatLanded, type Landed, parseLanded } from "../shared/conventions.js";

// ---- Ladder ----------------------------------------------------------------

export type Rung = "landed" | "attested" | "patch-matched" | "unverified";
export interface LandingEvidence {
  rung: Rung;
  /** Solid for rungs 1-2 only; everything else is drawn dashed. */
  solid: boolean;
  label: string;
  /** Why the unit is not on a stronger rung, when that is known. */
  why?: string;
  tip?: string;
  tipSource?: TipSource;
  target?: { repo: string; ref: string };
  landedSha?: string;
  /** git's answer to `--is-ancestor <tip> <ref>`; absent when it was not asked. */
  onTarget?: boolean | null;
}

const UNVERIFIED_LABEL = "closed (mu) · landing unverified";

export interface LadderInputs {
  /** The selected target (repo = its checkout root); absent means nothing can be verified. */
  target?: { repo: string; ref: string } | undefined;
  tip?: Tip | null | undefined;
  /** LANDED [v1] records on the unit's task (verified=attested), oldest first. */
  attested?: Landed[];
  /** Why no tip resolved, when known (shown instead of the generic label). */
  noTip?: { why: string; label: string };
  /** The unit's base when known (see `unitBase`); a receipt at/behind it never counts. */
  base?: string | undefined;
}

export async function ladder(git: Git, i: LadderInputs): Promise<LandingEvidence> {
  const tipInfo = i.tip ? { tip: i.tip.sha, tipSource: i.tip.source } : {};
  const unverified = (why: string, extra: Partial<LandingEvidence> = {}): LandingEvidence => ({
    rung: "unverified",
    solid: false,
    label: (!i.tip && i.noTip?.label) || UNVERIFIED_LABEL,
    why,
    ...tipInfo,
    ...extra,
  });
  if (!i.target || !isRef(i.target.ref)) return unverified("no target selected");
  const { repo, ref } = i.target;
  // Rung 2 re-verifies every time. With a resolved tip a receipt counts only for that tip;
  // without one (e.g. after `mu agent close`), only for its own recorded source commit.
  // Refs compare by the branch they name (`main` = `refs/heads/main`), not as typed.
  let fullRef: string | null | undefined;
  const sameBranch = async (r: string) => {
    if (r === ref) return true;
    if (fullRef === undefined) fullRef = await namedBranch(git, repo, ref);
    return fullRef !== null && (await namedBranch(git, repo, r)) === fullRef;
  };
  const attested = async (tip: string | null) => {
    for (const a of [...(i.attested ?? [])].reverse()) {
      if (a.verified !== "attested" || !(await sameBranch(a.ref))) continue;
      const src = a.sourceSha.toLowerCase();
      if (tip && !tip.startsWith(src)) continue;
      if ((await checkoutRoot(git, a.repo)) !== repo) continue;
      const base = i.tip?.base ?? i.base;
      if (await attestSourceProblem(git, repo, { source: src, landed: a.landed, base })) continue;
      if ((await isAncestor(git, repo, a.landed, ref)) === true) return a;
    }
    return null;
  };
  const attestedEvidence = (a: Landed, onTarget?: boolean | null): LandingEvidence => ({
    rung: "attested",
    solid: true,
    label: `landed (attested, ${ref})`,
    ...tipInfo,
    target: i.target,
    landedSha: a.landed,
    ...(onTarget === undefined ? {} : { onTarget }),
  });
  if (!i.tip) {
    const a = await attested(null);
    return a ? attestedEvidence(a) : unverified(i.noTip?.why ?? "no source tip resolved");
  }
  const tip = i.tip.sha;
  // Solid "landed" needs the unit's own commits: a known base with base..tip non-empty.
  // Without a base, a tip on the target could be the target's own history (or the root's HEAD).
  let baseKnown = false;
  if (i.tip.base) {
    const base = await revParse(git, repo, i.tip.base);
    if (!base) return unverified("worktree base unreadable");
    const n = await git(repo, ["rev-list", "--count", `${base}..${tip}`]);
    if (n.code !== 0 || !/^\d+$/.test(n.stdout.trim())) return unverified("base..tip unreadable");
    if (n.stdout.trim() === "0")
      return unverified("base..tip is empty", {
        label: "no code (tip = base) · landing unverified",
      });
    baseKnown = true;
  }
  const onTarget = await isAncestor(git, repo, tip, ref);
  if (onTarget === true && baseKnown)
    return {
      rung: "landed",
      solid: true,
      label: `landed (${ref})`,
      ...tipInfo,
      target: i.target,
      onTarget,
    };
  const a = await attested(tip);
  if (a) return attestedEvidence(a, onTarget);
  if (onTarget === true)
    return unverified("base unknown: cannot tell the unit's commits from the target's", {
      label: "on target · base unknown",
      target: i.target,
      onTarget,
    });
  const r = await git(repo, ["cherry", ref, tip]);
  const lines = r.stdout.split("\n").filter((l) => l.trim() !== "");
  if (r.code === 0 && lines.length > 0 && lines.every((l) => l.startsWith("- ")))
    return {
      rung: "patch-matched",
      solid: false,
      label: `patch-matched (${ref})`,
      ...tipInfo,
      target: i.target,
      onTarget,
    };
  return unverified(onTarget === false ? `tip is not on ${ref}` : `git could not check the tip`, {
    onTarget,
  });
}

/** Attest: the named sha must be an ancestor of the explicit target, or it is refused.
 *  `repo` must already be a checkout root (see `checkoutRoot`). */
export async function verifyAttest(
  git: Git,
  a: { repo: string; ref: string; landed: string },
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!a.repo.startsWith("/")) return { ok: false, message: "repo must be an absolute path" };
  if (!isSha(a.landed)) return { ok: false, message: "landed_sha must be a 7-40 char hex sha" };
  if (!(await namedBranch(git, a.repo, a.ref)))
    return { ok: false, message: `target ${a.ref} is not a branch in ${a.repo}` };
  const r = await isAncestor(git, a.repo, a.landed, a.ref);
  if (r === true) return { ok: true };
  return {
    ok: false,
    message:
      r === false
        ? `${a.landed} is not an ancestor of ${a.ref} in ${a.repo}`
        : `cannot verify ${a.landed} against ${a.ref} in ${a.repo}`,
  };
}

// ---- Goal service ----------------------------------------------------------

export interface LandingDeps {
  task(
    ws: string,
    id: string,
  ): Promise<
    | {
        ok: true;
        data: {
          notes: { seq: number; author: string; kind: string; text: string; current?: boolean }[];
        };
      }
    | { ok: false }
  >;
  /** mu's worktree row of an exact agent incarnation (SDK); null when it has none, it
   *  cannot be read or the incarnation is unknown. */
  agentWorktree(ws: string, agent: string, incarnation?: number): Promise<WorktreeFact | null>;
  /** The task's past owner's `agent.close` record (SDK); null when mu has none. */
  closeRecord(ws: string, id: string): Promise<CloseRecord | null>;
  /** closeRecord for every unit of one landing read at once (one scan of mu's ops). */
  closeRecords?(ws: string, ids: readonly string[]): Promise<Record<string, CloseRecord | null>>;
}

export interface UnitLanding extends LandingEvidence {
  key: string;
  title: string;
}

export type MergeState = "landed" | "detached" | "unknown";
export interface MergeVerdict {
  key: string;
  state: MergeState;
  why?: string;
}

export interface SelectedTarget {
  repo: string;
  ref: string;
  /** The user's explicit input, or the default from a live worktree's root checkout. */
  source: "explicit" | "worktree";
}

export interface GoalLanding {
  /** The target every unit is checked against; null = landing unknown. */
  target: SelectedTarget | null;
  units: UnitLanding[];
  /** Per merge task: landed (verified git fact), detached (git said no), or unknown. */
  merges: MergeVerdict[];
  /** Merge tasks whose tip is verifiably NOT on the target. */
  detached: string[];
  guard: CloseGuard;
}

/** Why a CLOSED/done unit has no tip: a live owner without a worktree, or no close record. */
function noTipReason(owner: string | null, close: CloseRecord | null, known = true) {
  if (owner && !known)
    return { why: "the owner's exact identity is unknown", label: UNVERIFIED_LABEL };
  if (owner) return { why: "the owner has no live worktree", label: UNVERIFIED_LABEL };
  if (close) return { why: "mu recorded no worktree head at close", label: UNVERIFIED_LABEL };
  return {
    why: "no agent.close landing record from mu",
    label: "landing unverified (closed before mu recorded landing)",
  };
}

const isMerge = (n: { id: string }) => /^merge([-_]|$)/i.test(n.id);

async function selectTarget(
  git: Git,
  explicit: { repo?: string | undefined; target?: string | undefined },
  worktrees: Iterable<WorktreeFact | null>,
): Promise<{ target: SelectedTarget } | { problem: string }> {
  if (explicit.repo || explicit.target) {
    if (!explicit.repo || !explicit.target)
      return { problem: "landing unknown: need both an absolute repo and a target ref" };
    const root = await checkoutRoot(git, explicit.repo);
    if (!root)
      return { problem: `landing unknown: ${explicit.repo} is not a readable git checkout` };
    if (!(await namedBranch(git, root, explicit.target)))
      return {
        problem: `landing unknown: target ${explicit.target} is not a branch in ${root}`,
      };
    return { target: { repo: root, ref: explicit.target, source: "explicit" } };
  }
  for (const w of worktrees) {
    const root = w?.root ? await checkoutRoot(git, w.root) : null;
    if (!root) continue;
    const r = await git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
    const ref = r.stdout.trim();
    if (r.code === 0 && (await namedBranch(git, root, ref)))
      return { target: { repo: root, ref, source: "worktree" } };
  }
  return { problem: "landing unknown: no repo / target ref selected" };
}

export async function goalLanding(
  git: Git,
  deps: LandingDeps,
  goal: GoalData,
  explicit: {
    repo?: string | undefined;
    target?: string | undefined;
    /** Split launches this server has in flight on the Goal (the Close guard's input). */
    launching?: readonly string[] | undefined;
    /** The guard's clock (ms since epoch); default now. */
    now?: number | undefined;
  } = {},
): Promise<GoalLanding> {
  const done = (n: WorkNode) => n.status === "CLOSED" && n.substate === "done";
  const relevant = goal.nodes.filter(
    (n) => n.kind === "task" && n.key !== goal.goalKey && (done(n) || isMerge(n)),
  );
  // The owner is its exact incarnation's `<workstream>/<name>`, never the bare name read in
  // the Goal's workstream (a namesake elsewhere would supply the tip); unknown = no tip.
  // Its checkout is the one that incarnation's agent row names, never a reaped namesake's.
  const ownerKey = (n: WorkNode) =>
    n.owner && n.ownerWorkstream ? `${n.ownerWorkstream}/${n.owner}#${n.ownerIncarnation}` : null;
  const worktrees = new Map<string, WorktreeFact | null>();
  for (const n of relevant) {
    const k = ownerKey(n);
    if (k && n.owner && n.ownerWorkstream && !worktrees.has(k))
      worktrees.set(k, await deps.agentWorktree(n.ownerWorkstream, n.owner, n.ownerIncarnation));
  }
  const sel = await selectTarget(git, explicit, worktrees.values());
  const target = "target" in sel ? sel.target : null;
  const units: UnitLanding[] = [];
  const merges: MergeVerdict[] = [];
  // Every closed unowned unit's close record, in one read when the deps can batch it.
  const closeIds = relevant.filter((n) => done(n) && !n.owner).map((n) => n.id);
  const batch =
    deps.closeRecords && closeIds.length
      ? await deps.closeRecords(goal.workstream, closeIds)
      : null;
  for (const n of relevant) {
    if (!done(n)) {
      // Only CLOSED/done units make landing claims. A merge that is still open, or was
      // rejected, has landed nothing; superseded / wontfix merges claim nothing either way.
      if (n.status !== "CLOSED")
        merges.push({ key: n.key, state: "unknown", why: `it is ${n.status}, not closed done` });
      else if (n.substate === "rejected")
        merges.push({ key: n.key, state: "unknown", why: "it is closed as rejected" });
      continue;
    }
    const t = await deps.task(goal.workstream, n.id);
    const notes = t.ok ? t.data.notes : [];
    // A receipt proves only the completion it was written for: one from before the task's
    // latest claim / release / reopen is stale (a recompleted merge needs a new one).
    const attested = notes.flatMap((x) => {
      const l = x.current === true ? parseLanded(x) : null;
      return l && l.verified === "attested" && l.unit === n.key ? [l] : [];
    });
    const close = n.owner
      ? null
      : batch
        ? (batch[n.id] ?? null)
        : await deps.closeRecord(goal.workstream, n.id);
    const k = ownerKey(n);
    const worktree = k ? worktrees.get(k) : null;
    const tip = await resolveTip(git, { worktree, close });
    const noTip = noTipReason(n.owner, close, k !== null);
    const base = unitBase(tip, { worktree, close });
    const ev = t.ok
      ? await ladder(git, { target: target ?? undefined, tip, attested, noTip, base })
      : await ladder(git, {});
    const unit: UnitLanding = { key: n.key, title: n.title, ...ev };
    if (!t.ok) unit.why = "task notes unreadable";
    units.push(unit);
    if (isMerge(n))
      merges.push(
        ev.rung === "landed" || ev.rung === "attested"
          ? { key: n.key, state: "landed" }
          : ev.onTarget === false
            ? { key: n.key, state: "detached" }
            : { key: n.key, state: "unknown", why: unit.why ?? "no verified tip" },
      );
  }
  // Only merge tasks need landing evidence to close; ordinary units are shown, never block.
  const problems = "problem" in sel && merges.length > 0 ? [sel.problem] : [];
  return {
    target,
    units,
    merges,
    detached: merges.filter((m) => m.state === "detached").map((m) => m.key),
    guard: closeGuard(goal, merges, problems, explicit.launching, explicit.now),
  };
}

// ---- Close guard (mural's checks on top of mu's `--if-ready`; upstream ask #10) ----
// mu now refuses a CLOSED/rejected required work blocker itself (`mu task close --if-ready`,
// a rejected finding counts as decided), so the guard no longer re-checks it. It keeps what
// mu cannot see: waves and LAUNCH slots still running, and merge tasks' landing evidence.

export type CloseGuard = { ok: true } | { ok: false; reasons: string[] };

/**
 * The launch window (spec Amendments 2026-11-28, w2fix2): a LAUNCH [v1] set with a slot not
 * observed yet refuses Close while its note is younger than this. Every launcher writes LAUNCH
 * before it registers, adds or spawns (D7), and its slots are observed within seconds (a
 * register / task add) or within a fork spawn's 120s timeout; past the window an unobserved
 * slot is a launch that never happened (its first write failed, or mural restarted) and no
 * longer holds the Goal open.
 */
export const LAUNCH_WINDOW_MS = 10 * 60_000;

export function closeGuard(
  goal: GoalData,
  merges: readonly MergeVerdict[] = [],
  landingProblems: readonly string[] = [],
  launching: readonly string[] = [],
  now: number = Date.now(),
): CloseGuard {
  const reasons: string[] = [];
  // A split this server is still launching on the Goal: its LAUNCH slots may have no
  // registration yet, so neither the slots below nor mu's --if-ready can see its calls.
  for (const l of launching) reasons.push(`split ${l} is still launching`);
  // A LAUNCH set with unobserved slots inside the launch window: a launch (here, in another
  // mural, or before a restart) may still be registering them. An unreadable note time is
  // unknown, and refuses.
  for (const set of goal.sets ?? []) {
    const unseen = set.slots.filter((s) => !s.observed).length;
    if (!unseen) continue;
    const at = Date.parse(set.launchedAt ?? "");
    if (!Number.isFinite(at))
      reasons.push(`set ${set.id}: ${unseen} slot(s) not observed, LAUNCH time unknown`);
    else if (now - at < LAUNCH_WINDOW_MS)
      reasons.push(
        `set ${set.id}: ${unseen} slot(s) launched ${Math.max(0, Math.round((now - at) / 1000))}s ago, not observed yet (launch window ${LAUNCH_WINDOW_MS / 60_000} min)`,
      );
  }
  // A rejected required blocker is mu's to judge (work refuses, a finding is decided): its
  // "landing unknown" is not mural's reason on top.
  const rejected = new Set<string>();
  const nodeOf = new Map(goal.nodes.map((n) => [n.key, n]));
  for (const e of goal.edges) {
    if (e.kind !== "blocks" || e.to !== goal.goalKey) continue;
    const b = nodeOf.get(e.from);
    if (b && b.kind === "task" && b.status === "CLOSED" && b.substate === "rejected")
      rejected.add(b.key);
  }
  if (goal.wavesUnreadable) reasons.push("wave state unknown: mu overview unreadable");
  if (goal.setsUnreadable) reasons.push("LAUNCH sets unknown: the Goal's notes are unreadable");
  for (const w of goal.waves)
    if (w.tally.pending > 0) reasons.push(`wave ${w.wave} is still running (${w.tally.pending})`);
  // LAUNCH wave:/delegate: slots: the whole wave or exact call, wherever its calls record.
  for (const set of goal.sets ?? [])
    for (const s of set.slots) {
      if (!s.ref.startsWith("wave:") && !s.ref.startsWith("delegate:")) continue;
      if (s.unknown) reasons.push(`set ${set.id} slot ${s.ref}: state unknown (${s.unknown})`);
      else if (s.observed && s.state && s.state !== "incomplete" && !SETTLED.has(s.state))
        reasons.push(`set ${set.id} slot ${s.ref} is still ${s.state}`);
    }
  for (const m of merges) {
    if (m.state === "detached")
      reasons.push(`merge task ${m.key} has a tip that is not on the target ref`);
    else if (m.state === "unknown" && !rejected.has(m.key))
      reasons.push(`merge task ${m.key}: landing unknown (${m.why ?? "unverified"})`);
  }
  reasons.push(...landingProblems);
  return reasons.length ? { ok: false, reasons } : { ok: true };
}
