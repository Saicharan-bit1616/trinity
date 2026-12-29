import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { App } from "../App";
import {
  buildWorkflowGraph,
  getActiveEdgesForStep,
  mapStepToWorkflowNode,
} from "../components/workflow";
import type { InvestigateResponse } from "../api";
import { InvestigationMetricsDashboard } from "../components/metrics/InvestigationMetricsDashboard";
import { BlastRadiusPanel } from "../components/diagnosis/BlastRadiusPanel";
import { InvestigationProvider } from "../state";

const SAMPLE_OUTCOME: InvestigateResponse["outcome"] = {
  bundle_id: "syn-auth",
  detection: {
    status: "confirmed_incident",
    severity: "high",
    primary_domain: "auth_permission",
    candidate_domains: ["auth_permission"],
    affected_components: ["archive_writer"],
    anomaly_evidence_ids: ["ev-001"],
    healthy_evidence_ids: [],
    rationale: "Repeated HTTP 403 denials after IAM policy change.",
    confidence: 0.85,
  },
  termination_reason: "no_more_actions",
  termination_rationale: "All readable artifacts inspected.",
  confidence_rationale: "Heuristic score reflecting 1 supported hypothesis and 1 refuted alternative.",
  resource_usage: {
    steps_executed: 2,
    tool_calls_executed: 2,
    artifacts_inspected: 1,
    artifacts_available: 1,
    evidence_recorded: 2,
    elapsed_ms: 14.5,
  },
  timeline: [
    {
      event_id: "tl-1",
      evidence_id: "ev-001",
      timestamp: "2026-11-13T14:05:00Z",
      phase: "symptom",
      source_kind: "logs",
      domain: "auth_permission",
      summary: "HTTP 403 denied",
      components: ["archive_writer"],
      is_observed_fact: true,
    },
  ],
  causal_links: [],
  blast_radius: {
    directly_affected_components: ["archive_writer"],
    observed_downstream_components: [],
    potentially_affected_components: ["compliance_vault"],
    propagation_paths: [["archive_writer", "compliance_vault"]],
    supporting_evidence_ids: ["ev-001"],
    confidence: 0.72,
    summary: "Direct impact on archive_writer; unconfirmed exposure on compliance_vault.",
  },
  counterfactuals: [
    {
      check_id: "cf-1",
      name: "Temporal Ordering Check",
      status: "passed",
      hypothesis_id: "hyp-auth",
      question: "Did policy change precede errors?",
      finding: "Yes.",
      falsification_criterion: "Errors before change.",
      evidence_ids_checked: ["ev-001"],
      confidence_delta: 0.05,
    },
  ],
  report: {
    schema_version: "1.0",
    report_id: "rep-1",
    signal: {
      signal_id: "sig-1",
      title: "Archive write denials",
      summary: "403 spikes",
      severity: "high",
      incident_class: "auth_permission",
      detected_at: "2026-11-13T14:05:00Z",
      received_at: "2026-11-13T14:05:01Z",
      affected_components: ["archive_writer"],
      source: {
        source_kind: "alert",
        source_name: "alert",
        location: "alert.json",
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
      summary: "IAM policy revoked write role.",
      root_cause_statement: "Missing iam:PutObject permission.",
      primary_hypothesis_id: "hyp-auth",
      alternative_hypothesis_ids: ["hyp-api"],
      supporting_evidence_ids: ["ev-001"],
      contradicting_evidence_ids: [],
      causal_chain: ["Policy diff removed role", "Writer emitted 403"],
      uncertainty: {
        confidence: 0.88,
        data_gaps: [],
        assumptions: ["Policy diff matches deployed IAM state."],
        limitations: ["Read-only bundle analysis."],
        competing_explanations_remain: false,
        notes: "Heuristic score bounded in [0.05, 0.92].",
      },
      diagnosed_at: "2026-11-13T14:06:00Z",
    },
    hypotheses: [
      {
        hypothesis_id: "hyp-auth",
        statement: "IAM permission denial",
        category: "auth_permission",
        status: "supported",
        confidence: 0.88,
        supporting_evidence_ids: ["ev-001"],
        refuting_evidence_ids: [],
        inconclusive_evidence_ids: [],
        competing_with: ["hyp-api"],
        assumptions: [],
        missing_evidence: [],
        uncertainty_notes: "",
        created_at: "2026-11-13T14:05:02Z",
        updated_at: "2026-11-13T14:05:03Z",
      },
      {
        hypothesis_id: "hyp-api",
        statement: "Upstream rate limit",
        category: "api_dependency",
        status: "refuted",
        confidence: 0.1,
        supporting_evidence_ids: [],
        refuting_evidence_ids: ["ev-002"],
        inconclusive_evidence_ids: [],
        competing_with: ["hyp-auth"],
        assumptions: [],
        missing_evidence: [],
        uncertainty_notes: "",
        created_at: "2026-11-13T14:05:02Z",
        updated_at: "2026-11-13T14:05:03Z",
      },
    ],
    evidence: [
      {
        evidence_id: "ev-001",
        summary: "Permission denied log line",
        content: "403 Forbidden",
        observed_at: "2026-11-13T14:05:00Z",
        recorded_at: "2026-11-13T14:05:01Z",
        provenance: {
          connector_name: "bundle",
          source: {
            source_kind: "logs",
            source_name: "writer.log",
            location: "logs/writer.log",
            record_id: null,
            line_start: 1,
            line_end: 1,
            time_range_start: null,
            time_range_end: null,
            content_hash: null,
          },
          collected_at: "2026-11-13T14:05:01Z",
          read_only: true,
          trust_level: "untrusted",
          redacted: false,
          redaction_count: 0,
          retrieval_query_hash: null,
          raw_sha256: null,
        },
        content_sha256: "aaa",
        trust_level: "untrusted",
        tags: [],
        redaction_applied: false,
        redaction_events: [],
        metadata: {},
      },
      {
        evidence_id: "ev-002",
        summary: "Config shows zero 429 limits hit",
        content: { service: "archive_writer" },
        observed_at: null,
        recorded_at: "2026-11-13T14:05:02Z",
        provenance: {
          connector_name: "bundle",
          source: {
            source_kind: "configuration",
            source_name: "cfg.json",
            location: "config/cfg.json",
            record_id: null,
            line_start: null,
            line_end: null,
            time_range_start: null,
            time_range_end: null,
            content_hash: null,
          },
          collected_at: "2026-11-13T14:05:02Z",
          read_only: true,
          trust_level: "untrusted",
          redacted: true,
          redaction_count: 1,
          retrieval_query_hash: null,
          raw_sha256: null,
        },
        content_sha256: "bbb",
        trust_level: "untrusted",
        tags: [],
        redaction_applied: true,
        redaction_events: ["api_key_masked"],
        metadata: {},
      },
    ],
    steps: [],
    trace_id: "tr-1",
    generated_at: "2026-11-13T14:06:00Z",
    limitations: [],
    recommended_next_checks: [],
    reproducibility_digest: null,
  },
  trace: {
    trace_id: "tr-1",
    signal_id: "sig-1",
    started_at: "2026-11-13T14:05:00Z",
    completed_at: "2026-11-13T14:06:00Z",
    reproducibility: {
      schema_version: "1.0",
      framework_version: "0.3.0",
      strategy_name: "adaptive",
      strategy_version: "1",
      random_seed: 0,
      config_snapshot: { budget: { max_steps: 10, max_tool_calls: 15 } },
      config_sha256: "cfg",
      environment_fingerprint: {},
    },
    steps: [
      {
        step_id: "st-1",
        sequence: 0,
        name: "Ingest incident signal",
        objective: "Record alert signal.",
        status: "completed",
        started_at: "2026-11-13T14:05:00Z",
        completed_at: "2026-11-13T14:05:01Z",
        tool_name: "read_signal",
        connector_name: "bundle",
        read_only: true,
        input_summary: {},
        input_sha256: null,
        output_summary: "Recorded signal.",
        output_sha256: null,
        evidence_ids_produced: ["ev-001"],
        evidence_ids_cited: [],
        hypothesis_ids_affected: [],
        error_message: null,
      },
      {
        step_id: "st-2",
        sequence: 1,
        name: "Inspect writer.log",
        objective: "Check auth denials.",
        status: "completed",
        started_at: "2026-11-13T14:05:01Z",
        completed_at: "2026-11-13T14:05:02Z",
        tool_name: "read_logs",
        connector_name: "bundle",
        read_only: true,
        input_summary: { artifact_id: "art-logs" },
        input_sha256: null,
        output_summary: "Found 403.",
        output_sha256: null,
        evidence_ids_produced: ["ev-002"],
        evidence_ids_cited: [],
        hypothesis_ids_affected: ["hyp-auth", "hyp-api"],
        error_message: null,
      },
    ],
    tool_invocations: [],
    events: [],
    evidence_ids: ["ev-001", "ev-002"],
  },
};

describe("workflowModel", () => {
  it("builds 8 Level 1 stages, adaptive planner hub, 3 conditional branches, and 2 Level 2 non-executing nodes", () => {
    const graph = buildWorkflowGraph(SAMPLE_OUTCOME, null, false);
    expect(graph.nodes).toHaveLength(14);
    expect(graph.nodeMap.get("planner")?.kind).toBe("hub");
    expect(graph.nodeMap.get("remediation_plan")?.level).toBe(2);
    expect(graph.nodeMap.get("remediation_plan")?.targetTab).toBe("remediation");
    expect(graph.nodeMap.get("human_approval")?.status).toBe("ready");
    expect(mapStepToWorkflowNode(SAMPLE_OUTCOME.trace.steps[0]!)).toBe("detection");
    expect(mapStepToWorkflowNode(SAMPLE_OUTCOME.trace.steps[1]!)).toBe("planner");
    expect(getActiveEdgesForStep(SAMPLE_OUTCOME.trace.steps[1]!)).toContain("planner->hyp_test");
  });
});

describe("WorkflowTab, MetricsTab & BlastRadius interactions", () => {
  it("opens Workflow node inspector, walks downstream links, and steps recorded trace playback", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/manifest")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                scenario_id: "auth_permission_failure",
                bundle_id: "syn-auth",
                description: "Synthetic auth incident",
                artifact_count: 1,
                total_size_bytes: 120,
                evidence_categories: ["logs"],
                artifacts: [],
                synthetic: true,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              scenario_id: "auth_permission_failure",
              bundle_id: "syn-auth",
              outcome: SAMPLE_OUTCOME,
              markdown_report: "# Report",
              confidence_note: "Heuristic score, not a calibrated probability.",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }),
    );

    render(
      <MemoryRouter initialEntries={["/investigate/auth_permission_failure/workflow"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    const startButtons = await screen.findAllByRole("button", { name: /Start Investigation/i });
    await user.click(startButtons[0]!);
    expect(await screen.findByText(/2 recorded steps/i)).toBeInTheDocument();

    // Advance playback
    await user.click(screen.getByRole("button", { name: /Next recorded step/i }));
    expect(screen.getByText(/Step 2 \/ 2/i)).toBeInTheDocument();

    // Click node on desktop workflow canvas -> opens inspector drawer
    await user.click(
      screen.getByRole("button", { name: /HUB Adaptive Planner:.*Click to inspect/i }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/HUB · Adaptive Planner/i)).toBeInTheDocument();

    // Walk downstream link inside inspector (Adaptive Planner legitimately connects both upstream and downstream)
    const hypButtons = within(dialog).getAllByRole("button", { name: /Hypothesis Testing/i });
    await user.click(hypButtons[1]!);
    expect(within(dialog).getByText(/04 · Hypothesis Testing/i)).toBeInTheDocument();
  });

  it("displays real API metrics with expandable explanations and zero fabricated trends", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <InvestigationMetricsDashboard
          scenarioId="auth_permission_failure"
          outcome={SAMPLE_OUTCOME}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Investigation Metrics Dashboard")).toBeInTheDocument();
    expect(screen.getByText("2 / 10")).toBeInTheDocument();
    expect(screen.getByText(/0\.88/)).toBeInTheDocument();
    expect(screen.getByText(/does not display synthetic trends/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Explain metric Eliminated / weakened" }));
    expect(screen.getByText(/marked 'refuted' by contradicting evidence/i)).toBeInTheDocument();
  });

  it("highlights blast-radius relationships when clicking a component node", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <InvestigationProvider skipInitialHealthCheck>
          <Routes>
            <Route
              path="*"
              element={
                <BlastRadiusPanel
                  scenarioId="auth_permission_failure"
                  blastRadius={SAMPLE_OUTCOME.blast_radius}
                  evidenceIdSet={new Set(["ev-001"])}
                />
              }
            />
          </Routes>
        </InvestigationProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Inspect component compliance_vault" }));
    expect(screen.getByText(/Inbound:/i)).toBeInTheDocument();
    expect(screen.getByText(/Potential — unconfirmed exposure/i)).toBeInTheDocument();
  });
});
