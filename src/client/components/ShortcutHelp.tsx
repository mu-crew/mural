export const SHORTCUTS: [string, string][] = [
  ["j / ↓", "Next item"],
  ["k / ↑", "Previous item"],
  ["Enter", "Open selected item"],
  ["Esc", "Clear filter / go back / close"],
  ["/", "Focus filter / search"],
  ["f / 0", "Graph: fit & recenter"],
  ["1", "Graph: reset 100% zoom"],
  ["+ / -", "Graph: zoom in / out"],
  ["\\", "Thread: toggle drawer"],
  ["1 / 2 / 3", "Thread: Outline / Task & Verdicts / Lineage"],
  ["d", "Thread: worktree diff"],
  ["O", "Thread: expand / collapse all work runs"],
  ["G / g", "Thread: latest / top"],
  ["⌘K / Ctrl+K", "Command palette"],
  ["?", "Toggle this help"],
];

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
        className="w-80 rounded-lg border border-zinc-700 bg-[#14161b] p-4 text-sm"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 className="mb-2 font-semibold">Keyboard shortcuts</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-zinc-300">{k}</dt>
              <dd className="text-zinc-400">{d}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
