import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, Lock, PackageCheck, ShieldCheck } from "lucide-react";

import {
  generateApprovalPackage,
  getRemediationStatus,
  signApprovalPackage,
  submitApprovalDecision,
  toApiErrorInfo,
  verifyApprovalPackage,
  verifyDecisionReceipt,
  type ApiErrorInfo,
  type ApprovalDecisionRecord,
  type ApprovalDecisionResponse,
  type ApprovalPackageResponse,
  type ApprovalSignatureVerificationResult,
  type DecisionOutcomeLiteral,
  type DecisionReceiptSignature,
  type RemediationStatusResponse,
  type TargetEnvironment,
} from "../api";
import { MarkdownReportViewer } from "../components/diagnosis/MarkdownReportViewer";
import {
  ApprovalGateSection,
  CryptographicVerificationSection,
  ProposedActionsSection,
  RemediationPackageHeader,
  RiskAndImpactSection,
  ValidationAndRollbackSection,
} from "../components/remediation";
import { Badge, Button, Card, EmptyState, ErrorBanner } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function RemediationTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);

  const [statusInfo, setStatusInfo] = useState<RemediationStatusResponse | null>(null);
  const [targetEnvironment, setTargetEnvironment] = useState<TargetEnvironment>("unspecified");
  const [ttlMinutes, setTtlMinutes] = useState<number>(60);
  const [signOnGenerate, setSignOnGenerate] = useState<boolean>(false);

  const [pkgResponse, setPkgResponse] = useState<ApprovalPackageResponse | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<ApiErrorInfo | null>(null);

  const [isSigning, setIsSigning] = useState(false);
  const [signError, setSignError] = useState<ApiErrorInfo | null>(null);

  const [decisions, setDecisions] = useState<ApprovalDecisionResponse[]>([]);
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);
  const [decisionError, setDecisionError] = useState<{ message: string; code?: string } | null>(
    null,
  );

  const [packageVerification, setPackageVerification] =
    useState<ApprovalSignatureVerificationResult | null>(null);
  const [decisionVerification, setDecisionVerification] =
    useState<ApprovalSignatureVerificationResult | null>(null);
  const [uploadedDecisionVerification, setUploadedDecisionVerification] =
    useState<ApprovalSignatureVerificationResult | null>(null);
  const [isVerifyingPackage, setIsVerifyingPackage] = useState(false);
  const [isVerifyingDecision, setIsVerifyingDecision] = useState(false);
  const [isVerifyingUploadedDecision, setIsVerifyingUploadedDecision] = useState(false);
  const [verificationError, setVerificationError] = useState<{
    message: string;
    code?: string;
    status?: number | null;
  } | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());

  // Reset all workspace-local remediation state cleanly when switching scenarios.
  useEffect(() => {
    setPkgResponse(null);
    setGenerateError(null);
    setSignError(null);
    setDecisions([]);
    setDecisionError(null);
    setPackageVerification(null);
    setDecisionVerification(null);
    setUploadedDecisionVerification(null);
    setVerificationError(null);
    setTargetEnvironment("unspecified");
    setTtlMinutes(60);
    setSignOnGenerate(false);
  }, [scenarioId]);

  useEffect(() => {
    const controller = new AbortController();
    void getRemediationStatus({ signal: controller.signal })
      .then((res) => {
        setStatusInfo(res.data);
      })
      .catch(() => {
        // Non-fatal: generation still shows explicit error banner if backend is unreachable.
        setStatusInfo(null);
      });
    return () => {
      controller.abort();
    };
  }, [scenarioId]);

  useEffect(() => {
    if (!pkgResponse) {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => {
      window.clearInterval(id);
    };
  }, [pkgResponse]);

  const evidenceIdSet = useMemo(() => {
    if (runState.status !== "completed") {
      return new Set<string>();
    }
    return new Set(runState.data.outcome.report.evidence.map((item) => item.evidence_id));
  }, [runState]);

  const isLiveOrCustom = scenarioId.startsWith("live-") || scenarioId.startsWith("custom-");

  const isExpired = useMemo(() => {
    if (!pkgResponse) {
      return false;
    }
    const expiresMs = Date.parse(pkgResponse.package.expires_at);
    return Number.isFinite(expiresMs) && nowMs >= expiresMs;
  }, [pkgResponse, nowMs]);

  const handleGenerate = useCallback(async () => {
    if (!scenarioId || isLiveOrCustom || isGenerating) {
      return;
    }
    setIsGenerating(true);
    setGenerateError(null);
    setSignError(null);
    setDecisionError(null);
    setVerificationError(null);
    setPackageVerification(null);
    setDecisionVerification(null);
    setUploadedDecisionVerification(null);
    setDecisions([]);
    try {
      const res = await generateApprovalPackage({
        scenario_id: scenarioId,
        target_environment: targetEnvironment,
        ttl_minutes: ttlMinutes,
        sign: signOnGenerate,
      });
      setPkgResponse(res.data);
      setNowMs(Date.now());
    } catch (error) {
      setGenerateError(toApiErrorInfo(error));
      setPkgResponse(null);
    } finally {
      setIsGenerating(false);
    }
  }, [scenarioId, isLiveOrCustom, isGenerating, targetEnvironment, ttlMinutes, signOnGenerate]);

  const handleSignPackage = useCallback(async () => {
    if (!pkgResponse || isSigning) {
      return;
    }
    setIsSigning(true);
    setSignError(null);
    try {
      const res = await signApprovalPackage({
        package: pkgResponse.package,
        include_public_key: true,
      });
      setPkgResponse((prev) =>
        prev
          ? {
              ...prev,
              signature: res.data.signature,
              signature_status: res.data.signature_status,
              markdown: res.data.markdown,
            }
          : prev,
      );
      setPackageVerification(null);
    } catch (error) {
      setSignError(toApiErrorInfo(error));
    } finally {
      setIsSigning(false);
    }
  }, [pkgResponse, isSigning]);

  const handleSubmitDecision = useCallback(
    async (input: {
      decision: DecisionOutcomeLiteral;
      reviewerName: string;
      reviewerRole: string;
      rationale: string;
      previousDecisionId: string | null;
      previousDecisionSha256: string | null;
      requireSignature: boolean;
    }): Promise<boolean> => {
      if (!pkgResponse || isSubmittingDecision) {
        return false;
      }
      setIsSubmittingDecision(true);
      setDecisionError(null);
      try {
        const res = await submitApprovalDecision({
          package: pkgResponse.package,
          decision_request: {
            package_id: pkgResponse.package_id,
            package_sha256: pkgResponse.package_sha256,
            decision: input.decision,
            reviewer_name: input.reviewerName,
            reviewer_role: input.reviewerRole,
            rationale: input.rationale,
            acknowledgment_read_only: true,
            ...(input.previousDecisionId && input.previousDecisionSha256
              ? {
                  previous_decision_id: input.previousDecisionId,
                  previous_decision_sha256: input.previousDecisionSha256,
                }
              : {}),
          },
          require_signature: input.requireSignature,
          include_public_key: true,
        });
        setDecisions((prev) => [...prev, res.data]);
        setDecisionVerification(null);
        return true;
      } catch (error) {
        const info = toApiErrorInfo(error);
        setDecisionError({ message: info.message, code: info.code });
        return false;
      } finally {
        setIsSubmittingDecision(false);
      }
    },
    [pkgResponse, isSubmittingDecision],
  );

  const handleVerifyPackage = useCallback(
    async (opts: { trustedPublicKeyB64: string; requirePinnedKey: boolean }) => {
      if (!pkgResponse || isVerifyingPackage) {
        return;
      }
      setIsVerifyingPackage(true);
      setVerificationError(null);
      try {
        const res = await verifyApprovalPackage({
          package: pkgResponse.package,
          signature: pkgResponse.signature,
          ...(opts.trustedPublicKeyB64
            ? { trusted_public_key_b64: opts.trustedPublicKeyB64 }
            : {}),
          require_pinned_key: opts.requirePinnedKey,
        });
        setPackageVerification(res.data);
      } catch (error) {
        const info = toApiErrorInfo(error);
        setVerificationError({ message: info.message, code: info.code, status: info.status });
      } finally {
        setIsVerifyingPackage(false);
      }
    },
    [pkgResponse, isVerifyingPackage],
  );

  const latestDecision = decisions.length > 0 ? (decisions[decisions.length - 1] ?? null) : null;

  const handleVerifyDecision = useCallback(
    async (opts: { trustedPublicKeyB64: string; requirePinnedKey: boolean }) => {
      if (!pkgResponse || !latestDecision || isVerifyingDecision) {
        return;
      }
      setIsVerifyingDecision(true);
      setVerificationError(null);
      try {
        const res = await verifyDecisionReceipt({
          package: pkgResponse.package,
          decision: latestDecision.decision,
          signature: latestDecision.signature,
          ...(opts.trustedPublicKeyB64
            ? { trusted_public_key_b64: opts.trustedPublicKeyB64 }
            : {}),
          require_pinned_key: opts.requirePinnedKey,
        });
        setDecisionVerification(res.data);
      } catch (error) {
        const info = toApiErrorInfo(error);
        setVerificationError({ message: info.message, code: info.code, status: info.status });
      } finally {
        setIsVerifyingDecision(false);
      }
    },
    [pkgResponse, latestDecision, isVerifyingDecision],
  );

  const handleVerifyUploadedDecision = useCallback(
    async (opts: {
      decision: ApprovalDecisionRecord;
      signature: DecisionReceiptSignature | null;
      trustedPublicKeyB64: string;
      requirePinnedKey: boolean;
    }) => {
      if (!pkgResponse || isVerifyingUploadedDecision) {
        return;
      }
      setIsVerifyingUploadedDecision(true);
      setVerificationError(null);
      setUploadedDecisionVerification(null);
      try {
        const res = await verifyDecisionReceipt({
          package: pkgResponse.package,
          decision: opts.decision,
          signature: opts.signature,
          ...(opts.trustedPublicKeyB64
            ? { trusted_public_key_b64: opts.trustedPublicKeyB64 }
            : {}),
          require_pinned_key: opts.requirePinnedKey,
        });
        setUploadedDecisionVerification(res.data);
      } catch (error) {
        const info = toApiErrorInfo(error);
        setVerificationError({ message: info.message, code: info.code, status: info.status });
      } finally {
        setIsVerifyingUploadedDecision(false);
      }
    },
    [pkgResponse, isVerifyingUploadedDecision],
  );

  if (runState.status !== "completed") {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
        title="Run the investigation before generating an approval package"
        description="Start the Level 1 investigation above so TRACEFORGE can ground any remediation recommendations, risk assessment, validation plan, and rollback strategy in verified evidence."
      />
    );
  }

  if (isLiveOrCustom) {
    return (
      <Card className="flex flex-col gap-3 border-warning/40 bg-warning/8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="warning" mono>
            <Lock className="h-3 w-3" aria-hidden="true" />
            Server-side allowlist required
          </Badge>
        </div>
        <h2 className="text-base font-semibold text-text-primary">
          Remediation package generation is scoped to allowlisted scenarios
        </h2>
        <p className="text-sm leading-6 text-text-secondary">
          This workspace is displaying a live or caller-supplied investigation outcome (
          <code>{scenarioId}</code>). To prevent client-supplied outcomes from being treated as
          server-authenticated, interactive approval package generation in this UI uses allowlisted
          server-side scenario workflows only.
        </p>
      </Card>
    );
  }

  const signingConfigured = statusInfo?.signing_configured ?? false;

  return (
    <div className="flex flex-col gap-8">
      {/* Generation Controls */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral" mono>
                <Lock className="h-3 w-3" aria-hidden="true" />
                Level 2 · Read-only Approval Gate
              </Badge>
              <Badge tone={signingConfigured ? "verified" : "warning"} mono>
                {signingConfigured
                  ? `Signing ready (${statusInfo?.signer_trust ?? "configured"})`
                  : "Unsigned mode (no server key)"}
              </Badge>
            </div>
            <h2 className="mt-2 text-base font-semibold tracking-tight text-text-primary">
              Generate Evidence-Backed Approval Package
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-text-secondary">
              Derives a deterministic manual remediation proposal from the server-side{" "}
              <code className="font-technical text-text-primary">{scenarioId}</code> investigation.
              Zero infrastructure changes are executed.
            </p>
          </div>
        </div>

        <div className="grid gap-3 border-t border-border-subtle pt-3 lg:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-text-primary">Target Environment</span>
            <select
              value={targetEnvironment}
              disabled={isGenerating}
              onChange={(e) => setTargetEnvironment(e.target.value as TargetEnvironment)}
              className="rounded-[var(--radius-control)] border border-border-strong bg-surface-1 px-3 py-2 text-xs text-text-primary focus:border-brand focus:outline-none"
            >
              <option value="unspecified">Unspecified (conservative)</option>
              <option value="staging">Staging</option>
              <option value="production">Production (elevated risk)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-text-primary">Package Expiry Window</span>
            <select
              value={ttlMinutes}
              disabled={isGenerating}
              onChange={(e) => setTtlMinutes(Number(e.target.value))}
              className="rounded-[var(--radius-control)] border border-border-strong bg-surface-1 px-3 py-2 text-xs text-text-primary focus:border-brand focus:outline-none"
            >
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={60}>60 minutes</option>
              <option value={120}>120 minutes</option>
            </select>
          </label>

          <div className="flex flex-col justify-end gap-1.5 text-xs">
            <label className="flex items-center gap-2 text-text-secondary">
              <input
                type="checkbox"
                checked={signOnGenerate}
                disabled={isGenerating || !signingConfigured}
                onChange={(e) => setSignOnGenerate(e.target.checked)}
                className="accent-[var(--color-brand)]"
              />
              Sign package with server Ed25519 key
            </label>
            <Button
              variant="primary"
              size="sm"
              className="whitespace-nowrap"
              disabled={isGenerating}
              onClick={() => void handleGenerate()}
              aria-busy={isGenerating}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Generating…
                </>
              ) : (
                <>
                  <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {pkgResponse ? "Regenerate Approval Package" : "Generate Approval Package"}
                </>
              )}
            </Button>
          </div>
        </div>

        {generateError ? (
          <ErrorBanner
            title="Unable to generate approval package"
            error={generateError}
            onRetry={() => void handleGenerate()}
          />
        ) : null}

        {signError ? (
          <ErrorBanner
            title="Package signing failed"
            error={signError}
            onRetry={() => void handleSignPackage()}
          />
        ) : null}
      </Card>

      {!pkgResponse && !isGenerating ? (
        <EmptyState
          icon={<PackageCheck className="h-5 w-5" aria-hidden="true" />}
          title="No approval package generated yet"
          description="Select a target environment and click Generate Approval Package to compute evidence-backed manual actions, risk and impact analysis, validation checks, rollback steps, and a reviewable approval record."
        />
      ) : null}

      {pkgResponse ? (
        <>
          <RemediationPackageHeader
            scenarioId={scenarioId}
            pkg={pkgResponse.package}
            signature={pkgResponse.signature}
            signatureStatus={pkgResponse.signature_status}
            markdown={pkgResponse.markdown}
            isExpired={isExpired}
            signingConfigured={signingConfigured}
            isSigning={isSigning}
            onSignPackage={() => void handleSignPackage()}
          />

          <RiskAndImpactSection
            scenarioId={scenarioId}
            risk={pkgResponse.package.risk_assessment}
            impact={pkgResponse.package.impact_analysis}
            limitations={pkgResponse.limitations}
            evidenceIdSet={evidenceIdSet}
          />

          <ProposedActionsSection
            scenarioId={scenarioId}
            actions={pkgResponse.package.actions}
            evidenceIdSet={evidenceIdSet}
          />

          <ValidationAndRollbackSection
            preconditions={pkgResponse.package.preconditions}
            validationPlan={pkgResponse.package.validation_plan}
            rollbackPlan={pkgResponse.package.rollback_plan}
            approvalRequirements={pkgResponse.package.approval_requirements}
          />

          <ApprovalGateSection
            scenarioId={scenarioId}
            pkg={pkgResponse.package}
            isExpired={isExpired}
            signingConfigured={signingConfigured}
            isSubmitting={isSubmittingDecision}
            submitError={decisionError}
            decisions={decisions}
            onSubmitDecision={handleSubmitDecision}
          />

          <CryptographicVerificationSection
            scenarioId={scenarioId}
            pkg={pkgResponse.package}
            packageSignature={pkgResponse.signature}
            latestDecision={latestDecision}
            serverPublicKeyB64={statusInfo?.signing_public_key_b64 ?? null}
            packageVerification={packageVerification}
            decisionVerification={decisionVerification}
            uploadedDecisionVerification={uploadedDecisionVerification}
            isVerifyingPackage={isVerifyingPackage}
            isVerifyingDecision={isVerifyingDecision}
            isVerifyingUploadedDecision={isVerifyingUploadedDecision}
            verificationError={verificationError}
            onVerifyPackage={(opts) => void handleVerifyPackage(opts)}
            onVerifyDecision={(opts) => void handleVerifyDecision(opts)}
            onVerifyUploadedDecision={(opts) => void handleVerifyUploadedDecision(opts)}
            onClearUploadedDecisionVerification={() => setUploadedDecisionVerification(null)}
          />

          <MarkdownReportViewer
            title="Approval Package Document (Markdown)"
            markdown={pkgResponse.markdown}
            filename={`traceforge-approval-${scenarioId}-${pkgResponse.package_sha256.slice(0, 8)}.md`}
          />
        </>
      ) : null}
    </div>
  );
}
