import { AlertTriangle, CheckCircle2, ShieldAlert } from "lucide-react";

import type { ReplayResponse } from "../../api";
import { formatDurationMs, formatIdentifierLabel } from "../../lib";
import type { ReplayMode } from "../../state";
import { Badge, Card, CopyButton } from "../ui";

export interface ReplayVerificationSummaryProps {
  readonly response: ReplayResponse;
  readonly mode: ReplayMode;
  readonly requestId: string | null;
}

function formatUsageValue(key: string, value: unknown): string {
  if (key === "elapsed_ms" && typeof value === "number" && Number.isFinite(value)) {
    return formatDurationMs(value);
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

export function ReplayVerificationSummary({
  response,
  mode,
  requestId,
}: ReplayVerificationSummaryProps) {
  const { verification } = response;
  const usageEntries = Object.entries(verification.resource_usage);

  return (
    <div className="flex flex-col gap-4">
      {/* Permanent unauthenticated-report disclosure banner */}
      <div
        role="note"
        aria-label="Replay verification scope disclosure"
        className="rounded-[var(--radius-card-lg)] border border-warning/45 bg-warning/10 p-4 text-sm"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-text-primary">
                Verification Scope &amp; Integrity Limitations
              </h3>
              <Badge tone="warning" mono>
                report_fully_authenticated: {String(response.report_fully_authenticated)}
              </Badge>
              <Badge tone="neutral" mono>
                {mode === "full" ? "Report included (full)" : "Trace only (no report)"}
              </Badge>
            </div>
            <p className="mt-2 leading-6 text-text-secondary">{response.verification_scope}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-text-secondary">
              <li>
                Trace integrity checks {verification.valid ? "passed" : "failed"} for the submitted{" "}
                {mode === "full" ? "trace and report" : "trace-only"} payload.
              </li>
              <li>
                The diagnosis narrative and all unsealed report metadata are not cryptographically
                authenticated.
              </li>
              <li>
                A valid replay verifies internal trace consistency within stated scope — it does
                not prove the diagnosis is factually correct.
              </li>
              {response.limitations.map((limitation) => (
                <li key={limitation}>{limitation}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Verification summary card */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {verification.valid ? (
              <CheckCircle2 className="h-5 w-5 text-verified" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-danger" aria-hidden="true" />
            )}
            <div>
              <h3 className="text-base font-semibold text-text-primary">
                {verification.valid
                  ? "Trace Integrity Checks Passed (Within Stated Scope)"
                  : "Replay Verification Failed"}
              </h3>
              <p className="text-xs text-text-muted">
                Verification mode:{" "}
                <span className="font-technical text-text-secondary">
                  {mode === "full" ? "full (trace + report)" : "trace_only"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={verification.valid ? "verified" : "danger"} mono>
              valid: {String(verification.valid)}
            </Badge>
            <Badge tone="neutral" mono>
              mode: {mode}
            </Badge>
          </div>
        </div>

        <dl className="grid gap-3 border-t border-border-subtle pt-4 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-text-muted">Trace ID</dt>
            <dd className="mt-0.5 break-all font-technical text-text-primary">
              {verification.trace_id}
            </dd>
          </div>
          <div>
            <dt className="text-text-muted">Termination Reason</dt>
            <dd className="mt-0.5 font-technical text-text-primary">
              {verification.termination_reason ?? (
                <span className="text-warning">Missing</span>
              )}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-text-muted">Computed Digest (SHA-256)</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 font-technical text-text-primary">
              <span className="break-all">{verification.computed_digest}</span>
              <CopyButton value={verification.computed_digest} label="Copy" />
            </dd>
          </div>
          {requestId ? (
            <div className="sm:col-span-2">
              <dt className="text-text-muted">Request ID</dt>
              <dd className="mt-0.5 font-technical text-text-muted">{requestId}</dd>
            </div>
          ) : null}
        </dl>

        {usageEntries.length > 0 ? (
          <div className="border-t border-border-subtle pt-4">
            <h4 className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
              Reported Resource Usage
            </h4>
            <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {usageEntries.map(([key, value]) => (
                <div
                  key={key}
                  className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/50 px-3 py-2 text-xs"
                >
                  <dt className="text-text-muted">{formatIdentifierLabel(key)}</dt>
                  <dd className="mt-0.5 font-technical font-medium text-text-primary">
                    {formatUsageValue(key, value)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
