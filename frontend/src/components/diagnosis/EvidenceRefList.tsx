import { EvidenceChip } from "../evidence";
import type { BadgeTone } from "../ui";

export interface EvidenceRefListProps {
  readonly ids: readonly string[];
  readonly scenarioId: string;
  readonly evidenceIdSet: ReadonlySet<string>;
  readonly tone?: BadgeTone;
  readonly emptyText?: string;
}

/**
 * Renders clickable EvidenceChip links for IDs present in the active ledger,
 * and non-clickable unavailable badges for dangling/missing IDs.
 */
export function EvidenceRefList({
  ids,
  scenarioId,
  evidenceIdSet,
  tone = "brand",
  emptyText = "None recorded",
}: EvidenceRefListProps) {
  if (ids.length === 0) {
    return <span className="text-xs text-text-muted">{emptyText}</span>;
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {ids.map((id) =>
        evidenceIdSet.has(id) ? (
          <EvidenceChip key={id} evidenceId={id} scenarioId={scenarioId} tone={tone} />
        ) : (
          <span
            key={id}
            aria-label={`Evidence ${id} unavailable`}
            className="inline-flex items-center rounded-full border border-dashed border-border-strong bg-surface-2/60 px-2.5 py-0.5 font-technical text-xs text-text-muted"
          >
            {id} (unavailable)
          </span>
        ),
      )}
    </div>
  );
}
