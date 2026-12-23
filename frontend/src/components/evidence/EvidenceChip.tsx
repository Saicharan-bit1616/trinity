import { useInvestigation } from "../../state";
import type { BadgeTone } from "../ui";

export interface EvidenceChipProps {
  readonly evidenceId: string;
  readonly scenarioId?: string;
  readonly tone?: BadgeTone;
  readonly className?: string;
}

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral:
    "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active hover:text-text-primary",
  brand: "border-brand/35 bg-brand/10 text-brand hover:border-brand/60 hover:bg-brand/20",
  verified:
    "border-verified/35 bg-verified/10 text-verified hover:border-verified/60 hover:bg-verified/20",
  warning:
    "border-warning/35 bg-warning/10 text-warning hover:border-warning/60 hover:bg-warning/20",
  danger:
    "border-danger/35 bg-danger/10 text-danger hover:border-danger/60 hover:bg-danger/20",
};

/**
 * Clickable evidence identifier badge that opens the global EvidenceDetailDrawer
 * for the corresponding real evidence record in the active scenario.
 */
export function EvidenceChip({
  evidenceId,
  scenarioId,
  tone = "brand",
  className = "",
}: EvidenceChipProps) {
  const { openEvidence } = useInvestigation();

  return (
    <button
      type="button"
      onClick={() => openEvidence(evidenceId, scenarioId)}
      aria-label={`Inspect evidence ${evidenceId}`}
      className={`transition-ui inline-flex items-center rounded-full border px-2.5 py-0.5 font-technical text-xs font-medium leading-5 ${TONE_CLASS[tone]} ${className}`.trim()}
    >
      {evidenceId}
    </button>
  );
}
