import { Menu } from "@base-ui/react/menu";
import type { ComponentProps } from "react";
import { cnState } from "@/lib/utils";

export function DropdownMenu(props: ComponentProps<typeof Menu.Root>) {
  return <Menu.Root {...props} />;
}

export function DropdownMenuTrigger(props: ComponentProps<typeof Menu.Trigger>) {
  return <Menu.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

export function DropdownMenuContent({
  className,
  align = "end",
  children,
  ...props
}: ComponentProps<typeof Menu.Popup> & { align?: "start" | "center" | "end" }) {
  return (
    <Menu.Portal>
      <Menu.Positioner align={align} sideOffset={4} className="z-50">
        <Menu.Popup
          data-slot="dropdown-menu-content"
          className={cnState(
            "min-w-36 rounded-md border border-zinc-800 bg-[#14151a] p-1 text-xs text-zinc-200 shadow-lg outline-none",
            className,
          )}
          {...props}
        >
          {children}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof Menu.Item>) {
  return (
    <Menu.Item
      data-slot="dropdown-menu-item"
      className={cnState(
        "flex cursor-default items-center gap-2 rounded px-2 py-1 outline-none data-[highlighted]:bg-zinc-800 data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cnState("my-1 h-px bg-zinc-800", className)} {...props} />;
}
