import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import {
  BlastRadiusGraph,
  CausalTimelineTrack,
  CounterfactualMatrix,
  EvidenceDistributionChart,
  ExecutionStepsChart,
  HypothesisEvidenceChart,
  MetricSnapshotChart,
} from "../components/visualizations";
import type {
  BlastRadiusAssessment,
  CounterfactualCheck,
  Evidence,
  Hypothesis,
  InvestigationTrace,
  TimelineEvent,
} from "../api";
import { InvestigationProvider } from "../state";

const TS_1 = "2026-11-13T14:05:00Z";
const TS_2 = "2026-11-13T14:18:00Z";
const HASH = "a".repeat(64);

function makeEvidence(overrides: Partial<Evidence> = {}): Evidence {
  return {
    evidence_id: "ev-1",
    summary: "Sample evidence",
    content: "raw log line",
    content_sha256: HASH,
    observed_at: TS_1,
    recorded_at: TS_2,
    trust_level: "untrusted",
    tags: [],
    metadata: {},
    redaction_applied: false,
    redaction_events: [],
    provenance: {
      connector_name: "filesystem-incident-bundle",
      source: {
        source_kind: "logs",
        source_name: "bundle",
        location: "logs/app.log",
        record_id: null,
        line_start: null,
        line_end: null,
        time_range_start: null,
        time_range_end: null,
        content_hash: null,
      },
      collected_at: TS_2,
      read_only: true,
      trust_level: "untrusted",
      redacted: false,
      redaction_count: 0,
      retrieval_query_hash: null,
      raw_sha256: null,
    },
    ...overrides,
  };
}

function wrap(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <InvestigationProvider>{ui}</InvestigationProvider>
    </MemoryRouter>,
  );
}

describe("Task 4.9 data-driven visualizations", () => {
  it("renders MetricSnapshotChart honestly when metrics exist and when missing", () => {
    const { rerender } = wrap(
      <MetricSnapshotChart scenarioId="demo" evidence={[makeEvidence()]} />,
    );
    expect(screen.getByText(/No numeric metric snapshot was supplied/i)).toBeInTheDocument();

    const metricEv = makeEvidence({
      evidence_id: "ev-m",
      content: {
        timestamp: TS_2,
        service: "shipment_archive_writer",
        metrics: [
          { name: "http_403_errors", current: 940, baseline: 0, threshold: 5 },
          { name: "api_429_count", current: 0, threshold: 10 },
        ],
      },
    });
    rerender(
      <MemoryRouter>
        <InvestigationProvider>
          <MetricSnapshotChart scenarioId="demo" evidence={[metricEv]} />
        </InvestigationProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Single snapshot")).toBeInTheDocument();
    expect(screen.getByText("above threshold")).toBeInTheDocument();
    expect(screen.getByText("within threshold")).toBeInTheDocument();
    expect(screen.getByText("not provided")).toBeInTheDocument();
  });

  it("renders HypothesisEvidenceChart with real supporting, refuting, and inconclusive counts", () => {
    const hyps: Hypothesis[] = [
      {
        hypothesis_id: "hyp-auth",
        statement: "Auth failure",
        category: "auth_permission",
        status: "supported",
        confidence: 0.92,
        supporting_evidence_ids: ["ev-1", "ev-2"],
        refuting_evidence_ids: [],
        inconclusive_evidence_ids: ["ev-3"],
        competing_with: [],
        assumptions: [],
        missing_evidence: [],
        uncertainty_notes: "",
        created_at: TS_1,
        updated_at: TS_2,
      },
    ];
    wrap(<HypothesisEvidenceChart hypotheses={hyps} />);
    expect(
      screen.getByRole("img", { name: /2 supporting, 0 refuting, 1 inconclusive/i }),
    ).toBeInTheDocument();
  });

  it("renders EvidenceDistributionChart with honest Bundle-wide / unattributed group", () => {
    const unattrib = makeEvidence({ evidence_id: "ev-1" });
    const withSvc = makeEvidence({
      evidence_id: "ev-2",
      content: { service: "billing_svc" },
      provenance: {
        ...makeEvidence().provenance,
        source: { ...makeEvidence().provenance.source, source_kind: "metrics" },
      },
    });
    wrap(<EvidenceDistributionChart evidence={[unattrib, withSvc]} />);
    expect(screen.getByText("Bundle-wide / unattributed")).toBeInTheDocument();
    expect(screen.getByText("billing_svc")).toBeInTheDocument();
  });

  it("renders CausalTimelineTrack, BlastRadiusGraph, CounterfactualMatrix, and ExecutionStepsChart", () => {
    const events: TimelineEvent[] = [
      {
        event_id: "tl-1",
        evidence_id: "ev-1",
        timestamp: TS_1,
        phase: "change",
        source_kind: "git",
        domain: "auth_permission",
        summary: "IAM policy changed",
        components: ["svc_a"],
        is_observed_fact: true,
      },
      {
        event_id: "tl-2",
        evidence_id: "ev-2",
        timestamp: null,
        phase: "symptom",
        source_kind: "logs",
        domain: "auth_permission",
        summary: "Undated error",
        components: [],
        is_observed_fact: true,
      },
    ];
    const br: BlastRadiusAssessment = {
      directly_affected_components: ["svc_a"],
      observed_downstream_components: [],
      potentially_affected_components: ["svc_b"],
      propagation_paths: [["svc_a", "svc_b"]],
      supporting_evidence_ids: ["ev-1"],
      confidence: 0.58,
      summary: "svc_a failed; svc_b exposed",
    };
    const checks: CounterfactualCheck[] = [
      {
        check_id: "cf-1",
        name: "Temporal Ordering Check",
        status: "passed",
        hypothesis_id: "hyp-auth",
        question: "Did trigger precede symptom?",
        finding: "Yes",
        falsification_criterion: "Symptom before trigger",
        evidence_ids_checked: ["ev-1"],
        confidence_delta: 0.05,
      },
      {
        check_id: "cf-2",
        name: "Corroboration Check",
        status: "warning",
        hypothesis_id: "hyp-auth",
        question: "Multiple sources?",
        finding: "Limited",
        falsification_criterion: "Single source",
        evidence_ids_checked: [],
        confidence_delta: -0.05,
      },
    ];
    const trace = {
      trace_id: "trace-1",
      steps: [
        {
          step_id: "st-1",
          sequence: 0,
          name: "Ingest signal",
          objective: "Read signal",
          status: "completed",
          tool_name: "read_signal",
          connector_name: "bundle",
          read_only: true,
          started_at: TS_1,
          completed_at: "2026-11-13T14:05:00.012Z",
          input_summary: "",
          output_summary: "",
          input_sha256: HASH,
          output_sha256: HASH,
          evidence_ids_produced: ["ev-1"],
          evidence_ids_cited: [],
          hypothesis_ids_affected: ["hyp-auth"],
          error_message: null,
        },
      ],
    } as unknown as InvestigationTrace;

    wrap(
      <>
        <CausalTimelineTrack
          scenarioId="demo"
          timeline={events}
          causalLinks={[]}
          evidenceIdSet={new Set(["ev-1", "ev-2"])}
        />
        <BlastRadiusGraph blastRadius={br} />
        <CounterfactualMatrix counterfactuals={checks} />
        <ExecutionStepsChart trace={trace} />
      </>,
    );

    expect(screen.getByText("1 dated")).toBeInTheDocument();
    expect(screen.getByText("1 undated")).toBeInTheDocument();
    expect(screen.getByText("Service Impact & Dependency Map")).toBeInTheDocument();
    expect(screen.getByText(/1 passed/i)).toBeInTheDocument();
    expect(screen.getByText(/1 warning/i)).toBeInTheDocument();
    expect(screen.getByText("Investigation Execution Breakdown")).toBeInTheDocument();
  });
});
