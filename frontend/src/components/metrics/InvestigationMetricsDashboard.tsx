import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Info } from "lucide-react";

import type { InvestigationOutcome } from "../../api";
import { deriveConfidenceBand, formatDurationMs, formatIdentifierLabel } from "../../lib";
import { ContextMeter, type ContextMeterItem } from "./ContextMeter";
import { Badge, buttonClassName, Card } from "../ui";
import {
  CounterfactualMatrix,
  EvidenceDistributionChart,
  ExecutionStepsChart,
  HypothesisEvidenceChart,
  MetricSnapshotChart,
} from "../visualizations";

export interface InvestigationMetricsDashboardProps {
  readonly scenarioId: string;
  readonly outcome: InvestigationOutcome;
}

interface MetricCell {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly note: string;
  readonly tone?: "neutral" | "verified" | "brand" | "warning" | "danger";
  readonly detail: string;
  readonly href?: string;
}

function toneTextClass(tone: MetricCell["tone"]): string {
  switch (tone) {
    case "verified":
      return "text-verified";
    case "brand":
      return "text-brand";
    case "warning":
      return "text-warning";
    case "danger":
      return "text-danger";
    default:
      return "text-text-primary";
  }
}

function readBudgetNumber(
  snapshot: Readonly<Record<string, unknown>> | undefined,
  key: string,
): number | null {
  if (!snapshot) {
    return null;
  }
  const budgetObj = snapshot["budget"];
  if (typeof budgetObj === "object" && budgetObj !== null && !Array.isArray(budgetObj)) {
    const raw = (budgetObj as Record<string, unknown>)[key];
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw;
    }
  }
  const direct = snapshot[key];
  if (typeof direct === "number" && Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  return null;
}

export function InvestigationMetricsDashboard({
  scenarioId,
  outcome,
}: InvestigationMetricsDashboardProps) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [selectedBudgetTool, setSelectedBudgetTool] = useState<string | null>(null);
  const [selectedSourceKind, setSelectedSourceKind] = useState<string | null>(null);
  const { report, detection, resource_usage: usage, blast_radius: blast, trace, counterfactuals } =
    outcome;

  const base = `/investigate/${encodeURIComponent(scenarioId)}`;

  const maxSteps = readBudgetNumber(trace.reproducibility.config_snapshot, "max_steps");
  const maxTools = readBudgetNumber(trace.reproducibility.config_snapshot, "max_tool_calls");

  // Real ContextMeter 1: Investigation Steps vs Configured Step Budget (grouped by real tool_name)
  const stepBudgetItems = useMemo<readonly ContextMeterItem[]>(() => {
    const palette = ["#3F6B4B", "#B44E2B", "#8F6419", "#5C5850", "#963F22", "#A83B35"];
    const counts = new Map<string, number>();
    for (const step of trace.steps) {
      const key = step.tool_name?.trim() || "unattributed_step";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tool, count], idx) => ({
        id: tool,
        label: formatIdentifierLabel(tool),
        value: count,
        color: palette[idx % palette.length],
      }));
  }, [trace.steps]);

  // Real ContextMeter 2: Evidence Records by Source Kind against genuine artifact+signal upper bound?
  // Note: Evidence records include the initiating signal (1) + inspected bundle artifacts,
  // so we use artifacts_available + 1 only when signal is present? No — keep strictly honest:
  // use resource_usage.artifacts_available as the real denominator ONLY for artifact-backed records!
  const artifactCoverageItems = useMemo<readonly ContextMeterItem[]>(() => {
    const palette = ["#3F6B4B", "#B44E2B", "#8F6419", "#5C5850", "#963F22", "#A83B35"];
    const counts = new Map<string, number>();
    for (const ev of report.evidence) {
      const kind = ev.provenance.source.source_kind;
      if (kind === "alert") continue;
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([kind, count], idx) => ({
        id: kind,
        label: formatIdentifierLabel(kind),
        value: count,
        color: palette[idx % palette.length],
      }));
  }, [report.evidence]);

  const metrics = useMemo<readonly MetricCell[]>(() => {
    const hypotheses = report.hypotheses;
    const eliminatedCount = hypotheses.filter((h) => h.status === "refuted").length;
    const inconclusiveCount = hypotheses.filter((h) => h.status === "inconclusive").length;
    const conf = report.diagnosis.uncertainty.confidence;
    const validConf = typeof conf === "number" && Number.isFinite(conf);
    const band = validConf ? deriveConfidenceBand(conf) : null;

    const directCount = blast.directly_affected_components.length;
    const downstreamCount = blast.observed_downstream_components.length;
    const potentialCount = blast.potentially_affected_components.length;

    return [
      {
        key: "severity",
        label: "Incident severity",
        value: detection.severity,
        note: `Domain: ${formatIdentifierLabel(detection.primary_domain)}`,
        tone:
          detection.severity === "critical" || detection.severity === "high"
            ? "danger"
            : detection.severity === "medium"
              ? "warning"
              : "neutral",
        detail: `Classified by the deterministic detector as '${detection.status}'. ${detection.rationale}`,
        href: `${base}/diagnosis`,
      },
      {
        key: "evidence",
        label: "Evidence collected",
        value: String(usage.evidence_recorded),
        unit: "records",
        note: `${usage.artifacts_inspected} / ${usage.artifacts_available} artifacts inspected`,
        tone: usage.evidence_recorded > 0 ? "verified" : "warning",
        detail: `Total provenance-backed records stored in the append-only Evidence Ledger during this run (${report.evidence.filter((e) => e.redaction_applied).length} redacted).`,
        href: `${base}/evidence`,
      },
      {
        key: "hypotheses",
        label: "Hypotheses generated",
        value: String(hypotheses.length),
        unit: "candidates",
        note: `${new Set(hypotheses.map((h) => h.category)).size} failure categories`,
        tone: "neutral",
        detail:
          "Candidate root causes evaluated simultaneously so alternative explanations are not ignored after the first matching signal.",
        href: `${base}/hypotheses`,
      },
      {
        key: "eliminated",
        label: "Eliminated / weakened",
        value: String(eliminatedCount),
        unit: `refuted (${inconclusiveCount} inconcl.)`,
        note:
          hypotheses.length > 0
            ? `${hypotheses.filter((h) => h.status === "supported").length} supported remaining`
            : "No hypotheses generated",
        tone: eliminatedCount > 0 ? "verified" : "warning",
        detail:
          "Count of competing hypotheses marked 'refuted' by contradicting evidence. Inconclusive counts remain unresolved rather than hidden.",
        href: `${base}/hypotheses`,
      },
      {
        key: "steps",
        label: "Investigation steps",
        value: String(usage.steps_executed),
        unit: "steps",
        note: `${usage.tool_calls_executed} read-only tool calls`,
        tone: "brand",
        detail: `Synchronous bounded execution completed in ${formatDurationMs(usage.elapsed_ms)}. Termination reason: ${outcome.termination_reason}.`,
        href: `${base}/workflow`,
      },
      {
        key: "components",
        label: "Components affected",
        value: String(directCount),
        unit: "direct",
        note: `${downstreamCount} downstream · ${potentialCount} potential (unconfirmed)`,
        tone: directCount > 0 ? "danger" : "neutral",
        detail:
          "Only directly observed components are confirmed affected. Potentially exposed components represent unconfirmed dependency risk.",
        href: `${base}/diagnosis`,
      },
      {
        key: "confidence",
        label: "Leading heuristic score",
        value: validConf ? conf.toFixed(2) : "n/a",
        unit: band ? `(${band})` : undefined,
        note: "Not a calibrated probability",
        tone:
          report.diagnosis.status === "insufficient_evidence" ||
          report.diagnosis.status === "inconclusive"
            ? "warning"
            : "brand",
        detail:
          outcome.confidence_rationale ||
          "Bounded heuristic score in [0.05, 0.92] measuring relative evidentiary support — not a calibrated probability.",
        href: `${base}/diagnosis`,
      },
      {
        key: "budget",
        label: "Budget consumed",
        value: maxSteps ? `${usage.steps_executed} / ${maxSteps}` : `${usage.steps_executed}`,
        unit: maxSteps ? "steps" : "steps (limit unavailable)",
        note: maxTools
          ? `Tools: ${usage.tool_calls_executed} / ${maxTools} · ${formatDurationMs(usage.elapsed_ms)}`
          : `Tools: ${usage.tool_calls_executed} · ${formatDurationMs(usage.elapsed_ms)}`,
        tone: "neutral",
        detail:
          "Actual engine resources consumed compared against the configured snapshot budget. Missing limits mean the trace snapshot did not declare a positive bound.",
        href: `${base}/progress`,
      },
    ];
  }, [base, blast, detection, maxSteps, maxTools, outcome, report, usage]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
            Real Engine Analytics · Single Investigation Run
          </p>
          <h2 className="font-editorial mt-1 text-2xl font-normal tracking-[-0.015em] text-text-primary">
            Investigation Metrics Dashboard
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-text-secondary">
            Every figure below is computed directly from the completed backend response. TRACEFORGE
            does not display synthetic trends, MTTR savings, or historical benchmarks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral" mono>
            {report.report_id}
          </Badge>
          <Link to={`${base}/workflow`} className={buttonClassName("secondary", "sm")}>
            Open Workflow
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Hairline-divided KPI ledger (no generic shadowed card soup) */}
      <section aria-label="Investigation metrics summary">
        <div className="grid grid-cols-1 gap-px border border-border-subtle bg-border-subtle sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map((cell) => {
            const expanded = expandedKey === cell.key;
            return (
              <div key={cell.key} className="flex flex-col justify-between bg-surface-1 p-4">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                    {cell.label}
                  </span>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={`Explain metric ${cell.label}`}
                    data-cursor-label="Inspect"
                    onClick={() => setExpandedKey(expanded ? null : cell.key)}
                    className="cursor-target transition-ui text-text-muted hover:text-brand"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
                  <span className={`font-technical text-xl font-semibold ${toneTextClass(cell.tone)}`}>
                    {cell.value}
                  </span>
                  {cell.unit ? (
                    <span className="font-technical text-[11px] text-text-muted">{cell.unit}</span>
                  ) : null}
                </div>

                <p className="mt-1 text-xs leading-5 text-text-secondary">{cell.note}</p>

                {expanded ? (
                  <p className="mt-2.5 border-t border-border-subtle pt-2 text-[11px] leading-5 text-text-muted">
                    {cell.detail}
                  </p>
                ) : null}

                {cell.href ? (
                  <Link
                    to={cell.href}
                    className="transition-ui mt-3 inline-flex items-center gap-1 font-technical text-[11px] text-brand hover:underline"
                  >
                    Inspect source
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Expandable ContextMeter dials tied to real backend budgets & capacities */}
      <section
        aria-label="Resource and coverage capacity meters"
        className="rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-2/60 p-5"
      >
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
              Capacity &amp; Budget Breakdown · Interactive Dials
            </p>
            <h3 className="font-editorial mt-1 text-xl font-normal tracking-[-0.015em] text-text-primary">
              Configured Limits vs Actual Consumption
            </h3>
          </div>
          {selectedSourceKind ? (
            <Badge tone="brand" mono>
              Filtered: {formatIdentifierLabel(selectedSourceKind)}
            </Badge>
          ) : selectedBudgetTool ? (
            <Badge tone="brand" mono>
              Highlighted op: {formatIdentifierLabel(selectedBudgetTool)}
            </Badge>
          ) : null}
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <ContextMeter
              key={`budget-${scenarioId}-${report.report_id}`}
              items={stepBudgetItems}
              limit={maxSteps ?? 0}
              label="Step Budget by Operation"
              unit="steps"
              surfaceColor="#FFFFFF"
              color="#211F1B"
              radius={16}
              width="100%"
              segments={48}
              duration={360}
              defaultOpen={false}
              showRemaining={maxSteps !== null}
              selectedId={selectedBudgetTool}
              emptyMessage="No recorded investigation steps in trace."
              onSelect={(item) => setSelectedBudgetTool(item?.id ?? null)}
            />
            <p className="text-[11px] leading-5 text-text-muted">
              Source: <span className="font-technical">trace.steps[].tool_name</span> vs{" "}
              <span className="font-technical">config_snapshot.budget.max_steps</span>
              {maxSteps !== null ? ` (${maxSteps})` : " (not declared)"}.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <ContextMeter
              key={`artifacts-${scenarioId}-${report.report_id}`}
              items={artifactCoverageItems}
              limit={usage.artifacts_available}
              label="Artifact Evidence Coverage"
              unit="artifacts"
              surfaceColor="#FFFFFF"
              color="#211F1B"
              radius={16}
              width="100%"
              segments={48}
              duration={360}
              defaultOpen={false}
              showRemaining={usage.artifacts_available > 0}
              selectedId={selectedSourceKind}
              emptyMessage="No bundle artifact evidence recorded (alert signal excluded)."
              onSelect={(item) => setSelectedSourceKind(item?.id ?? null)}
            />
            <p className="text-[11px] leading-5 text-text-muted">
              Source: <span className="font-technical">report.evidence</span> (excluding initiating{" "}
              <span className="font-technical">alert</span> signal) vs{" "}
              <span className="font-technical">resource_usage.artifacts_available</span> (
              {usage.artifacts_available}). Selecting a category highlights the distribution chart
              below.
            </p>
          </div>
        </div>
      </section>

      {/* Honest disclosures strip */}
      <Card padding="sm" className="bg-surface-2 text-xs leading-5 text-text-secondary">
        <span className="font-semibold text-text-primary">Measurement scope:</span> Confidence is a
        bounded heuristic score (0.05–0.92), not a calibrated probability. Multi-point metric
        time-series are absent in these demo bundles; only timestamped snapshots returned by the
        engine are charted below.
      </Card>

      {/* Reused real-data visualization grid */}
      <div className="grid gap-6 xl:grid-cols-2">
        <EvidenceDistributionChart
          evidence={report.evidence}
          timeline={outcome.timeline}
          selectedSourceKind={selectedSourceKind}
          onSelectSourceKind={setSelectedSourceKind}
        />
        <HypothesisEvidenceChart hypotheses={report.hypotheses} />
      </div>

      <MetricSnapshotChart scenarioId={scenarioId} evidence={report.evidence} />

      <div className="grid gap-6 xl:grid-cols-2">
        <ExecutionStepsChart trace={trace} />
        <CounterfactualMatrix counterfactuals={counterfactuals} />
      </div>
    </div>
  );
}
