import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { Activity, Loader2 } from "lucide-react";

import {
  InvestigationExecutionSummary,
  TracePlayback,
} from "../components/progress";
import { ExecutionStepsChart } from "../components/visualizations";
import { Button, Card, EmptyState, ErrorBanner } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function ProgressTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state, runInvestigation } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);

  const evidenceIdSet = useMemo(() => {
    if (runState.status !== "completed") {
      return new Set<string>();
    }
    return new Set(runState.data.outcome.report.evidence.map((item) => item.evidence_id));
  }, [runState]);

  if (runState.status === "idle") {
    return (
      <EmptyState
        icon={<Activity className="h-5 w-5" aria-hidden="true" />}
        title="Investigation not started"
        description="Start the investigation to run POST /api/investigate against the real TRACEFORGE investigation engine. Note: execution is synchronous and does not stream live SSE or WebSocket events."
        action={
          <Button
            variant="primary"
            onClick={() => {
              void runInvestigation(scenarioId);
            }}
          >
            Start Investigation
          </Button>
        }
      />
    );
  }

  if (runState.status === "running") {
    return (
      <Card className="flex items-start gap-3" role="status">
        <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-brand" aria-hidden="true" />
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            Running synchronous backend investigation…
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Waiting for POST /api/investigate to return the completed outcome and forensic trace.
            Duplicate submissions are blocked while this request is in flight.
          </p>
        </div>
      </Card>
    );
  }

  if (runState.status === "error") {
    return (
      <ErrorBanner
        title="Investigation request failed"
        error={runState.error}
        onRetry={() => {
          void runInvestigation(scenarioId);
        }}
      />
    );
  }

  const { outcome } = runState.data;

  return (
    <div className="flex flex-col gap-8">
      <InvestigationExecutionSummary outcome={outcome} />
      <ExecutionStepsChart trace={outcome.trace} />
      <TracePlayback
        key={`${scenarioId}:${outcome.trace.trace_id}`}
        scenarioId={scenarioId}
        trace={outcome.trace}
        evidenceIdSet={evidenceIdSet}
      />
    </div>
  );
}
