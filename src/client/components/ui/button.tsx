import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "default" | "outline" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "icon";

const VARIANTS: Record<ButtonVariant, string> = {
  default: "bg-zinc-200 text-zinc-900 hover:bg-white",
  outline: "border border-zinc-700 text-zinc-200 hover:bg-zinc-800",
  ghost: "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100",
  destructive: "bg-red-900/60 text-red-100 hover:bg-red-800/70",
};
const SIZES: Record<ButtonSize, string> = {
  sm: "h-6 px-2 text-xs",
  md: "h-8 px-3 text-sm",
  icon: "size-7",
};

export function Button({
  variant = "default",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof BaseButton> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <BaseButton
      data-slot="button"
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap outline-none focus-visible:ring-1 focus-visible:ring-zinc-500 disabled:pointer-events-none disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
