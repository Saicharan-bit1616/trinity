import { AlertTriangle, CheckCircle2, ShieldQuestion, XCircle } from "lucide-react";

import type { CounterfactualCheck, CounterfactualStatus } from "../../api";
import { Badge, Card, EmptyState, type BadgeTone } from "../ui";
import { CounterfactualMatrix } from "../visualizations";
import { EvidenceRefList } from "./EvidenceRefList";

export interface CounterfactualPanelProps {
  readonly scenarioId: string;
  readonly counterfactuals: readonly CounterfactualCheck[];
  readonly evidenceIdSet: ReadonlySet<string>;
}

function checkStatusMeta(status: CounterfactualStatus): {
  tone: BadgeTone;
  label: string;
  icon: typeof CheckCircle2;
  borderClass: string;
} {
  switch (status) {
    case "passed":
      return {
        tone: "verified",
        label: "passed",
        icon: CheckCircle2,
        borderClass: "border-verified/25",
      };
    case "warning":
      return {
        tone: "warning",
        label: "warning",
        icon: AlertTriangle,
        borderClass: "border-warning/30",
      };
    case "failed":
      return {
        tone: "danger",
        label: "failed",
        icon: XCircle,
        borderClass: "border-danger/35",
      };
  }
}

function formatDelta(delta: number): string {
  if (!Number.isFinite(delta)) {
    return "n/a";
  }
  if (delta > 0) {
    return `+${delta.toFixed(2)}`;
  }
  return delta.toFixed(2);
}

export function CounterfactualPanel({
  scenarioId,
  counterfactuals,
  evidenceIdSet,
}: CounterfactualPanelProps) {
  return (
    <section aria-labelledby="counterfactuals-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="counterfactuals-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            Counterfactual Verification
          </h2>
          <Badge tone="neutral" mono>
            {counterfactuals.length} check{counterfactuals.length === 1 ? "" : "s"}
          </Badge>
        </div>
        <p className="text-xs leading-5 text-text-muted">
          Counterfactual checks test competing explanations or conditions that could weaken the
          leading hypothesis. Passing these checks does not constitute mathematical proof.
        </p>
      </div>

      {counterfactuals.length === 0 ? (
        <EmptyState
          icon={<ShieldQuestion className="h-5 w-5" aria-hidden="true" />}
          title="No counterfactual checks recorded"
          description="This investigation outcome did not include any counterfactual verification checks."
        />
      ) : (
        <>
          <CounterfactualMatrix counterfactuals={counterfactuals} />
          <ul className="grid gap-4 lg:grid-cols-2" aria-label="Counterfactual verification checks">
          {counterfactuals.map((check) => {
            const meta = checkStatusMeta(check.status);
            const StatusIcon = meta.icon;
            const deltaTone: BadgeTone =
              check.confidence_delta < 0
                ? "danger"
                : check.confidence_delta > 0
                  ? "verified"
                  : "neutral";

            return (
              <li key={check.check_id} className="flex">
                <Card className={`flex w-full flex-col gap-3 ${meta.borderClass}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-technical text-[11px] text-text-muted">
                        {check.check_id}
                      </span>
                      <h3 className="text-sm font-semibold text-text-primary">{check.name}</h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={meta.tone} mono>
                        <StatusIcon className="h-3 w-3" aria-hidden="true" />
                        {meta.label}
                      </Badge>
                      <Badge tone={deltaTone} mono>
                        Δ {formatDelta(check.confidence_delta)}
                      </Badge>
                    </div>
                  </div>

                  <dl className="flex flex-col gap-2.5 text-xs">
                    <div>
                      <dt className="text-text-muted">Hypothesis</dt>
                      <dd className="mt-0.5 font-technical text-brand">{check.hypothesis_id}</dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Question</dt>
                      <dd className="mt-0.5 text-sm leading-6 text-text-secondary">
                        {check.question}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Finding</dt>
                      <dd className="mt-0.5 text-sm leading-6 text-text-primary">
                        {check.finding}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Falsification Criterion</dt>
                      <dd className="mt-0.5 text-text-secondary">{check.falsification_criterion}</dd>
                    </div>
                    <div className="border-t border-border-subtle pt-2.5">
                      <dt className="mb-1.5 text-text-muted">
                        Evidence Checked ({check.evidence_ids_checked.length})
                      </dt>
                      <dd>
                        <EvidenceRefList
                          ids={check.evidence_ids_checked}
                          scenarioId={scenarioId}
                          evidenceIdSet={evidenceIdSet}
                          tone="brand"
                        />
                      </dd>
                    </div>
                  </dl>
                </Card>
              </li>
            );
          })}
          </ul>
        </>
      )}
    </section>
  );
}
