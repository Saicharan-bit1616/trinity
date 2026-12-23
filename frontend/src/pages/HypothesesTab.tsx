import { useParams } from "react-router-dom";
import { Scale } from "lucide-react";

import { HypothesisAnalysis } from "../components/hypotheses";
import { EmptyState } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function HypothesesTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);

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
    <HypothesisAnalysis
      scenarioId={scenarioId}
      hypotheses={report.hypotheses}
      evidence={report.evidence}
      diagnosisStatus={report.diagnosis.status}
      confidenceNote={runState.data.confidence_note}
    />
  );
}
