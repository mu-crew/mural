import {
  MessageScroller as Scroller,
  useMessageScroller,
  useMessageScrollerScrollable,
} from "@shadcn/react/message-scroller";
import { ArrowDown } from "lucide-react";
import type { ComponentProps, ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

export { useMessageScroller, useMessageScrollerScrollable };

type DataAttrs = { [K in `data-${string}`]?: string | undefined };

export function MessageScroller({
  children,
  className,
  viewportClassName,
  contentClassName,
  viewportRef,
  viewportProps,
  autoScroll = true,
  defaultScrollPosition = "end",
  jump = true,
  preserveScrollOnPrepend = true,
  ...props
}: Omit<ComponentProps<typeof Scroller.Root>, "children"> & {
  children?: ReactNode;
  viewportClassName?: string;
  contentClassName?: string;
  /** Ref to the element that actually scrolls (the Viewport, not the Root). */
  viewportRef?: Ref<HTMLDivElement>;
  /** Extra props for the scrolling Viewport: `onScroll`, `data-*`, … */
  viewportProps?: Omit<ComponentProps<typeof Scroller.Viewport>, "children" | "className" | "ref"> &
    DataAttrs;
  autoScroll?: boolean;
  /** `false`: the host owns the initial scroll position (no landing on mount). */
  defaultScrollPosition?: "start" | "end" | "last-anchor" | false;
  /** Render the built-in jump-to-latest pill. */
  jump?: boolean;
  /** `false`: the host adjusts scrollTop itself when older items are prepended. */
  preserveScrollOnPrepend?: boolean;
}) {
  return (
    <Scroller.Provider
      autoScroll={autoScroll}
      // The library skips its landing scroll for a falsy value (null; its type omits it).
      defaultScrollPosition={defaultScrollPosition || (null as never)}
    >
      <Scroller.Root className={cn("relative flex min-h-0 flex-1 flex-col", className)} {...props}>
        <Scroller.Viewport
          {...viewportProps}
          preserveScrollOnPrepend={preserveScrollOnPrepend}
          ref={viewportRef}
          className={cn("min-h-0 flex-1 overflow-y-auto", viewportClassName)}
        >
          <Scroller.Content className={cn("flex flex-col gap-3", contentClassName)}>
            {children}
          </Scroller.Content>
        </Scroller.Viewport>
        {jump && <MessageScrollerJump />}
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
