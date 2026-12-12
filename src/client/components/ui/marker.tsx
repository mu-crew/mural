import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Horizontal labelled divider, e.g. a checkpoint / turn boundary. */
export function Marker({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="marker"
      className={cn(
        "flex items-center gap-2 text-[10px] tracking-wide text-zinc-500 uppercase before:h-px before:flex-1 before:bg-zinc-800 after:h-px after:flex-1 after:bg-zinc-800",
        className,
      )}
      {...props}
    >
      {children ? <span className="shrink-0">{children}</span> : null}
    </div>
  );
}
