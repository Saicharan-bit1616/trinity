import { Lock } from "lucide-react";

import type { InvestigationStep } from "../../api";
import { formatIdentifierLabel, formatUtcTimestamp } from "../../lib";
import { EvidenceRefList } from "../diagnosis";
import { Badge, Card, CodeBlock, CopyButton } from "../ui";

export interface TraceStepDetailsProps {
  readonly scenarioId: string;
  readonly step: InvestigationStep;
  readonly evidenceIdSet: ReadonlySet<string>;
}

function HashRow({ label, hash }: { readonly label: string; readonly hash: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-text-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-2 font-technical text-text-primary">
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

export function TraceStepDetails({ scenarioId, step, evidenceIdSet }: TraceStepDetailsProps) {
  const input = step.input_summary;
  const relativePath = typeof input.relative_path === "string" ? input.relative_path : null;
  const artifactId = typeof input.artifact_id === "string" ? input.artifact_id : null;
  const artifactKind = typeof input.artifact_kind === "string" ? input.artifact_kind : null;
  const selectionRationale =
    typeof input.selection_rationale === "string" ? input.selection_rationale : null;
  const priorityScore =
    typeof input.priority_score === "number" && Number.isFinite(input.priority_score)
      ? input.priority_score
      : null;

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand" mono>
              seq #{step.sequence}
            </Badge>
            <Badge tone="neutral" mono>
              {step.status}
            </Badge>
            {step.read_only ? (
              <Badge tone="verified" mono>
                <Lock className="h-3 w-3" aria-hidden="true" />
                read_only
              </Badge>
            ) : null}
          </div>
          <h3 className="mt-2 text-base font-semibold text-text-primary">{step.name}</h3>
          <p className="mt-0.5 break-all font-technical text-xs text-text-muted">
            {step.step_id}
          </p>
        </div>
      </div>

      <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/40 p-3 text-sm">
        <p className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
          Objective
        </p>
        <p className="mt-1 leading-6 text-text-secondary">{step.objective}</p>
      </div>

      {selectionRationale ? (
        <div className="rounded-[var(--radius-control)] border border-brand/30 bg-brand/5 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.06em] text-brand">
              Adaptive Selection Rationale
            </p>
            {priorityScore !== null ? (
              <Badge tone="brand" mono>
                priority_score: {priorityScore.toFixed(4)}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1.5 leading-6 text-text-primary">{selectionRationale}</p>
        </div>
      ) : null}

      <dl className="grid gap-3 border-t border-border-subtle pt-4 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-text-muted">Tool Name</dt>
          <dd className="mt-0.5 font-technical text-text-primary">
            {step.tool_name ?? <span className="text-text-muted">Not recorded</span>}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Connector</dt>
          <dd className="mt-0.5 break-all font-technical text-text-primary">
            {step.connector_name ?? <span className="text-text-muted">Not recorded</span>}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Selected Artifact</dt>
          <dd className="mt-0.5 break-all font-technical text-text-primary">
            {relativePath ?? artifactId ?? <span className="text-text-muted">None</span>}
            {artifactKind ? ` (${formatIdentifierLabel(artifactKind)})` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Started / Completed</dt>
          <dd className="mt-0.5 font-technical text-text-secondary">
            {formatUtcTimestamp(step.started_at)}
            {step.completed_at ? ` → ${formatUtcTimestamp(step.completed_at)}` : " → Ongoing"}
          </dd>
        </div>
      </dl>

      {step.output_summary ? (
        <div className="border-t border-border-subtle pt-3 text-sm">
          <p className="text-xs font-medium text-text-muted">Output Summary</p>
          <p className="mt-1 leading-6 text-text-secondary">{step.output_summary}</p>
        </div>
      ) : null}

      {step.error_message ? (
        <div
          role="alert"
          className="rounded-[var(--radius-control)] border border-danger/35 bg-danger/10 p-3 text-xs text-text-primary"
        >
          <p className="font-semibold text-danger">Step Error</p>
          <p className="mt-1">{step.error_message}</p>
        </div>
      ) : null}

      <div className="grid gap-4 border-t border-border-subtle pt-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium text-text-muted">
            Evidence Produced ({step.evidence_ids_produced.length})
          </h4>
          <EvidenceRefList
            ids={step.evidence_ids_produced}
            scenarioId={scenarioId}
            evidenceIdSet={evidenceIdSet}
            tone="verified"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium text-text-muted">
            Evidence Cited ({step.evidence_ids_cited.length})
          </h4>
          <EvidenceRefList
            ids={step.evidence_ids_cited}
            scenarioId={scenarioId}
            evidenceIdSet={evidenceIdSet}
            tone="brand"
          />
        </div>
      </div>

      {step.hypothesis_ids_affected.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-3 text-xs">
          <span className="font-medium text-text-muted">Hypotheses Affected:</span>
          {step.hypothesis_ids_affected.map((hid) => (
            <Badge key={hid} tone="neutral" mono>
              {hid}
            </Badge>
          ))}
        </div>
      ) : null}

      <dl className="flex flex-col gap-3 border-t border-border-subtle pt-4 text-xs">
        <HashRow label="Input SHA-256" hash={step.input_sha256} />
        <HashRow label="Output SHA-256" hash={step.output_sha256} />
      </dl>

      {Object.keys(step.input_summary).length > 0 ? (
        <details className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/30 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-text-secondary">
            Raw input_summary payload
          </summary>
          <div className="mt-2">
            <CodeBlock
              content={step.input_summary}
              label="input_summary json"
              maxHeightClass="max-h-56"
            />
          </div>
        </details>
      ) : null}
    </Card>
  );
}
