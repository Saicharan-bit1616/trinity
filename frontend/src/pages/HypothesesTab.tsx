import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Scale, X } from "lucide-react";

import { EvidenceChip } from "../components/evidence";
import { HypothesisAnalysis } from "../components/hypotheses";
import { HypothesisEvidenceChart } from "../components/visualizations";
import { Badge, Card, EmptyState } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function HypothesesTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);
  const [selectedHypothesisId, setSelectedHypothesisId] = useState<string | null>(null);

  const selectedHypothesis = useMemo(() => {
    if (runState.status !== "completed" || !selectedHypothesisId) {
      return null;
    }
    return (
      runState.data.outcome.report.hypotheses.find(
        (h) => h.hypothesis_id === selectedHypothesisId,
      ) ?? null
    );
  }, [runState, selectedHypothesisId]);

  const evidenceIdSet = useMemo(() => {
    if (runState.status !== "completed") {
      return new Set<string>();
    }
    return new Set(runState.data.outcome.report.evidence.map((e) => e.evidence_id));
  }, [runState]);

  if (runState.status !== "completed") {
    return (
      <EmptyState
        icon={<Scale className="h-5 w-5" aria-hidden="true" />}
        title="No hypotheses evaluated yet"
        description="Start the investigation to view real competing hypotheses with supporting, refuting, and inconclusive evidence IDs."
      />
    );
  }

  const { report } = runState.data.outcome;
  return (
    <div className="flex flex-col gap-6">
      <HypothesisEvidenceChart
        hypotheses={report.hypotheses}
        selectedHypothesisId={selectedHypothesisId}
        onSelectHypothesis={setSelectedHypothesisId}
      />

      {selectedHypothesis ? (
        <Card padding="sm" className="flex flex-col gap-3 border-brand/45 bg-surface-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-technical text-xs font-semibold text-brand">
                  {selectedHypothesis.hypothesis_id}
                </span>
                <Badge
                  tone={
                    selectedHypothesis.status === "supported"
                      ? "verified"
                      : selectedHypothesis.status === "refuted"
                        ? "danger"
                        : "warning"
                  }
                  mono
                >
                  {selectedHypothesis.status}
                </Badge>
                <span className="font-technical text-[11px] text-text-muted">
                  heuristic: {selectedHypothesis.confidence.toFixed(2)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-text-secondary">
                {selectedHypothesis.statement}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedHypothesisId(null)}
              aria-label="Clear focused hypothesis"
              className="transition-ui inline-flex h-6 w-6 items-center justify-center rounded-[3px] text-text-muted hover:bg-surface-2 hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid gap-3 border-t border-border-subtle pt-3 text-xs sm:grid-cols-3">
            <div>
              <span className="font-technical text-[10px] uppercase tracking-[0.06em] text-verified">
                Supporting ({selectedHypothesis.supporting_evidence_ids.length})
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedHypothesis.supporting_evidence_ids.length === 0 ? (
                  <span className="text-text-muted">None</span>
                ) : (
                  selectedHypothesis.supporting_evidence_ids.map((id) =>
                    evidenceIdSet.has(id) ? (
                      <EvidenceChip key={id} evidenceId={id} scenarioId={scenarioId} tone="verified" />
                    ) : (
                      <span key={id} className="font-technical text-text-muted">{id}</span>
                    ),
                  )
                )}
              </div>
            </div>
            <div>
              <span className="font-technical text-[10px] uppercase tracking-[0.06em] text-danger">
                Refuting ({selectedHypothesis.refuting_evidence_ids.length})
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedHypothesis.refuting_evidence_ids.length === 0 ? (
                  <span className="text-text-muted">None</span>
                ) : (
                  selectedHypothesis.refuting_evidence_ids.map((id) =>
                    evidenceIdSet.has(id) ? (
                      <EvidenceChip key={id} evidenceId={id} scenarioId={scenarioId} tone="danger" />
                    ) : (
                      <span key={id} className="font-technical text-text-muted">{id}</span>
                    ),
                  )
                )}
              </div>
            </div>
            <div>
              <span className="font-technical text-[10px] uppercase tracking-[0.06em] text-warning">
                Inconclusive ({selectedHypothesis.inconclusive_evidence_ids.length})
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedHypothesis.inconclusive_evidence_ids.length === 0 ? (
                  <span className="text-text-muted">None</span>
                ) : (
                  selectedHypothesis.inconclusive_evidence_ids.map((id) =>
                    evidenceIdSet.has(id) ? (
                      <EvidenceChip key={id} evidenceId={id} scenarioId={scenarioId} tone="warning" />
                    ) : (
                      <span key={id} className="font-technical text-text-muted">{id}</span>
                    ),
                  )
                )}
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      <HypothesisAnalysis
        scenarioId={scenarioId}
        hypotheses={report.hypotheses}
        evidence={report.evidence}
        diagnosisStatus={report.diagnosis.status}
        confidenceNote={runState.data.confidence_note}
      />
    </div>
  );
}
