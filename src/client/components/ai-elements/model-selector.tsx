import { Check, ChevronDown } from "lucide-react";
import type { ModelsResponse } from "../../../shared/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

export interface ModelGroup {
  provider: string;
  ids: string[];
}

const triggerCls =
  "inline-flex max-w-[11rem] items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-xs text-zinc-200 outline-none hover:bg-zinc-800 disabled:opacity-40";

/** Catalog models grouped by provider (first-seen order); `extra` (e.g. the live model) joins its group. */
export function groupModels(models: ModelsResponse["models"], extra?: string): ModelGroup[] {
  const groups = new Map<string, string[]>();
  const add = (provider: string, id: string) => {
    const ids = groups.get(provider) ?? [];
    if (!ids.includes(id)) ids.push(id);
    groups.set(provider, ids);
  };
  for (const m of models) add(m.provider, m.id);
  if (extra && !models.some((m) => m.id === extra)) {
    add(extra.includes("/") ? extra.slice(0, extra.indexOf("/")) : "other", extra);
  }
  return [...groups].map(([provider, ids]) => ({ provider, ids }));
}

export const effortLabel = (e: string) => e.charAt(0).toUpperCase() + e.slice(1);

export function ModelPicker({
  value,
  groups,
  onChange,
  disabled = false,
}: {
  value: string;
  groups: ModelGroup[];
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-model-picker
        aria-label="Choose model"
        disabled={disabled}
        className={triggerCls}
      >
        <span className="truncate">{value || "model…"}</span>
        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
        {groups.map((g) => (
          <div key={g.provider} data-provider-group={g.provider}>
            <div className="px-2 pt-1 pb-0.5 text-[10px] tracking-wide text-zinc-500 uppercase">
              {g.provider}
            </div>
            {g.ids.map((id) => (
              <DropdownMenuItem key={id} data-model-option={id} onClick={() => onChange(id)}>
                <span className="flex-1 truncate">{id}</span>
                {id === value && <Check className="size-3" aria-hidden="true" />}
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function EffortPicker({
  value,
  efforts,
  onChange,
  disabled = false,
}: {
  value: string;
  efforts: string[];
  onChange: (effort: string) => void;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-effort-picker
        aria-label="Choose effort"
        disabled={disabled}
        className={triggerCls}
      >
        <span className="truncate">{value ? effortLabel(value) : "effort…"}</span>
        <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {efforts.map((x) => (
          <DropdownMenuItem key={x} data-effort-option={x} onClick={() => onChange(x)}>
            <span className="flex-1">{effortLabel(x)}</span>
            {x === value && <Check className="size-3" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
