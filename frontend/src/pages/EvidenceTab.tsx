import { useState } from "react";
import { useParams } from "react-router-dom";
import { FileSearch } from "lucide-react";

import { EvidenceExplorer } from "../components/evidence";
import {
  EvidenceDistributionChart,
  MetricSnapshotChart,
} from "../components/visualizations";
import { EmptyState } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function EvidenceTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);
  const [selectedSourceKind, setSelectedSourceKind] = useState<string | null>(null);

  if (runState.status !== "completed") {
    return (
      <EmptyState
        icon={<FileSearch className="h-5 w-5" aria-hidden="true" />}
        title="No evidence loaded yet"
        description="Start the investigation to inspect real redacted evidence records, provenance metadata, metric snapshots, and SHA-256 content hashes from the backend."
      />
    );
  }

  const { outcome } = runState.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <EvidenceDistributionChart
          evidence={outcome.report.evidence}
          timeline={outcome.timeline}
          selectedSourceKind={selectedSourceKind}
          onSelectSourceKind={setSelectedSourceKind}
        />
        <MetricSnapshotChart
          scenarioId={scenarioId}
          evidence={outcome.report.evidence}
        />
      </div>
      <EvidenceExplorer
        scenarioId={scenarioId}
        evidence={outcome.report.evidence}
        externalSourceKind={selectedSourceKind}
        onSourceKindChange={setSelectedSourceKind}
      />
    </div>
  );
}
