import { useMemo } from "react";
import { Activity } from "lucide-react";

import type { InvestigationTrace } from "../../api";
import { formatDurationMs } from "../../lib";
import { Badge, Card } from "../ui";

export interface ExecutionStepsChartProps {
  readonly trace: InvestigationTrace;
}

function durationBetweenMs(startedAt: string, completedAt: string | null): number | null {
  if (!completedAt) {
    return null;
  }
  const s = Date.parse(startedAt);
  const c = Date.parse(completedAt);
  if (Number.isNaN(s) || Number.isNaN(c) || c < s) {
    return null;
  }
  return c - s;
}

function statusBarClass(status: string): string {
  switch (status) {
    case "completed":
      return "bg-verified/80";
    case "failed":
      return "bg-danger/80";
    case "skipped":
      return "bg-warning/80";
    default:
      return "bg-brand/80";
  }
}

/**
 * Horizontal execution sequence chart displaying real step order, status,
 * measured duration (when valid timestamps exist), and evidence yield.
 */
export function ExecutionStepsChart({ trace }: ExecutionStepsChartProps) {
  const rows = useMemo(() => {
    return [...trace.steps]
      .sort((a, b) => a.sequence - b.sequence)
      .map((step) => ({
        stepId: step.step_id,
        sequence: step.sequence,
        name: step.name,
        toolName: step.tool_name ?? "internal",
        status: step.status,
        durationMs: durationBetweenMs(step.started_at, step.completed_at),
        evidenceCount: step.evidence_ids_produced.length,
        hypothesesCount: step.hypothesis_ids_affected.length,
      }));
  }, [trace.steps]);

  const maxYield = useMemo(
    () => Math.max(...rows.map((r) => r.evidenceCount + r.hypothesesCount), 1),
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
            Investigation Execution Breakdown
          </h2>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            Actual read-only steps executed by the engine, showing evidence produced and hypotheses
            updated at each step. Recorded synchronously (not live streaming).
          </p>
        </div>
        <Badge tone="neutral" mono>
          <Activity className="h-3 w-3" aria-hidden="true" />
          {rows.length} step{rows.length === 1 ? "" : "s"}
        </Badge>
      </div>

      <div className="flex flex-col gap-2.5" role="list" aria-label="Investigation steps chart">
        {rows.map((row) => {
          const totalYield = row.evidenceCount + row.hypothesesCount;
          const barPct = totalYield > 0 ? Math.max((totalYield / maxYield) * 100, 12) : 6;
          return (
            <div
              key={row.stepId}
              role="listitem"
              className="grid gap-1.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/40 px-3 py-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-3"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-text-primary">
                  <span className="mr-1.5 font-technical text-text-muted">
                    #{row.sequence + 1}
                  </span>
                  {row.name}
                </p>
                <p className="truncate font-technical text-[11px] text-text-muted">
                  tool: {row.toolName} · {row.status}
                </p>
              </div>

              <div
                role="img"
                aria-label={`Step ${row.sequence + 1} (${row.name}): ${row.evidenceCount} evidence produced, ${row.hypothesesCount} hypotheses updated`}
                className="flex h-3 w-full items-center overflow-hidden rounded-[2px] bg-surface-1 ring-1 ring-border-subtle"
              >
                <div
                  title={`${row.evidenceCount} evidence · ${row.hypothesesCount} hypotheses`}
                  style={{ width: `${barPct}%` }}
                  className={`h-full rounded-[2px] transition-all duration-300 ${statusBarClass(row.status)}`}
                />
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2 font-technical text-[11px] text-text-secondary sm:justify-end">
                <span className="text-verified">{row.evidenceCount} ev</span>
                <span className="text-brand">{row.hypothesesCount} hyp</span>
                <span className="text-text-muted">
                  {row.durationMs !== null ? formatDurationMs(row.durationMs) : "n/a"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
