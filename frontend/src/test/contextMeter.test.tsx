import { StrictMode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { ContextMeter } from "../components/metrics/ContextMeter";
import { InvestigationMetricsDashboard } from "../components/metrics/InvestigationMetricsDashboard";
import type { InvestigationOutcome } from "../api";

const SAMPLE_ITEMS = [
  { id: "read_signal", label: "Read Signal", value: 1, color: "#3F6B4B" },
  { id: "read_logs", label: "Read Logs", value: 2, color: "#B44E2B" },
  { id: "read_metrics", label: "Read Metrics", value: 2, color: "#8F6419" },
];

const SAMPLE_OUTCOME: InvestigationOutcome = {
  bundle_id: "syn-auth",
  detection: {
    status: "confirmed_incident",
    severity: "high",
    primary_domain: "auth_permission",
    candidate_domains: ["auth_permission"],
    affected_components: ["archive_writer"],
    anomaly_evidence_ids: ["ev-1"],
    healthy_evidence_ids: [],
    rationale: "IAM denial observed.",
    confidence: 0.85,
  },
  termination_reason: "no_more_actions",
  termination_rationale: "Completed.",
  confidence_rationale: "Heuristic score.",
  resource_usage: {
    steps_executed: 3,
    tool_calls_executed: 3,
    artifacts_inspected: 2,
    artifacts_available: 3,
    evidence_recorded: 3,
    elapsed_ms: 18.4,
  },
  timeline: [],
  causal_links: [],
  blast_radius: {
    directly_affected_components: ["archive_writer"],
    observed_downstream_components: [],
    potentially_affected_components: [],
    propagation_paths: [],
    supporting_evidence_ids: ["ev-1"],
    confidence: 0.7,
    summary: "Localized.",
  },
  counterfactuals: [],
  report: {
    schema_version: "1.0",
    report_id: "rep-cm-1",
    signal: {
      signal_id: "sig-1",
      title: "403 spike",
      summary: "Access denied",
      severity: "high",
      incident_class: "auth_permission",
      detected_at: "2026-11-13T14:00:00Z",
      received_at: "2026-11-13T14:00:01Z",
      affected_components: ["archive_writer"],
      source: {
        source_kind: "alert",
        source_name: "alert",
        location: "signal.json",
        record_id: null,
        line_start: null,
        line_end: null,
        time_range_start: null,
        time_range_end: null,
        content_hash: null,
      },
      tags: [],
      raw_metadata: {},
      trust_level: "untrusted",
    },
    diagnosis: {
      diagnosis_id: "diag-1",
      status: "confirmed_likely",
      summary: "Missing permission.",
      root_cause_statement: "IAM denied.",
      primary_hypothesis_id: "h-1",
      alternative_hypothesis_ids: [],
      supporting_evidence_ids: ["ev-1"],
      contradicting_evidence_ids: [],
      causal_chain: [],
      uncertainty: {
        confidence: 0.85,
        data_gaps: [],
        assumptions: [],
        limitations: [],
        competing_explanations_remain: false,
        notes: "",
      },
      diagnosed_at: "2026-11-13T14:01:00Z",
    },
    hypotheses: [],
    evidence: [
      {
        evidence_id: "ev-0",
        summary: "Alert ingested",
        content: "403",
        observed_at: "2026-11-13T14:00:00Z",
        recorded_at: "2026-11-13T14:00:01Z",
        redaction_applied: false,
        redaction_events: [],
        tags: [],
        metadata: {},
        provenance: {
          connector_name: "alert",
          source: {
            source_kind: "alert",
            source_name: "alert",
            location: "signal.json",
            record_id: null,
            line_start: null,
            line_end: null,
            time_range_start: null,
            time_range_end: null,
            content_hash: null,
          },
          collected_at: "2026-11-13T14:00:01Z",
          read_only: true,
          trust_level: "untrusted",
          redacted: false,
          redaction_count: 0,
          retrieval_query_hash: null,
          raw_sha256: null,
        },
        content_sha256: "a".repeat(64),
        trust_level: "untrusted",
      },
      {
        evidence_id: "ev-1",
        summary: "AccessDenied log",
        content: "403",
        observed_at: "2026-11-13T14:00:05Z",
        recorded_at: "2026-11-13T14:00:06Z",
        redaction_applied: false,
        redaction_events: [],
        tags: [],
        metadata: {},
        provenance: {
          connector_name: "logs",
          source: {
            source_kind: "logs",
            source_name: "app.log",
            location: "logs/app.log",
            record_id: null,
            line_start: null,
            line_end: null,
            time_range_start: null,
            time_range_end: null,
            content_hash: null,
          },
          collected_at: "2026-11-13T14:00:06Z",
          read_only: true,
          trust_level: "untrusted",
          redacted: false,
          redaction_count: 0,
          retrieval_query_hash: null,
          raw_sha256: null,
        },
        content_sha256: "b".repeat(64),
        trust_level: "untrusted",
      },
      {
        evidence_id: "ev-2",
        summary: "Error rate 100%",
        content: "err=1",
        observed_at: "2026-11-13T14:00:10Z",
        recorded_at: "2026-11-13T14:00:11Z",
        redaction_applied: false,
        redaction_events: [],
        tags: [],
        metadata: {},
        provenance: {
          connector_name: "metrics",
          source: {
            source_kind: "metrics",
            source_name: "metrics.json",
            location: "metrics/metrics.json",
            record_id: null,
            line_start: null,
            line_end: null,
            time_range_start: null,
            time_range_end: null,
            content_hash: null,
          },
          collected_at: "2026-11-13T14:00:11Z",
          read_only: true,
          trust_level: "untrusted",
          redacted: false,
          redaction_count: 0,
          retrieval_query_hash: null,
          raw_sha256: null,
        },
        content_sha256: "c".repeat(64),
        trust_level: "untrusted",
      },
    ],
    steps: [],
    trace_id: "tr-cm-1",
    generated_at: "2026-11-13T14:01:00Z",
    limitations: [],
    recommended_next_checks: [],
    reproducibility_digest: "d".repeat(64),
  },
  trace: {
    trace_id: "tr-cm-1",
    signal_id: "sig-1",
    started_at: "2026-11-13T14:00:00Z",
    completed_at: "2026-11-13T14:00:18Z",
    reproducibility: {
      schema_version: "1.0",
      framework_version: "0.3.0",
      strategy_name: "adaptive",
      strategy_version: "0.3.0",
      random_seed: 0,
      config_snapshot: {
        budget: {
          max_steps: 16,
          max_tool_calls: 20,
          max_seconds: 15,
        },
      },
      config_sha256: "e".repeat(64),
      environment_fingerprint: {},
    },
    steps: [
      {
        step_id: "s1",
        sequence: 0,
        name: "Ingest incident signal",
        objective: "Read signal",
        status: "completed",
        started_at: "2026-11-13T14:00:00Z",
        completed_at: "2026-11-13T14:00:01Z",
        tool_name: "read_signal",
        connector_name: "alert",
        read_only: true,
        input_summary: {},
        input_sha256: "1".repeat(64),
        output_summary: "",
        output_sha256: "2".repeat(64),
        evidence_ids_produced: ["ev-0"],
        evidence_ids_cited: [],
        hypothesis_ids_affected: [],
        error_message: null,
      },
      {
        step_id: "s2",
        sequence: 1,
        name: "Inspect logs",
        objective: "Read logs",
        status: "completed",
        started_at: "2026-11-13T14:00:02Z",
        completed_at: "2026-11-13T14:00:05Z",
        tool_name: "read_logs",
        connector_name: "logs",
        read_only: true,
        input_summary: {},
        input_sha256: "3".repeat(64),
        output_summary: "",
        output_sha256: "4".repeat(64),
        evidence_ids_produced: ["ev-1"],
        evidence_ids_cited: [],
        hypothesis_ids_affected: [],
        error_message: null,
      },
      {
        step_id: "s3",
        sequence: 2,
        name: "Inspect metrics",
        objective: "Read metrics",
        status: "completed",
        started_at: "2026-11-13T14:00:06Z",
        completed_at: "2026-11-13T14:00:10Z",
        tool_name: "read_metrics",
        connector_name: "metrics",
        read_only: true,
        input_summary: {},
        input_sha256: "5".repeat(64),
        output_summary: "",
        output_sha256: "6".repeat(64),
        evidence_ids_produced: ["ev-2"],
        evidence_ids_cited: [],
        hypothesis_ids_affected: [],
        error_message: null,
      },
    ],
    tool_invocations: [],
    events: [],
    evidence_ids: ["ev-0", "ev-1", "ev-2"],
  },
};

describe("ContextMeter component", () => {
  it("expands on click, pins and clears selection, closes on Escape, and restores focus under StrictMode", async () => {
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    const user = userEvent.setup();

    render(
      <StrictMode>
        <ContextMeter
          items={SAMPLE_ITEMS}
          limit={16}
          label="Step Budget"
          unit="steps"
          defaultOpen={false}
          showRemaining
          onSelect={onSelect}
          onOpenChange={onOpenChange}
        />
      </StrictMode>,
    );

    const trigger = screen.getByRole("button", { name: /Step Budget/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("5 steps")).toBeInTheDocument();
    expect(screen.getByText("11 steps remaining")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Step Budget breakdown/i })).not.toBeInTheDocument();

    // Open breakdown
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(onOpenChange).toHaveBeenCalledWith(true);

    const panel = screen.getByRole("region", { name: /Step Budget breakdown/i });
    const logsBtn = within(panel).getByRole("button", { name: /Read Logs/i });
    await user.click(logsBtn);
    expect(logsBtn).toHaveAttribute("aria-pressed", "true");
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: "read_logs" }));

    // Clear selection button
    await user.click(within(panel).getByRole("button", { name: "Clear selection" }));
    expect(logsBtn).toHaveAttribute("aria-pressed", "false");
    expect(onSelect).toHaveBeenLastCalledWith(null);

    // Escape closes and restores focus to trigger
    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("handles empty items, zero limit, and over-limit values safely", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ContextMeter items={[]} limit={0} label="Empty Meter" defaultOpen />,
    );

    expect(screen.getByText("No recorded items in this breakdown.")).toBeInTheDocument();
    expect(screen.getByText("(no bound configured)")).toBeInTheDocument();

    rerender(
      <ContextMeter
        items={[
          { id: "a", label: "Alpha", value: 12 },
          { id: "b", label: "Beta", value: 8 },
        ]}
        limit={10}
        label="Over Meter"
        unit="steps"
        defaultOpen
        showRemaining
      />,
    );

    expect(screen.getByText("200%")).toBeInTheDocument();
    expect(screen.getByText("Over limit by 10 steps")).toBeInTheDocument();
    expect(screen.getByText("Over configured limit")).toBeInTheDocument();

    // Toggling closed works cleanly
    await user.click(screen.getByRole("button", { name: /Over Meter/i }));
    expect(screen.getByRole("button", { name: /Over Meter/i })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});

describe("InvestigationMetricsDashboard ContextMeter integration", () => {
  it("renders both real ContextMeters and synchronizes artifact category selection with EvidenceDistributionChart", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <InvestigationMetricsDashboard scenarioId="auth_permission_failure" outcome={SAMPLE_OUTCOME} />
      </MemoryRouter>,
    );

    const stepTrigger = screen.getByRole("button", { name: /Step Budget by Operation/i });
    expect(within(stepTrigger).getByText("3 steps")).toBeInTheDocument();
    expect(within(stepTrigger).getByText("13 steps remaining")).toBeInTheDocument();

    const artTrigger = screen.getByRole("button", { name: /Artifact Evidence Coverage/i });
    // Excludes initiating alert signal (3 total evidence -> 2 artifact evidence vs 3 available)
    expect(within(artTrigger).getByText("2 artifacts")).toBeInTheDocument();
    expect(within(artTrigger).getByText("1 artifact remaining")).toBeInTheDocument();

    await user.click(artTrigger);
    const panel = screen.getByRole("region", { name: /Artifact Evidence Coverage breakdown/i });
    await user.click(within(panel).getByRole("button", { name: /logs/i }));

    expect(screen.getByText("Filtered: logs")).toBeInTheDocument();
  });
});
