import { AlertCircle, CheckCircle2, Clock, SkipForward } from "lucide-react";

import type { InvestigationStep, StepStatus } from "../../api";
import { Badge, type BadgeTone } from "../ui";

export interface TraceStepCardProps {
  readonly step: InvestigationStep;
  readonly index: number;
  readonly isSelected: boolean;
  readonly isVisited: boolean;
  readonly onSelect: () => void;
}

function stepStatusMeta(status: StepStatus): {
  tone: BadgeTone;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case "completed":
      return { tone: "verified", icon: CheckCircle2 };
    case "failed":
      return { tone: "danger", icon: AlertCircle };
    case "skipped":
      return { tone: "warning", icon: SkipForward };
    case "started":
      return { tone: "brand", icon: Clock };
  }
}

export function TraceStepCard({
  step,
  index,
  isSelected,
  isVisited,
  onSelect,
}: TraceStepCardProps) {
  const meta = stepStatusMeta(step.status);
  const StatusIcon = meta.icon;
  const input = step.input_summary;
  const artifactKind = typeof input.artifact_kind === "string" ? input.artifact_kind : null;
  const priorityScore =
    typeof input.priority_score === "number" && Number.isFinite(input.priority_score)
      ? input.priority_score
      : null;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={isSelected ? "step" : undefined}
      className={`transition-ui flex w-full flex-col gap-2 rounded-[var(--radius-card-lg)] border p-3.5 text-left ${
        isSelected
          ? "border-border-active bg-elevated/80"
          : isVisited
            ? "border-border-subtle bg-surface-2/60 hover:border-border-strong"
            : "border-border-subtle bg-surface-1 hover:border-border-strong hover:bg-surface-2/40"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-technical text-xs font-semibold text-brand">
            #{step.sequence}
          </span>
          <Badge tone={meta.tone} mono>
            <StatusIcon className="h-3 w-3" aria-hidden="true" />
            {step.status}
          </Badge>
        </div>
        {priorityScore !== null ? (
          <Badge tone="neutral" mono>
            score: {priorityScore.toFixed(2)}
          </Badge>
        ) : null}
      </div>

      <p className="text-sm font-medium leading-5 text-text-primary">{step.name}</p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-technical text-[11px] text-text-muted">
        <span>step {index + 1}</span>
        {step.tool_name ? <span>tool: {step.tool_name}</span> : null}
        {artifactKind ? <span>kind: {artifactKind}</span> : null}
        <span>ev: {step.evidence_ids_produced.length}</span>
      </div>
    </button>
  );
}
