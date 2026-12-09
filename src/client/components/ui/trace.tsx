import { AlertCircle, Check, ChevronRight, Loader2 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "./collapsible";

export type TraceStatus = "running" | "done" | "error";

export function Trace({
  title,
  status,
  detail,
  defaultOpen = false,
  className,
  children,
}: {
  title: ReactNode;
  status: TraceStatus;
  /** Short right-aligned note (duration, exit code). */
  detail?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      data-slot="trace"
      data-status={status}
      className={cn("rounded-md border border-zinc-800 bg-zinc-900/30 text-xs", className)}
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5">
        <ChevronRight
          className="size-3 text-zinc-500 transition-transform group-data-[panel-open]:rotate-90"
          aria-hidden="true"
        />
        <TraceStatusIcon status={status} />
        <span className={cn("min-w-0 flex-1 truncate", status === "running" && "shimmer")}>
          {title}
        </span>
        {detail ? <span className="shrink-0 text-zinc-500">{detail}</span> : null}
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="border-t border-zinc-800 p-2">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function TraceStatusIcon({ status }: { status: TraceStatus }) {
  if (status === "running")
    return <Loader2 className="size-3 animate-spin text-zinc-400" aria-label="running" />;
  if (status === "error") return <AlertCircle className="size-3 text-red-400" aria-label="error" />;
  return <Check className="size-3 text-emerald-400" aria-label="done" />;
}

export function TraceSection({
  label,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { label: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)} {...props}>
      <div className="text-[10px] tracking-wide text-zinc-500 uppercase">{label}</div>
      {children}
    </div>
  );
}
