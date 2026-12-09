import {
  MessageScroller as Scroller,
  useMessageScroller,
  useMessageScrollerScrollable,
} from "@shadcn/react/message-scroller";
import { ArrowDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export { useMessageScroller, useMessageScrollerScrollable };

export function MessageScroller({
  children,
  className,
  viewportClassName,
  autoScroll = true,
  defaultScrollPosition = "end",
  ...props
}: Omit<ComponentProps<typeof Scroller.Root>, "children"> & {
  children?: ReactNode;
  viewportClassName?: string;
  autoScroll?: boolean;
  defaultScrollPosition?: "start" | "end" | "last-anchor";
}) {
  return (
    <Scroller.Provider autoScroll={autoScroll} defaultScrollPosition={defaultScrollPosition}>
      <Scroller.Root className={cn("relative flex min-h-0 flex-1 flex-col", className)} {...props}>
        <Scroller.Viewport className={cn("min-h-0 flex-1 overflow-y-auto", viewportClassName)}>
          <Scroller.Content className="flex flex-col gap-3">{children}</Scroller.Content>
        </Scroller.Viewport>
        <MessageScrollerJump />
      </Scroller.Root>
    </Scroller.Provider>
  );
}

export function MessageScrollerItem(props: ComponentProps<typeof Scroller.Item>) {
  return <Scroller.Item {...props} />;
}

export function MessageScrollerJump({ className }: { className?: string }) {
  return (
    <Scroller.Button
      direction="end"
      aria-label="Scroll to latest"
      className={cn(
        "absolute right-3 bottom-3 rounded-full border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-300 shadow hover:bg-zinc-800 data-[active=false]:pointer-events-none data-[active=false]:hidden",
        className,
      )}
    >
      <ArrowDown className="size-3.5" aria-hidden="true" />
    </Scroller.Button>
  );
}
