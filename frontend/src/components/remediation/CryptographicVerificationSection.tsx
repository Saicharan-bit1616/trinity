import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { Download, FileJson, Loader2, ShieldCheck, Upload, X } from "lucide-react";

import type {
  ApprovalDecisionRecord,
  ApprovalDecisionResponse,
  ApprovalPackage,
  ApprovalPackageSignature,
  ApprovalSignatureVerificationResult,
  DecisionReceiptSignature,
} from "../../api";
import { downloadJsonFile, truncateHash } from "../../lib";
import { Badge, Button, Card, ErrorBanner } from "../ui";
import { signatureStatusMeta } from "./RemediationPackageHeader";

const MAX_RECEIPT_UPLOAD_BYTES = 512 * 1024; // 512 KiB (well under backend 2 MiB limit)

interface UploadedReceiptState {
  readonly fileName: string;
  readonly decision: ApprovalDecisionRecord;
  readonly signature: DecisionReceiptSignature | null;
}

export interface CryptographicVerificationSectionProps {
  readonly scenarioId: string;
  readonly pkg: ApprovalPackage;
  readonly packageSignature: ApprovalPackageSignature | null;
  readonly latestDecision: ApprovalDecisionResponse | null;
  readonly serverPublicKeyB64: string | null;
  readonly packageVerification: ApprovalSignatureVerificationResult | null;
  readonly decisionVerification: ApprovalSignatureVerificationResult | null;
  readonly uploadedDecisionVerification: ApprovalSignatureVerificationResult | null;
  readonly isVerifyingPackage: boolean;
  readonly isVerifyingDecision: boolean;
  readonly isVerifyingUploadedDecision: boolean;
  readonly verificationError: {
    readonly message: string;
    readonly code?: string;
    readonly status?: number | null;
  } | null;
  readonly onVerifyPackage: (opts: {
    trustedPublicKeyB64: string;
    requirePinnedKey: boolean;
  }) => void;
  readonly onVerifyDecision: (opts: {
    trustedPublicKeyB64: string;
    requirePinnedKey: boolean;
  }) => void;
  readonly onVerifyUploadedDecision: (opts: {
    decision: ApprovalDecisionRecord;
    signature: DecisionReceiptSignature | null;
    trustedPublicKeyB64: string;
    requirePinnedKey: boolean;
  }) => void;
  readonly onClearUploadedDecisionVerification?: () => void;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Unable to read uploaded file."));
    reader.readAsText(file);
  });
}

/**
 * Parse an uploaded decision receipt JSON file without weakening or bypassing
 * backend cryptographic checks. Accepts both exported `ApprovalDecisionResponse`
 * files (`{ decision, signature, ... }`) and minimal `{ decision, signature? }` objects.
 */
function parseUploadedDecisionReceipt(
  rawText: string,
  fileName: string,
): { receipt: UploadedReceiptState } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { error: "Uploaded file is not valid JSON." };
  }

  if (!isPlainObject(parsed)) {
    return { error: "Decision receipt JSON must be an object containing a 'decision' field." };
  }

  const rawDecision = parsed.decision;
  if (!isPlainObject(rawDecision) || typeof rawDecision.decision_id !== "string") {
    return {
      error:
        "Missing valid 'decision' object with 'decision_id'. Upload a JSON file exported from TRACEFORGE ('Export Receipt').",
    };
  }

  const rawSignature = parsed.signature;
  if (rawSignature !== undefined && rawSignature !== null && !isPlainObject(rawSignature)) {
    return { error: "Receipt field 'signature' must be an object or null." };
  }

  return {
    receipt: {
      fileName,
      decision: rawDecision as unknown as ApprovalDecisionRecord,
      signature: (rawSignature ?? null) as unknown as DecisionReceiptSignature | null,
    },
  };
}

function VerificationResultCard({
  title,
  result,
  exportName,
  decisionId,
}: {
  title: string;
  result: ApprovalSignatureVerificationResult;
  exportName: string;
  decisionId?: string;
}) {
  const meta = signatureStatusMeta(result.status);
  return (
    <div
      role="region"
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 border border-border-subtle bg-surface-2/40 p-3 text-xs"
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
      {decisionId ? (
        <p className="break-all font-technical text-[11px] text-text-primary">
          decision_id: {decisionId}
        </p>
      ) : null}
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
  uploadedDecisionVerification,
  isVerifyingPackage,
  isVerifyingDecision,
  isVerifyingUploadedDecision,
  verificationError,
  onVerifyPackage,
  onVerifyDecision,
  onVerifyUploadedDecision,
  onClearUploadedDecisionVerification,
}: CryptographicVerificationSectionProps) {
  const [trustedKey, setTrustedKey] = useState("");
  const [requirePinned, setRequirePinned] = useState(false);
  const [uploadedReceipt, setUploadedReceipt] = useState<UploadedReceiptState | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setUploadedReceipt(null);
    setUploadError(null);
  }, [scenarioId]);

  const handleReceiptFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear input value so re-uploading a modified file with the same name fires onChange.
    event.target.value = "";
    if (!file) {
      return;
    }
    setUploadError(null);
    onClearUploadedDecisionVerification?.();

    if (file.size > MAX_RECEIPT_UPLOAD_BYTES) {
      setUploadedReceipt(null);
      setUploadError(
        `Uploaded file exceeds the ${MAX_RECEIPT_UPLOAD_BYTES / 1024} KiB limit.`,
      );
      return;
    }

    let rawText: string;
    try {
      rawText = await readFileText(file);
    } catch {
      setUploadedReceipt(null);
      setUploadError("Unable to read the selected decision receipt file.");
      return;
    }

    const result = parseUploadedDecisionReceipt(rawText, file.name);
    if ("error" in result) {
      setUploadedReceipt(null);
      setUploadError(result.error);
      return;
    }
    setUploadedReceipt(result.receipt);
  };

  const handleClearUploadedReceipt = () => {
    setUploadedReceipt(null);
    setUploadError(null);
    onClearUploadedDecisionVerification?.();
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const uploadedMatchesActivePackage = uploadedReceipt
    ? uploadedReceipt.decision.package_id === pkg.package_id &&
      uploadedReceipt.decision.package_sha256 === pkg.package_sha256
    : true;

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

      <Card className="flex min-w-0 flex-col gap-4">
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
          <label className="flex items-start gap-2 text-text-secondary">
            <input
              type="checkbox"
              checked={requirePinned}
              onChange={(e) => setRequirePinned(e.target.checked)}
              className="mt-0.5 shrink-0 accent-[var(--color-brand)]"
            />
            <span className="min-w-0 leading-snug">
              Require caller-pinned public key (reject embedded-only signatures as{" "}
              <code>unknown_signing_key</code>)
            </span>
          </label>
        </div>

        {/* Package verification controls */}
        <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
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

          {packageSignature === null ? (
            <span className="text-[11px] text-text-muted">
              Package currently unsigned — verifying reports <code>missing_signature</code>.
            </span>
          ) : null}
        </div>

        {/* Clearly labelled Decision Receipt verification sub-section */}
        <div
          role="region"
          aria-labelledby="verify-decision-receipt-heading"
          className="flex min-w-0 flex-col gap-3 border-t border-border-subtle pt-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3
                id="verify-decision-receipt-heading"
                className="text-sm font-semibold text-text-primary"
              >
                Verify Decision Receipt
              </h3>
              <p className="mt-0.5 text-[11px] text-text-muted">
                Upload an exported decision receipt JSON file (<code>traceforge-decision-*.json</code>)
                or verify the latest session receipt against the active package using the pinned-key
                settings above.
              </p>
            </div>
            {latestDecision ? (
              <Button
                variant="secondary"
                size="sm"
                className="shrink-0 whitespace-nowrap"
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
          </div>

          <div className="flex flex-col gap-2 text-xs">
            <label
              htmlFor="decision-receipt-file-input"
              className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-border-strong bg-surface-1 px-3 py-2 text-xs font-medium text-text-primary transition-ui hover:border-brand hover:text-brand focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Upload Decision Receipt JSON
              <input
                ref={fileInputRef}
                id="decision-receipt-file-input"
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  void handleReceiptFileChange(e);
                }}
                className="sr-only"
              />
            </label>

            {uploadError ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {uploadError}
              </p>
            ) : null}

            {uploadedReceipt ? (
              <div className="flex min-w-0 flex-col gap-2 border border-border-subtle bg-surface-2/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <FileJson className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                    <span className="truncate font-medium text-text-primary">
                      {uploadedReceipt.fileName}
                    </span>
                    <Badge tone={uploadedReceipt.signature ? "brand" : "neutral"} mono>
                      {uploadedReceipt.signature ? "signature attached" : "unsigned"}
                    </Badge>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearUploadedReceipt}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-text-muted hover:text-text-primary"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    Clear
                  </button>
                </div>

                <dl className="grid gap-1.5 font-technical text-[11px] sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-text-muted">decision_id</dt>
                    <dd className="break-all text-text-primary">
                      {uploadedReceipt.decision.decision_id}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-text-muted">bound package_sha256</dt>
                    <dd
                      className="break-all text-text-primary"
                      title={String(uploadedReceipt.decision.package_sha256 ?? "")}
                    >
                      {typeof uploadedReceipt.decision.package_sha256 === "string"
                        ? truncateHash(uploadedReceipt.decision.package_sha256, 12, 8)
                        : "missing"}
                    </dd>
                  </div>
                </dl>

                {!uploadedMatchesActivePackage ? (
                  <p className="text-[11px] text-warning">
                    Warning: this receipt references a different package ID or SHA-256 than the
                    currently loaded package. You can still submit it to verify the backend mismatch
                    rejection.
                  </p>
                ) : null}

                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isVerifyingUploadedDecision}
                    onClick={() =>
                      onVerifyUploadedDecision({
                        decision: uploadedReceipt.decision,
                        signature: uploadedReceipt.signature,
                        trustedPublicKeyB64: trustedKey.trim(),
                        requirePinnedKey: requirePinned,
                      })
                    }
                  >
                    {isVerifyingUploadedDecision ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        Verifying…
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Verify Uploaded Receipt
                      </>
                    )}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {verificationError ? (
          <ErrorBanner
            title="Verification request failed"
            error={{
              kind: "http",
              status: verificationError.status ?? null,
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
            decisionId={latestDecision.decision_id}
            result={decisionVerification}
            exportName={`traceforge-verify-decision-${scenarioId}-${latestDecision.decision_id}.json`}
          />
        ) : null}

        {uploadedDecisionVerification && uploadedReceipt ? (
          <VerificationResultCard
            title="Uploaded Decision Receipt Verification Result"
            decisionId={uploadedReceipt.decision.decision_id}
            result={uploadedDecisionVerification}
            exportName={`traceforge-verify-uploaded-decision-${scenarioId}-${uploadedReceipt.decision.decision_id}.json`}
          />
        ) : null}
      </Card>
    </section>
  );
}
