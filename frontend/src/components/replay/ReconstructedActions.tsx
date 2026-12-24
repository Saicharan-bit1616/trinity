import { ListOrdered } from "lucide-react";

import type { ReplayedAction } from "../../api";
import { EvidenceRefList } from "../diagnosis";
import { Badge, Card, EmptyState, type BadgeTone } from "../ui";

function actionStatusTone(status: string): BadgeTone {
  switch (status) {
    case "completed":
      return "verified";
    case "failed":
      return "danger";
    case "skipped":
      return "warning";
    case "started":
      return "brand";
    default:
      return "neutral";
  }
}

export interface ReconstructedActionsProps {
  readonly scenarioId: string;
  readonly actions: readonly ReplayedAction[];
  readonly evidenceIdSet: ReadonlySet<string>;
}

export function ReconstructedActions({
  scenarioId,
  actions,
  evidenceIdSet,
}: ReconstructedActionsProps) {
  return (
    <section aria-labelledby="reconstructed-actions-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="reconstructed-actions-heading"
          className="text-base font-semibold tracking-tight text-text-primary"
        >
          Reconstructed Actions
        </h3>
        <Badge tone="neutral" mono>
          {actions.length} action{actions.length === 1 ? "" : "s"}
        </Badge>
      </div>

      {actions.length === 0 ? (
        <EmptyState
          icon={<ListOrdered className="h-5 w-5" aria-hidden="true" />}
          title="No reconstructed actions"
          description="The replay response did not include any reconstructed actions."
        />
      ) : (
        <ol className="flex flex-col gap-3">
          {actions.map((action) => (
            <li key={action.step_id}>
              <Card padding="sm" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="brand" mono>
                        #{action.sequence}
                      </Badge>
                      <span className="font-technical text-xs text-text-muted">
                        {action.step_id}
                      </span>
                    </div>
                    <h4 className="mt-1 text-sm font-medium text-text-primary">{action.name}</h4>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {action.tool_name ? (
                      <Badge tone="neutral" mono>
                        {action.tool_name}
                      </Badge>
                    ) : null}
                    <Badge tone={actionStatusTone(action.status)} mono>
                      {action.status}
                    </Badge>
                  </div>
                </div>

                {action.selection_rationale ? (
                  <p className="text-xs leading-5 text-text-secondary">
                    {action.selection_rationale}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2.5 text-xs">
                  <span className="text-text-muted">Evidence produced:</span>
                  <EvidenceRefList
                    ids={action.evidence_ids_produced}
                    scenarioId={scenarioId}
                    evidenceIdSet={evidenceIdSet}
                    tone="verified"
                  />
                </div>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
