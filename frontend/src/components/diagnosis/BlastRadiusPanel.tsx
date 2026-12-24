import { useMemo, useState } from "react";
import { ArrowRight, Radar, X } from "lucide-react";

import type { BlastRadiusAssessment } from "../../api";
import { deriveConfidenceBand } from "../../lib";
import { Badge, Card, EmptyState } from "../ui";
import { BlastRadiusGraph } from "../visualizations";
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
  const [selectedComponent, setSelectedComponent] = useState<string | null>(null);

  const selectedRelations = useMemo(() => {
    if (!blastRadius || !selectedComponent) {
      return null;
    }
    const inbound = new Set<string>();
    const outbound = new Set<string>();
    for (const path of blastRadius.propagation_paths) {
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        if (b === selectedComponent && a) {
          inbound.add(a);
        }
        if (a === selectedComponent && b) {
          outbound.add(b);
        }
      }
    }
    const tier = blastRadius.directly_affected_components.includes(selectedComponent)
      ? "Directly observed impact"
      : blastRadius.observed_downstream_components.includes(selectedComponent)
        ? "Observed downstream"
        : "Potential — unconfirmed exposure";
    return { tier, inbound: Array.from(inbound), outbound: Array.from(outbound) };
  }, [blastRadius, selectedComponent]);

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

      <BlastRadiusGraph
        blastRadius={blastRadius}
        selectedComponent={selectedComponent}
        onSelectComponent={setSelectedComponent}
      />

      {selectedComponent && selectedRelations ? (
        <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3 border-brand/45 bg-surface-1 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-technical font-semibold text-text-primary">{selectedComponent}</span>
            <Badge tone="brand" mono>{selectedRelations.tier}</Badge>
            <span className="text-text-secondary">
              Inbound:{" "}
              <span className="font-technical text-text-primary">
                {selectedRelations.inbound.length > 0 ? selectedRelations.inbound.join(", ") : "none"}
              </span>
            </span>
            <span className="text-text-secondary">
              Outbound:{" "}
              <span className="font-technical text-text-primary">
                {selectedRelations.outbound.length > 0 ? selectedRelations.outbound.join(", ") : "none"}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedComponent(null)}
            aria-label="Clear selected component"
            className="transition-ui inline-flex h-6 w-6 items-center justify-center rounded-[3px] text-text-muted hover:bg-surface-2 hover:text-text-primary"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </Card>
      ) : null}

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
