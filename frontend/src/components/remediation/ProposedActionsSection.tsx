import { Eye, Wrench } from "lucide-react";

import type { RemediationAction } from "../../api";
import { formatIdentifierLabel } from "../../lib";
import { EvidenceRefList } from "../diagnosis/EvidenceRefList";
import { Badge, Card } from "../ui";

export interface ProposedActionsSectionProps {
  readonly scenarioId: string;
  readonly actions: readonly RemediationAction[];
  readonly evidenceIdSet: ReadonlySet<string>;
}

export function ProposedActionsSection({
  scenarioId,
  actions,
  evidenceIdSet,
}: ProposedActionsSectionProps) {
  return (
    <section aria-labelledby="proposed-actions-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="proposed-actions-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            Recommended Actions (Not Executed)
          </h2>
          <p className="mt-0.5 text-xs text-text-muted">
            Every entry is a proposal for human operators. TRACEFORGE never executes changes or
            writes to investigated systems.
          </p>
        </div>
        <Badge tone="neutral" mono>
          {actions.length} proposal{actions.length === 1 ? "" : "s"}
        </Badge>
      </div>

      <div className="flex flex-col gap-3">
        {actions.map((action) => (
          <Card key={action.action_id} className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={action.read_only_action ? "verified" : "warning"}
                    mono
                    className="whitespace-nowrap"
                  >
                    {action.read_only_action ? (
                      <>
                        <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Read-only check
                      </>
                    ) : (
                      <>
                        <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Proposed manual change
                      </>
                    )}
                  </Badge>
                  <Badge tone="neutral" mono className="whitespace-nowrap">
                    {formatIdentifierLabel(action.category)}
                  </Badge>
                  <span className="font-technical text-[11px] text-text-muted">
                    priority {action.priority} · target: {action.target_component}
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-text-primary">{action.title}</h3>
              </div>
              <span className="shrink-0 break-all font-technical text-[11px] text-text-muted">
                {action.action_id}
              </span>
            </div>

            <p className="text-sm leading-6 text-text-secondary">{action.description}</p>

            <div className="border-l-2 border-border-strong pl-3 text-xs leading-5 text-text-secondary">
              <span className="font-medium text-text-primary">Why this addresses the cause: </span>
              {action.rationale}
            </div>

            <div className="grid gap-3 border-t border-border-subtle pt-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                  Supporting Evidence
                </p>
                <EvidenceRefList
                  ids={action.supporting_evidence_ids}
                  scenarioId={scenarioId}
                  evidenceIdSet={evidenceIdSet}
                  tone="verified"
                />
              </div>
              <div>
                <p className="mb-1.5 font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                  Contradicting Evidence
                </p>
                <EvidenceRefList
                  ids={action.contradicting_evidence_ids}
                  scenarioId={scenarioId}
                  evidenceIdSet={evidenceIdSet}
                  tone="danger"
                  emptyText="None recorded"
                />
              </div>
            </div>

            {action.manual_guidance ? (
              <details className="border-t border-border-subtle pt-2.5 text-xs">
                <summary className="cursor-pointer font-medium text-brand hover:opacity-85">
                  Manual operator guidance &amp; safety notes
                </summary>
                <p className="mt-2 leading-5 text-text-secondary">{action.manual_guidance}</p>
              </details>
            ) : null}
          </Card>
        ))}
      </div>
    </section>
  );
}
