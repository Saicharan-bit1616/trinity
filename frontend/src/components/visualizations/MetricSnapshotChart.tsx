import { useMemo } from "react";
import { Activity, Info } from "lucide-react";

import type { Evidence } from "../../api";
import { formatIdentifierLabel, formatUtcTimestamp } from "../../lib";
import { EvidenceChip } from "../evidence";
import { Badge, Card } from "../ui";

export interface MetricSnapshotChartProps {
  readonly scenarioId: string;
  readonly evidence: readonly Evidence[];
}

interface ParsedMetricItem {
  readonly name: string;
  readonly current: number;
  readonly baseline: number | null;
  readonly threshold: number | null;
}

interface ParsedMetricSnapshot {
  readonly evidenceId: string;
  readonly service: string | null;
  readonly timestamp: string | null;
  readonly metrics: readonly ParsedMetricItem[];
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function extractMetricSnapshots(evidence: readonly Evidence[]): readonly ParsedMetricSnapshot[] {
  const snapshots: ParsedMetricSnapshot[] = [];
  for (const item of evidence) {
    if (typeof item.content !== "object" || item.content === null || Array.isArray(item.content)) {
      continue;
    }
    const content = item.content as Record<string, unknown>;
    const rawMetrics = content["metrics"];
    if (!Array.isArray(rawMetrics) || rawMetrics.length === 0) {
      continue;
    }

    const parsed: ParsedMetricItem[] = [];
    for (const entry of rawMetrics) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        continue;
      }
      const m = entry as Record<string, unknown>;
      const name = typeof m["name"] === "string" ? m["name"] : null;
      const current = asFiniteNumber(m["current"]);
      if (!name || current === null) {
        continue;
      }
      parsed.push({
        name,
        current,
        baseline: asFiniteNumber(m["baseline"]),
        threshold: asFiniteNumber(m["threshold"]),
      });
    }

    if (parsed.length > 0) {
      snapshots.push({
        evidenceId: item.evidence_id,
        service: typeof content["service"] === "string" ? content["service"] : null,
        timestamp: typeof content["timestamp"] === "string" ? content["timestamp"] : item.observed_at,
        metrics: parsed,
      });
    }
  }
  return snapshots;
}

function formatMetricValue(value: number): string {
  if (Math.abs(value) >= 1000) {
    return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (Number.isInteger(value)) {
    return String(value);
  }
  return value.toFixed(2);
}

/**
 * Renders single-snapshot metric comparisons (current vs baseline vs threshold)
 * extracted directly from real metric evidence payloads. Never fabricates a
 * multi-point time series when the bundle supplies only one snapshot.
 */
export function MetricSnapshotChart({ scenarioId, evidence }: MetricSnapshotChartProps) {
  const snapshots = useMemo(() => extractMetricSnapshots(evidence), [evidence]);

  if (snapshots.length === 0) {
    return (
      <Card padding="sm" className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-text-muted" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">Metric Observations</h3>
        </div>
        <p className="text-xs leading-5 text-text-muted">
          No numeric metric snapshot was supplied in this incident bundle, so no metric chart is
          rendered. TRACEFORGE never fabricates missing telemetry.
        </p>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">
            Metric Snapshot Comparison
          </h3>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            Compares observed values against any supplied baseline and alert threshold.
          </p>
        </div>
        <Badge tone="neutral" mono>
          <Info className="h-3 w-3" aria-hidden="true" />
          Single snapshot
        </Badge>
      </div>

      <p className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/50 px-3 py-2 text-[11px] leading-5 text-text-muted">
        This bundle contains a timestamped snapshot rather than a multi-point time series. Missing
        baseline or threshold markers mean the bundle did not provide them — not zero.
      </p>

      <div className="flex flex-col gap-5">
        {snapshots.map((snapshot) => (
          <div key={snapshot.evidenceId} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {snapshot.service ? (
                  <Badge tone="brand" mono>
                    service: {snapshot.service}
                  </Badge>
                ) : null}
                <EvidenceChip
                  evidenceId={snapshot.evidenceId}
                  scenarioId={scenarioId}
                  tone="verified"
                />
              </div>
              <span className="font-technical text-text-muted">
                {snapshot.timestamp ? formatUtcTimestamp(snapshot.timestamp) : "Timestamp unavailable"}
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {snapshot.metrics.map((metric) => {
                const maxVal = Math.max(
                  Math.abs(metric.current),
                  metric.baseline !== null ? Math.abs(metric.baseline) : 0,
                  metric.threshold !== null ? Math.abs(metric.threshold) : 0,
                  1,
                );
                const currentPct = Math.min(100, (Math.abs(metric.current) / maxVal) * 100);
                const baselinePct =
                  metric.baseline !== null
                    ? Math.min(100, (Math.abs(metric.baseline) / maxVal) * 100)
                    : null;
                const thresholdPct =
                  metric.threshold !== null
                    ? Math.min(100, (Math.abs(metric.threshold) / maxVal) * 100)
                    : null;
                const breached =
                  metric.threshold !== null && metric.current > metric.threshold;

                return (
                  <div
                    key={`${snapshot.evidenceId}-${metric.name}`}
                    className={`flex flex-col gap-2 rounded-[var(--radius-control)] border p-3 ${
                      breached
                        ? "border-danger/40 bg-danger/5"
                        : "border-border-subtle bg-surface-2/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-text-primary">
                        {formatIdentifierLabel(metric.name)}
                      </span>
                      {breached ? (
                        <Badge tone="danger" mono>
                          above threshold
                        </Badge>
                      ) : metric.threshold !== null ? (
                        <Badge tone="verified" mono>
                          within threshold
                        </Badge>
                      ) : (
                        <Badge tone="neutral" mono>
                          no threshold
                        </Badge>
                      )}
                    </div>

                    <div
                      role="img"
                      aria-label={`${formatIdentifierLabel(metric.name)}: current ${formatMetricValue(metric.current)}${
                        metric.baseline !== null ? `, baseline ${formatMetricValue(metric.baseline)}` : ""
                      }${
                        metric.threshold !== null ? `, threshold ${formatMetricValue(metric.threshold)}` : ""
                      }`}
                      className="relative h-5 w-full overflow-hidden rounded bg-surface-1 ring-1 ring-border-subtle"
                    >
                      <div
                        style={{ width: `${currentPct}%` }}
                        className={`h-full transition-all duration-300 ${
                          breached ? "bg-danger/80" : "bg-brand/75"
                        }`}
                      />
                      {baselinePct !== null ? (
                        <span
                          title={`Baseline: ${formatMetricValue(metric.baseline ?? 0)}`}
                          style={{ left: `${baselinePct}%` }}
                          className="absolute inset-y-0 w-0.5 bg-verified"
                        />
                      ) : null}
                      {thresholdPct !== null ? (
                        <span
                          title={`Threshold: ${formatMetricValue(metric.threshold ?? 0)}`}
                          style={{ left: `${Math.min(99.2, thresholdPct)}%` }}
                          className="absolute inset-y-0 w-0.5 bg-warning"
                        />
                      ) : null}
                    </div>

                    <dl className="flex flex-wrap gap-x-4 gap-y-1 font-technical text-[11px] text-text-secondary">
                      <div>
                        <dt className="inline text-text-muted">current: </dt>
                        <dd className={`inline font-medium ${breached ? "text-danger" : "text-text-primary"}`}>
                          {formatMetricValue(metric.current)}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-text-muted">baseline: </dt>
                        <dd className="inline text-verified">
                          {metric.baseline !== null ? formatMetricValue(metric.baseline) : "not provided"}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-text-muted">threshold: </dt>
                        <dd className="inline text-warning">
                          {metric.threshold !== null ? formatMetricValue(metric.threshold) : "not provided"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-4 border-t border-border-subtle pt-2.5 text-[11px] text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-brand/75" aria-hidden="true" />
          Current (normal)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-danger/80" aria-hidden="true" />
          Current (above threshold)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-verified" aria-hidden="true" />
          Baseline
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-warning" aria-hidden="true" />
          Threshold
        </span>
      </div>
    </Card>
  );
}
