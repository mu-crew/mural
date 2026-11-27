// Landing evidence (spec docs/design/fork-split-join-spec.md §4/§6). Read-only git via
// execFile argv arrays (never a shell, never a mutating verb) and the pure close guard.
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { type Landed, parseLanded } from "../shared/conventions.js";
import type { GoalData, WorkNode } from "../shared/types.js";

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
const NAME_RE = /^[a-z0-9_][a-z0-9_-]*$/;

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

export type TipSource = "worktree" | "branch" | "note";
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

export interface TipInputs {
  /** The selected target's checkout: where preserved branches and note shas resolve. */
  repo?: string | undefined;
  /** mu's worktree row for the task's agent, when it has one. */
  worktree?: WorktreeFact | null;
  workstream: string;
  agent?: string | null;
  /** Agents that held the task before (note authors): after `mu agent close` clears the
   *  owner, their preserved branches are still the unit's work. */
  pastAgents?: readonly string[];
  /** Task notes, oldest first. */
  notes: { kind: string; text: string }[];
}

/** Only explicitly marked shas count (`tip: <sha>`, `commit: <sha>`, `tip=<sha>`). */
const MARK_RE = /\b(?:tip|commit)\s*[:=]\s*([0-9a-fA-F]{7,40})\b/g;
/** mu's standard close note: `CLOSE: <sha> …` (the first token is the commit). */
const CLOSE_RE = /^\s*CLOSE:\s*([0-9a-fA-F]{7,40})(?![0-9A-Za-z])/;

/** Exact preserved branches `mu/<ws>/<agent>-<sha12>` (mu names a kept branch after the
 *  first 12 of its HEAD, so a longer agent name sharing the prefix never matches). */
async function preservedBranches(git: Git, repo: string, ws: string, agent: string) {
  if (!NAME_RE.test(agent) || !NAME_RE.test(ws)) return [];
  const prefix = `refs/heads/mu/${ws}/${agent}-`;
  const r = await git(repo, ["for-each-ref", "--format=%(refname) %(objectname)", `${prefix}*`]);
  if (r.code !== 0) return [];
  return r.stdout.split("\n").flatMap((l) => {
    const [ref, sha] = l.trim().split(" ");
    const suffix = ref?.startsWith(prefix) ? ref.slice(prefix.length) : "";
    return /^[0-9a-f]{12}$/.test(suffix) && sha && FULL_SHA.test(sha) && sha.startsWith(suffix)
      ? [sha]
      : [];
  });
}

/** live worktree → exact preserved `mu/<ws>/<agent>-<sha12>` → marked report/close sha. */
export async function resolveTip(git: Git, i: TipInputs): Promise<Tip | null> {
  const wt = i.worktree;
  if (wt?.path) {
    const root = await checkoutRoot(git, wt.path);
    if (root && (await samePath(root, wt.path))) {
      const sha = await revParse(git, wt.path, "HEAD");
      if (sha) return { sha, source: "worktree", ...(wt.base ? { base: wt.base } : {}) };
    }
  }
  if (!i.repo) return null;
  // The live owner first; then the task's past agents, whose kept branches must agree.
  const tiers = [i.agent ? [i.agent] : [], [...new Set(i.pastAgents ?? [])]];
  for (const agents of tiers) {
    const shas = new Set<string>();
    for (const a of agents)
      for (const sha of await preservedBranches(git, i.repo, i.workstream, a)) shas.add(sha);
    if (shas.size === 1) return { sha: [...shas][0] as string, source: "branch" };
    if (shas.size > 1) return null; // a reused agent name or disagreeing owners: ambiguous
  }
  for (const n of [...i.notes].reverse()) {
    if (n.kind !== "report" && n.kind !== "close") continue;
    const marked = [...n.text.matchAll(MARK_RE)].map((m) => (m[1] as string).toLowerCase());
    const closeSha = n.kind === "close" ? CLOSE_RE.exec(n.text)?.[1] : undefined;
    if (closeSha) marked.push(closeSha.toLowerCase());
    if (marked.length === 0) continue;
    const shas = new Set<string>();
    for (const tok of marked) {
      const sha = await revParse(git, i.repo, tok);
      if (!sha) return null; // a marked tip this repo cannot read: unknown, never a guess
      shas.add(sha);
    }
    return shas.size === 1 ? { sha: [...shas][0] as string, source: "note" } : null;
  }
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
}

export async function ladder(git: Git, i: LadderInputs): Promise<LandingEvidence> {
  const tipInfo = i.tip ? { tip: i.tip.sha, tipSource: i.tip.source } : {};
  const unverified = (why: string, extra: Partial<LandingEvidence> = {}): LandingEvidence => ({
    rung: "unverified",
    solid: false,
    label: UNVERIFIED_LABEL,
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
      if (tip ? !tip.startsWith(src) : !(await revParse(git, repo, src))) continue;
      if ((await checkoutRoot(git, a.repo)) !== repo) continue;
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
    return a ? attestedEvidence(a) : unverified("no source tip resolved");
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
        data: { notes: { seq: number; author: string; kind: string; text: string }[] };
      }
    | { ok: false }
  >;
  /** mu's worktree row for an agent (SDK); null when it has none or it cannot be read. */
  agentWorktree(ws: string, agent: string): Promise<WorktreeFact | null>;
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

/** Agents that wrote on the task (note authors): its past owners after `mu agent close`. */
export const pastAgents = (notes: readonly { author?: string }[]) =>
  [...new Set(notes.map((n) => n.author ?? ""))].filter((a) => NAME_RE.test(a) && a !== "mural");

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
  explicit: { repo?: string | undefined; target?: string | undefined } = {},
): Promise<GoalLanding> {
  const done = (n: WorkNode) => n.status === "CLOSED" && n.substate === "done";
  const relevant = goal.nodes.filter(
    (n) => n.kind === "task" && n.key !== goal.goalKey && (done(n) || isMerge(n)),
  );
  const worktrees = new Map<string, WorktreeFact | null>();
  for (const n of relevant)
    if (n.owner && !worktrees.has(n.owner))
      worktrees.set(n.owner, await deps.agentWorktree(goal.workstream, n.owner));
  const sel = await selectTarget(git, explicit, worktrees.values());
  const target = "target" in sel ? sel.target : null;
  const units: UnitLanding[] = [];
  const merges: MergeVerdict[] = [];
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
    const attested = notes.flatMap((x) => {
      const l = parseLanded(x);
      return l && l.verified === "attested" && l.unit === n.key ? [l] : [];
    });
    const tip = t.ok
      ? await resolveTip(git, {
          repo: target?.repo,
          worktree: n.owner ? worktrees.get(n.owner) : null,
          workstream: goal.workstream,
          agent: n.owner,
          pastAgents: pastAgents(notes),
          notes,
        })
      : null;
    const ev = t.ok
      ? await ladder(git, { target: target ?? undefined, tip, attested })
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
    guard: closeGuard(goal, merges, problems),
  };
}

// ---- Close guard (client-side in Slice 1; upstream ask #10) -----------------

export type CloseGuard = { ok: true } | { ok: false; reasons: string[] };

export function closeGuard(
  goal: GoalData,
  merges: readonly MergeVerdict[] = [],
  landingProblems: readonly string[] = [],
): CloseGuard {
  const reasons: string[] = [];
  const rejected = new Set<string>();
  const nodeOf = new Map(goal.nodes.map((n) => [n.key, n]));
  for (const e of goal.edges) {
    if (e.kind !== "blocks" || e.to !== goal.goalKey) continue;
    const b = nodeOf.get(e.from);
    if (b && b.kind === "task" && b.status === "CLOSED" && b.substate === "rejected") {
      rejected.add(b.key);
      reasons.push(`required blocker ${b.key} is closed as rejected`);
    }
  }
  if (goal.wavesUnreadable) reasons.push("wave state unknown: mu overview unreadable");
  for (const w of goal.waves)
    if (w.tally.pending > 0) reasons.push(`wave ${w.wave} is still running (${w.tally.pending})`);
  for (const m of merges) {
    if (m.state === "detached")
      reasons.push(`merge task ${m.key} has a tip that is not on the target ref`);
    else if (m.state === "unknown" && !rejected.has(m.key))
      reasons.push(`merge task ${m.key}: landing unknown (${m.why ?? "unverified"})`);
  }
  reasons.push(...landingProblems);
  return reasons.length ? { ok: false, reasons } : { ok: true };
}
