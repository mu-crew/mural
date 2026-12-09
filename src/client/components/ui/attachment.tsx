import { Paperclip, X } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Attachment({
  name,
  src,
  onRemove,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  name: string;
  /** Image URL; when absent a paperclip icon is shown. */
  src?: string;
  onRemove?: () => void;
}) {
  return (
    <div
      data-slot="attachment"
      className={cn(
        "inline-flex max-w-48 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-xs text-zinc-300",
        className,
      )}
      {...props}
    >
      {src ? (
        <img src={src} alt={name} className="size-6 rounded object-cover" />
      ) : (
        <Paperclip className="size-3.5 text-zinc-500" aria-hidden="true" />
      )}
      <span className="truncate">{name}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          className="text-zinc-500 hover:text-zinc-100"
        >
          <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
