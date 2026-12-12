export type ShortcutSection = { title: string; rows: [string, string][] };

/** Every row maps to a real handler; test/ui-keyboard-audit.test.tsx pins the keys. */
export const SHORTCUT_SECTIONS: ShortcutSection[] = [
  {
    title: "Global",
    rows: [
      ["⌘K / Ctrl+K", "Command palette (↑↓ / Ctrl+N/P move, Enter run, Esc close)"],
      ["?", "Toggle this help"],
      ["Alt+[ / Alt+]", "History back / forward"],
      ["Esc", "Peel off: menu → help/palette → drawer/preview → peek → join review → thread/task"],
    ],
  },
  {
    title: "Navigation",
    rows: [
      ["g n / g a / g g / g o", "Go to Next / Agents / Graph / Goal (second key within 1s)"],
      ["j / ↓", "Next item (scroll follows active item)"],
      ["k / ↑", "Previous item (scroll follows active item)"],
      ["0 / Home", "Jump to top / first item"],
      ["G / End", "Jump to bottom / last item"],
      ["Enter", "Open selected item"],
      ["/", "Focus filter / search"],
      ["Esc", "Leave filter; clear Next filters"],
      ["u", "Return to the pinned Goal"],
      ["J / Enter (Next set card)", "Join review of that candidate set on its Goal"],
    ],
  },
  {
    title: "Graph",
    rows: [
      ["h / j / k / l / arrows", "Move selection spatially (camera follows)"],
      ["f / 0", "Fit & recenter"],
      ["1", "Reset 100% zoom"],
      ["+ / = / -", "Zoom in / out"],
      ["Enter", "Open selected node"],
      ["/", "Search nodes (↑↓ move, Enter jump, Esc cancel)"],
    ],
  },
  {
    title: "Goal",
    rows: [
      ["j / k", "Move through the task list"],
      ["Enter / Space", "Open peek (or task when no thread)"],
      ["z", "Expand / collapse rows"],
      ["u", "Jump to the goal row"],
      ["/", "Focus goal filter"],
      ["v", "Join review of a candidate set"],
      ["s", "Split the Goal: a wave of delegate calls, or subtasks with workers (capped)"],
      ["f", "Fork the selected row's thread (whole session, N arms)"],
      [
        "y / n / d · Enter · [ / ] · r · a · v",
        "In a join review: keep / drop / defer, pin a preview, page, rationale, record, next set (Esc the review first for C)",
      ],
      [
        "p",
        "In a join review: Promote the focused row to a task blocking the Goal (not dispatched)",
      ],
      ["R", "In a join review: relay the kept rows (else the focused one) to the asking thread"],
      ["L", "Attest landing of the selected task; inside a join review, of the focused row's unit"],
      ["C", "Close the Goal (mural landing guard + mu --if-ready; not inside a join review)"],
      ["Esc", "Close peek, then join review, then bundle"],
    ],
  },
  {
    title: "Thread",
    rows: [
      ["j / k", "Move active turn / work run"],
      ["r / c", "Comment on active turn"],
      ["Enter", "Expand / collapse active work run"],
      ["Home", "Scroll to top"],
      ["G", "Scroll to latest"],
      ["/", "Search thread"],
      ["[ / ]", "Previous / next prompt"],
      ["\\", "Toggle drawer"],
      ["Backspace", "Side panel ← back (artifact → previous artifact / drawer tab)"],
      ["1 / 2 / 3 / 4", "Outline / Task & Verdicts / Lineage / Artifacts"],
      ["d", "Worktree diff"],
      ["p", "Promote this arm (at its answer entry) to a task blocking the pinned Goal"],
      ["R", "Relay this thread's latest answer to the thread it was forked from"],
      ["O", "Expand / collapse all work runs"],
      [
        "f",
        "Fork from the selected turn (else the viewed leaf) into N arms: each copies full history, then moves there (pi /tree)",
      ],
      ["Ctrl+Enter / ⌘Enter", "Send message"],
      ["Esc (composer)", "Abort & edit last prompt, else leave the box"],
      ["← / → (panel edge)", "Resize side panel"],
    ],
  },
  {
    title: "Task",
    rows: [
      ["j / k", "Move active note"],
      ["r", "Comment on active note (⌘↵ posts immediately)"],
      ["c", "Comment on task (⌘↵ posts immediately)"],
    ],
  },
];

export const SHORTCUTS: [string, string][] = SHORTCUT_SECTIONS.flatMap((s) => s.rows);

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click-to-close; Esc handled by keyboard
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-label="Keyboard shortcuts"
        className="max-h-[80vh] w-[28rem] overflow-y-auto rounded-lg border border-zinc-700 bg-[#14161b] p-4 text-sm"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 className="mb-2 font-semibold">Keyboard shortcuts</h2>
        {SHORTCUT_SECTIONS.map((sec) => (
          <section key={sec.title} aria-label={sec.title} className="mb-3">
            <h3 className="mb-1 text-xs uppercase tracking-wide text-zinc-500">{sec.title}</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              {sec.rows.map(([k, d]) => (
                <div key={k} className="contents">
                  <dt className="font-mono text-zinc-300">{k}</dt>
                  <dd className="text-zinc-400">{d}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
