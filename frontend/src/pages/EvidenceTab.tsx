import { useParams } from "react-router-dom";
import { FileSearch } from "lucide-react";

import { EvidenceExplorer } from "../components/evidence";
import { EmptyState } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function EvidenceTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);

  if (runState.status !== "completed") {
    return (
      <EmptyState
        icon={<FileSearch className="h-5 w-5" aria-hidden="true" />}
        title="No evidence loaded yet"
        description="Start the investigation to inspect real redacted evidence records, provenance metadata, and SHA-256 content hashes from the backend."
      />
    );
  }

  return (
    <EvidenceExplorer
      scenarioId={scenarioId}
      evidence={runState.data.outcome.report.evidence}
    />
  );
}
