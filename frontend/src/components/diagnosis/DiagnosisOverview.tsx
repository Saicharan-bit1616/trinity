import { AlertTriangle, CheckCircle2, HelpCircle, Info } from "lucide-react";

import type { DiagnosisStatus, RootCauseDiagnosis } from "../../api";
import { deriveConfidenceBand, formatUtcTimestamp } from "../../lib";
import { Badge, Card, ProgressBar, type BadgeTone } from "../ui";
import { EvidenceRefList } from "./EvidenceRefList";

export interface DiagnosisOverviewProps {
  readonly scenarioId: string;
  readonly diagnosis: RootCauseDiagnosis;
  readonly evidenceIdSet: ReadonlySet<string>;
  readonly confidenceNote: string;
  readonly confidenceRationale: string;
  readonly reportLimitations: readonly string[];
  readonly recommendedNextChecks: readonly string[];
}

function diagnosisMeta(status: DiagnosisStatus): {
  tone: BadgeTone;
  label: string;
  description: string;
  icon: typeof CheckCircle2;
  barTone: "brand" | "verified" | "warning";
} {
  switch (status) {
    case "confirmed_likely":
      return {
        tone: "verified",
        label: "confirmed_likely",
        description: "Strong evidentiary support with limited contradiction; still subject to review.",
        icon: CheckCircle2,
        barTone: "verified",
      };
    case "probable":
      return {
        tone: "brand",
        label: "probable",
        description: "Probable explanation — NOT a confirmed root cause. Additional corroboration recommended.",
        icon: Info,
        barTone: "brand",
      };
    case "inconclusive":
      return {
        tone: "warning",
        label: "inconclusive",
        description: "Available evidence cannot safely separate competing explanations.",
        icon: HelpCircle,
        barTone: "warning",
      };
    case "insufficient_evidence":
      return {
        tone: "warning",
        label: "insufficient_evidence",
        description: "Insufficient evidence to support a root-cause claim. Outcome remains inconclusive.",
        icon: AlertTriangle,
        barTone: "warning",
      };
  }
}

export function DiagnosisOverview({
  scenarioId,
  diagnosis,
  evidenceIdSet,
  confidenceNote,
  confidenceRationale,
  reportLimitations,
  recommendedNextChecks,
}: DiagnosisOverviewProps) {
  const meta = diagnosisMeta(diagnosis.status);
  const StatusIcon = meta.icon;
  const score = diagnosis.uncertainty.confidence;
  const validScore = typeof score === "number" && Number.isFinite(score);
  const band = validScore ? deriveConfidenceBand(score) : null;
  const { uncertainty } = diagnosis;

  const allLimitations = Array.from(new Set([...uncertainty.limitations, ...reportLimitations]));
  const hasUncertaintyContent =
    uncertainty.data_gaps.length > 0 ||
    uncertainty.assumptions.length > 0 ||
    allLimitations.length > 0 ||
    uncertainty.notes.trim().length > 0 ||
    uncertainty.competing_explanations_remain ||
    recommendedNextChecks.length > 0;

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Diagnosis Overview */}
      <section aria-labelledby="diagnosis-overview-heading">
        <Card className="flex flex-col gap-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="diagnosis-overview-heading"
                  className="text-lg font-semibold tracking-tight text-text-primary"
                >
                  Root-Cause Diagnosis
                </h2>
                <Badge tone={meta.tone} mono>
                  <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {meta.label}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-text-secondary">{meta.description}</p>
            </div>

            <div className="flex flex-col items-start gap-1 text-xs sm:items-end">
              <span className="font-technical text-text-muted">id: {diagnosis.diagnosis_id}</span>
              <span className="font-technical text-text-muted">
                {formatUtcTimestamp(diagnosis.diagnosed_at)}
              </span>
            </div>
          </div>

          <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface-2/50 p-4">
            <p className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
              Root-Cause Statement
            </p>
            {diagnosis.root_cause_statement ? (
              <p className="mt-1.5 text-base font-medium leading-7 text-text-primary">
                {diagnosis.root_cause_statement}
              </p>
            ) : (
              <p className="mt-1.5 text-sm italic text-warning">
                No definitive root-cause statement recorded for status &ldquo;{diagnosis.status}
                &rdquo;.
              </p>
            )}
            <p className="mt-2 text-sm leading-6 text-text-secondary">{diagnosis.summary}</p>
          </div>

          <div className="grid gap-4 border-t border-border-subtle pt-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium text-text-muted">Primary Hypothesis</h3>
              {diagnosis.primary_hypothesis_id ? (
                <Badge tone="brand" mono className="w-fit">
                  {diagnosis.primary_hypothesis_id}
                </Badge>
              ) : (
                <span className="text-xs text-text-muted">None assigned</span>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium text-text-muted">Alternative Hypotheses</h3>
              {diagnosis.alternative_hypothesis_ids.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {diagnosis.alternative_hypothesis_ids.map((id) => (
                    <Badge key={id} tone="neutral" mono>
                      {id}
                    </Badge>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-text-muted">None listed</span>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium text-text-muted">
                Supporting Evidence ({diagnosis.supporting_evidence_ids.length})
              </h3>
              <EvidenceRefList
                ids={diagnosis.supporting_evidence_ids}
                scenarioId={scenarioId}
                evidenceIdSet={evidenceIdSet}
                tone="verified"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium text-text-muted">
                Contradicting Evidence ({diagnosis.contradicting_evidence_ids.length})
              </h3>
              <EvidenceRefList
                ids={diagnosis.contradicting_evidence_ids}
                scenarioId={scenarioId}
                evidenceIdSet={evidenceIdSet}
                tone="danger"
              />
            </div>
          </div>

          {diagnosis.causal_chain.length > 0 ? (
            <details className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/40 px-4 py-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-text-primary focus-visible:outline-none">
                Narrative causal chain ({diagnosis.causal_chain.length} step
                {diagnosis.causal_chain.length === 1 ? "" : "s"})
              </summary>
              <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-text-secondary">
                {diagnosis.causal_chain.map((step, idx) => (
                  <li key={`${idx}-${step}`}>{step}</li>
                ))}
              </ol>
            </details>
          ) : null}
        </Card>
      </section>

      {/* 2. Confidence & Uncertainty */}
      <section aria-labelledby="uncertainty-heading">
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="uncertainty-heading"
              className="text-base font-semibold tracking-tight text-text-primary"
            >
              Confidence &amp; Uncertainty
            </h2>
            {validScore ? (
              <Badge tone="brand" mono>
                heuristic: {score.toFixed(2)} ({band})
              </Badge>
            ) : (
              <Badge tone="neutral" mono>
                not recorded
              </Badge>
            )}
          </div>

          {validScore ? (
            <ProgressBar
              value={score}
              max={1}
              label="Heuristic confidence score (not a calibrated probability)"
              valueText={`${score.toFixed(2)} (${band})`}
              tone={meta.barTone}
              showValue
            />
          ) : null}

          <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/50 p-3 text-xs leading-5 text-text-secondary">
            <p className="font-medium text-text-primary">
              Confidence is a heuristic score, not a calibrated probability.
            </p>
            <p className="mt-1">{confidenceNote}</p>
            <p className="mt-1.5 font-technical text-text-muted">{confidenceRationale}</p>
          </div>

          {uncertainty.competing_explanations_remain ? (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-warning/35 bg-warning/10 p-3 text-xs text-text-primary">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>Competing explanations remain plausible based on the available evidence.</span>
            </div>
          ) : null}

          {hasUncertaintyContent ? (
            <div className="grid gap-4 border-t border-border-subtle pt-4 text-xs md:grid-cols-2">
              {uncertainty.data_gaps.length > 0 ? (
                <div>
                  <h3 className="font-semibold text-warning">Data Gaps</h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm leading-6 text-text-secondary">
                    {uncertainty.data_gaps.map((item, idx) => (
                      <li key={`${idx}-${item}`}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {uncertainty.assumptions.length > 0 ? (
                <div>
                  <h3 className="font-semibold text-text-primary">Assumptions</h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm leading-6 text-text-secondary">
                    {uncertainty.assumptions.map((item, idx) => (
                      <li key={`${idx}-${item}`}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {allLimitations.length > 0 ? (
                <div>
                  <h3 className="font-semibold text-text-primary">Limitations</h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm leading-6 text-text-secondary">
                    {allLimitations.map((item, idx) => (
                      <li key={`${idx}-${item}`}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {recommendedNextChecks.length > 0 ? (
                <div>
                  <h3 className="font-semibold text-brand">Recommended Next Checks (Read-Only)</h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm leading-6 text-text-secondary">
                    {recommendedNextChecks.map((item, idx) => (
                      <li key={`${idx}-${item}`}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {uncertainty.notes.trim().length > 0 ? (
                <div className="md:col-span-2">
                  <h3 className="font-semibold text-text-primary">Uncertainty Notes</h3>
                  <p className="mt-1 text-sm leading-6 text-text-secondary">{uncertainty.notes}</p>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-text-muted">
              No additional data gaps, assumptions, or limitations were recorded.
            </p>
          )}
        </Card>
      </section>
    </div>
  );
}
