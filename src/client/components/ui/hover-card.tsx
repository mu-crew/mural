import { PreviewCard } from "@base-ui/react/preview-card";
import type { ComponentProps } from "react";
import { cnState } from "@/lib/utils";

export function HoverCard(props: ComponentProps<typeof PreviewCard.Root>) {
  return <PreviewCard.Root {...props} />;
}

export function HoverCardTrigger(props: ComponentProps<typeof PreviewCard.Trigger>) {
  return <PreviewCard.Trigger data-slot="hover-card-trigger" {...props} />;
}

export function HoverCardContent({
  className,
  side = "bottom",
  children,
  ...props
}: ComponentProps<typeof PreviewCard.Popup> & { side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <PreviewCard.Portal>
      <PreviewCard.Positioner side={side} sideOffset={6} className="z-50">
        <PreviewCard.Popup
          data-slot="hover-card-content"
          className={cnState(
            "w-64 rounded-md border border-zinc-800 bg-[#14151a] p-3 text-xs text-zinc-200 shadow-lg outline-none",
            className,
          )}
          {...props}
        >
          {children}
        </PreviewCard.Popup>
      </PreviewCard.Positioner>
    </PreviewCard.Portal>
  );
}
