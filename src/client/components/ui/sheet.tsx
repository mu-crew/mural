import { Dialog } from "@base-ui/react/dialog";
import type { ComponentProps } from "react";
import { cnState } from "@/lib/utils";

export function Sheet(props: ComponentProps<typeof Dialog.Root>) {
  return <Dialog.Root {...props} />;
}

export function SheetTrigger(props: ComponentProps<typeof Dialog.Trigger>) {
  return <Dialog.Trigger {...props} />;
}

export function SheetClose(props: ComponentProps<typeof Dialog.Close>) {
  return <Dialog.Close {...props} />;
}

export function SheetTitle({ className, ...props }: ComponentProps<typeof Dialog.Title>) {
  return (
    <Dialog.Title className={cnState("text-sm font-medium text-zinc-100", className)} {...props} />
  );
}

export function SheetDescription({
  className,
  ...props
}: ComponentProps<typeof Dialog.Description>) {
  return <Dialog.Description className={cnState("text-xs text-zinc-500", className)} {...props} />;
}

export function SheetContent({
  side = "right",
  className,
  children,
  ...props
}: ComponentProps<typeof Dialog.Popup> & { side?: "left" | "right" }) {
  return (
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/50" />
      <Dialog.Popup
        data-slot="sheet-content"
        data-side={side}
        className={cnState(
          `fixed inset-y-0 z-50 flex w-96 max-w-full flex-col gap-2 border-zinc-800 bg-[#0e0f12] p-4 text-zinc-200 shadow-xl outline-none ${side === "right" ? "right-0 border-l" : "left-0 border-r"}`,
          className,
        )}
        {...props}
      >
        {children}
      </Dialog.Popup>
    </Dialog.Portal>
  );
}
