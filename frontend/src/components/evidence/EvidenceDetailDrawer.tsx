import { ShieldAlert } from "lucide-react";

import { formatUtcTimestamp } from "../../lib";
import { selectSelectedEvidence, useInvestigation } from "../../state";
import { Badge, CodeBlock, CopyButton, Drawer } from "../ui";
import { ProvenancePanel } from "./ProvenancePanel";

export interface EvidenceDetailDrawerProps {
  readonly scenarioId: string;
}

/**
 * Global evidence detail drawer mounted once inside WorkspaceLayout.
 * Scoped strictly to `scenarioId` so switching scenarios cannot show stale evidence.
 */
export function EvidenceDetailDrawer({ scenarioId }: EvidenceDetailDrawerProps) {
  const { state, closeEvidence } = useInvestigation();
  const isOpen =
    state.selectedEvidenceId !== null && state.selectedEvidenceScenarioId === scenarioId;
  const evidence = isOpen ? selectSelectedEvidence(state, scenarioId) : null;

  return (
    <Drawer
      open={isOpen}
      onClose={closeEvidence}
      title={evidence ? "Evidence Record" : "Evidence Not Available"}
      subtitle={evidence?.evidence_id ?? state.selectedEvidenceId ?? undefined}
      widthClass="max-w-2xl"
    >
      {evidence ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-3">
            <p className="text-sm leading-6 text-text-primary">{evidence.summary}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="neutral" mono>
                {evidence.trust_level}
              </Badge>
              <Badge tone={evidence.redaction_applied ? "warning" : "verified"} mono>
                {evidence.redaction_applied
                  ? `redacted (${evidence.redaction_events.length} event${
                      evidence.redaction_events.length === 1 ? "" : "s"
                    })`
                  : "unredacted"}
              </Badge>
              {evidence.tags.map((tag) => (
                <Badge key={tag} tone="brand" mono>
                  {tag}
                </Badge>
              ))}
            </div>
          </div>

          <dl className="grid gap-3 rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-2/40 p-4 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-text-muted">Observed At</dt>
              <dd className="mt-0.5 font-technical text-text-primary">
                {evidence.observed_at ? (
                  formatUtcTimestamp(evidence.observed_at)
                ) : (
                  <span className="text-text-muted">Not recorded</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted">Recorded At</dt>
              <dd className="mt-0.5 font-technical text-text-primary">
                {formatUtcTimestamp(evidence.recorded_at)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-text-muted">Content SHA-256</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2 font-technical text-text-primary">
                <span className="break-all">{evidence.content_sha256}</span>
                <CopyButton value={evidence.content_sha256} label="Copy" />
              </dd>
            </div>
          </dl>

          {evidence.redaction_applied || evidence.redaction_events.length > 0 ? (
            <section
              aria-label="Redaction details"
              className="rounded-[var(--radius-card-lg)] border border-warning/35 bg-warning/10 p-4 text-xs"
            >
              <div className="flex items-center gap-2 font-semibold text-text-primary">
                <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
                Secret Redaction Applied ({evidence.provenance.redaction_count})
              </div>
              {evidence.redaction_events.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 font-technical text-text-secondary">
                  {evidence.redaction_events.map((evt, idx) => (
                    <li key={`${evt}-${idx}`}>{evt}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-text-secondary">
                  Redaction was applied, but no individual redaction event labels were recorded.
                </p>
              )}
            </section>
          ) : null}

          <section aria-label="Evidence content" className="flex flex-col gap-2">
            <h3 className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
              Content (Untrusted Data)
            </h3>
            <CodeBlock
              content={evidence.content}
              label={typeof evidence.content === "string" ? "untrusted text" : "untrusted json"}
              maxHeightClass="max-h-80"
            />
          </section>

          <ProvenancePanel provenance={evidence.provenance} />

          {Object.keys(evidence.metadata).length > 0 ? (
            <section aria-label="Evidence metadata" className="flex flex-col gap-2">
              <h3 className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
                Metadata
              </h3>
              <CodeBlock content={evidence.metadata} label="metadata json" maxHeightClass="max-h-60" />
            </section>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-text-secondary">
          The requested evidence record was not found in the active investigation outcome.
        </p>
      )}
    </Drawer>
  );
}
