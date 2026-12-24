import { Clock, Compass, ShieldCheck } from "lucide-react";

import type { InvestigationOutcome, TerminationReason } from "../../api";
import { formatDurationMs, formatIdentifierLabel } from "../../lib";
import { Badge, Card, ProgressBar, type BadgeTone } from "../ui";

export interface InvestigationExecutionSummaryProps {
  readonly outcome: InvestigationOutcome;
}

interface ParsedBudget {
  readonly max_steps: number | null;
  readonly max_tool_calls: number | null;
  readonly max_seconds: number | null;
}

function readPositiveFiniteNumber(
  obj: Readonly<Record<string, unknown>>,
  key: string,
): number | null {
  const val = obj[key];
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : null;
}

function isFiniteCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function extractConfiguredBudget(outcome: InvestigationOutcome): ParsedBudget {
  const rawBudget = outcome.trace.reproducibility.config_snapshot.budget;
  if (typeof rawBudget !== "object" || rawBudget === null || Array.isArray(rawBudget)) {
    return { max_steps: null, max_tool_calls: null, max_seconds: null };
  }
  const budgetObj = rawBudget as Readonly<Record<string, unknown>>;
  return {
    max_steps: readPositiveFiniteNumber(budgetObj, "max_steps"),
    max_tool_calls: readPositiveFiniteNumber(budgetObj, "max_tool_calls"),
    max_seconds: readPositiveFiniteNumber(budgetObj, "max_seconds"),
  };
}

function terminationMeta(reason: TerminationReason): {
  tone: BadgeTone;
  category: string;
} {
  switch (reason) {
    case "sufficient_evidence":
      return { tone: "verified", category: "Stopped: sufficient evidence" };
    case "no_incident_detected":
      return { tone: "verified", category: "Stopped: no incident detected" };
    case "no_more_actions":
      return { tone: "brand", category: "Stopped: all available actions exhausted" };
    case "information_saturated":
      return { tone: "brand", category: "Stopped: information saturated" };
    case "budget_exhausted_steps":
    case "budget_exhausted_tool_calls":
    case "budget_exhausted_time":
      return { tone: "warning", category: "Stopped: budget exhausted" };
  }
}

export function InvestigationExecutionSummary({ outcome }: InvestigationExecutionSummaryProps) {
  const { resource_usage: usage, detection, termination_reason, termination_rationale } = outcome;
  const budget = extractConfiguredBudget(outcome);
  const term = terminationMeta(termination_reason);

  const maxMs = budget.max_seconds !== null ? budget.max_seconds * 1000 : null;
  const hasSteps = isFiniteCount(usage.steps_executed);
  const hasTools = isFiniteCount(usage.tool_calls_executed);
  const hasElapsed = isFiniteCount(usage.elapsed_ms);
  const hasArtifactsInspected = isFiniteCount(usage.artifacts_inspected);
  const hasValidArtifactsMax =
    isFiniteCount(usage.artifacts_available) && usage.artifacts_available > 0;

  return (
    <section aria-labelledby="execution-summary-heading" className="flex flex-col gap-4">
      <Card className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              id="execution-summary-heading"
              className="text-base font-semibold tracking-tight text-text-primary"
            >
              Investigation Execution Summary
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Consumed resources compared against the configured investigation budget for this run.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand" mono>
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              {detection.status}
            </Badge>
            <Badge tone={term.tone} mono>
              {term.category}
            </Badge>
          </div>
        </div>

        {/* Consumed vs Configured Budget */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface-2/50 p-3.5">
            {hasSteps && budget.max_steps !== null ? (
              <ProgressBar
                value={usage.steps_executed}
                max={budget.max_steps}
                label="Steps"
                valueText={`${usage.steps_executed} / ${budget.max_steps}`}
                tone={usage.steps_executed >= budget.max_steps ? "warning" : "brand"}
                showValue
              />
            ) : (
              <div>
                <p className="text-xs text-text-muted">Steps Executed</p>
                <p className="mt-1 font-technical text-lg font-semibold text-text-primary">
                  {hasSteps ? usage.steps_executed : "Not recorded"}
                </p>
                <p className="text-[11px] text-text-muted">
                  {budget.max_steps === null
                    ? "Valid configured budget not recorded"
                    : "Consumed value not recorded"}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface-2/50 p-3.5">
            {hasTools && budget.max_tool_calls !== null ? (
              <ProgressBar
                value={usage.tool_calls_executed}
                max={budget.max_tool_calls}
                label="Tool calls"
                valueText={`${usage.tool_calls_executed} / ${budget.max_tool_calls}`}
                tone={usage.tool_calls_executed >= budget.max_tool_calls ? "warning" : "brand"}
                showValue
              />
            ) : (
              <div>
                <p className="text-xs text-text-muted">Tool Calls (Read-Only)</p>
                <p className="mt-1 font-technical text-lg font-semibold text-text-primary">
                  {hasTools ? usage.tool_calls_executed : "Not recorded"}
                </p>
                <p className="text-[11px] text-text-muted">
                  {budget.max_tool_calls === null
                    ? "Valid configured budget not recorded"
                    : "Consumed value not recorded"}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface-2/50 p-3.5">
            {hasElapsed && maxMs !== null ? (
              <ProgressBar
                value={usage.elapsed_ms}
                max={maxMs}
                label="Duration"
                valueText={`${formatDurationMs(usage.elapsed_ms)} / ${budget.max_seconds}s`}
                tone={usage.elapsed_ms >= maxMs ? "warning" : "verified"}
                showValue
              />
            ) : (
              <div>
                <p className="text-xs text-text-muted">Engine Duration</p>
                <p className="mt-1 font-technical text-lg font-semibold text-text-primary">
                  {hasElapsed ? formatDurationMs(usage.elapsed_ms) : "Not recorded"}
                </p>
                <p className="text-[11px] text-text-muted">
                  {maxMs === null
                    ? "Valid configured budget not recorded"
                    : "Consumed value not recorded"}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface-2/50 p-3.5">
            {hasArtifactsInspected && hasValidArtifactsMax ? (
              <ProgressBar
                value={usage.artifacts_inspected}
                max={usage.artifacts_available}
                label="Artifacts inspected"
                valueText={`${usage.artifacts_inspected} / ${usage.artifacts_available}`}
                tone="verified"
                showValue
              />
            ) : (
              <div>
                <p className="text-xs text-text-muted">Artifacts Inspected</p>
                <p className="mt-1 font-technical text-lg font-semibold text-text-primary">
                  {hasArtifactsInspected && isFiniteCount(usage.artifacts_available)
                    ? `${usage.artifacts_inspected} / ${usage.artifacts_available}`
                    : hasArtifactsInspected
                      ? usage.artifacts_inspected
                      : "Not recorded"}
                </p>
                <p className="text-[11px] text-text-muted">
                  {isFiniteCount(usage.artifacts_available) && usage.artifacts_available === 0
                    ? "No artifacts available"
                    : "Artifact denominator unavailable"}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Termination rationale */}
        <div className="grid gap-3 border-t border-border-subtle pt-4 text-sm md:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <Compass className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div>
              <p className="font-technical text-xs text-text-muted">
                termination_reason: {termination_reason}
              </p>
              <p className="mt-1 leading-6 text-text-secondary">{termination_rationale}</p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-technical text-xs text-text-muted">
              <span>evidence_recorded: {usage.evidence_recorded}</span>
              <span>domain: {formatIdentifierLabel(detection.primary_domain)}</span>
              <span>severity: {detection.severity}</span>
              <span>trace_id: {outcome.trace.trace_id}</span>
            </div>
          </div>
        </div>
      </Card>
    </section>
  );
}
