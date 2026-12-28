import { Download, KeyRound, Lock, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";

import type {
  ApprovalPackage,
  ApprovalPackageSignature,
  SignatureVerificationStatus,
} from "../../api";
import { downloadJsonFile, downloadMarkdownFile, formatUtcTimestamp, truncateHash } from "../../lib";
import { Badge, Button, Card, CopyButton, type BadgeTone } from "../ui";

export interface RemediationPackageHeaderProps {
  readonly scenarioId: string;
  readonly pkg: ApprovalPackage;
  readonly signature: ApprovalPackageSignature | null;
  readonly signatureStatus: SignatureVerificationStatus;
  readonly markdown: string;
  readonly isExpired: boolean;
  readonly signingConfigured: boolean;
  readonly isSigning: boolean;
  readonly onSignPackage: () => void;
}

export function signatureStatusMeta(status: SignatureVerificationStatus): {
  label: string;
  tone: BadgeTone;
  detail: string;
} {
  switch (status) {
    case "valid_caller_pinned":
      return {
        label: "Valid (caller-pinned key)",
        tone: "verified",
        detail: "Signature matched a caller-pinned public key. Reviewer identity is not authenticated.",
      };
    case "valid_embedded_untrusted_key":
      return {
        label: "Embedded untrusted key",
        tone: "warning",
        detail:
          "Signature uses an embedded public key only — NOT independently trusted without out-of-band key pinning.",
      };
    case "invalid_signature":
      return {
        label: "Invalid signature",
        tone: "danger",
        detail: "Signature verification or canonical digest binding failed.",
      };
    case "unknown_signing_key":
      return {
        label: "Unknown signing key",
        tone: "warning",
        detail: "Key ID is not in caller-pinned trusted keys or embedded public key is omitted.",
      };
    case "missing_signature":
      return {
        label: "Unsigned (missing signature)",
        tone: "neutral",
        detail: "No Ed25519 signature envelope is attached to this artifact.",
      };
  }
}

export function RemediationPackageHeader({
  scenarioId,
  pkg,
  signature,
  signatureStatus,
  markdown,
  isExpired,
  signingConfigured,
  isSigning,
  onSignPackage,
}: RemediationPackageHeaderProps) {
  const sigMeta = signatureStatusMeta(signatureStatus);
  const SigIcon =
    sigMeta.tone === "verified"
      ? ShieldCheck
      : sigMeta.tone === "danger"
        ? ShieldX
        : ShieldAlert;

  const exportBase = `traceforge-approval-${scenarioId}-${pkg.package_sha256.slice(0, 8)}`;

  return (
    <Card className="flex min-w-0 flex-col gap-4 border-border-strong">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral" mono>
              <Lock className="h-3 w-3" aria-hidden="true" />
              execution_enabled: false
            </Badge>
            <Badge tone={pkg.approval_eligible ? "verified" : "warning"} mono>
              {pkg.approval_eligible ? "Eligible for human review" : "Read-only follow-up only"}
            </Badge>
            {isExpired ? (
              <Badge tone="danger" mono>
                Expired
              </Badge>
            ) : null}
            <Badge tone={sigMeta.tone} mono>
              <SigIcon className="h-3 w-3" aria-hidden="true" />
              {sigMeta.label}
            </Badge>
          </div>

          <h2 className="font-editorial mt-3 text-xl font-normal tracking-[-0.01em] text-text-primary sm:text-2xl">
            {pkg.title}
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-text-secondary">{pkg.summary}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {signingConfigured && signature === null ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={isSigning}
              onClick={onSignPackage}
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              {isSigning ? "Signing…" : "Sign Package"}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              downloadJsonFile(
                { package: pkg, signature, signature_status: signatureStatus },
                `${exportBase}.json`,
              )
            }
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download JSON
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => downloadMarkdownFile(markdown, `${exportBase}.md`)}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download Markdown
          </Button>
        </div>
      </div>

      {/* Integrity & provenance metadata strip */}
      <dl className="grid min-w-0 gap-3 border-t border-border-subtle pt-3 text-xs sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
            Package ID
          </dt>
          <dd className="flex min-w-0 items-center gap-2 font-technical text-text-primary">
            <span className="min-w-0 truncate" title={pkg.package_id}>
              {pkg.package_id}
            </span>
            <CopyButton value={pkg.package_id} label="Copy ID" />
          </dd>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
            Package SHA-256
          </dt>
          <dd className="flex min-w-0 items-center gap-2 font-technical text-text-primary">
            <span className="min-w-0 truncate" title={pkg.package_sha256}>
              {truncateHash(pkg.package_sha256, 12, 8)}
            </span>
            <CopyButton value={pkg.package_sha256} label="Copy hash" />
          </dd>
        </div>

        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
            Source Investigation Trust
          </dt>
          <dd className="break-all font-technical text-text-primary">
            {pkg.source_investigation_trust}
          </dd>
        </div>

        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
            {isExpired ? "Expired At (UTC)" : "Expires At (UTC)"}
          </dt>
          <dd
            className={`font-technical ${isExpired ? "font-semibold text-danger" : "text-text-primary"}`}
          >
            {formatUtcTimestamp(pkg.expires_at)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-2/40 px-3 py-2 text-[11px] text-text-secondary">
        <span>{sigMeta.detail}</span>
        <span className="font-technical text-text-muted">
          report: {pkg.source_report_id} · trace: {pkg.source_trace_id}
        </span>
      </div>

      {!pkg.approval_eligible && pkg.eligibility_note ? (
        <div
          role="note"
          className="border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-5 text-text-primary"
        >
          <strong>Approval restricted:</strong> {pkg.eligibility_note}
        </div>
      ) : null}

      {isExpired ? (
        <div
          role="alert"
          className="border border-danger/40 bg-danger/10 px-3 py-2 text-xs leading-5 text-text-primary"
        >
          <strong>Package expired:</strong> Human decisions cannot be submitted for this package.
          Generate a fresh approval package before reviewing.
        </div>
      ) : null}
    </Card>
  );
}
