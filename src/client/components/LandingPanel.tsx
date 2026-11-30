// Landing evidence per code unit (spec §6): ladder badges, `L` attest dialog, `C` close
// with the guard. Solid only for rungs 1-2; everything unverified is dashed. On a typed-records
// DB (slice 4 §5) rung 2 is a verified mu LandingReceipt; a legacy LANDED note is dashed there.
import { useEffect, useRef, useState } from "react";
import type { ActionResult } from "../../shared/types";
import { describeResult, postAction } from "../lib/api";
import { modalOpen } from "../lib/keys";
import { isTypingTarget } from "../lib/nav";
import { escapeLayerOpen, useEscapeCapture } from "../lib/useEscapeCapture";
import { useJson } from "../lib/useJson";

type Rung = "landed" | "attested" | "patch-matched" | "unverified";
/** What the badge rests on (server landing.ts EvidenceKind). */
type Evidence = "live" | "receipt" | "legacy-note";
const EVIDENCE_TAG: Record<Evidence, string | null> = {
  live: null,
  receipt: "receipt",
  "legacy-note": "legacy note",
};
export interface UnitLanding {
  key: string;
  title: string;
  rung: Rung;
  solid: boolean;
  label: string;
  tip?: string;
  tipSource?: string;
  target?: { repo: string; ref: string };
  landedSha?: string;
  why?: string;
  evidence?: Evidence;
  receipt?: { id: string; mode: "ancestor" | "attested" };
}
export interface GoalLandingData {
  /** The target the server checked against; null = landing unknown. */
  target?: { repo: string; ref: string; source: "explicit" | "worktree" } | null;
  units: UnitLanding[];
  detached: string[];
  guard: { ok: true } | { ok: false; reasons: string[] };
}

interface Props {
  workstream: string;
  id: string;
  /** The Goal's one landing read (`useGoalLanding`), shared with the set-row tally. */
  landing: GoalLanding;
  /** Currently brushed task key; `L` attests this unit. */
  brushed: string;
  keysEnabled?: boolean | undefined;
  /** An attest or close was written: the Goal should re-read too. */
  onChanged?: () => void;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
}

const input = "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs";

function loadTarget(k: string): { repo: string; target: string } {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? "{}") as { repo?: string; target?: string };
    return { repo: v.repo ?? "", target: v.target ?? "" };
  } catch {
    return { repo: "", target: "" };
  }
}

export interface GoalLanding {
  /** null while loading or unreadable: landing unknown. */
  data: GoalLandingData | null;
  /** The user's stored repo / target ref (the query sent). */
  explicit: { repo: string; target: string };
  setExplicit: (v: { repo: string; target: string }) => void;
  /** Re-read after a write (attest, close). */
  refresh: () => void;
}

/** The Goal's landing evidence for its stored repo / target; re-reads when `refreshKey` moves. */
export function useGoalLanding(
  workstream: string,
  id: string,
  refreshKey?: string | number,
): GoalLanding {
  const storeKey = `landing:${workstream}/${id}`;
  const [explicit, setState] = useState(() => loadTarget(storeKey));
  const [bump, setBump] = useState(0);
  const q = new URLSearchParams();
  if (explicit.repo.startsWith("/")) q.set("repo", explicit.repo);
  if (explicit.target) q.set("target", explicit.target);
  const loaded = useJson<GoalLandingData>(
    `/api/goals/${encodeURIComponent(workstream)}/${encodeURIComponent(id)}/landing?${q}`,
    `${refreshKey ?? ""}:${bump}`,
  );
  return {
    data: loaded.state === "ok" ? loaded.data : null,
    explicit,
    setExplicit: (v) => {
      setState(v);
      try {
        localStorage.setItem(storeKey, JSON.stringify(v));
      } catch {}
    },
    refresh: () => setBump((n) => n + 1),
  };
}

export function LandingPanel({
  workstream,
  id,
  landing,
  brushed,
  keysEnabled = true,
  onChanged,
  post = postAction,
}: Props) {
  const { data, explicit, setExplicit: remember } = landing;
  const [dialog, setDialog] = useState<"attest" | "close" | null>(null);
  const unit = data?.units.find((u) => u.key === brushed);

  useEffect(() => {
    if (!keysEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (modalOpen() || escapeLayerOpen()) return;
      // preventDefault: the letter must not land in the dialog's focused first field.
      if (e.key === "L" && unit) {
        e.preventDefault();
        setDialog("attest");
      } else if (e.key === "C") {
        e.preventDefault();
        setDialog("close");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keysEnabled, unit]);

  // The server's guard decides: it demands a target only where landing evidence is needed
  // (merge tasks). Unloaded evidence is unknown, so C is refused; a guard.ok is never overridden.
  const refused = !data
    ? ["landing unknown: landing evidence not loaded"]
    : data.guard.ok
      ? []
      : [...data.guard.reasons];
  const effective = data?.target ? { repo: data.target.repo, target: data.target.ref } : explicit;

  return (
    <section
      data-landing
      aria-label="Landing evidence"
      className="space-y-1 border-b border-zinc-800 px-3 py-1.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-zinc-300">Landing</span>
        <input
          aria-label="Landing repo"
          placeholder="/abs/path/to/repo"
          className={`${input} w-56`}
          value={explicit.repo}
          onChange={(e) => remember({ ...explicit, repo: e.target.value })}
        />
        <input
          aria-label="Landing target ref"
          placeholder="target ref (e.g. main)"
          className={`${input} w-40`}
          value={explicit.target}
          onChange={(e) => remember({ ...explicit, target: e.target.value })}
        />
        <button
          type="button"
          data-action="attest"
          disabled={!unit}
          onClick={() => setDialog("attest")}
          title="Attest a landed sha for the selected task (L)"
          className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
        >
          Attest landed… (L)
        </button>
        <button
          type="button"
          data-action="close-goal"
          aria-disabled={refused.length > 0}
          onClick={() => setDialog("close")}
          title="Close this Goal (C): mural checks waves, launched slots and merge landing; mu (--if-ready) checks blockers. The server re-checks both."
          className={`rounded border px-2 py-0.5 hover:bg-zinc-800 ${
            refused.length ? "border-red-900 text-red-300" : "border-zinc-700 text-zinc-300"
          }`}
        >
          Close… (C)
        </button>
      </div>
      {data?.target ? (
        <p data-landing-target className="text-zinc-500">
          checked against{" "}
          <code>
            {data.target.repo}:{data.target.ref}
          </code>{" "}
          ({data.target.source === "explicit" ? "explicit" : "default from a live worktree"})
        </p>
      ) : (
        <p
          data-landing-target="unknown"
          className="inline-block rounded border border-dashed border-zinc-600 px-1.5 text-zinc-400"
        >
          landing unknown: set a repo and target ref
        </p>
      )}
      {refused.length > 0 && (
        <p data-close-refused role="alert" className="text-red-300">
          Close refused (mural guard): {refused.join("; ")}
        </p>
      )}
      {data && data.units.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {data.units.map((u) => (
            <li
              key={u.key}
              data-landing-unit={u.key}
              data-rung={u.rung}
              data-evidence={u.evidence}
              title={[
                u.tip ? `tip ${u.tip.slice(0, 12)} (${u.tipSource})` : "no tip resolved",
                u.receipt ? `receipt ${u.receipt.id.slice(0, 12)} (${u.receipt.mode})` : null,
                u.why,
              ]
                .filter(Boolean)
                .join(" · ")}
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                u.solid
                  ? "border-emerald-700 text-emerald-300"
                  : "border-dashed border-zinc-600 text-zinc-400"
              }`}
            >
              {u.key} · {u.label}
              {u.evidence && EVIDENCE_TAG[u.evidence] && (
                <span data-evidence-tag className="ml-1 opacity-70">
                  {EVIDENCE_TAG[u.evidence]}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog === "attest" && unit && (
        <AttestDialog
          workstream={workstream}
          unit={unit}
          explicit={effective}
          post={post}
          onClose={(changed) => {
            setDialog(null);
            if (changed) {
              landing.refresh();
              onChanged?.();
            }
          }}
        />
      )}
      {dialog === "close" && (
        <CloseDialog
          workstream={workstream}
          id={id}
          explicit={explicit}
          reasons={refused}
          post={post}
          onClose={(changed) => {
            setDialog(null);
            if (changed) {
              landing.refresh();
              onChanged?.();
            }
          }}
        />
      )}
    </section>
  );
}

/** Focus the dialog's first field (or button) on open, so Enter never hits the page behind. */
function useFocusFirst() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, []);
  return root;
}

function Shell({
  kind,
  heading,
  root,
  children,
}: {
  kind: string;
  heading: string;
  root: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50">
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        data-write-modal={kind}
        className="w-[30rem] max-w-[95vw] space-y-2 rounded-lg border border-zinc-600 bg-zinc-900 p-4 text-zinc-200 shadow-2xl"
      >
        <h2 className="text-sm font-semibold">{heading}</h2>
        {children}
      </div>
    </div>
  );
}

function Result({ r }: { r: ActionResult | null }) {
  if (!r) return null;
  const d = describeResult(r);
  return (
    <p role={r.ok ? "status" : "alert"} className={r.ok ? "text-emerald-300" : "text-red-300"}>
      {r.code === "refused" ? (r.message ?? "refused") : d.text}
    </p>
  );
}

/** `L`: attest a landed sha for one unit (Goal board and, Slice 1b, inside Join Review). */
export function AttestDialog({
  workstream,
  unit,
  explicit,
  post,
  onClose,
}: {
  workstream: string;
  unit: UnitLanding;
  explicit: { repo: string; target: string };
  post: NonNullable<Props["post"]>;
  onClose: (changed: boolean) => void;
}) {
  useEscapeCapture(true, () => onClose(r?.ok === true));
  const first = useFocusFirst();
  const [repo, setRepo] = useState(explicit.repo || unit.target?.repo || "");
  const [target, setTarget] = useState(explicit.target || unit.target?.ref || "");
  const [landed, setLanded] = useState("");
  const [source, setSource] = useState(unit.tip ?? "");
  const [r, setR] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = repo.startsWith("/") && target.trim() && landed.trim() && source.trim();
  const submit = async () => {
    setBusy(true);
    const res = await post("attest-landed", {
      workstream,
      task: unit.key.slice(unit.key.indexOf("/") + 1),
      repo: repo.trim(),
      target: target.trim(),
      landed_sha: landed.trim(),
      source_sha: source.trim(),
    });
    setBusy(false);
    setR(res);
  };
  return (
    <Shell kind="attest" heading={`Attest landed: ${unit.key}`} root={first}>
      <p className="text-[11px] text-zinc-500">
        mural verifies the sha with <code>git merge-base --is-ancestor</code> before recording: a
        typed landing receipt for the unit's current completion where mu records them, else a LANDED
        note.
      </p>
      <input
        aria-label="Repo"
        placeholder="/abs/path/to/repo"
        className={input}
        value={repo}
        onChange={(e) => setRepo(e.target.value)}
      />
      <input
        aria-label="Target ref"
        placeholder="target ref"
        className={input}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      />
      <input
        aria-label="Landed sha"
        placeholder="landed_sha"
        className={input}
        value={landed}
        onChange={(e) => setLanded(e.target.value)}
      />
      <input
        aria-label="Source sha"
        placeholder="source tip sha"
        className={input}
        value={source}
        onChange={(e) => setSource(e.target.value)}
      />
      <Result r={r} />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => onClose(r?.ok === true)}
          className="rounded border border-zinc-700 px-2 py-0.5"
        >
          {r?.ok ? "Done" : "Cancel"}
        </button>
        {!r?.ok && (
          <button
            type="button"
            data-submit
            disabled={!ready || busy}
            onClick={submit}
            className="rounded border border-emerald-700 px-2 py-0.5 text-emerald-300 disabled:opacity-40"
          >
            Verify & record
          </button>
        )}
      </div>
    </Shell>
  );
}

function CloseDialog({
  workstream,
  id,
  explicit,
  reasons,
  post,
  onClose,
}: {
  workstream: string;
  id: string;
  explicit: { repo: string; target: string };
  reasons: string[];
  post: NonNullable<Props["post"]>;
  onClose: (changed: boolean) => void;
}) {
  useEscapeCapture(true, () => onClose(r?.ok === true));
  const first = useFocusFirst();
  const [evidence, setEvidence] = useState("");
  const [r, setR] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const blocked = reasons.length > 0;
  const submit = async () => {
    setBusy(true);
    const res = await post("close", {
      workstream,
      task: id,
      evidence: evidence.trim(),
      ...(explicit.repo.startsWith("/") ? { repo: explicit.repo } : {}),
      ...(explicit.target ? { target: explicit.target } : {}),
    });
    setBusy(false);
    setR(res);
  };
  return (
    <Shell kind="close" heading={`Close ${workstream}/${id}`} root={first}>
      {blocked ? (
        <p data-close-refused role="alert" className="text-red-300">
          Refused (mural guard): {reasons.join("; ")}
        </p>
      ) : (
        <input
          aria-label="Evidence"
          placeholder="what you observed, e.g. npm run check exit 0"
          className={input}
          value={evidence}
          onChange={(e) => setEvidence(e.target.value)}
        />
      )}
      <Result r={r} />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => onClose(r?.ok === true)}
          className="rounded border border-zinc-700 px-2 py-0.5"
        >
          {r?.ok ? "Done" : "Cancel"}
        </button>
        {!blocked && !r?.ok && (
          <button
            type="button"
            data-submit
            disabled={!evidence.trim() || busy}
            onClick={submit}
            className="rounded border border-emerald-700 px-2 py-0.5 text-emerald-300 disabled:opacity-40"
          >
            Close goal
          </button>
        )}
      </div>
    </Shell>
  );
}
