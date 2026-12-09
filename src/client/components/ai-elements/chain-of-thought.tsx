import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TraceContent, TraceItem, TraceTrigger } from "../ui/trace";

/**
 * Controlled collapsible list of steps on the shared Trace primitive. The body is only
 * mounted while open, so collapsed content is absent from the DOM.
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
  return (
    <TraceItem
      open={open}
      onOpenChange={() => onOpenChange()}
      data-chain-of-thought=""
      className="rounded-none border-0 bg-transparent"
    >
      <div className="flex items-center">
        <TraceTrigger
          className={cn(
            "flex-1 rounded px-1 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300",
            failed && "[&>svg]:text-red-400",
          )}
        >
          {header}
        </TraceTrigger>
        {actions}
      </div>
      <TraceContent id={bodyId} className="mt-1 ml-2 space-y-1 border-l border-zinc-800 pl-4">
        {children}
      </TraceContent>
    </TraceItem>
  );
}
