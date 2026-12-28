import { useState } from "react";
import { Download, Loader2, ShieldCheck } from "lucide-react";

import type {
  ApprovalDecisionResponse,
  ApprovalPackage,
  ApprovalPackageSignature,
  ApprovalSignatureVerificationResult,
} from "../../api";
import { downloadJsonFile } from "../../lib";
import { Badge, Button, Card, ErrorBanner } from "../ui";
import { signatureStatusMeta } from "./RemediationPackageHeader";

export interface CryptographicVerificationSectionProps {
  readonly scenarioId: string;
  readonly pkg: ApprovalPackage;
  readonly packageSignature: ApprovalPackageSignature | null;
  readonly latestDecision: ApprovalDecisionResponse | null;
  readonly serverPublicKeyB64: string | null;
  readonly packageVerification: ApprovalSignatureVerificationResult | null;
  readonly decisionVerification: ApprovalSignatureVerificationResult | null;
  readonly isVerifyingPackage: boolean;
  readonly isVerifyingDecision: boolean;
  readonly verificationError: { readonly message: string; readonly code?: string } | null;
  readonly onVerifyPackage: (opts: {
    trustedPublicKeyB64: string;
    requirePinnedKey: boolean;
  }) => void;
  readonly onVerifyDecision: (opts: {
    trustedPublicKeyB64: string;
    requirePinnedKey: boolean;
  }) => void;
}

function VerificationResultCard({
  title,
  result,
  exportName,
}: {
  title: string;
  result: ApprovalSignatureVerificationResult;
  exportName: string;
}) {
  const meta = signatureStatusMeta(result.status);
  return (
    <div
      role="region"
      aria-label={title}
      className="flex flex-col gap-2 border border-border-subtle bg-surface-2/40 p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text-primary">{title}</span>
          <Badge tone={meta.tone} mono>
            {meta.label}
          </Badge>
          <Badge tone="neutral" mono>
            key_trust: {result.key_trust}
          </Badge>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => downloadJsonFile(result, exportName)}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export Result
        </Button>
      </div>
      <p className="text-text-secondary">{meta.detail}</p>
      <p className="font-technical text-[11px] text-text-muted">
        valid: {String(result.valid)} · signature_valid: {String(result.signature_valid)} ·
        key_pinned: {String(result.key_pinned)} · reviewer_identity_authenticated:{" "}
        {String(result.reviewer_identity_authenticated)} · single_decision_enforced:{" "}
        {String(result.single_decision_enforced)}
        {result.key_id ? ` · key_id: ${result.key_id}` : ""}
      </p>
      {result.mismatches.length > 0 ? (
        <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-danger">
          {result.mismatches.map((m, idx) => (
            <li key={`${idx}-${m.slice(0, 20)}`}>{m}</li>
          ))}
        </ul>
      ) : null}
      {result.bindings_checked.length > 0 ? (
        <details className="text-[11px]">
          <summary className="cursor-pointer font-medium text-text-secondary">
            Checked bindings ({result.bindings_checked.length})
          </summary>
          <p className="mt-1 font-technical text-text-muted">
            {result.bindings_checked.join(", ")}
          </p>
        </details>
      ) : null}
    </div>
  );
}

export function CryptographicVerificationSection({
  scenarioId,
  pkg,
  packageSignature,
  latestDecision,
  serverPublicKeyB64,
  packageVerification,
  decisionVerification,
  isVerifyingPackage,
  isVerifyingDecision,
  verificationError,
  onVerifyPackage,
  onVerifyDecision,
}: CryptographicVerificationSectionProps) {
  const [trustedKey, setTrustedKey] = useState("");
  const [requirePinned, setRequirePinned] = useState(false);

  return (
    <section aria-labelledby="crypto-verification-heading" className="flex flex-col gap-3">
      <div>
        <h2
          id="crypto-verification-heading"
          className="text-base font-semibold tracking-tight text-text-primary"
        >
          Cryptographic Verification
        </h2>
        <p className="mt-0.5 text-xs text-text-muted">
          Independently verify package and decision receipt signatures via the backend. Embedded
          keys prove consistency only — pin an out-of-band public key to verify key possession.
        </p>
      </div>

      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="trusted-public-key-input" className="font-medium text-text-primary">
              Optional Caller-Pinned Public Key (base64 raw Ed25519)
            </label>
            {serverPublicKeyB64 ? (
              <button
                type="button"
                onClick={() => setTrustedKey(serverPublicKeyB64)}
                className="font-medium text-brand hover:underline"
              >
                Use server-reported public key
              </button>
            ) : null}
          </div>
          <input
            id="trusted-public-key-input"
            type="text"
            value={trustedKey}
            onChange={(e) => setTrustedKey(e.target.value)}
            placeholder="Leave blank to inspect embedded key trust (never treated as pinned)"
            className="rounded-[var(--radius-control)] border border-border-strong bg-surface-1 px-3 py-2 font-technical text-xs text-text-primary focus:border-brand focus:outline-none"
          />
          <label className="flex items-center gap-2 text-text-secondary">
            <input
              type="checkbox"
              checked={requirePinned}
              onChange={(e) => setRequirePinned(e.target.checked)}
              className="accent-[var(--color-brand)]"
            />
            Require caller-pinned public key (reject embedded-only signatures as{" "}
            <code>unknown_signing_key</code>)
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={isVerifyingPackage}
            onClick={() =>
              onVerifyPackage({
                trustedPublicKeyB64: trustedKey.trim(),
                requirePinnedKey: requirePinned,
              })
            }
          >
            {isVerifyingPackage ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Verifying…
              </>
            ) : (
              <>
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Verify Package Signature
              </>
            )}
          </Button>

          {latestDecision ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={isVerifyingDecision}
              onClick={() =>
                onVerifyDecision({
                  trustedPublicKeyB64: trustedKey.trim(),
                  requirePinnedKey: requirePinned,
                })
              }
            >
              {isVerifyingDecision ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Verifying…
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Verify Decision Receipt
                </>
              )}
            </Button>
          ) : null}

          {packageSignature === null ? (
            <span className="text-[11px] text-text-muted">
              Package currently unsigned — verifying reports <code>missing_signature</code>.
            </span>
          ) : null}
        </div>

        {verificationError ? (
          <ErrorBanner
            title="Verification request failed"
            error={{
              kind: "http",
              status: null,
              code: verificationError.code ?? "verification_error",
              message: verificationError.message,
              requestId: null,
            }}
          />
        ) : null}

        {packageVerification ? (
          <VerificationResultCard
            title="Package Verification Result"
            result={packageVerification}
            exportName={`traceforge-verify-pkg-${scenarioId}-${pkg.package_sha256.slice(0, 8)}.json`}
          />
        ) : null}

        {decisionVerification && latestDecision ? (
          <VerificationResultCard
            title="Decision Receipt Verification Result"
            result={decisionVerification}
            exportName={`traceforge-verify-decision-${scenarioId}-${latestDecision.decision_id}.json`}
          />
        ) : null}
      </Card>
    </section>
  );
}
