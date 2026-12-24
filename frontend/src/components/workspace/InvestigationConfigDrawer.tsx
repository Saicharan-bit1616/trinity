import { useEffect, useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";

import { Badge, Button, Drawer } from "../ui";
import {
  CONFIG_BOUNDS,
  DEFAULT_INVESTIGATION_CONFIG,
  type InvestigationConfig,
} from "./config";

interface DraftValues {
  max_steps: string;
  max_tool_calls: string;
  max_seconds: string;
  random_seed: string;
}

interface FieldErrors {
  max_steps?: string;
  max_tool_calls?: string;
  max_seconds?: string;
  random_seed?: string;
}

function toDraft(config: InvestigationConfig): DraftValues {
  return {
    max_steps: String(config.max_steps),
    max_tool_calls: String(config.max_tool_calls),
    max_seconds: String(config.max_seconds),
    random_seed: String(config.random_seed),
  };
}

function validateDraft(draft: DraftValues): {
  config?: InvestigationConfig;
  errors: FieldErrors;
} {
  const errors: FieldErrors = {};

  const maxStepsRaw = Number(draft.max_steps);
  if (
    draft.max_steps.trim() === "" ||
    !Number.isInteger(maxStepsRaw) ||
    maxStepsRaw < CONFIG_BOUNDS.max_steps.min ||
    maxStepsRaw > CONFIG_BOUNDS.max_steps.max
  ) {
    errors.max_steps = `Must be an integer between ${CONFIG_BOUNDS.max_steps.min} and ${CONFIG_BOUNDS.max_steps.max}.`;
  }

  const maxToolsRaw = Number(draft.max_tool_calls);
  if (
    draft.max_tool_calls.trim() === "" ||
    !Number.isInteger(maxToolsRaw) ||
    maxToolsRaw < CONFIG_BOUNDS.max_tool_calls.min ||
    maxToolsRaw > CONFIG_BOUNDS.max_tool_calls.max
  ) {
    errors.max_tool_calls = `Must be an integer between ${CONFIG_BOUNDS.max_tool_calls.min} and ${CONFIG_BOUNDS.max_tool_calls.max}.`;
  }

  const maxSecondsRaw = Number(draft.max_seconds);
  if (
    draft.max_seconds.trim() === "" ||
    !Number.isFinite(maxSecondsRaw) ||
    maxSecondsRaw <= 0 ||
    maxSecondsRaw > CONFIG_BOUNDS.max_seconds.max
  ) {
    errors.max_seconds = `Must be greater than 0 and at most ${CONFIG_BOUNDS.max_seconds.max} seconds.`;
  }

  const seedRaw = Number(draft.random_seed);
  if (
    draft.random_seed.trim() === "" ||
    !Number.isInteger(seedRaw) ||
    seedRaw < CONFIG_BOUNDS.random_seed.min ||
    seedRaw > CONFIG_BOUNDS.random_seed.max
  ) {
    errors.random_seed = `Must be an integer between ${CONFIG_BOUNDS.random_seed.min} and ${CONFIG_BOUNDS.random_seed.max}.`;
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  return {
    errors,
    config: {
      max_steps: maxStepsRaw,
      max_tool_calls: maxToolsRaw,
      max_seconds: maxSecondsRaw,
      random_seed: seedRaw,
    },
  };
}

export interface InvestigationConfigDrawerProps {
  readonly open: boolean;
  readonly config: InvestigationConfig;
  readonly onApply: (next: InvestigationConfig) => void;
  readonly onClose: () => void;
}

/**
 * Accessible configuration drawer matching exact backend `InvestigationBudget`
 * and `InvestigateRequest.random_seed` bounds. Never triggers an investigation automatically.
 */
export function InvestigationConfigDrawer({
  open,
  config,
  onApply,
  onClose,
}: InvestigationConfigDrawerProps) {
  const [draft, setDraft] = useState<DraftValues>(() => toDraft(config));
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    if (open) {
      setDraft(toDraft(config));
      setErrors({});
    }
  }, [open, config]);

  const handleApply = () => {
    const validated = validateDraft(draft);
    setErrors(validated.errors);
    if (validated.config) {
      onApply(validated.config);
      onClose();
    }
  };

  const handleReset = () => {
    setDraft(toDraft(DEFAULT_INVESTIGATION_CONFIG));
    setErrors({});
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Investigation Configuration"
      subtitle="Applied on next explicit Start / Re-run"
      widthClass="max-w-md"
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-2 rounded-[var(--radius-card)] border border-border-subtle bg-surface-2/50 p-3 text-xs leading-5 text-text-secondary">
          <SlidersHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
          <p>
            Bounds mirror the backend <span className="font-technical text-text-primary">InvestigationBudget</span>{" "}
            and <span className="font-technical text-text-primary">random_seed</span> contract.
            Saving changes does not start an investigation.
          </p>
        </div>

        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            handleApply();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-max-steps" className="text-sm font-medium text-text-primary">
                Step budget (max_steps)
              </label>
              <Badge tone="neutral" mono>
                {CONFIG_BOUNDS.max_steps.min}–{CONFIG_BOUNDS.max_steps.max}
              </Badge>
            </div>
            <input
              id="cfg-max-steps"
              type="number"
              inputMode="numeric"
              min={CONFIG_BOUNDS.max_steps.min}
              max={CONFIG_BOUNDS.max_steps.max}
              step={1}
              value={draft.max_steps}
              onChange={(event) => setDraft((prev) => ({ ...prev, max_steps: event.target.value }))}
              aria-invalid={Boolean(errors.max_steps)}
              aria-describedby={errors.max_steps ? "cfg-max-steps-err" : undefined}
              className="transition-ui rounded-[var(--radius-control)] border border-border-strong bg-surface-2 px-3 py-2 font-technical text-sm text-text-primary focus:border-brand focus:outline-none"
            />
            {errors.max_steps ? (
              <p id="cfg-max-steps-err" role="alert" className="text-xs text-danger">
                {errors.max_steps}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-max-tools" className="text-sm font-medium text-text-primary">
                Tool call budget (max_tool_calls)
              </label>
              <Badge tone="neutral" mono>
                {CONFIG_BOUNDS.max_tool_calls.min}–{CONFIG_BOUNDS.max_tool_calls.max}
              </Badge>
            </div>
            <input
              id="cfg-max-tools"
              type="number"
              inputMode="numeric"
              min={CONFIG_BOUNDS.max_tool_calls.min}
              max={CONFIG_BOUNDS.max_tool_calls.max}
              step={1}
              value={draft.max_tool_calls}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, max_tool_calls: event.target.value }))
              }
              aria-invalid={Boolean(errors.max_tool_calls)}
              aria-describedby={errors.max_tool_calls ? "cfg-max-tools-err" : undefined}
              className="transition-ui rounded-[var(--radius-control)] border border-border-strong bg-surface-2 px-3 py-2 font-technical text-sm text-text-primary focus:border-brand focus:outline-none"
            />
            {errors.max_tool_calls ? (
              <p id="cfg-max-tools-err" role="alert" className="text-xs text-danger">
                {errors.max_tool_calls}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-max-seconds" className="text-sm font-medium text-text-primary">
                Max duration seconds (max_seconds)
              </label>
              <Badge tone="neutral" mono>
                &gt;0–{CONFIG_BOUNDS.max_seconds.max}s
              </Badge>
            </div>
            <input
              id="cfg-max-seconds"
              type="number"
              inputMode="decimal"
              min="0.1"
              max={CONFIG_BOUNDS.max_seconds.max}
              step="any"
              value={draft.max_seconds}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, max_seconds: event.target.value }))
              }
              aria-invalid={Boolean(errors.max_seconds)}
              aria-describedby={errors.max_seconds ? "cfg-max-seconds-err" : undefined}
              className="transition-ui rounded-[var(--radius-control)] border border-border-strong bg-surface-2 px-3 py-2 font-technical text-sm text-text-primary focus:border-brand focus:outline-none"
            />
            {errors.max_seconds ? (
              <p id="cfg-max-seconds-err" role="alert" className="text-xs text-danger">
                {errors.max_seconds}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-random-seed" className="text-sm font-medium text-text-primary">
                Random seed (random_seed)
              </label>
              <Badge tone="neutral" mono>
                0–2147483647
              </Badge>
            </div>
            <input
              id="cfg-random-seed"
              type="number"
              inputMode="numeric"
              min={CONFIG_BOUNDS.random_seed.min}
              max={CONFIG_BOUNDS.random_seed.max}
              step={1}
              value={draft.random_seed}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, random_seed: event.target.value }))
              }
              aria-invalid={Boolean(errors.random_seed)}
              aria-describedby={errors.random_seed ? "cfg-random-seed-err" : undefined}
              className="transition-ui rounded-[var(--radius-control)] border border-border-strong bg-surface-2 px-3 py-2 font-technical text-sm text-text-primary focus:border-brand focus:outline-none"
            />
            {errors.random_seed ? (
              <p id="cfg-random-seed-err" role="alert" className="text-xs text-danger">
                {errors.random_seed}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4">
            <Button variant="ghost" size="sm" onClick={handleReset}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset defaults
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Apply configuration
              </Button>
            </div>
          </div>
        </form>
      </div>
    </Drawer>
  );
}
