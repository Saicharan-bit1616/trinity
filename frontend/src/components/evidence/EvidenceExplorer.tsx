import { useMemo, useState } from "react";
import { Eye, FileSearch, Lock, Search, ShieldAlert, X } from "lucide-react";

import type { Evidence } from "../../api";
import { formatIdentifierLabel, formatUtcTimestamp, truncateHash } from "../../lib";
import { useInvestigation } from "../../state";
import { Badge, Button, Card, CopyButton, EmptyState } from "../ui";
import { EvidenceChip } from "./EvidenceChip";

type RedactionFilter = "all" | "redacted" | "not_redacted";

export interface EvidenceExplorerProps {
  readonly scenarioId: string;
  readonly evidence: readonly Evidence[];
  readonly externalSourceKind?: string | null;
  readonly onSourceKindChange?: (kind: string | null) => void;
}

export function EvidenceExplorer({
  scenarioId,
  evidence,
  externalSourceKind,
  onSourceKindChange,
}: EvidenceExplorerProps) {
  const { openEvidence } = useInvestigation();
  const [searchQuery, setSearchQuery] = useState("");
  const [trustFilter, setTrustFilter] = useState("all");
  const [localSourceKindFilter, setLocalSourceKindFilter] = useState("all");
  const [redactionFilter, setRedactionFilter] = useState<RedactionFilter>("all");

  const isControlledSource = onSourceKindChange !== undefined;
  const sourceKindFilter = isControlledSource
    ? (externalSourceKind ?? "all")
    : localSourceKindFilter;
  const setSourceKindFilter = (next: string) => {
    if (isControlledSource) {
      onSourceKindChange(next === "all" ? null : next);
    } else {
      setLocalSourceKindFilter(next);
    }
  };

  const trustLevels = useMemo(
    () => Array.from(new Set(evidence.map((item) => item.trust_level))).sort(),
    [evidence],
  );

  const sourceKinds = useMemo(
    () => Array.from(new Set(evidence.map((item) => item.provenance.source.source_kind))).sort(),
    [evidence],
  );

  const summary = useMemo(() => {
    const trustCounts = new Map<string, number>();
    const uniqueSourceNames = new Set<string>();
    const uniqueSourceKinds = new Set<string>();
    let redactedCount = 0;
    let missingTimestampCount = 0;

    for (const item of evidence) {
      trustCounts.set(item.trust_level, (trustCounts.get(item.trust_level) ?? 0) + 1);
      uniqueSourceKinds.add(item.provenance.source.source_kind);
      uniqueSourceNames.add(item.provenance.source.source_name);
      if (item.redaction_applied) {
        redactedCount += 1;
      }
      if (item.observed_at === null) {
        missingTimestampCount += 1;
      }
    }

    return {
      total: evidence.length,
      trustCounts: Array.from(trustCounts.entries()).sort(),
      redactedCount,
      missingTimestampCount,
      sourceKindCount: uniqueSourceKinds.size,
      sourceNameCount: uniqueSourceNames.size,
    };
  }, [evidence]);

  const filtered = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return evidence.filter((item) => {
      if (trustFilter !== "all" && item.trust_level !== trustFilter) {
        return false;
      }
      if (sourceKindFilter !== "all" && item.provenance.source.source_kind !== sourceKindFilter) {
        return false;
      }
      if (redactionFilter === "redacted" && !item.redaction_applied) {
        return false;
      }
      if (redactionFilter === "not_redacted" && item.redaction_applied) {
        return false;
      }
      if (!needle) {
        return true;
      }
      const { source } = item.provenance;
      return (
        item.evidence_id.toLowerCase().includes(needle) ||
        item.summary.toLowerCase().includes(needle) ||
        item.tags.some((t) => t.toLowerCase().includes(needle)) ||
        source.source_name.toLowerCase().includes(needle) ||
        source.source_kind.toLowerCase().includes(needle) ||
        formatIdentifierLabel(source.source_kind).toLowerCase().includes(needle) ||
        item.provenance.connector_name.toLowerCase().includes(needle)
      );
    });
  }, [evidence, searchQuery, trustFilter, sourceKindFilter, redactionFilter]);

  const hasFilters =
    searchQuery.trim().length > 0 ||
    trustFilter !== "all" ||
    sourceKindFilter !== "all" ||
    redactionFilter !== "all";

  const resetFilters = () => {
    setSearchQuery("");
    setTrustFilter("all");
    setSourceKindFilter("all");
    setRedactionFilter("all");
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Summary strip */}
      <section aria-label="Evidence ledger summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card padding="sm">
          <p className="text-xs text-text-muted">Total Records</p>
          <p className="mt-1 font-technical text-xl font-semibold text-text-primary">
            {summary.total}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-text-muted">Trust Distribution</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {summary.trustCounts.length === 0 ? (
              <span className="font-technical text-xs text-text-muted">None</span>
            ) : (
              summary.trustCounts.map(([level, count]) => (
                <Badge key={level} tone="neutral" mono>
                  {level}: {count}
                </Badge>
              ))
            )}
          </div>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-text-muted">Redacted Records</p>
          <p
            className={`mt-1 font-technical text-xl font-semibold ${
              summary.redactedCount > 0 ? "text-warning" : "text-text-primary"
            }`}
          >
            {summary.redactedCount}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-text-muted">Missing Observed Time</p>
          <p
            className={`mt-1 font-technical text-xl font-semibold ${
              summary.missingTimestampCount > 0 ? "text-warning" : "text-text-primary"
            }`}
          >
            {summary.missingTimestampCount}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-xs text-text-muted">Source Diversity</p>
          <p className="mt-1 font-technical text-xl font-semibold text-text-primary">
            {summary.sourceKindCount}{" "}
            <span className="text-xs font-normal text-text-muted">
              kind{summary.sourceKindCount === 1 ? "" : "s"} / {summary.sourceNameCount} source
              {summary.sourceNameCount === 1 ? "" : "s"}
            </span>
          </p>
        </Card>
      </section>

      {/* Epistemic framing */}
      <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] border border-border-subtle bg-surface-1/70 px-4 py-2.5 text-xs text-text-secondary">
        <Badge tone="verified" mono>
          observed evidence
        </Badge>
        <span>
          Records below are redacted observations stored with provenance and SHA-256 hashes.
          Inferred causal links and hypothesis interpretations are kept separate from evidence.
        </span>
      </div>

      {/* Search & filters */}
      <Card padding="sm" className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-lg">
            <label htmlFor="evidence-search" className="sr-only">
              Search evidence records
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
              aria-hidden="true"
            />
            <input
              id="evidence-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search ID, summary, tags, source name, kind, or connector…"
              className="transition-ui w-full rounded-[var(--radius-control)] border border-border-strong bg-surface-2 py-2 pl-9 pr-9 text-sm text-text-primary placeholder:text-text-muted hover:border-border-active focus:border-brand focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear evidence search"
                className="transition-ui absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-text-muted hover:bg-elevated hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
            <span className="font-technical" aria-live="polite">
              Showing {filtered.length} of {evidence.length} record
              {evidence.length === 1 ? "" : "s"}
            </span>
            {hasFilters ? (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                Clear filters
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col gap-2.5 border-t border-border-subtle pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
          {/* Source kind */}
          <div role="group" aria-label="Filter by source kind" className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-text-muted">Source:</span>
            <button
              type="button"
              aria-pressed={sourceKindFilter === "all"}
              onClick={() => setSourceKindFilter("all")}
              className={`transition-ui rounded-[3px] border px-2.5 py-0.5 font-technical text-xs ${
                sourceKindFilter === "all"
                  ? "border-brand/50 bg-brand/15 text-brand"
                  : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active"
              }`}
            >
              All
            </button>
            {sourceKinds.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={sourceKindFilter === kind}
                onClick={() => setSourceKindFilter(kind)}
                className={`transition-ui rounded-[3px] border px-2.5 py-0.5 font-technical text-xs ${
                  sourceKindFilter === kind
                    ? "border-brand/50 bg-brand/15 text-brand"
                    : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active"
                }`}
              >
                {formatIdentifierLabel(kind)}
              </button>
            ))}
          </div>

          {/* Trust level */}
          <div role="group" aria-label="Filter by trust level" className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-text-muted">Trust:</span>
            <button
              type="button"
              aria-pressed={trustFilter === "all"}
              onClick={() => setTrustFilter("all")}
              className={`transition-ui rounded-[3px] border px-2.5 py-0.5 font-technical text-xs ${
                trustFilter === "all"
                  ? "border-brand/50 bg-brand/15 text-brand"
                  : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active"
              }`}
            >
              All
            </button>
            {trustLevels.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={trustFilter === level}
                onClick={() => setTrustFilter(level)}
                className={`transition-ui rounded-[3px] border px-2.5 py-0.5 font-technical text-xs ${
                  trustFilter === level
                    ? "border-brand/50 bg-brand/15 text-brand"
                    : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active"
                }`}
              >
                {level}
              </button>
            ))}
          </div>

          {/* Redaction */}
          <div role="group" aria-label="Filter by redaction status" className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-text-muted">Redaction:</span>
            {(
              [
                { value: "all", label: "All" },
                { value: "redacted", label: "Redacted" },
                { value: "not_redacted", label: "Not redacted" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={redactionFilter === opt.value}
                onClick={() => setRedactionFilter(opt.value)}
                className={`transition-ui rounded-[3px] border px-2.5 py-0.5 font-technical text-xs ${
                  redactionFilter === opt.value
                    ? "border-brand/50 bg-brand/15 text-brand"
                    : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Evidence list */}
      {evidence.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="h-5 w-5" aria-hidden="true" />}
          title="No evidence records in this report"
          description="The investigation completed without recording any evidence entries."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="h-5 w-5" aria-hidden="true" />}
          title="No matching evidence records"
          description="No evidence records matched your active search and filters."
          action={
            <Button variant="secondary" size="sm" onClick={resetFilters}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Evidence ledger records">
          {filtered.map((item) => {
            const { source } = item.provenance;
            return (
              <li key={item.evidence_id}>
                <Card className="transition-ui flex flex-col gap-3 hover:border-border-active">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <EvidenceChip evidenceId={item.evidence_id} scenarioId={scenarioId} />
                      <Badge tone="verified" mono>
                        observed
                      </Badge>
                      <Badge tone="neutral" mono>
                        {item.trust_level}
                      </Badge>
                      {item.redaction_applied ? (
                        <Badge tone="warning" mono>
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                          redacted ({item.provenance.redaction_count})
                        </Badge>
                      ) : (
                        <Badge tone="neutral" mono>
                          not redacted
                        </Badge>
                      )}
                      {item.provenance.read_only ? (
                        <Badge tone="neutral" mono>
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          read_only
                        </Badge>
                      ) : null}
                    </div>

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openEvidence(item.evidence_id, scenarioId)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      View details
                    </Button>
                  </div>

                  <p className="text-sm leading-6 text-text-primary">{item.summary}</p>

                  {item.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {item.tags.map((tag) => (
                        <Badge key={tag} tone="brand" mono>
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  <dl className="grid gap-2 border-t border-border-subtle pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <dt className="text-text-muted">Provenance Source</dt>
                      <dd className="mt-0.5 break-all font-technical text-text-secondary">
                        {formatIdentifierLabel(source.source_kind)} · {source.source_name}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Observed At</dt>
                      <dd className="mt-0.5 font-technical text-text-secondary">
                        {item.observed_at ? (
                          formatUtcTimestamp(item.observed_at)
                        ) : (
                          <span className="text-warning">Not recorded</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Recorded At</dt>
                      <dd className="mt-0.5 font-technical text-text-secondary">
                        {formatUtcTimestamp(item.recorded_at)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Content SHA-256</dt>
                      <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-technical text-text-secondary">
                        <span title={item.content_sha256}>
                          {truncateHash(item.content_sha256)}
                        </span>
                        <CopyButton value={item.content_sha256} label="Copy" />
                      </dd>
                    </div>
                  </dl>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
