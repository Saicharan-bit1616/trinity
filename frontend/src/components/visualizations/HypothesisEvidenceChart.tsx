import { useMemo } from "react";
import { Scale } from "lucide-react";

import type { Hypothesis } from "../../api";
import { Badge, Card } from "../ui";

export interface HypothesisEvidenceChartProps {
  readonly hypotheses: readonly Hypothesis[];
  readonly selectedHypothesisId?: string | null;
  readonly onSelectHypothesis?: (hypothesisId: string | null) => void;
}

/**
 * Stacked horizontal bar chart showing real counts of supporting, refuting, and
 * inconclusive evidence linked to each competing hypothesis.
 */
export function HypothesisEvidenceChart({
  hypotheses,
  selectedHypothesisId = null,
  onSelectHypothesis,
}: HypothesisEvidenceChartProps) {
  const rows = useMemo(() => {
    return hypotheses.map((h) => {
      const supporting = h.supporting_evidence_ids.length;
      const refuting = h.refuting_evidence_ids.length;
      const inconclusive = h.inconclusive_evidence_ids.length;
      return {
        id: h.hypothesis_id,
        statement: h.statement,
        status: h.status,
        supporting,
        refuting,
        inconclusive,
        total: supporting + refuting + inconclusive,
      };
    });
  }, [hypotheses]);

  const maxTotal = useMemo(
    () => Math.max(...rows.map((r) => r.total), 1),
    [rows],
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            Evidence Balance Across Competing Explanations
          </h2>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            Shows how many recorded evidence items support, challenge, or remain inconclusive for
            each hypothesis. More links does not automatically prove causation.
            {onSelectHypothesis ? " Click a candidate to focus its details." : ""}
          </p>
        </div>
        <Badge tone="neutral" mono>
          <Scale className="h-3 w-3" aria-hidden="true" />
          {rows.length} candidate{rows.length === 1 ? "" : "s"}
        </Badge>
      </div>

      <div className="flex flex-col gap-3" role="list" aria-label="Hypothesis evidence balance chart">
        {rows.map((row) => {
          const supportW = (row.supporting / maxTotal) * 100;
          const refutingW = (row.refuting / maxTotal) * 100;
          const inconcW = (row.inconclusive / maxTotal) * 100;
          const isSelected = selectedHypothesisId === row.id;

          const inner = (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <span className={`font-technical font-medium ${isSelected ? "text-brand" : "text-text-primary"}`}>
                    {row.id}
                  </span>
                  <span className="ml-2 hidden text-text-muted sm:inline">
                    {row.statement.length > 72 ? `${row.statement.slice(0, 72)}…` : row.statement}
                  </span>
                </div>
                <span className="font-technical text-[11px] text-text-secondary">
                  <span className="text-verified">{row.supporting}S</span>
                  {" · "}
                  <span className="text-danger">{row.refuting}R</span>
                  {" · "}
                  <span className="text-warning">{row.inconclusive}I</span>
                </span>
              </div>

              <div
                role="img"
                aria-label={`${row.id}: ${row.supporting} supporting, ${row.refuting} refuting, ${row.inconclusive} inconclusive evidence items`}
                className="flex h-4 w-full overflow-hidden rounded-[2px] bg-surface-2 ring-1 ring-border-subtle"
              >
                {row.supporting > 0 ? (
                  <div
                    title={`${row.supporting} supporting`}
                    style={{ width: `${supportW}%` }}
                    className="h-full bg-verified/80 transition-all duration-300"
                  />
                ) : null}
                {row.refuting > 0 ? (
                  <div
                    title={`${row.refuting} refuting`}
                    style={{ width: `${refutingW}%` }}
                    className="h-full bg-danger/80 transition-all duration-300"
                  />
                ) : null}
                {row.inconclusive > 0 ? (
                  <div
                    title={`${row.inconclusive} inconclusive`}
                    style={{ width: `${inconcW}%` }}
                    className="h-full bg-warning/80 transition-all duration-300"
                  />
                ) : null}
              </div>
            </>
          );

          return (
            <div key={row.id} role="listitem">
              {onSelectHypothesis ? (
                <button
                  type="button"
                  aria-pressed={isSelected}
                  data-cursor-label="Inspect"
                  onClick={() => onSelectHypothesis(isSelected ? null : row.id)}
                  className={`cursor-target transition-ui flex w-full flex-col gap-1.5 rounded-[var(--radius-control)] p-1.5 text-left ${
                    isSelected ? "bg-brand/8 ring-1 ring-brand/45" : "hover:bg-surface-2/80"
                  }`}
                >
                  {inner}
                </button>
              ) : (
                <div className="flex flex-col gap-1.5">{inner}</div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4 border-t border-border-subtle pt-2.5 text-[11px] text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-verified/80" aria-hidden="true" />
          Supporting (S)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-danger/80" aria-hidden="true" />
          Refuting (R)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-warning/80" aria-hidden="true" />
          Inconclusive (I)
        </span>
      </div>
    </Card>
  );
}
