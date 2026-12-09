import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Item({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="item"
      className={cn(
        "flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/40 px-3 py-2 text-sm text-zinc-200",
        className,
      )}
      {...props}
    />
  );
}

export function ItemMedia({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="item-media"
      className={cn("flex shrink-0 items-center text-zinc-400", className)}
      {...props}
    />
  );
}

export function ItemContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="item-content"
      className={cn("flex min-w-0 flex-1 flex-col gap-0.5", className)}
      {...props}
    />
  );
}

export function ItemTitle({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="item-title"
      className={cn("truncate font-medium text-zinc-100", className)}
      {...props}
    />
  );
}

export function ItemDescription({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="item-description"
      className={cn("truncate text-xs text-zinc-500", className)}
      {...props}
    />
  );
}

export function ItemActions({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <div data-slot="item-actions" className={cn("flex shrink-0 items-center gap-1", className)}>
      {children}
    </div>
  );
}
