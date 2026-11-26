import { useCallback, useEffect, useMemo, useState } from "react";
import type { NextItem } from "../shared/types";
import { CommandPalette, type PaletteItem } from "./components/CommandPalette";
import { ShortcutHelp } from "./components/ShortcutHelp";
import { TopBar, type View } from "./components/TopBar";
import { useMuralSnapshot } from "./hooks/useMuralSnapshot";
import { isTypingTarget } from "./lib/nav";
import { NextView } from "./views/NextView";

export function App() {
  const { snapshot, reconnecting } = useMuralSnapshot();
  const [view, setView] = useState<View>("next");
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [opened, setOpened] = useState<NextItem | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "?" && !isTypingTarget(e.target)) {
        setHelp((h) => !h);
      } else if (e.key === "Escape") {
        setHelp(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const next = snapshot?.next ?? [];
  const graphCount = snapshot?.workstreams.length ?? 0;
  const onOpen = useCallback((i: NextItem) => setOpened(i), []);

  const items = useMemo<PaletteItem[]>(
    () => [
      { id: "v:next", label: "Go to Next", hint: "view", run: () => setView("next") },
      { id: "v:graph", label: "Go to Graph", hint: "view", run: () => setView("graph") },
      { id: "help", label: "Show keyboard shortcuts", hint: "?", run: () => setHelp(true) },
      ...next.map((i) => ({
        id: `n:${i.id}`,
        label: i.title,
        hint: `next · ${i.kind}`,
        keywords: i.summary,
        run: () => {
          setView("next");
          setOpened(i);
        },
      })),
    ],
    [next],
  );

  return (
    <div className="flex h-screen flex-col bg-[#0e0f12] bg-[radial-gradient(#2a2d35_1px,transparent_1px)] [background-size:20px_20px] text-zinc-200">
      <TopBar
        view={view}
        onView={setView}
        nextCount={next.length}
        graphCount={graphCount}
        health={snapshot?.health}
        reconnecting={reconnecting}
        onPalette={() => setPalette(true)}
      />
      <main className="flex-1 overflow-auto">
        {view === "next" ? (
          <>
            <NextView items={next} onOpen={onOpen} keysEnabled={!palette && !help} />
            {opened && (
              <p className="mx-auto max-w-3xl px-4 text-xs text-zinc-500">
                Selected: {opened.taskKey ?? opened.sessionKey ?? opened.id} (Thread/Task detail:
                pending)
              </p>
            )}
          </>
        ) : (
          <p className="p-4 text-sm text-zinc-500">Graph view: pending.</p>
        )}
      </main>
      <CommandPalette open={palette} items={items} onClose={() => setPalette(false)} />
      <ShortcutHelp open={help} onClose={() => setHelp(false)} />
    </div>
  );
}
