import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { History, Loader2, ShieldCheck } from "lucide-react";

import {
  HypothesisTransitions,
  ReconstructedActions,
  ReplayChecks,
  ReplayVerificationSummary,
} from "../components/replay";
import { Badge, Button, Card, EmptyState, ErrorBanner } from "../components/ui";
import {
  selectAttestationState,
  selectInvestigationState,
  selectReplayState,
  useInvestigation,
} from "../state";

export function ReplayTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state, runReplay, checkAttestation } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);
  const replayState = selectReplayState(state, scenarioId);
  const attestationState = selectAttestationState(state, scenarioId);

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

      {runState.attestation ? (
        <Card className="flex flex-col gap-3 border-l-2 border-l-verified">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-verified" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-text-primary">
                  Ed25519 Report Attestation
                </h2>
                <Badge tone="verified" mono>
                  {runState.attestation.payload.algorithm}
                </Badge>
                <Badge tone="warning" mono>
                  {runState.attestation.signer_trust}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-text-secondary">
                Binds diagnosis, root-cause claim, confidence, full evidence entries (summaries,
                metadata, provenance), hypotheses, counterfactuals, timeline, blast radius, and
                trace digest. Key ID:{" "}
                <span className="font-technical text-text-primary">
                  {runState.attestation.payload.key_id}
                </span>
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={attestationState.status === "verifying"}
              onClick={() => {
                void checkAttestation(scenarioId);
              }}
            >
              {attestationState.status === "verifying" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Verify Ed25519 Signature
            </Button>
          </div>
          {attestationState.status === "verified" ? (
            <div className="border-t border-border-subtle pt-3 text-xs text-text-secondary">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={attestationState.data.valid ? "verified" : "danger"} mono>
                  {attestationState.data.valid ? "signature valid" : "verification failed"}
                </Badge>
                <Badge tone="neutral" mono>
                  trust: {attestationState.data.key_trust}
                </Badge>
                <span className="font-technical text-text-muted">
                  {attestationState.data.bindings_checked.length} bindings checked
                </span>
              </div>
              {attestationState.data.key_trust === "embedded_untrusted_key" ? (
                <p className="mt-1.5 text-xs text-text-muted">
                  Verified against the key embedded in this attestation. Pin the public key
                  out-of-band to authenticate signer identity.
                </p>
              ) : null}
              {attestationState.data.mismatches.length > 0 ? (
                <ul className="mt-1.5 list-disc pl-4 text-danger">
                  {attestationState.data.mismatches.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {attestationState.status === "error" ? (
            <ErrorBanner title="Attestation verification failed" error={attestationState.error} />
          ) : null}
        </Card>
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
