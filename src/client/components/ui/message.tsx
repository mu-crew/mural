import type { ComponentProps } from "react";
import { Streamdown } from "streamdown";
import { cn } from "@/lib/utils";

export type MessageAuthor = "user" | "assistant";

export function Message({
  from,
  className,
  ...props
}: ComponentProps<"div"> & { from?: MessageAuthor }) {
  return (
    <div
      data-slot="message"
      data-role={from}
      className={cn("flex w-full flex-col gap-1", from === "user" && "items-end", className)}
      {...props}
    />
  );
}

export function Bubble({
  from = "assistant",
  className,
  ...props
}: ComponentProps<"div"> & { from?: MessageAuthor }) {
  return (
    <div
      data-slot="bubble"
      className={cn(
        "max-w-[85%] rounded-lg px-3 py-2 text-sm text-zinc-200",
        from === "user" ? "bg-zinc-800" : "bg-transparent px-0",
        className,
      )}
      {...props}
    />
  );
}

/** Markdown body rendered with streamdown (streaming-safe). */
export function MessageContent({
  children,
  className,
  streaming = false,
}: {
  children: string;
  className?: string;
  streaming?: boolean;
}) {
  return (
    <div data-slot="message-content" className={cn("text-sm leading-relaxed", className)}>
      <Streamdown mode={streaming ? "streaming" : "static"}>{children}</Streamdown>
    </div>
  );
}
