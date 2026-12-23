import { ArrowRight, Radar } from "lucide-react";

import type { BlastRadiusAssessment } from "../../api";
import { deriveConfidenceBand } from "../../lib";
import { Badge, Card, EmptyState } from "../ui";
import { EvidenceRefList } from "./EvidenceRefList";

export interface BlastRadiusPanelProps {
  readonly scenarioId: string;
  readonly blastRadius: BlastRadiusAssessment | null | undefined;
  readonly evidenceIdSet: ReadonlySet<string>;
}

export function BlastRadiusPanel({
  scenarioId,
  blastRadius,
  evidenceIdSet,
}: BlastRadiusPanelProps) {
  if (!blastRadius) {
    return (
      <section aria-labelledby="blast-radius-heading">
        <h2
          id="blast-radius-heading"
          className="mb-3 text-base font-semibold tracking-tight text-text-primary"
        >
          Blast-Radius Analysis
        </h2>
        <EmptyState
          icon={<Radar className="h-5 w-5" aria-hidden="true" />}
          title="No blast-radius assessment available"
          description="The investigation engine did not return a blast-radius assessment."
        />
      </section>
    );
  }

  const validScore =
    typeof blastRadius.confidence === "number" && Number.isFinite(blastRadius.confidence);
  const band = validScore ? deriveConfidenceBand(blastRadius.confidence) : null;

  return (
    <section aria-labelledby="blast-radius-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="blast-radius-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            Blast-Radius Analysis
          </h2>
          <p className="mt-1 text-xs text-text-muted">
            Separates directly observed impact from observed downstream propagation and unconfirmed
            potential exposure.
          </p>
        </div>
        {validScore ? (
          <Badge tone="brand" mono>
            heuristic: {blastRadius.confidence.toFixed(2)} ({band})
          </Badge>
        ) : null}
      </div>

      <Card className="flex flex-col gap-4">
        <p className="text-sm leading-6 text-text-primary">{blastRadius.summary}</p>
        <p className="text-[11px] text-text-muted">
          Blast-radius confidence is a heuristic score, not a calibrated probability. Potentially
          affected components are not confirmed failures.
        </p>

        <div className="grid gap-4 border-t border-border-subtle pt-4 md:grid-cols-3">
          <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-danger/30 bg-danger/5 p-3">
            <h3 className="text-xs font-semibold text-danger">
              Directly Observed Impact ({blastRadius.directly_affected_components.length})
            </h3>
            {blastRadius.directly_affected_components.length === 0 ? (
              <span className="text-xs text-text-muted">None directly observed</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {blastRadius.directly_affected_components.map((comp) => (
                  <Badge key={comp} tone="danger" mono>
                    {comp}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-brand/30 bg-brand/5 p-3">
            <h3 className="text-xs font-semibold text-brand">
              Observed Downstream ({blastRadius.observed_downstream_components.length})
            </h3>
            {blastRadius.observed_downstream_components.length === 0 ? (
              <span className="text-xs text-text-muted">None observed downstream</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {blastRadius.observed_downstream_components.map((comp) => (
                  <Badge key={comp} tone="brand" mono>
                    {comp}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-dashed border-warning/35 bg-warning/5 p-3">
            <h3 className="text-xs font-semibold text-warning">
              Potential Impact — Unconfirmed ({blastRadius.potentially_affected_components.length})
            </h3>
            {blastRadius.potentially_affected_components.length === 0 ? (
              <span className="text-xs text-text-muted">None identified</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {blastRadius.potentially_affected_components.map((comp) => (
                  <Badge key={comp} tone="warning" mono>
                    {comp}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>

        {blastRadius.propagation_paths.length > 0 ? (
          <div className="flex flex-col gap-2 border-t border-border-subtle pt-4">
            <h3 className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
              Propagation Paths ({blastRadius.propagation_paths.length})
            </h3>
            <ul className="flex flex-col gap-2">
              {blastRadius.propagation_paths.map((path, idx) => (
                <li
                  key={`${path.join("->")}-${idx}`}
                  className="flex flex-wrap items-center gap-1.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/50 px-3 py-2 font-technical text-xs text-text-primary"
                >
                  {path.map((node, nodeIdx) => (
                    <span key={`${node}-${nodeIdx}`} className="inline-flex items-center gap-1.5">
                      <span>{node}</span>
                      {nodeIdx < path.length - 1 ? (
                        <ArrowRight className="h-3 w-3 text-text-muted" aria-hidden="true" />
                      ) : null}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-4">
          <h3 className="text-xs font-medium text-text-muted">
            Supporting Evidence ({blastRadius.supporting_evidence_ids.length})
          </h3>
          <EvidenceRefList
            ids={blastRadius.supporting_evidence_ids}
            scenarioId={scenarioId}
            evidenceIdSet={evidenceIdSet}
            tone="verified"
          />
        </div>
      </Card>
    </section>
  );
}
