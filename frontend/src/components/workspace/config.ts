import type { InvestigationBudget } from "../../api";

export interface InvestigationConfig {
  readonly max_steps: number;
  readonly max_tool_calls: number;
  readonly max_seconds: number;
  readonly random_seed: number;
}

export const DEFAULT_INVESTIGATION_CONFIG: InvestigationConfig = {
  max_steps: 16,
  max_tool_calls: 20,
  max_seconds: 15,
  random_seed: 0,
};

export const CONFIG_BOUNDS = {
  max_steps: { min: 1, max: 200 },
  max_tool_calls: { min: 1, max: 500 },
  max_seconds: { min: 0.001, max: 300 },
  random_seed: { min: 0, max: 2_147_483_647 },
} as const;

export function toInvestigationBudget(config: InvestigationConfig): InvestigationBudget {
  return {
    max_steps: config.max_steps,
    max_tool_calls: config.max_tool_calls,
    max_seconds: config.max_seconds,
  };
}
