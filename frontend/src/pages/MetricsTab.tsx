import { useParams } from "react-router-dom";
import { BarChart3 } from "lucide-react";

import { InvestigationMetricsDashboard } from "../components/metrics/InvestigationMetricsDashboard";
import { Button, EmptyState } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function MetricsTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state, runInvestigation } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);

  if (runState.status !== "completed") {
    return (
      <EmptyState
        icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
        title="No investigation metrics yet"
        description="Start the investigation to inspect real severity, evidence counts, hypothesis eliminations, heuristic confidence, and budget consumption derived from the backend response."
        action={
          runState.status === "idle" ? (
            <Button
              variant="primary"
              onClick={() => {
                void runInvestigation(scenarioId);
              }}
            >
              Start Investigation
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <InvestigationMetricsDashboard
      scenarioId={scenarioId}
      outcome={runState.data.outcome}
    />
  );
}
