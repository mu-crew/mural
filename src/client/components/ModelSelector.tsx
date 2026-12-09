import { useState } from "react";
import type {
  ActionResult,
  ActionTarget,
  AgentTelemetry,
  ModelsResponse,
} from "../../shared/types";
import { describeResult, postAction } from "../lib/api";
import { useJson } from "../lib/useJson";
import { EffortPicker, groupModels, ModelPicker } from "./ai-elements/model-selector";

/** Native selects stay in the DOM (visually hidden, out of tab order) as the form-control twin of the menus. */
const sel = "sr-only";

/**
 * Composer footer `harness · model · effort`: harness is read-only, model/effort switch a mu pi
 * agent (`mu agent model` over its ctl socket; a busy turn finishes on the old model).
 */
export function ModelSelector({
  target,
  telemetry,
  models,
  post = postAction,
  disabled = false,
}: {
  target: ActionTarget | undefined;
  telemetry?: AgentTelemetry | undefined;
  /** Test seam; otherwise fetched from `GET /api/models`. */
  models?: ModelsResponse | undefined;
  post?: (path: string, body: unknown) => Promise<ActionResult>;
  /** Locked composer (historical branch, no target): never switch. */
  disabled?: boolean;
}) {
  const switchable = target?.kind === "mu" && target.harness === "pi";
  const fetched = useJson<ModelsResponse>(switchable && !models ? "/api/models" : null);
  const catalog = models ?? (fetched.state === "ok" ? fetched.data : undefined);
  const current = telemetry?.model
    ? telemetry.provider && !telemetry.model.includes("/")
      ? `${telemetry.provider}/${telemetry.model}`
      : telemetry.model
    : "";
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!target) return null;

  const frozen = disabled;
  const harness = target.kind === "mu" ? target.harness : "murmur";
  const chosen = model || current;
  const dirty = (model !== "" && model !== current) || effort !== "";
  const apply = async () => {
    if (!chosen || frozen) return;
    setBusy(true);
    const r = await post("model", { target, model: chosen, ...(effort ? { effort } : {}) });
    setBusy(false);
    setMsg({ ok: r.ok, text: r.ok ? "Switched" : describeResult(r).text });
    if (r.ok) {
      setModel("");
      setEffort("");
    }
  };
  const ids = catalog?.models.map((m) => m.id) ?? [];
  const options = chosen && !ids.includes(chosen) ? [chosen, ...ids] : ids;
  const groups = groupModels(catalog?.models ?? [], chosen);
  const efforts = catalog?.efforts ?? [];
  const shownEffort = effort || telemetry?.effort || "";
  return (
    <span data-model-selector className="flex items-center gap-1.5">
      <span
        data-harness-badge
        title="Harness (read-only)"
        className="rounded border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-400"
      >
        {harness}
      </span>
      {switchable ? (
        <>
          <ModelPicker
            value={chosen}
            groups={groups}
            onChange={setModel}
            disabled={frozen || busy || !catalog}
          />
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <EffortPicker
            value={shownEffort}
            efforts={efforts}
            onChange={setEffort}
            disabled={frozen || busy || !catalog}
          />
          <select
            aria-label="Model"
            aria-hidden="true"
            tabIndex={-1}
            className={sel}
            value={chosen}
            disabled={frozen || busy || !catalog}
            onChange={(e) => setModel(e.target.value)}
          >
            {!chosen && <option value="">model…</option>}
            {options.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
          <select
            aria-label="Effort"
            aria-hidden="true"
            tabIndex={-1}
            className={sel}
            value={shownEffort}
            disabled={frozen || busy || !catalog}
            onChange={(e) => setEffort(e.target.value)}
          >
            {!effort && !telemetry?.effort && <option value="">effort…</option>}
            {efforts.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-action="apply-model"
            disabled={frozen || busy || !dirty || !chosen}
            onClick={() => void apply()}
            className="rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            Apply
          </button>
        </>
      ) : (
        <span className="text-[11px] text-zinc-500">{current || "model n/a"}</span>
      )}
      {msg && (
        <span
          role="status"
          className={`text-[11px] ${msg.ok ? "text-emerald-300" : "text-red-300"}`}
        >
          {msg.text}
        </span>
      )}
    </span>
  );
}
