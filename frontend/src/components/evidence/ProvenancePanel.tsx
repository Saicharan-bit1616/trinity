import { Lock, ShieldCheck } from "lucide-react";

import type { Provenance } from "../../api";
import { formatIdentifierLabel, formatUtcTimestamp } from "../../lib";
import { Badge, CopyButton } from "../ui";

export interface ProvenancePanelProps {
  readonly provenance: Provenance;
}

function formatLineRange(start: number | null, end: number | null): string {
  if (start === null && end === null) {
    return "Not recorded";
  }
  if (start !== null && end !== null) {
    return start === end ? `Line ${start}` : `Lines ${start}–${end}`;
  }
  if (start !== null) {
    return `From line ${start}`;
  }
  return `Up to line ${end}`;
}

function formatTimeRange(start: string | null, end: string | null): string {
  if (start === null && end === null) {
    return "Not recorded";
  }
  const startLabel = start ? formatUtcTimestamp(start) : "Unknown";
  const endLabel = end ? formatUtcTimestamp(end) : "Unknown";
  return `${startLabel} → ${endLabel}`;
}

function HashRow({ label, hash }: { readonly label: string; readonly hash: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-2 font-technical text-xs text-text-primary">
        {hash ? (
          <>
            <span className="break-all">{hash}</span>
            <CopyButton value={hash} label="Copy" />
          </>
        ) : (
          <span className="text-text-muted">Not recorded</span>
        )}
      </dd>
    </div>
  );
}

/**
 * Displays immutable chain-of-custody metadata for a single Evidence record.
 * Never fabricates missing optional provenance fields.
 */
export function ProvenancePanel({ provenance }: ProvenancePanelProps) {
  const { source } = provenance;

  return (
    <section
      aria-label="Evidence provenance"
      className="flex flex-col gap-4 rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-2/60 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
          Provenance & Source
        </div>
        <div className="flex flex-wrap gap-1.5">
          {provenance.read_only ? (
            <Badge tone="verified" mono>
              <Lock className="h-3 w-3" aria-hidden="true" />
              read_only
            </Badge>
          ) : null}
          <Badge tone="neutral" mono>
            {provenance.trust_level}
          </Badge>
          <Badge tone={provenance.redacted ? "warning" : "neutral"} mono>
            {provenance.redacted
              ? `redacted (${provenance.redaction_count})`
              : "no redactions"}
          </Badge>
        </div>
      </div>

      <dl className="grid gap-3 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-text-muted">Connector</dt>
          <dd className="mt-0.5 break-all font-technical text-text-primary">
            {provenance.connector_name}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Collected At</dt>
          <dd className="mt-0.5 font-technical text-text-primary">
            {formatUtcTimestamp(provenance.collected_at)}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Source Kind</dt>
          <dd className="mt-0.5 font-technical text-text-primary">
            {formatIdentifierLabel(source.source_kind)}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Source Name</dt>
          <dd className="mt-0.5 break-all font-technical text-text-primary">
            {source.source_name}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-text-muted">Location</dt>
          <dd className="mt-0.5 break-all font-technical text-text-primary">
            {source.location}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Record ID</dt>
          <dd className="mt-0.5 break-all font-technical text-text-primary">
            {source.record_id ?? <span className="text-text-muted">Not recorded</span>}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Line Range</dt>
          <dd className="mt-0.5 font-technical text-text-primary">
            {formatLineRange(source.line_start, source.line_end)}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-text-muted">Source Time Range</dt>
          <dd className="mt-0.5 font-technical text-text-primary">
            {formatTimeRange(source.time_range_start, source.time_range_end)}
          </dd>
        </div>
      </dl>

      <dl className="flex flex-col gap-3 border-t border-border-subtle pt-3">
        <HashRow label="Raw Artifact SHA-256" hash={provenance.raw_sha256} />
        <HashRow label="Source Content Hash" hash={source.content_hash} />
        <HashRow label="Retrieval Query Hash" hash={provenance.retrieval_query_hash} />
      </dl>
    </section>
  );
}
