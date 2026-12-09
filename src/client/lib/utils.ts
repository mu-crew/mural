import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Merge `base` with a Base UI `className` that is either a string or a state callback. */
export function cnState<S>(
  base: string,
  className: string | ((state: S) => string | undefined) | undefined,
): string | ((state: S) => string) {
  if (typeof className === "function") return (state: S) => cn(base, className(state));
  return cn(base, className);
}
