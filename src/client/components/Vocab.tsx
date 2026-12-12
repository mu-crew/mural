import type { ActorBadgeInfo, ActorKind, AgentRole, AgentRoleInfo } from "../../shared/types";

/** Canonical visual vocabulary (graph-spec Q5). Shape = type, colour = state, dashed = inferred only. */

export const GLYPH = {
  task: "▭",
  check: "◇",
  thread: "◖",
  tree: "⎇",
  fork: "⑂",
  wave: "❐",
  returnPort: "⇠",
} as const;

export const CHECK_GLYPH = { confirmed: "✓", refuted: "✗", pending: "…", refused: "⊘" } as const;
export type CheckVerdict = keyof typeof CHECK_GLYPH;

export const CHECK_TONE: Record<CheckVerdict, string> = {
  confirmed: "text-emerald-400",
  refuted: "text-red-400",
  pending: "text-zinc-300",
  refused: "text-amber-400",
};

const HARNESS_MARK: Record<string, string> = {
  pi: "π",
  claude: "✻",
  codex: "◈",
  cursor: "↗",
  pane_only: "▤",
  remote: "▤",
};

export const harnessMark = (harness: string | undefined): string =>
  HARNESS_MARK[(harness ?? "").toLowerCase()] ?? "▤";

/** Harness from a `<harness>:<uuid>` thread key; `pane:` and unknown prefixes are `pane_only`. */
export function harnessOfKey(sessionKey: string | undefined): string | undefined {
  if (!sessionKey) return undefined;
  const h = sessionKey.split(":", 1)[0] ?? "";
  return h in HARNESS_MARK ? h : "pane_only";
}

/** Status → state colour classes (neutral zinc · sky active · amber blocked · emerald closed · red dead). */
export function stateTone(status: string): string {
  switch (status.toLowerCase()) {
    case "in_progress":
    case "active":
    case "running":
    case "busy":
    case "working":
      return "border-sky-400/70 text-sky-300";
    case "blocked":
    case "human_needed":
    case "needs_input":
    case "permission":
    case "input":
    case "stalled":
    case "parked":
      return "border-amber-400/70 text-amber-300";
    case "closed":
    case "done":
      return "border-emerald-700/60 text-emerald-400";
    case "dead":
    case "error":
    case "crashed":
    case "failed":
      return "border-red-400/70 text-red-300";
    default:
      return "border-zinc-600 text-zinc-300";
  }
}

const markCls = "inline-block shrink-0 font-mono";

export function TaskMark() {
  return (
    <span aria-hidden="true" data-mark="task" className={`${markCls} text-zinc-400`}>
      {GLYPH.task}
    </span>
  );
}

export function ThreadMark() {
  return (
    <span aria-hidden="true" data-mark="thread" className={`${markCls} text-zinc-400`}>
      {GLYPH.thread}
    </span>
  );
}

export function HarnessAvatar({ harness, live }: { harness?: string | undefined; live?: boolean }) {
  return (
    <span
      data-harness={harness ?? "pane_only"}
      title={harness ?? "pane_only"}
      className="relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-zinc-500 font-mono text-xs text-zinc-200"
    >
      {harnessMark(harness)}
      {live && (
        <span
          data-live
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 h-2 w-2 animate-pulse rounded-full bg-sky-400"
        />
      )}
    </span>
  );
}

export function CheckChip({
  verdict,
  label,
}: {
  verdict: CheckVerdict;
  /** Separate failure label (e.g. refuted reason). */
  label?: string | undefined;
}) {
  return (
    <span
      data-mark="check"
      data-verdict={verdict}
      className={`inline-flex items-center gap-1 rounded border border-zinc-600 px-1 text-[10px] ${CHECK_TONE[verdict]}`}
    >
      <span aria-hidden="true">{GLYPH.check}</span>
      <span>{CHECK_GLYPH[verdict]}</span>
      {label && <span className="text-zinc-400">{label}</span>}
    </span>
  );
}

export function BranchMark({ count }: { count: number }) {
  return (
    <span data-mark="tree-branches">
      {GLYPH.tree} {count}
    </span>
  );
}

/** A fork's origin entry; `root`: its own branch starts at the root (forked before prompt 1). */
export function ForkMark({ origin, root }: { origin?: string | undefined; root?: boolean }) {
  return (
    <span data-mark="fork">
      {GLYPH.fork} {origin ?? (root ? "from root" : "fork point unknown")}
    </span>
  );
}

export function WaveMark({ size }: { size: number }) {
  return (
    <span data-mark="wave">
      {GLYPH.wave} ×{size}
    </span>
  );
}

export function ReturnPortMark({ receipt }: { receipt?: string | undefined }) {
  return (
    <span data-mark="return-port" title={receipt}>
      {GLYPH.returnPort}
    </span>
  );
}

const DAEMONS = new Set(["reaper", "system", "daemon", "mu delegates prune", "mu"]);
const HARNESS_PREFIX = /^(pi|claude|codex|cursor):/i;

/**
 * Classify an actor name into one of 6 honest kinds. `$USER` is never "you":
 * an OS-user name is ambiguous (human shell or unattributed agent), so it is `os_user`.
 * `osUser` is the OS account name when known; the literal string `$USER` always matches.
 */
export function classifyActor(
  name: string | null | undefined,
  osUser?: string | undefined,
): ActorBadgeInfo {
  const n = (name ?? "").trim();
  if (!n) return { kind: "unknown", label: "unknown" };
  const lower = n.toLowerCase();
  if (lower === "user") return { kind: "literal_user", label: "user" };
  if (DAEMONS.has(lower)) return { kind: "daemon", label: n };
  const h = HARNESS_PREFIX.exec(n);
  if (h?.[1]) return { kind: "session", label: n, harness: h[1].toLowerCase() };
  if (n === "$USER" || (osUser && n === osUser)) return { kind: "os_user", label: `${n}?` };
  return { kind: "agent", label: n };
}

const ACTOR_TONE: Record<ActorKind, string> = {
  os_user: "border-zinc-500 text-zinc-300",
  agent: "border-zinc-500 text-zinc-300",
  session: "rounded-full border-zinc-500 text-zinc-200",
  daemon: "border-zinc-700 text-zinc-500",
  literal_user: "border-zinc-500 text-zinc-200",
  unknown: "border-dotted border-zinc-600 text-zinc-500",
};

const actorMark = (a: ActorBadgeInfo): string => {
  switch (a.kind) {
    case "os_user":
    case "unknown":
      return "◌";
    case "agent":
      return "▢";
    case "session":
      return harnessMark(a.harness);
    case "daemon":
      return "⚙";
    case "literal_user":
      return "○";
  }
};

export function ActorBadge({ name, osUser }: { name: string | null | undefined; osUser?: string }) {
  const a = classifyActor(name, osUser);
  return (
    <span
      data-actor={a.kind}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${ACTOR_TONE[a.kind]}`}
    >
      <span aria-hidden="true">{actorMark(a)}</span>
      <span>{a.label}</span>
    </span>
  );
}

/** Unified comment button across turns, HTML frames, and all artifact previews (amber = comment). */
export function CommentButton({
  onClick,
  label = "Comment",
  className = "",
  dataAction,
  title = "Add review comment",
}: {
  onClick: () => void;
  label?: string;
  className?: string;
  dataAction?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      {...(dataAction ? { "data-action": dataAction } : {})}
      title={title}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded border border-amber-500/60 bg-amber-500/15 px-2 py-0.5 text-xs font-medium normal-case text-amber-200 transition-colors hover:border-amber-400 hover:bg-amber-500/25 ${className}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="h-3.5 w-3.5 shrink-0 fill-none stroke-current"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2.5 3.5h11v8H7l-3 2v-2H2.5z" />
        <path d="M8 5.8v3.4M6.3 7.5h3.4" />
      </svg>
      <span>{label}</span>
    </button>
  );
}

const LEGEND_SHAPES: [string, string][] = [
  [GLYPH.task, "task"],
  [GLYPH.check, "check (delegate verdict)"],
  [GLYPH.thread, "thread (agent session)"],
  [GLYPH.tree, "/tree branches in a thread"],
  [GLYPH.fork, "fork (spawned thread)"],
  [`${GLYPH.wave} ×N`, "wave of N parallel checks"],
  [GLYPH.returnPort, "returned result"],
];

/** A state colour swatch as drawn by the caller (e.g. the topology strip palette). */
export interface LegendSwatch {
  label: string;
  fill: string;
  stroke: string;
}

/** A line style as drawn by the caller. */
export interface LegendLine {
  label: string;
  className: string;
}

const LEGEND_HARNESS: [string, string][] = [
  ["pi", "pi"],
  ["claude", "Claude Code"],
  ["codex", "Codex"],
  ["cursor", "cursor-agent"],
  ["pane_only", "pane only / remote"],
];

/** Glyph key: shape = type, colour = state, dashed = inferred. Built from the canonical constants. */
export function GlyphLegend({
  swatches,
  lines,
}: {
  swatches: LegendSwatch[];
  lines: LegendLine[];
}) {
  return (
    <div
      data-glyph-legend
      className="mb-2 grid gap-x-6 gap-y-2 rounded border border-zinc-700 bg-zinc-900/80 p-2 text-[11px] text-zinc-300 sm:grid-cols-2 lg:grid-cols-5"
    >
      <section>
        <h4 className="mb-1 font-medium text-zinc-400">Shape = type</h4>
        <ul className="space-y-0.5">
          {LEGEND_SHAPES.map(([g, label]) => (
            <li key={label} className="flex items-center gap-2">
              <span className="w-8 shrink-0 text-center font-mono text-zinc-100">{g}</span>
              {label}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h4 className="mb-1 font-medium text-zinc-400">Colour = state</h4>
        <ul className="space-y-0.5">
          {swatches.map((w) => (
            <li key={w.label} className="flex items-center gap-2">
              <span
                className="h-3 w-8 shrink-0 rounded-sm border"
                style={{ background: w.fill, borderColor: w.stroke }}
              />
              {w.label}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h4 className="mb-1 font-medium text-zinc-400">Checks &amp; lines</h4>
        <ul className="space-y-0.5">
          {(Object.keys(CHECK_GLYPH) as CheckVerdict[]).map((v) => (
            <li key={v} className="flex items-center gap-2">
              <span className={`w-8 shrink-0 text-center font-mono ${CHECK_TONE[v]}`}>
                {CHECK_GLYPH[v]}
              </span>
              {v}
            </li>
          ))}
          {lines.map((l) => (
            <li key={l.label} className="flex items-center gap-2">
              <span className={`w-8 shrink-0 border-t ${l.className}`} />
              {l.label}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h4 className="mb-1 font-medium text-zinc-400">Agent harness</h4>
        <ul className="space-y-0.5">
          {LEGEND_HARNESS.map(([h, label]) => (
            <li key={h} className="flex items-center gap-2">
              <span className="w-8 shrink-0 text-center font-mono text-zinc-100">
                {harnessMark(h)}
              </span>
              {label}
            </li>
          ))}
          <li className="flex items-center gap-2">
            <span className="w-8 shrink-0 text-center font-mono text-zinc-400">◌</span>
            $USER? (ambiguous: human or unattributed agent)
          </li>
        </ul>
      </section>
      <section>
        <h4 className="mb-1 font-medium text-zinc-400">Agent role</h4>
        <ul className="space-y-0.5">
          {(Object.keys(ROLE_STYLE) as AgentRole[]).map((r) => (
            <li key={r} className="flex items-center gap-2">
              <span
                className={`inline-flex min-w-24 shrink-0 items-center justify-center gap-1 rounded-full border px-1 text-[10px] font-semibold uppercase ${ROLE_STYLE[r].badge}`}
              >
                {ROLE_STYLE[r].glyph} {ROLE_STYLE[r].label}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * One colour scheme per agent role, used by every agent box (Agents list, Next, Goal strip,
 * thread header). Hues avoid the state palette (sky / amber / emerald / red = state).
 */
export const ROLE_STYLE: Record<
  AgentRole,
  { label: string; glyph: string; card: string; badge: string; pill: string }
> = {
  orchestrator: {
    label: "orchestrator",
    glyph: "★",
    card: "border-violet-500/60 bg-violet-950/40",
    badge: "border-violet-400 bg-violet-500 text-white",
    pill: "border-2 border-violet-400 bg-violet-600/40 text-white shadow-[0_0_12px_rgba(139,92,246,0.45)]",
  },
  delegate: {
    label: "delegate",
    glyph: "◇",
    card: "border-fuchsia-700/50 bg-fuchsia-950/25",
    badge: "border-fuchsia-500/70 bg-fuchsia-900/60 text-fuchsia-100",
    pill: "border border-fuchsia-500/60 bg-fuchsia-950/50 text-fuchsia-100",
  },
  worker: {
    label: "worker",
    glyph: "▪",
    card: "border-slate-700/70 bg-slate-900/50",
    badge: "border-slate-500/70 bg-slate-700/60 text-slate-100",
    pill: "border border-slate-500/60 bg-slate-800/60 text-slate-100",
  },
  unrecorded: {
    label: "role not recorded by mu",
    glyph: "◌",
    card: "border-dashed border-zinc-700 bg-[#14161b]",
    badge: "border-dashed border-zinc-500 bg-transparent text-zinc-400",
    pill: "border border-dashed border-zinc-500 bg-zinc-900 text-zinc-300",
  },
  standalone: {
    label: "standalone",
    glyph: "○",
    card: "border-zinc-800 bg-[#14161b]",
    badge: "border-zinc-600 bg-zinc-800 text-zinc-300",
    pill: "border border-zinc-600 bg-zinc-900 text-zinc-200",
  },
};

export const roleOf = (r: AgentRoleInfo | undefined): AgentRole => r?.role ?? "standalone";

/** Sort rank: orchestrators first, workers last. */
export const ROLE_RANK: Record<AgentRole, number> = {
  orchestrator: 0,
  standalone: 1,
  unrecorded: 1,
  delegate: 2,
  worker: 3,
};

const ROLE_SOURCE: Record<AgentRoleInfo["source"], string> = {
  "mu:agents": "recorded by mu (agent registry)",
  "murmur:@mu_role": "recorded by mu at spawn (@mu_role)",
  "mu:ops": "recorded by mu (ops actor_role)",
  "delegate-sessions": "recorded: mu delegate session",
  none: "no role recorded",
};

/** Role badge: solid when mu / murmur recorded the role, dashed when mu recorded none. */
export function RoleBadge({
  role,
  hideStandalone = true,
}: {
  role: AgentRoleInfo | undefined;
  hideStandalone?: boolean;
}) {
  const r = roleOf(role);
  if (r === "standalone" && hideStandalone) return null;
  const st = ROLE_STYLE[r];
  const why =
    r === "unrecorded"
      ? "mu ops carry no actor_role (pre-rev-8 or untagged)"
      : role
        ? ROLE_SOURCE[role.source]
        : ROLE_SOURCE.none;
  const ws = role?.orchestrates?.length ? ` · ${role.orchestrates.join(", ")}` : "";
  return (
    <span
      data-role={r}
      title={`${st.label}: ${why}${ws}`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ${st.badge}`}
    >
      <span aria-hidden="true">{st.glyph}</span>
      {st.label}
    </span>
  );
}
