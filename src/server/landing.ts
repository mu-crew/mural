// Landing evidence (spec docs/design/fork-split-join-spec.md §4/§6). Read-only git via
// execFile argv arrays (never a shell, never a mutating verb) and the pure close guard.
import { execFile } from "node:child_process";
import type { GoalData } from "../shared/types.js";

export interface GitRun {
  code: number;
  stdout: string;
}
export type Git = (repo: string, args: string[]) => Promise<GitRun>;

/** Read-only git. Only verbs used below are ever passed; `-C` pins the repo. */
export const defaultGit: Git = (repo, args) =>
  new Promise((res) => {
    execFile(
      "git",
      ["-C", repo, ...args],
      {
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      },
      (err, stdout) => {
        if (!err) return res({ code: 0, stdout });
        const e = err as { code?: string | number };
        res({ code: typeof e.code === "number" ? e.code : 128, stdout: String(stdout ?? "") });
      },
    );
  });

const SHA_RE = /^[0-9a-f]{7,40}$/;
const REF_RE = /^[A-Za-z0-9_][A-Za-z0-9._/@+-]*$/;
const NAME_RE = /^[a-z0-9_][a-z0-9_-]*$/;

export const isSha = (s: string) => SHA_RE.test(s);
export const isRef = (s: string) => REF_RE.test(s) && !s.includes("..");

async function revParse(git: Git, repo: string, rev: string): Promise<string | null> {
  const r = await git(repo, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);
  const sha = r.stdout.trim();
  return r.code === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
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
}

export interface TipInputs {
  repo: string;
  /** Live worktree path of the task's agent, when it has one. */
  worktree?: string | null;
  workstream: string;
  agent?: string | null;
  /** Task notes, oldest first. */
  notes: { kind: string; text: string }[];
}

/** live worktree → refs/heads/mu/<ws>/<agent>-* → latest report/close sha. */
export async function resolveTip(git: Git, i: TipInputs): Promise<Tip | null> {
  if (i.worktree) {
    const sha = await revParse(git, i.worktree, "HEAD");
    if (sha) return { sha, source: "worktree" };
  }
  if (i.agent && NAME_RE.test(i.agent) && NAME_RE.test(i.workstream)) {
    const r = await git(i.repo, [
      "for-each-ref",
      "--sort=-committerdate",
      "--format=%(objectname)",
      `refs/heads/mu/${i.workstream}/${i.agent}-*`,
    ]);
    const sha = r.code === 0 ? r.stdout.trim().split("\n")[0] : "";
    if (sha && /^[0-9a-f]{40}$/.test(sha)) return { sha, source: "branch" };
  }
  for (const n of [...i.notes].reverse()) {
    if (n.kind !== "report" && n.kind !== "close") continue;
    for (const tok of [...(n.text.match(/\b[0-9a-f]{7,40}\b/g) ?? [])].reverse()) {
      const sha = await revParse(git, i.repo, tok);
      if (sha) return { sha, source: "note" };
    }
  }
  return null;
}

// ---- LANDED [v1] record (spec §4) ------------------------------------------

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

const LANDED_RE =
  /^LANDED \[v1\] unit=(\S+)@([0-9a-f]{7,40}) target=(\S+):(\S+) landed=([0-9a-f]{7,40}) verified=(ancestor|attested)$/;

/** Parsed only when line 1 is the exact sentinel form and the author is `mural`. */
export function parseLanded(n: { author: string; text: string }): Landed | null {
  if (n.author !== "mural") return null;
  const m = LANDED_RE.exec(n.text.split("\n")[0] ?? "");
  if (!m) return null;
  return {
    unit: m[1] as string,
    sourceSha: m[2] as string,
    repo: m[3] as string,
    ref: m[4] as string,
    landed: m[5] as string,
    verified: m[6] as Landed["verified"],
  };
}

// ---- Ladder ----------------------------------------------------------------

export type Rung = "landed" | "attested" | "patch-matched" | "unverified";
export interface LandingEvidence {
  rung: Rung;
  /** Solid for rungs 1-2 only; everything else is drawn dashed. */
  solid: boolean;
  label: string;
  tip?: string;
  tipSource?: TipSource;
  target?: { repo: string; ref: string };
  landedSha?: string;
}

const UNVERIFIED_LABEL = "closed (mu) · landing unverified";

export interface LadderInputs {
  /** Explicit repo + ref; absent means rungs 1 and 3 cannot be computed. */
  target?: { repo: string; ref: string } | undefined;
  tip?: Tip | null | undefined;
  /** LANDED [v1] records on the unit's task (verified=attested), oldest first. */
  attested?: Landed[];
}

export async function ladder(git: Git, i: LadderInputs): Promise<LandingEvidence> {
  const tipInfo = i.tip ? { tip: i.tip.sha, tipSource: i.tip.source } : {};
  if (i.tip && i.target && isRef(i.target.ref)) {
    const { repo, ref } = i.target;
    if ((await isAncestor(git, repo, i.tip.sha, ref)) === true)
      return {
        rung: "landed",
        solid: true,
        label: `landed (${ref})`,
        ...tipInfo,
        target: i.target,
      };
  }
  // Rung 2 re-verifies every time: a stored claim is never trusted on its own.
  for (const a of [...(i.attested ?? [])].reverse()) {
    if (a.verified !== "attested" || !isRef(a.ref)) continue;
    if ((await isAncestor(git, a.repo, a.landed, a.ref)) === true)
      return {
        rung: "attested",
        solid: true,
        label: `landed (attested, ${a.ref})`,
        ...tipInfo,
        target: { repo: a.repo, ref: a.ref },
        landedSha: a.landed,
      };
  }
  if (i.tip && i.target && isRef(i.target.ref)) {
    const { repo, ref } = i.target;
    const r = await git(repo, ["cherry", ref, i.tip.sha]);
    const lines = r.stdout.split("\n").filter((l) => l.trim() !== "");
    if (r.code === 0 && lines.length > 0 && lines.every((l) => l.startsWith("- ")))
      return {
        rung: "patch-matched",
        solid: false,
        label: `patch-matched (${ref})`,
        ...tipInfo,
        target: i.target,
      };
  }
  return { rung: "unverified", solid: false, label: UNVERIFIED_LABEL, ...tipInfo };
}

/** Attest: the named sha must be an ancestor of the explicit target, or it is refused. */
export async function verifyAttest(
  git: Git,
  a: { repo: string; ref: string; landed: string },
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!a.repo.startsWith("/")) return { ok: false, message: "repo must be an absolute path" };
  if (!isRef(a.ref)) return { ok: false, message: "invalid target ref" };
  if (!isSha(a.landed)) return { ok: false, message: "landed_sha must be a 7-40 char hex sha" };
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
  goal(ws: string, id: string): Promise<{ ok: true; data: GoalData } | { ok: false }>;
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
  agentCwd(ws: string, agent: string): Promise<string | null>;
}

export interface UnitLanding extends LandingEvidence {
  key: string;
  title: string;
  /** Where repo/target came from: the user's explicit input, or the live worktree row. */
  repoSource?: "explicit" | "worktree";
}

export interface GoalLanding {
  units: UnitLanding[];
  /** Merge tasks (closed) whose tip is verifiably NOT on the target. */
  detached: string[];
  guard: CloseGuard;
}

const isMerge = (n: { id: string }) => /^merge([-_]|$)/i.test(n.id);

export async function goalLanding(
  git: Git,
  deps: LandingDeps,
  goal: GoalData,
  explicit: { repo?: string | undefined; target?: string | undefined } = {},
): Promise<GoalLanding> {
  const units: UnitLanding[] = [];
  const detached: string[] = [];
  const target = (repo: string | undefined) =>
    repo && explicit.target && isRef(explicit.target) ? { repo, ref: explicit.target } : undefined;
  for (const n of goal.nodes) {
    if (n.kind !== "task" || n.status !== "CLOSED" || n.key === goal.goalKey) continue;
    const t = await deps.task(goal.workstream, n.id);
    const notes = t.ok ? t.data.notes : [];
    const attested = notes.flatMap((x) => {
      const l = parseLanded(x);
      return l && l.verified === "attested" && l.unit === n.key ? [l] : [];
    });
    const worktree = n.owner ? await deps.agentCwd(goal.workstream, n.owner) : null;
    const repo = explicit.repo ?? worktree ?? undefined;
    const tip = repo
      ? await resolveTip(git, {
          repo,
          worktree,
          workstream: goal.workstream,
          agent: n.owner,
          notes,
        })
      : null;
    const ev = await ladder(git, { target: target(repo), tip, attested });
    units.push({
      key: n.key,
      title: n.title,
      ...ev,
      ...(repo
        ? { repoSource: explicit.repo ? ("explicit" as const) : ("worktree" as const) }
        : {}),
    });
    // A merge tip that is verifiably off the target blocks Close (git answered "no").
    if (
      isMerge(n) &&
      (ev.rung === "unverified" || ev.rung === "patch-matched") &&
      tip &&
      repo &&
      target(repo)
    ) {
      const a = await isAncestor(git, repo, tip.sha, explicit.target as string);
      if (a === false) detached.push(n.key);
    }
  }
  return { units, detached, guard: closeGuard(goal, detached) };
}

// ---- Close guard (client-side in Slice 1; upstream ask #10) -----------------

export type CloseGuard = { ok: true } | { ok: false; reasons: string[] };

export function closeGuard(goal: GoalData, detachedMerges: readonly string[] = []): CloseGuard {
  const reasons: string[] = [];
  const nodeOf = new Map(goal.nodes.map((n) => [n.key, n]));
  for (const e of goal.edges) {
    if (e.kind !== "blocks" || e.to !== goal.goalKey) continue;
    const b = nodeOf.get(e.from);
    if (b && b.kind === "task" && b.status === "CLOSED" && b.substate === "rejected")
      reasons.push(`required blocker ${b.key} is closed as rejected`);
  }
  for (const w of goal.waves)
    if (w.tally.pending > 0) reasons.push(`wave ${w.wave} is still running (${w.tally.pending})`);
  for (const k of detachedMerges)
    reasons.push(`merge task ${k} has a tip that is not on the target ref`);
  return reasons.length ? { ok: false, reasons } : { ok: true };
}
