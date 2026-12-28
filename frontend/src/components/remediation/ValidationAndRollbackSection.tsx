import { CheckSquare, RotateCcw } from "lucide-react";

import type { ApprovalRequirements, RollbackPlan, ValidationPlan } from "../../api";
import { Badge, Card } from "../ui";

export interface ValidationAndRollbackSectionProps {
  readonly preconditions: readonly string[];
  readonly validationPlan: ValidationPlan;
  readonly rollbackPlan: RollbackPlan;
  readonly approvalRequirements: ApprovalRequirements;
}

export function ValidationAndRollbackSection({
  preconditions,
  validationPlan,
  rollbackPlan,
  approvalRequirements,
}: ValidationAndRollbackSectionProps) {
  return (
    <section aria-labelledby="validation-rollback-heading" className="flex flex-col gap-4">
      <div>
        <h2
          id="validation-rollback-heading"
          className="text-base font-semibold tracking-tight text-text-primary"
        >
          Validation &amp; Rollback Plans
        </h2>
        <p className="mt-0.5 text-xs text-text-muted">
          Pre-change checks, read-only post-change verification, and manual reversal steps.
          TRACEFORGE cannot execute remediation or rollback.
        </p>
      </div>

      {preconditions.length > 0 ? (
        <Card padding="sm" className="bg-surface-2/40">
          <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
            Pre-Change Validation Requirements
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-text-secondary">
            {preconditions.map((item, idx) => (
              <li key={`${idx}-${item.slice(0, 24)}`}>{item}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-verified" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text-primary">
                Post-Change Validation Plan
              </h3>
            </div>
            <Badge tone="verified" mono>
              read-only · {validationPlan.observation_window_minutes} min window
            </Badge>
          </div>
          <p className="text-xs leading-5 text-text-secondary">{validationPlan.summary}</p>
          <div className="border-l-2 border-verified/60 pl-3 text-xs leading-5 text-text-secondary">
            <span className="font-medium text-text-primary">Overall success criteria: </span>
            {validationPlan.overall_success_criteria}
          </div>
          <ol className="divide-y divide-border-subtle border-t border-border-subtle">
            {validationPlan.checks.map((check) => (
              <li key={check.check_id} className="flex flex-col gap-1 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-text-primary">{check.name}</span>
                  <span className="font-technical text-[11px] text-text-muted">
                    {check.check_id} · read_only={String(check.read_only)}
                  </span>
                </div>
                <p className="leading-5 text-text-secondary">{check.description}</p>
                <p className="text-[11px] leading-4 text-verified">
                  <strong>Success:</strong> {check.success_criterion}
                </p>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-warning" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text-primary">
                Manual Rollback Plan
              </h3>
            </div>
            <Badge tone="warning" mono>
              {rollbackPlan.reversible ? "Reversible" : "Limited reversibility"} ·{" "}
              {rollbackPlan.estimated_rollback_minutes} min
            </Badge>
          </div>
          <p className="text-xs leading-5 text-text-secondary">{rollbackPlan.summary}</p>

          {rollbackPlan.preconditions.length > 0 ? (
            <div>
              <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                Rollback Preconditions
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5 text-text-secondary">
                {rollbackPlan.preconditions.map((pre, idx) => (
                  <li key={`${idx}-${pre.slice(0, 24)}`}>{pre}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div>
            <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
              Failure &amp; Abort Triggers
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5 text-danger">
              {rollbackPlan.abort_triggers.map((trigger, idx) => (
                <li key={`${idx}-${trigger.slice(0, 24)}`}>{trigger}</li>
              ))}
            </ul>
          </div>

          <div>
            <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
              Manual Reversal &amp; Post-Rollback Verification Steps
            </p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs leading-5 text-text-secondary">
              {rollbackPlan.reversal_steps.map((step, idx) => (
                <li key={`${idx}-${step.slice(0, 24)}`}>{step}</li>
              ))}
            </ol>
          </div>

          <div className="mt-auto border-t border-border-subtle pt-2.5 text-[11px] text-text-muted">
            <strong>Approval requirements:</strong>{" "}
            {approvalRequirements.required_reviewer_roles.join(", ")} · min{" "}
            {approvalRequirements.minimum_approvers} approver
            {approvalRequirements.minimum_approvers === 1 ? "" : "s"}
            {approvalRequirements.separation_of_duties_recommended
              ? " · separation of duties recommended"
              : ""}
          </div>
        </Card>
      </div>
    </section>
  );
}
