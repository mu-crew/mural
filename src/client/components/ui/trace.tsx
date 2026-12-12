import { AlertCircle, Check, ChevronRight, Loader2 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "./collapsible";

export type TraceStatus = "running" | "done" | "error";

export function TraceItem({
  status,
  className,
  ...props
}: ComponentProps<typeof Collapsible> & { status?: TraceStatus }) {
  return (
    <Collapsible
      data-slot="trace-item"
      data-status={status}
      className={cn("rounded-md border border-zinc-800 bg-zinc-900/30 text-xs", className)}
      {...props}
    />
  );
}

export function TraceTrigger({
  status,
  detail,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof CollapsibleTrigger>, "children"> & {
  /** Shows the status icon and shimmers the title while running. */
  status?: TraceStatus | undefined;
  /** Short right-aligned note (duration, exit code). */
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <CollapsibleTrigger
      className={cn("group flex w-full items-center gap-2 rounded-md px-2 py-1.5", className)}
      {...props}
    >
      <ChevronRight
        className="size-3 shrink-0 text-zinc-500 transition-transform group-data-[panel-open]:rotate-90"
        aria-hidden="true"
      />
      {status && <TraceStatusIcon status={status} />}
      <span className={cn("flex min-w-0 flex-1 items-center", status === "running" && "shimmer")}>
        {children}
      </span>
      {detail ? <span className="shrink-0 text-zinc-500">{detail}</span> : null}
    </CollapsibleTrigger>
  );
}

export function TraceContent({ className, ...props }: ComponentProps<typeof CollapsiblePanel>) {
  return <CollapsiblePanel className={className} {...props} />;
}

export function Trace({
  title,
  status,
  detail,
  defaultOpen = false,
  open,
  onOpenChange,
  className,
  children,
}: {
  title: ReactNode;
  status: TraceStatus;
  detail?: ReactNode;
  defaultOpen?: boolean;
  /** Controlled open state (omit for uncontrolled). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <TraceItem
      status={status}
      className={className}
      {...(open !== undefined ? { open } : { defaultOpen })}
      {...(onOpenChange ? { onOpenChange } : {})}
    >
      <TraceTrigger status={status} detail={detail}>
        <span className="min-w-0 truncate">{title}</span>
      </TraceTrigger>
      <TraceContent>
        <div className="border-t border-zinc-800 p-2">{children}</div>
      </TraceContent>
    </TraceItem>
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
