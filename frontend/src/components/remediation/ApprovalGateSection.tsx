import { useEffect, useState } from "react";
import { CheckCircle2, Download, Loader2, Lock, UserCheck } from "lucide-react";

import type {
  ApprovalDecisionResponse,
  ApprovalPackage,
  DecisionOutcomeLiteral,
} from "../../api";
import { downloadJsonFile, formatUtcTimestamp, truncateHash } from "../../lib";
import { Badge, Button, Card, ErrorBanner } from "../ui";
import { signatureStatusMeta } from "./RemediationPackageHeader";

export interface ApprovalGateSectionProps {
  readonly scenarioId: string;
  readonly pkg: ApprovalPackage;
  readonly isExpired: boolean;
  readonly signingConfigured: boolean;
  readonly isSubmitting: boolean;
  readonly submitError: { readonly message: string; readonly code?: string } | null;
  readonly decisions: readonly ApprovalDecisionResponse[];
  readonly onSubmitDecision: (input: {
    decision: DecisionOutcomeLiteral;
    reviewerName: string;
    reviewerRole: string;
    rationale: string;
    previousDecisionId: string | null;
    previousDecisionSha256: string | null;
    requireSignature: boolean;
  }) => Promise<boolean>;
}

const DECISION_CONSEQUENCES: Record<DecisionOutcomeLiteral, string> = {
  approved_for_manual_change:
    "Records explicit human sign-off for an external manual change-management workflow. Does NOT execute any remediation, run commands, or modify infrastructure.",
  rejected:
    "Records that this proposal was rejected by a human reviewer and must not proceed into manual change execution.",
  needs_more_evidence:
    "Defers approval and records that additional investigation evidence is required before reconsidering any manual change.",
};

const DECISION_LABELS: Record<DecisionOutcomeLiteral, string> = {
  approved_for_manual_change: "Approved for manual change",
  rejected: "Rejected",
  needs_more_evidence: "Needs more evidence",
};

export function ApprovalGateSection({
  scenarioId,
  pkg,
  isExpired,
  signingConfigured,
  isSubmitting,
  submitError,
  decisions,
  onSubmitDecision,
}: ApprovalGateSectionProps) {
  const defaultDecision: DecisionOutcomeLiteral = pkg.approval_eligible
    ? "approved_for_manual_change"
    : "needs_more_evidence";

  const [decision, setDecision] = useState<DecisionOutcomeLiteral>(defaultDecision);
  const [reviewerName, setReviewerName] = useState("");
  const [reviewerRole, setReviewerRole] = useState(
    pkg.approval_requirements.required_reviewer_roles[0] ?? "SRE On-Call",
  );
  const [rationale, setRationale] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [chainPrevious, setChainPrevious] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setDecision(pkg.approval_eligible ? "approved_for_manual_change" : "needs_more_evidence");
    setConfirming(false);
    setAcknowledged(false);
    setLocalError(null);
  }, [pkg.package_id, pkg.package_sha256, pkg.approval_eligible]);

  const latestDecision = decisions.length > 0 ? decisions[decisions.length - 1] : null;
  const approveDisabled = !pkg.approval_eligible || isExpired;

  const validateAndOpenConfirm = () => {
    setLocalError(null);
    if (isExpired) {
      setLocalError("This approval package has expired. Generate a fresh package first.");
      return;
    }
    if (decision === "approved_for_manual_change" && !pkg.approval_eligible) {
      setLocalError(
        "This package is not eligible for 'approved_for_manual_change'. Choose 'needs_more_evidence' or 'rejected'.",
      );
      return;
    }
    if (!reviewerName.trim() || !reviewerRole.trim() || !rationale.trim()) {
      setLocalError("Reviewer name, role, and rationale are required.");
      return;
    }
    if (!acknowledged) {
      setLocalError("You must acknowledge the read-only and self-asserted identity terms.");
      return;
    }
    setConfirming(true);
  };

  const handleConfirmedSubmit = async () => {
    const ok = await onSubmitDecision({
      decision,
      reviewerName: reviewerName.trim(),
      reviewerRole: reviewerRole.trim(),
      rationale: rationale.trim(),
      previousDecisionId: chainPrevious && latestDecision ? latestDecision.decision.decision_id : null,
      previousDecisionSha256:
        chainPrevious && latestDecision ? latestDecision.decision.decision_sha256 : null,
      requireSignature: false,
    });
    if (ok) {
      setConfirming(false);
      setRationale("");
      setAcknowledged(false);
    }
  };

  return (
    <section aria-labelledby="approval-gate-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="approval-gate-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            Human Approval Gate
          </h2>
          <p className="mt-0.5 text-xs text-text-muted">
            Explicit review bound to package digest{" "}
            <span className="font-technical text-text-secondary">
              {truncateHash(pkg.package_sha256, 12, 8)}
            </span>
            . Self-asserted demo actor only — not authenticated SSO/OIDC identity.
          </p>
        </div>
        <Badge tone="warning" mono>
          <Lock className="h-3 w-3" aria-hidden="true" />
          single_decision_enforced: false
        </Badge>
      </div>

      <Card className="flex flex-col gap-4">
        <div className="grid gap-2 border-b border-border-subtle pb-3 text-xs sm:grid-cols-2">
          <div>
            <span className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
              Bound Package ID
            </span>
            <p className="mt-0.5 font-technical text-text-primary">{pkg.package_id}</p>
          </div>
          <div>
            <span className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
              Bound Package SHA-256
            </span>
            <p className="mt-0.5 break-all font-technical text-text-primary">
              {pkg.package_sha256}
            </p>
          </div>
        </div>

        {/* Decision options */}
        <fieldset className="flex flex-col gap-2" disabled={isExpired || isSubmitting}>
          <legend className="text-xs font-medium text-text-primary">Select Decision Outcome</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                "approved_for_manual_change",
                "rejected",
                "needs_more_evidence",
              ] as DecisionOutcomeLiteral[]
            ).map((opt) => {
              const disabled = opt === "approved_for_manual_change" && approveDisabled;
              const selected = decision === opt;
              return (
                <label
                  key={opt}
                  className={`transition-ui flex cursor-pointer items-start gap-2 border p-3 text-xs ${
                    disabled
                      ? "cursor-not-allowed border-border-subtle bg-surface-2/60 text-text-muted"
                      : selected
                        ? opt === "approved_for_manual_change"
                          ? "border-verified bg-verified/8 text-text-primary"
                          : opt === "rejected"
                            ? "border-danger bg-danger/8 text-text-primary"
                            : "border-warning bg-warning/8 text-text-primary"
                        : "border-border-subtle bg-surface-1 text-text-secondary hover:border-border-active"
                  }`}
                >
                  <input
                    type="radio"
                    name="approval-decision"
                    value={opt}
                    checked={selected}
                    disabled={disabled}
                    onChange={() => {
                      setDecision(opt);
                      setConfirming(false);
                    }}
                    className="mt-0.5 accent-[var(--color-brand)]"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{DECISION_LABELS[opt]}</span>
                    {opt === "approved_for_manual_change" && !pkg.approval_eligible ? (
                      <span className="text-[11px] text-warning">
                        Disabled: insufficient evidence / ineligible package.
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="border-l-2 border-border-strong pl-2.5 text-xs leading-5 text-text-secondary">
            <strong>Consequence:</strong> {DECISION_CONSEQUENCES[decision]}
          </p>
        </fieldset>

        {/* Reviewer details */}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-text-primary">
              Reviewer Name (self-asserted demo actor)
            </span>
            <input
              type="text"
              value={reviewerName}
              disabled={isExpired || isSubmitting}
              onChange={(e) => {
                setReviewerName(e.target.value);
                setConfirming(false);
              }}
              placeholder="e.g., Alex On-Call"
              className="rounded-[var(--radius-control)] border border-border-strong bg-surface-1 px-3 py-2 text-xs text-text-primary focus:border-brand focus:outline-none disabled:opacity-60"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-text-primary">Reviewer Role</span>
            <input
              type="text"
              value={reviewerRole}
              disabled={isExpired || isSubmitting}
              onChange={(e) => {
                setReviewerRole(e.target.value);
                setConfirming(false);
              }}
              placeholder="e.g., SRE On-Call"
              className="rounded-[var(--radius-control)] border border-border-strong bg-surface-1 px-3 py-2 text-xs text-text-primary focus:border-brand focus:outline-none disabled:opacity-60"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-text-primary">Decision Rationale (required)</span>
          <textarea
            rows={3}
            value={rationale}
            disabled={isExpired || isSubmitting}
            onChange={(e) => {
              setRationale(e.target.value);
              setConfirming(false);
            }}
            placeholder="Summarize the evidence reviewed, risk acceptance, or missing information..."
            className="rounded-[var(--radius-control)] border border-border-strong bg-surface-1 px-3 py-2 text-xs leading-5 text-text-primary focus:border-brand focus:outline-none disabled:opacity-60"
          />
        </label>

        {latestDecision ? (
          <label className="flex items-start gap-2 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={chainPrevious}
              disabled={isExpired || isSubmitting}
              onChange={(e) => setChainPrevious(e.target.checked)}
              className="mt-0.5 accent-[var(--color-brand)]"
            />
            <span>
              Chain to previous session decision{" "}
              <code className="font-technical text-text-primary">
                {latestDecision.decision.decision_id}
              </code>{" "}
              (
              <code className="font-technical text-text-muted">
                {truncateHash(latestDecision.decision.decision_sha256, 8, 6)}
              </code>
              )
            </span>
          </label>
        ) : null}

        <label className="flex items-start gap-2 border border-border-subtle bg-surface-2/40 p-3 text-xs leading-5 text-text-primary">
          <input
            type="checkbox"
            checked={acknowledged}
            disabled={isExpired || isSubmitting}
            onChange={(e) => {
              setAcknowledged(e.target.checked);
              setConfirming(false);
            }}
            className="mt-0.5 accent-[var(--color-brand)]"
          />
          <span>
            I acknowledge that TRACEFORGE is strictly read-only (<code>execution_enabled: false</code>
            ), executes zero changes, records a <strong>self-asserted demo actor</strong> (not
            authenticated identity), and cannot enforce global single-decision uniqueness in
            stateless mode.
          </span>
        </label>

        {!signingConfigured ? (
          <p className="text-[11px] text-warning">
            No approval signing key is configured on the server. Submitted decision receipts will be
            returned explicitly unsigned (<code>missing_signature</code>).
          </p>
        ) : null}

        {localError ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {localError}
          </p>
        ) : null}

        {submitError ? (
          <ErrorBanner
            title="Decision submission failed"
            error={{
              kind: "http",
              status: null,
              code: submitError.code ?? "decision_error",
              message: submitError.message,
              requestId: null,
            }}
          />
        ) : null}

        {!confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={isExpired || isSubmitting}
              onClick={validateAndOpenConfirm}
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Review &amp; Confirm Decision
            </Button>
          </div>
        ) : (
          <div
            role="region"
            aria-label="Confirm human decision"
            className="flex flex-col gap-3 border border-brand/40 bg-brand/8 p-3.5 text-xs"
          >
            <p className="font-semibold text-text-primary">
              Confirm submission for package <code>{pkg.package_id}</code>
            </p>
            <ul className="space-y-1 text-text-secondary">
              <li>
                <strong>Decision:</strong> {DECISION_LABELS[decision]}
              </li>
              <li>
                <strong>Package SHA-256:</strong>{" "}
                <span className="break-all font-technical text-text-primary">
                  {pkg.package_sha256}
                </span>
              </li>
              <li>
                <strong>Reviewer (self-asserted):</strong> {reviewerName.trim()} (
                {reviewerRole.trim()})
              </li>
              <li>
                <strong>Consequence:</strong> {DECISION_CONSEQUENCES[decision]}
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={isSubmitting}
                onClick={() => void handleConfirmedSubmit()}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Submitting…
                  </>
                ) : (
                  "Confirm & Submit Decision"
                )}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={isSubmitting}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Returned decision receipts */}
      {decisions.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-text-primary">
            Recorded Session Decision Receipts ({decisions.length})
          </h3>
          {decisions.map((item) => {
            const sigMeta = signatureStatusMeta(item.signature_status);
            return (
              <Card key={item.decision_id} padding="sm" className="flex flex-col gap-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        item.approval_status === "approved_for_manual_change"
                          ? "verified"
                          : item.approval_status === "rejected"
                            ? "danger"
                            : "warning"
                      }
                      mono
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      {item.approval_status}
                    </Badge>
                    <Badge tone={sigMeta.tone} mono>
                      {sigMeta.label}
                    </Badge>
                    <Badge tone="neutral" mono>
                      {item.approver_identity_trust}
                    </Badge>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      downloadJsonFile(
                        item,
                        `traceforge-decision-${scenarioId}-${item.decision_id}.json`,
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Export Receipt
                  </Button>
                </div>

                <dl className="grid gap-2 font-technical text-[11px] sm:grid-cols-3">
                  <div>
                    <dt className="text-text-muted">decision_id</dt>
                    <dd className="text-text-primary">{item.decision_id}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">decided_at</dt>
                    <dd className="text-text-primary">
                      {formatUtcTimestamp(item.decision.decided_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">decision_sha256</dt>
                    <dd className="text-text-primary" title={item.decision.decision_sha256}>
                      {truncateHash(item.decision.decision_sha256, 10, 6)}
                    </dd>
                  </div>
                </dl>

                <p className="text-text-secondary">
                  <strong>{item.decision.reviewer_name}</strong> ({item.decision.reviewer_role}):{" "}
                  {item.decision.rationale}
                </p>

                <p className="text-[11px] text-text-muted">
                  execution_enabled: {String(item.execution_enabled)} · single_decision_enforced:{" "}
                  {String(item.single_decision_enforced)} · {item.stateless_limitation_note}
                </p>
              </Card>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
