import { useMemo } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Scale,
  XCircle,
} from "lucide-react";

import type { DiagnosisStatus, Evidence, Hypothesis, HypothesisStatus } from "../../api";
import { deriveConfidenceBand, formatIdentifierLabel } from "../../lib";
import { Badge, Card, EmptyState, ProgressBar, type BadgeTone } from "../ui";
import { EvidenceChip } from "../evidence";

export interface HypothesisAnalysisProps {
  readonly scenarioId: string;
  readonly hypotheses: readonly Hypothesis[];
  readonly evidence: readonly Evidence[];
  readonly diagnosisStatus: DiagnosisStatus;
  readonly confidenceNote: string;
}

function isValidScore(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function statusMeta(status: HypothesisStatus): {
  tone: BadgeTone;
  label: string;
  icon: typeof CheckCircle2;
  barTone: "brand" | "verified" | "warning" | "danger";
} {
  switch (status) {
    case "supported":
      return { tone: "verified", label: "supported", icon: CheckCircle2, barTone: "verified" };
    case "refuted":
      return { tone: "danger", label: "refuted", icon: XCircle, barTone: "danger" };
    case "inconclusive":
      return { tone: "warning", label: "inconclusive", icon: HelpCircle, barTone: "warning" };
    case "investigating":
      return { tone: "brand", label: "investigating", icon: Scale, barTone: "brand" };
    case "superseded":
      return { tone: "neutral", label: "superseded", icon: AlertTriangle, barTone: "warning" };
    case "proposed":
      return { tone: "neutral", label: "proposed", icon: Scale, barTone: "brand" };
  }
}

function EvidenceIdGroup({
  label,
  ids,
  scenarioId,
  evidenceIdSet,
  tone,
}: {
  readonly label: string;
  readonly ids: readonly string[];
  readonly scenarioId: string;
  readonly evidenceIdSet: ReadonlySet<string>;
  readonly tone: BadgeTone;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-xs font-medium text-text-muted">
        {label} ({ids.length})
      </h4>
      {ids.length === 0 ? (
        <span className="text-xs text-text-muted">None recorded</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {ids.map((id) =>
            evidenceIdSet.has(id) ? (
              <EvidenceChip key={id} evidenceId={id} scenarioId={scenarioId} tone={tone} />
            ) : (
              <span
                key={id}
                aria-label={`Evidence ${id} unavailable`}
                className="inline-flex items-center rounded-full border border-dashed border-border-strong bg-surface-2/60 px-2.5 py-0.5 font-technical text-xs text-text-muted"
              >
                {id} (unavailable)
              </span>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function HypothesisAnalysis({
  scenarioId,
  hypotheses,
  evidence,
  diagnosisStatus,
  confidenceNote,
}: HypothesisAnalysisProps) {
  const evidenceIdSet = useMemo(
    () => new Set(evidence.map((item) => item.evidence_id)),
    [evidence],
  );

  const sortedHypotheses = useMemo(() => {
    return [...hypotheses].sort((a, b) => {
      const aScore = isValidScore(a.confidence) ? a.confidence : -1;
      const bScore = isValidScore(b.confidence) ? b.confidence : -1;
      return bScore - aScore;
    });
  }, [hypotheses]);

  const statusCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of hypotheses) {
      map.set(h.status, (map.get(h.status) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort();
  }, [hypotheses]);

  if (hypotheses.length === 0) {
    return (
      <EmptyState
        icon={<Scale className="h-5 w-5" aria-hidden="true" />}
        title="No hypotheses recorded"
        description="The investigation completed without recording any competing hypotheses."
      />
    );
  }

  const leading = sortedHypotheses[0];
  const runnerUp = sortedHypotheses[1];
  const hasMargin =
    leading !== undefined &&
    runnerUp !== undefined &&
    isValidScore(leading.confidence) &&
    isValidScore(runnerUp.confidence);
  const margin = hasMargin ? leading.confidence - runnerUp.confidence : null;

  const isUnresolved =
    diagnosisStatus === "inconclusive" || diagnosisStatus === "insufficient_evidence";

  return (
    <div className="flex flex-col gap-5">
      {/* Summary strip */}
      <section aria-label="Hypothesis summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="sm">
          <p className="text-xs text-text-muted">Total Hypotheses</p>
          <p className="mt-1 font-technical text-xl font-semibold text-text-primary">
            {hypotheses.length}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-text-muted">Status Distribution</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {statusCounts.map(([st, count]) => (
              <Badge key={st} tone="neutral" mono>
                {st}: {count}
              </Badge>
            ))}
          </div>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-text-muted">Leading Heuristic Entry</p>
          <p className="mt-1 break-all font-technical text-sm font-semibold text-text-primary">
            {leading?.hypothesis_id ?? "None"}
          </p>
          <p className="mt-0.5 text-[11px] text-text-muted">
            Highest heuristic score ≠ proven root cause
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-text-muted">Diagnosis Resolution</p>
          <div className="mt-1.5">
            <Badge tone={isUnresolved ? "warning" : "verified"} mono>
              {diagnosisStatus}
            </Badge>
          </div>
          <p className="mt-1 text-[11px] text-text-muted">
            {isUnresolved
              ? "Outcome remains unresolved / uncertain."
              : "See Diagnosis tab for counterfactual checks."}
          </p>
        </Card>
      </section>

      {/* Heuristic comparison strip */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">
              Competing Hypothesis Comparison (Heuristic)
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Confidence is a heuristic score, not a calibrated probability. {confidenceNote}
            </p>
          </div>
          {margin !== null ? (
            <Badge tone="neutral" mono>
              margin vs runner-up: {margin.toFixed(2)}
            </Badge>
          ) : null}
        </div>

        <ul className="flex flex-col gap-3" aria-label="Hypothesis heuristic score comparison">
          {sortedHypotheses.map((hypothesis) => {
            const meta = statusMeta(hypothesis.status);
            const StatusIcon = meta.icon;
            const validScore = isValidScore(hypothesis.confidence);
            const band = validScore ? deriveConfidenceBand(hypothesis.confidence) : null;
            const valueText = validScore
              ? `${hypothesis.confidence.toFixed(2)} (${band} · heuristic)`
              : "Confidence not recorded";

            return (
              <li key={hypothesis.hypothesis_id} className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-technical font-medium text-text-primary">
                      {hypothesis.hypothesis_id}
                    </span>
                    <Badge tone={meta.tone} mono>
                      <StatusIcon className="h-3 w-3" aria-hidden="true" />
                      {meta.label}
                    </Badge>
                  </div>
                  {!validScore ? (
                    <span className="font-technical text-text-secondary">{valueText}</span>
                  ) : null}
                </div>
                {validScore ? (
                  <ProgressBar
                    value={hypothesis.confidence}
                    max={1}
                    label={`${hypothesis.hypothesis_id} heuristic confidence`}
                    valueText={valueText}
                    tone={meta.barTone}
                  />
                ) : (
                  <p className="text-xs italic text-text-muted">No heuristic score available.</p>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {/* Detailed hypothesis cards */}
      <ul className="flex flex-col gap-4" aria-label="Detailed hypothesis records">
        {sortedHypotheses.map((hypothesis) => {
          const meta = statusMeta(hypothesis.status);
          const StatusIcon = meta.icon;
          const validScore = isValidScore(hypothesis.confidence);
          const band = validScore ? deriveConfidenceBand(hypothesis.confidence) : null;
          const hasUncertaintyNotes =
            hypothesis.uncertainty_notes.trim().length > 0 ||
            hypothesis.assumptions.length > 0 ||
            hypothesis.missing_evidence.length > 0;

          return (
            <li key={hypothesis.hypothesis_id}>
              <Card className="flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-technical text-xs font-semibold text-brand">
                        {hypothesis.hypothesis_id}
                      </span>
                      <Badge tone={meta.tone} mono>
                        <StatusIcon className="h-3 w-3" aria-hidden="true" />
                        {meta.label}
                      </Badge>
                      <Badge tone="neutral" mono>
                        {formatIdentifierLabel(hypothesis.category)}
                      </Badge>
                    </div>
                    <h3 className="mt-2 text-base font-medium leading-6 text-text-primary">
                      {hypothesis.statement}
                    </h3>
                  </div>

                  <Badge tone="brand" mono>
                    {validScore
                      ? `heuristic: ${hypothesis.confidence.toFixed(2)} (${band})`
                      : "heuristic: not recorded"}
                  </Badge>
                </div>

                {/* Evidence attribution */}
                <div className="grid gap-4 border-t border-border-subtle pt-4 md:grid-cols-3">
                  <EvidenceIdGroup
                    label="Supporting Evidence"
                    ids={hypothesis.supporting_evidence_ids}
                    scenarioId={scenarioId}
                    evidenceIdSet={evidenceIdSet}
                    tone="verified"
                  />
                  <EvidenceIdGroup
                    label="Refuting Evidence"
                    ids={hypothesis.refuting_evidence_ids}
                    scenarioId={scenarioId}
                    evidenceIdSet={evidenceIdSet}
                    tone="danger"
                  />
                  <EvidenceIdGroup
                    label="Inconclusive Evidence"
                    ids={hypothesis.inconclusive_evidence_ids}
                    scenarioId={scenarioId}
                    evidenceIdSet={evidenceIdSet}
                    tone="warning"
                  />
                </div>

                {/* Competing hypotheses */}
                {hypothesis.competing_with.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-3 text-xs">
                    <span className="font-medium text-text-muted">Competing with:</span>
                    {hypothesis.competing_with.map((otherId) => (
                      <Badge key={otherId} tone="neutral" mono>
                        {otherId}
                      </Badge>
                    ))}
                  </div>
                ) : null}

                {/* Explicit uncertainty block */}
                {hasUncertaintyNotes ? (
                  <div className="grid gap-3 rounded-[var(--radius-card)] border border-warning/30 bg-warning/10 p-3.5 text-xs md:grid-cols-2">
                    {hypothesis.missing_evidence.length > 0 ? (
                      <div>
                        <p className="font-semibold text-warning">Missing Evidence</p>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-text-secondary">
                          {hypothesis.missing_evidence.map((item, idx) => (
                            <li key={`${item}-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {hypothesis.assumptions.length > 0 ? (
                      <div>
                        <p className="font-semibold text-text-primary">Assumptions</p>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-text-secondary">
                          {hypothesis.assumptions.map((item, idx) => (
                            <li key={`${item}-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {hypothesis.uncertainty_notes.trim().length > 0 ? (
                      <div className="md:col-span-2">
                        <p className="font-semibold text-text-primary">Uncertainty Notes</p>
                        <p className="mt-1 text-text-secondary">{hypothesis.uncertainty_notes}</p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
