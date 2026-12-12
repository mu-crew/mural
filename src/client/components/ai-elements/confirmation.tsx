import { ShieldQuestion } from "lucide-react";
import type { ReactNode } from "react";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "../ui/item";

/**
 * AI Elements Confirmation as a standalone Item (outside any Trace): a blocked tool/permission
 * prompt with Approve / Deny and, via `children`, a custom reply.
 */
export function Confirmation({
  title = "Agent is waiting for approval",
  description,
  onApprove,
  onDeny,
  disabled = false,
  children,
}: {
  title?: string;
  description?: string | undefined;
  onApprove: () => void;
  onDeny: () => void;
  disabled?: boolean;
  /** Custom reply UI (free-form keys). */
  children?: ReactNode;
}) {
  return (
    <div data-confirmation className="mb-2 space-y-1.5">
      <Item role="alert" className="border-orange-500/40 bg-orange-500/10">
        <ItemMedia>
          <ShieldQuestion className="size-4 text-orange-300" aria-hidden="true" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{title}</ItemTitle>
          {description && <ItemDescription>{description}</ItemDescription>}
        </ItemContent>
        <ItemActions>
          <button
            type="button"
            data-action="approve"
            disabled={disabled}
            onClick={onApprove}
            className="rounded bg-emerald-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-40"
          >
            Approve
          </button>
          <button
            type="button"
            data-action="deny"
            disabled={disabled}
            onClick={onDeny}
            className="rounded border border-red-500/50 px-2 py-0.5 text-xs text-red-300 hover:bg-red-500/15 disabled:opacity-40"
          >
            Deny
          </button>
        </ItemActions>
      </Item>
      {children}
    </div>
  );
}
