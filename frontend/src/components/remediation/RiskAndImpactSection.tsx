import { AlertTriangle, Radar } from "lucide-react";

import type { ImpactAnalysis, RiskAssessment, RiskLevel } from "../../api";
import { EvidenceRefList } from "../diagnosis/EvidenceRefList";
import { Badge, Card, ProgressBar, type BadgeTone } from "../ui";
import { BlastRadiusGraph } from "../visualizations";

export interface RiskAndImpactSectionProps {
  readonly scenarioId: string;
  readonly risk: RiskAssessment;
  readonly impact: ImpactAnalysis;
  readonly limitations: readonly string[];
  readonly evidenceIdSet: ReadonlySet<string>;
}

function riskTone(level: RiskLevel): BadgeTone {
  switch (level) {
    case "critical":
    case "high":
      return "danger";
    case "medium":
      return "warning";
    case "low":
      return "verified";
  }
}

export function RiskAndImpactSection({
  scenarioId,
  risk,
  impact,
  limitations,
  evidenceIdSet,
}: RiskAndImpactSectionProps) {
  const tone = riskTone(risk.overall_level);

  return (
    <section aria-labelledby="risk-impact-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="risk-impact-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            Risk &amp; Impact Analysis
          </h2>
          <p className="mt-0.5 text-xs text-text-muted">
            Heuristic risk score ({risk.score.toFixed(2)}) is a bounded relative indicator, not a
            calibrated probability.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={tone} mono>
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            risk: {risk.overall_level}
          </Badge>
          <Badge tone="neutral" mono>
            env: {risk.target_environment}
          </Badge>
        </div>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <ProgressBar
              value={risk.score}
              max={1}
              tone={tone === "danger" ? "danger" : tone === "warning" ? "warning" : "verified"}
              label="Heuristic Risk Score"
              valueText={`${risk.score.toFixed(2)} / 1.00 (${risk.overall_level})`}
            />
            <p className="text-xs leading-5 text-text-secondary">{risk.summary}</p>
            {risk.uncertainty_note ? (
              <p className="border-l-2 border-warning/50 pl-2.5 text-[11px] leading-5 text-text-muted">
                {risk.uncertainty_note}
              </p>
            ) : null}
          </div>

          {risk.factors.length > 0 ? (
            <div className="min-w-0 overflow-x-auto border-t border-border-subtle pt-3">
              <table className="w-full min-w-[380px] text-left text-xs">
                <thead className="text-text-muted">
                  <tr className="border-b border-border-subtle">
                    <th scope="col" className="pb-2 pr-3 font-medium">Factor</th>
                    <th scope="col" className="pb-2 pr-3 font-medium">Level</th>
                    <th scope="col" className="pb-2 font-medium">Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/60">
                  {risk.factors.map((factor) => (
                    <tr key={factor.factor_id}>
                      <td className="py-2 pr-3 align-top">
                        <div className="font-medium text-text-primary">{factor.name}</div>
                        <div className="mt-0.5 text-[11px] leading-4 text-text-secondary">
                          {factor.description}
                        </div>
                      </td>
                      <td className="py-2 pr-3 align-top">
                        <Badge tone={riskTone(factor.level)} mono>
                          {factor.level}
                        </Badge>
                      </td>
                      <td className="py-2 align-top">
                        <EvidenceRefList
                          ids={factor.evidence_ids}
                          scenarioId={scenarioId}
                          evidenceIdSet={evidenceIdSet}
                          tone="neutral"
                          emptyText="Policy / env"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Card>

        <Card className="flex min-w-0 flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radar className="h-4 w-4 text-brand" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text-primary">
                Service Impact &amp; Blast Radius
              </h3>
            </div>
            <Badge tone="neutral" mono>
              blast heuristic: {impact.blast_radius_confidence.toFixed(2)}
            </Badge>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <div className="border border-border-subtle bg-surface-2/40 p-3">
              <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                Expected Disruption
              </p>
              <p className="mt-1 leading-5 text-text-secondary">{impact.expected_disruption}</p>
            </div>
            <div className="border border-border-subtle bg-surface-2/40 p-3">
              <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                Recovery Expectations
              </p>
              <p className="mt-1 leading-5 text-text-secondary">{impact.recovery_expectations}</p>
            </div>
          </div>

          <BlastRadiusGraph
            blastRadius={{
              directly_affected_components: impact.directly_affected_components,
              observed_downstream_components: impact.observed_downstream_components,
              potentially_affected_components: impact.potentially_affected_components,
              propagation_paths: impact.propagation_paths,
              supporting_evidence_ids: impact.supporting_evidence_ids,
              confidence: impact.blast_radius_confidence,
              summary: impact.expected_disruption,
            }}
          />

          <div className="border-t border-border-subtle pt-3">
            <p className="mb-1.5 font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
              Supporting Blast-Radius Evidence
            </p>
            <EvidenceRefList
              ids={impact.supporting_evidence_ids}
              scenarioId={scenarioId}
              evidenceIdSet={evidenceIdSet}
              tone="brand"
            />
          </div>
        </Card>
      </div>

      {limitations.length > 0 ? (
        <Card padding="sm" className="border-border-subtle bg-surface-2/30">
          <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
            Uncertainty &amp; Limitations
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-text-secondary">
            {limitations.map((item, idx) => (
              <li key={`${idx}-${item.slice(0, 24)}`}>{item}</li>
            ))}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
