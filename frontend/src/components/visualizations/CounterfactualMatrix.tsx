import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

import type { CounterfactualCheck } from "../../api";
import { Card } from "../ui";

export interface CounterfactualMatrixProps {
  readonly counterfactuals: readonly CounterfactualCheck[];
}

/**
 * Compact visual scorecard summarizing passed, warning, and failed
 * counterfactual checks returned by the investigation engine.
 */
export function CounterfactualMatrix({ counterfactuals }: CounterfactualMatrixProps) {
  const counts = useMemo(() => {
    let passed = 0;
    let warning = 0;
    let failed = 0;
    for (const c of counterfactuals) {
      if (c.status === "passed") {
        passed += 1;
      } else if (c.status === "warning") {
        warning += 1;
      } else if (c.status === "failed") {
        failed += 1;
      }
    }
    return { passed, warning, failed, total: counterfactuals.length };
  }, [counterfactuals]);

  if (counts.total === 0) {
    return null;
  }

  const passedPct = (counts.passed / counts.total) * 100;
  const warningPct = (counts.warning / counts.total) * 100;
  const failedPct = (counts.failed / counts.total) * 100;

  return (
    <Card padding="sm" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-text-primary">
          Challenge Check Scorecard ({counts.total} run)
        </span>
        <div className="flex flex-wrap items-center gap-3 font-technical">
          <span className="inline-flex items-center gap-1 text-verified">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.passed} passed
          </span>
          <span className="inline-flex items-center gap-1 text-warning">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.warning} warning
          </span>
          <span className="inline-flex items-center gap-1 text-danger">
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.failed} failed
          </span>
        </div>
      </div>

      <div
        role="img"
        aria-label={`Counterfactual outcomes: ${counts.passed} passed, ${counts.warning} warning, ${counts.failed} failed`}
        className="flex h-3 w-full overflow-hidden rounded-[2px] bg-surface-2 ring-1 ring-border-subtle"
      >
        {counts.passed > 0 ? (
          <div style={{ width: `${passedPct}%` }} className="h-full bg-verified/80" />
        ) : null}
        {counts.warning > 0 ? (
          <div style={{ width: `${warningPct}%` }} className="h-full bg-warning/80" />
        ) : null}
        {counts.failed > 0 ? (
          <div style={{ width: `${failedPct}%` }} className="h-full bg-danger/80" />
        ) : null}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {counterfactuals.map((check) => {
          const toneClass =
            check.status === "passed"
              ? "border-verified/30 bg-verified/10 text-verified"
              : check.status === "warning"
                ? "border-warning/35 bg-warning/10 text-warning"
                : "border-danger/40 bg-danger/10 text-danger";
          const Icon =
            check.status === "passed"
              ? CheckCircle2
              : check.status === "warning"
                ? AlertTriangle
                : XCircle;
          return (
            <div
              key={check.check_id}
              title={check.question}
              className={`flex items-center gap-2 rounded-[var(--radius-control)] border px-2.5 py-2 text-xs ${toneClass}`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate font-medium text-text-primary">{check.name}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
