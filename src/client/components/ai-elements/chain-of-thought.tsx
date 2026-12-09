import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";

/**
 * Controlled collapsible list of steps. The body mounts on first open and then stays mounted
 * (hidden) so inner step state (expanded tools, scroll) survives a collapse.
 */
export function ChainOfThought({
  open,
  onOpenChange,
  header,
  actions,
  bodyId,
  failed = false,
  children,
}: {
  open: boolean;
  onOpenChange: () => void;
  header: ReactNode;
  /** Slot beside the trigger (not inside it). */
  actions?: ReactNode;
  bodyId?: string;
  failed?: boolean;
  children?: ReactNode;
}) {
  const [everOpened, setEverOpened] = useState(open);
  if (open && !everOpened) setEverOpened(true);
  return (
    <Collapsible open={open} onOpenChange={() => onOpenChange()} data-slot="chain-of-thought">
      <div className="flex items-center">
        <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-xs text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300">
          <ChevronRight
            aria-hidden
            className={`size-3 transition-transform group-data-[panel-open]:rotate-90 ${failed ? "text-red-400" : ""}`}
          />
          {header}
        </CollapsibleTrigger>
        {actions}
      </div>
      {everOpened && (
        <CollapsiblePanel
          keepMounted
          id={bodyId}
          className="mt-1 ml-2 space-y-1 border-l border-zinc-800 pl-4"
        >
          {children}
        </CollapsiblePanel>
      )}
    </Collapsible>
  );
}
