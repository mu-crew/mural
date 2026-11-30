import type { GoalFork } from "../../shared/types";
import {
  actionParts,
  BAND_COLORS,
  type Band,
  type BandVerb,
  forkLinks,
  threadHref,
} from "../lib/provenance";

export type OpenThread = (sessionKey: string, turn?: string) => void;

/** A link that opens a thread (and turn) in-app, while staying a real `#/thread/…` href. */
export function ThreadChip({
  sessionKey,
  turn,
  onOpen,
  className = "",
  children,
  title,
  ...data
}: {
  sessionKey: string;
  turn?: string | undefined;
  onOpen?: OpenThread | undefined;
  className?: string;
  title?: string;
  children: React.ReactNode;
  [k: `data-${string}`]: string | undefined;
}) {
  return (
    <a
      {...data}
      href={threadHref(sessionKey, turn)}
      title={title ?? (turn ? `${sessionKey} @ ${turn}` : sessionKey)}
      onClick={(e) => {
        if (!onOpen) return;
        e.preventDefault();
        onOpen(sessionKey, turn);
      }}
      className={`rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200 hover:bg-zinc-800 ${className}`}
    >
      {children}
    </a>
  );
}

/**
 * An op's declared action context (mu sync v3): initiator, on behalf of, origin. Declared
 * attribution, not proof: drawn dashed and apart from the session chip and its role, which
 * are mu's own provenance of who ran the verb.
 */
function DeclaredAction({ v }: { v: BandVerb }) {
  if (!v.action) return null;
  const p = actionParts(v.action);
  return (
    <span
      data-band-action={v.action.actionId}
      title={`declared action ${v.action.actionId} (attribution, not proof)`}
      className="rounded border border-dashed border-zinc-600 px-1 text-[11px] text-zinc-400"
    >
      declared by <span data-action-initiator>{p.initiator}</span>
      {p.onBehalfOf && (
        <>
          {" "}
          for <span data-action-on-behalf-of>{p.onBehalfOf}</span>
        </>
      )}
      {p.origin && (
        <>
          {" "}
          from <span data-action-origin>{p.origin}</span>
        </>
      )}
    </span>
  );
}

/** Goal thread bands: one lane per exact session, its mu verbs as chips, plus `/tree` forks. */
export function ProvenanceBands({
  bands,
  forks = [],
  onOpenThread,
}: {
  bands: Band[];
  forks?: GoalFork[];
  onOpenThread?: OpenThread | undefined;
}) {
  const links = forkLinks(forks);
  return (
    <section
      aria-label="Thread bands"
      data-thread-bands
      className="border-b border-zinc-800 px-3 py-2 text-xs"
    >
      <h3 className="mb-1 text-[11px] text-zinc-500">
        Thread bands · exact session attribution ({bands.length})
      </h3>
      {bands.length === 0 && links.length === 0 && (
        <p className="text-[11px] text-zinc-600">No attributed sessions.</p>
      )}
      <ul className="space-y-1">
        {bands.map((b) => (
          <li
            key={b.sessionKey}
            data-band={b.sessionKey}
            className="flex flex-wrap items-center gap-1.5"
          >
            <span
              aria-hidden="true"
              className="h-3 w-1.5 rounded-sm"
              style={{ background: BAND_COLORS[b.color] }}
            />
            <ThreadChip data-band-session="" sessionKey={b.sessionKey} onOpen={onOpenThread}>
              {b.sessionKey}
            </ThreadChip>
            {b.verbs.map((v) => (
              <span
                key={`${v.verb}:${v.taskKey}:${v.at}:${v.turnId ?? ""}:${v.hlc ?? ""}:${v.machineId ?? ""}`}
                className="inline-flex items-center gap-1"
              >
                <ThreadChip
                  data-band-verb={v.verb}
                  sessionKey={b.sessionKey}
                  turn={v.turnId}
                  onOpen={onOpenThread}
                  title={`${v.verb} ${v.taskKey} · ${v.at}`}
                  className="text-sky-200"
                >
                  {v.verb} {v.taskKey.split("/").pop()}
                </ThreadChip>
                {v.role && (
                  <span
                    data-band-role={v.role}
                    title="the session's role on this op, as mu recorded it"
                    className="text-[11px] text-zinc-500"
                  >
                    as {v.role}
                  </span>
                )}
                <DeclaredAction v={v} />
              </span>
            ))}
          </li>
        ))}
        {links.map((f) => (
          <li key={f.child} data-band-fork={f.child} className="flex items-center gap-1.5">
            <span className="text-violet-300">⎇</span>
            <ThreadChip sessionKey={f.parent} turn={f.origin} onOpen={onOpenThread}>
              {f.parent}
            </ThreadChip>
            <span className="text-zinc-500">→</span>
            <ThreadChip sessionKey={f.child} onOpen={onOpenThread}>
              {f.child}
            </ThreadChip>
          </li>
        ))}
      </ul>
    </section>
  );
}
