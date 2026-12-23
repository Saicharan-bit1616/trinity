import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { History, Loader2 } from "lucide-react";

import {
  HypothesisTransitions,
  ReconstructedActions,
  ReplayChecks,
  ReplayVerificationSummary,
} from "../components/replay";
import { Badge, Button, Card, EmptyState, ErrorBanner } from "../components/ui";
import {
  selectInvestigationState,
  selectReplayState,
  useInvestigation,
} from "../state";

export function ReplayTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state, runReplay } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);
  const replayState = selectReplayState(state, scenarioId);

  const evidenceIdSet = useMemo(() => {
    if (runState.status !== "completed") {
      return new Set<string>();
    }
    return new Set(runState.data.outcome.report.evidence.map((item) => item.evidence_id));
  }, [runState]);

  if (runState.status !== "completed") {
    return (
      <EmptyState
        icon={<History className="h-5 w-5" aria-hidden="true" />}
        title="Run an investigation before replaying"
        description="Replay verification sends the exact original trace (and optionally report) returned by POST /api/investigate to POST /api/replay."
      />
    );
  }

  const { trace, report } = runState.data.outcome;
  const isVerifying = replayState.status === "verifying";

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-text-primary">Forensic Replay</h2>
              {runState.rawReplaySlices ? (
                <Badge tone="verified" mono>
                  raw JSON preserved
                </Badge>
              ) : (
                <Badge tone="warning" mono>
                  fallback serialization
                </Badge>
              )}
            </div>
            <p className="mt-1 text-sm text-text-secondary">
              Submits the unmodified original trace from state to{" "}
              <span className="font-technical text-text-primary">POST /api/replay</span> for
              independent backend verification. Full replay preserves raw numeric tokens (e.g.,{" "}
              <span className="font-technical">15.0</span>) for canonical hash matching.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={isVerifying}
              onClick={() => {
                void runReplay(scenarioId, "full");
              }}
            >
              {isVerifying && replayState.mode === "full" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <History className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Verify Trace + Report
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={isVerifying}
              onClick={() => {
                void runReplay(scenarioId, "trace_only");
              }}
            >
              {isVerifying && replayState.mode === "trace_only" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              Verify Trace Only
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-border-subtle pt-3 font-technical text-xs text-text-muted">
          <span>trace_id: {trace.trace_id}</span>
          <span>report_id: {report.report_id}</span>
          <span>steps: {trace.steps.length}</span>
          <span>events: {trace.events.length}</span>
          <span>evidence: {report.evidence.length}</span>
        </div>
      </Card>

      {isVerifying ? (
        <Card className="flex items-center gap-3 text-sm text-text-secondary" role="status">
          <Loader2 className="h-4 w-4 animate-spin text-brand" aria-hidden="true" />
          <span>
            Verifying{" "}
            {replayState.mode === "full" ? "full trace + report" : "trace-only"} payload via
            POST /api/replay…
          </span>
        </Card>
      ) : null}

      {replayState.status === "error" ? (
        <ErrorBanner
          title="Replay verification failed"
          error={replayState.error}
          onRetry={() => {
            void runReplay(scenarioId, replayState.mode);
          }}
        />
      ) : null}

      {replayState.status === "verified" ? (
        <div className="flex flex-col gap-6">
          <ReplayVerificationSummary
            response={replayState.data}
            mode={replayState.mode}
            requestId={replayState.requestId}
          />
          <ReplayChecks
            checksPassed={replayState.data.verification.checks_passed}
            discrepancies={replayState.data.verification.discrepancies}
          />
          <ReconstructedActions
            scenarioId={scenarioId}
            actions={replayState.data.verification.reconstructed_actions}
            evidenceIdSet={evidenceIdSet}
          />
          <HypothesisTransitions
            transitions={replayState.data.verification.hypothesis_transitions}
          />
        </div>
      ) : null}
    </div>
  );
}
