import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type {
  CounterfactualCheck,
  Evidence,
  InvestigateResponse,
  ScenarioManifestResponse,
} from "../api";
import {
  BlastRadiusPanel,
  CausalTimeline,
  CounterfactualPanel,
  DiagnosisOverview,
  MarkdownReportViewer,
} from "../components/diagnosis";
import { downloadMarkdownFile } from "../lib";
import { InvestigationProvider } from "../state";

const HASH_1 = "1".repeat(64);
const TS_1 = "2026-01-01T10:00:00Z";
const TS_2 = "2026-01-01T10:07:04Z";
const TS_3 = "2026-01-01T10:17:00Z";

function makeEvidence(id: string, summary: string): Evidence {
  return {
    evidence_id: id,
    summary,
    content: `raw content for ${id}`,
    observed_at: TS_1,
    recorded_at: TS_1,
    provenance: {
      connector_name: "filesystem_bundle",
      source: {
        source_kind: "logs",
        source_name: "writer.log",
        location: "logs/writer.log",
        record_id: null,
        line_start: 1,
        line_end: 1,
        time_range_start: null,
        time_range_end: null,
        content_hash: HASH_1,
      },
      collected_at: TS_1,
      read_only: true,
      trust_level: "untrusted",
      redacted: false,
      redaction_count: 0,
      retrieval_query_hash: null,
      raw_sha256: HASH_1,
    },
    content_sha256: HASH_1,
    trust_level: "untrusted",
    tags: [],
    redaction_applied: false,
    redaction_events: [],
    metadata: {},
  };
}

function makeManifest(scenarioId: string): ScenarioManifestResponse {
  return {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    schema_version: "1.0.0",
    created_at: TS_1,
    description: "Manifest fixture.",
    artifact_count: 2,
    total_size_bytes: 1024,
    evidence_categories: ["logs"],
    artifacts: [],
    synthetic: true,
  };
}

function makeInvestigateResponse(scenarioId: string, ambiguous = false): InvestigateResponse {
  const ev1 = makeEvidence("ev-001", "IAM policy diff removed write permission");
  const ev2 = makeEvidence("ev-002", "AccessDenied logged by archive writer");
  const evidence = [ev1, ev2];

  const counterfactuals: CounterfactualCheck[] = [
    {
      check_id: "cf-temporal-order",
      name: "Temporal Ordering Check",
      status: "passed",
      hypothesis_id: "hyp-auth",
      question: "Did the policy change precede the first symptom?",
      finding: "Policy diff occurred 424s before AccessDenied logs.",
      falsification_criterion: "Change strictly after symptom.",
      evidence_ids_checked: ["ev-001", "ev-002"],
      confidence_delta: 0.03,
    },
    {
      check_id: "cf-corroboration",
      name: "Corroboration Check",
      status: "warning",
      hypothesis_id: "hyp-auth",
      question: "Are independent sources aligned?",
      finding: "Only two sources checked.",
      falsification_criterion: "Single uncorroborated source.",
      evidence_ids_checked: ["ev-missing-99"],
      confidence_delta: -0.05,
    },
    {
      check_id: "cf-contradictions",
      name: "Contradiction Check",
      status: "failed",
      hypothesis_id: "hyp-auth",
      question: "Do any observations refute the hypothesis?",
      finding: "Conflicting healthy ping observed.",
      falsification_criterion: "Unexplained refuting observation.",
      evidence_ids_checked: ["ev-002"],
      confidence_delta: -0.1,
    },
  ];

  const markdown = [
    "# TRINITY Report",
    "",
    "| Hypothesis | Status |",
    "| --- | --- |",
    "| `hyp-auth` | `supported` |",
    "",
    "<script>alert('xss')</script>",
    "",
    "[Safe](https://github.com/Saicharan-bit1616/trinity)",
    "[Danger](javascript:alert(1))",
  ].join("\n");

  return {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    confidence_note: "Heuristic score bounded in [0.05, 0.92]; not a calibrated probability.",
    outcome: {
      bundle_id: `bundle-${scenarioId}`,
      report: {
        schema_version: "1.0.0",
        report_id: `rep-${scenarioId}`,
        signal: {
          signal_id: "sig-1",
          title: "Signal",
          summary: "Summary",
          severity: ambiguous ? "medium" : "high",
          incident_class: "unknown",
          detected_at: TS_1,
          received_at: TS_3,
          affected_components: ["shipment_archive_writer"],
          source: {
            source_kind: "alert",
            source_name: "bundle",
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
          status: ambiguous ? "insufficient_evidence" : "probable",
          summary: ambiguous ? "Insufficient evidence." : "Probable IAM regression.",
          root_cause_statement: ambiguous ? null : "IAM role lost write scope.",
          primary_hypothesis_id: ambiguous ? "hyp-unknown" : "hyp-auth",
          alternative_hypothesis_ids: ambiguous ? [] : ["hyp-api"],
          supporting_evidence_ids: ["ev-001", "ev-missing-1"],
          contradicting_evidence_ids: ["ev-002"],
          causal_chain: ["Policy changed", "Writer denied"],
          uncertainty: {
            confidence: ambiguous ? 0.31 : 0.72,
            data_gaps: ambiguous ? ["Missing metrics artifact"] : [],
            assumptions: ["Clock skew negligible"],
            limitations: ["Synthetic bundle only"],
            competing_explanations_remain: ambiguous,
            notes: ambiguous ? "Cannot confirm cause." : "Needs manual IAM audit.",
          },
          diagnosed_at: TS_3,
        },
        hypotheses: [],
        evidence,
        steps: [],
        trace_id: `tr-${scenarioId}`,
        generated_at: TS_3,
        limitations: ["Heuristic confidence"],
        recommended_next_checks: ["Inspect IAM policy history read-only"],
        reproducibility_digest: HASH_1,
      },
      trace: {
        trace_id: `tr-${scenarioId}`,
        signal_id: "sig-1",
        started_at: TS_1,
        completed_at: TS_3,
        reproducibility: {
          schema_version: "1.0.0",
          framework_version: "0.3.0",
          strategy_name: "generic",
          strategy_version: "0.3.0",
          random_seed: 0,
          config_snapshot: {},
          config_sha256: HASH_1,
          environment_fingerprint: {},
        },
        steps: [],
        tool_invocations: [],
        events: [],
        evidence_ids: ["ev-001", "ev-002"],
      },
      detection: {
        status: ambiguous ? "possible_anomaly" : "confirmed_incident",
        severity: ambiguous ? "medium" : "high",
        primary_domain: ambiguous ? "unknown" : "auth_permission",
        candidate_domains: [],
        affected_components: ["shipment_archive_writer"],
        anomaly_evidence_ids: ["ev-002"],
        healthy_evidence_ids: [],
        rationale: "Detected.",
        confidence: ambiguous ? 0.42 : 0.71,
      },
      timeline: [
        {
          event_id: "tl-late",
          evidence_id: "ev-002",
          timestamp: TS_2,
          phase: "symptom",
          source_kind: "logs",
          domain: "auth_permission",
          summary: "AccessDenied symptom recorded",
          components: ["shipment_archive_writer"],
          is_observed_fact: true,
        },
        {
          event_id: "tl-undated",
          evidence_id: "ev-missing-2",
          timestamp: null,
          phase: "context",
          source_kind: "metadata",
          domain: "unknown",
          summary: "Undated metadata note",
          components: [],
          is_observed_fact: true,
        },
        {
          event_id: "tl-early",
          evidence_id: "ev-001",
          timestamp: TS_1,
          phase: "change",
          source_kind: "git",
          domain: "auth_permission",
          summary: "IAM policy diff committed",
          components: ["shipment_archive_writer"],
          is_observed_fact: true,
        },
      ],
      causal_links: [
        {
          from_evidence_id: "ev-001",
          to_evidence_id: "ev-002",
          from_component: "iam_policy",
          to_component: "shipment_archive_writer",
          temporal_delta_seconds: 424,
          confidence: 0.72,
          rationale: "Policy change preceded AccessDenied logs.",
          inferred: true,
        },
      ],
      blast_radius: {
        directly_affected_components: ["shipment_archive_writer"],
        observed_downstream_components: ["archive_index"],
        potentially_affected_components: ["compliance_vault"],
        propagation_paths: [["shipment_archive_writer", "archive_index", "compliance_vault"]],
        supporting_evidence_ids: ["ev-002", "ev-missing-3"],
        confidence: 0.68,
        summary: "Writer directly affected; vault potentially exposed.",
      },
      counterfactuals,
      termination_reason: "no_more_actions",
      termination_rationale: "All artifacts inspected.",
      resource_usage: {
        steps_executed: 3,
        tool_calls_executed: 3,
        artifacts_inspected: 3,
        artifacts_available: 3,
        evidence_recorded: 2,
        elapsed_ms: 11.4,
      },
      confidence_rationale: "Heuristic score=0.72.",
    },
    markdown_report: markdown,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": "req-t34" },
  });
}

describe("Task 3.4 DiagnosisTab full integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders probable diagnosis, counterfactuals, chronological+undated timeline, inferred links, blast radius, safe Markdown, and cross-links evidence drawer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
          );
        }
        if (url === "/api/scenarios/auth_permission_failure/manifest") {
          return Promise.resolve(jsonResponse(makeManifest("auth_permission_failure")));
        }
        if (url === "/api/investigate") {
          return Promise.resolve(jsonResponse(makeInvestigateResponse("auth_permission_failure")));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/auth_permission_failure/diagnosis"]}>
        <App />
      </MemoryRouter>,
    );

    await user.click((await screen.findAllByRole("button", { name: /Start Investigation/i }))[0]!);

    // 1 & 2. Diagnosis & uncertainty (probable explicitly NOT confirmed)
    expect(await screen.findByText("IAM role lost write scope.")).toBeInTheDocument();
    expect(screen.getByText(/NOT a confirmed root cause/i)).toBeInTheDocument();
    expect(screen.getByText("hyp-api")).toBeInTheDocument();
    expect(screen.getByText("ev-missing-1 (unavailable)")).toBeInTheDocument();
    expect(screen.getByText("Clock skew negligible")).toBeInTheDocument();
    expect(screen.getByText("Inspect IAM policy history read-only")).toBeInTheDocument();
    expect(screen.getByText("Needs manual IAM audit.")).toBeInTheDocument();

    // 3. Counterfactual checks (passed, warning, failed + delta + disclaimer)
    expect(
      screen.getByText(/does not constitute mathematical proof/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Temporal Ordering Check" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Δ +0.03")).toBeInTheDocument();
    expect(screen.getByText("Δ -0.05")).toBeInTheDocument();
    expect(screen.getByText("Δ -0.10")).toBeInTheDocument();
    expect(screen.getByText("ev-missing-99 (unavailable)")).toBeInTheDocument();

    // 4. Observed timeline sorted chronologically with Undated at end
    const timelineSection = screen.getByRole("region", { name: "Observed Causal Timeline" });
    const items = within(timelineSection).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("IAM policy diff committed");
    expect(items[1]).toHaveTextContent("AccessDenied symptom recorded");
    expect(items[2]).toHaveTextContent("Undated metadata note");
    expect(items[2]).toHaveTextContent("Undated");
    expect(within(timelineSection).getByText("ev-missing-2 (unavailable)")).toBeInTheDocument();

    // 5. Inferred causal links clearly marked separate
    const inferredSection = screen.getByRole("region", { name: "Inferred Causal Links" });
    expect(
      within(inferredSection).getAllByText(/INFERRED — NOT DIRECTLY OBSERVED/i).length,
    ).toBeGreaterThanOrEqual(1);
    expect(within(inferredSection).getByText(/\+7\.1m \(\+424s\)/)).toBeInTheDocument();

    // 6. Blast radius 3 tiers + propagation path
    const blastSection = screen.getByRole("region", { name: "Blast-Radius Analysis" });
    expect(within(blastSection).getAllByText("archive_index").length).toBeGreaterThanOrEqual(2);
    expect(within(blastSection).getAllByText("compliance_vault").length).toBeGreaterThanOrEqual(2);
    expect(within(blastSection).getByText("ev-missing-3 (unavailable)")).toBeInTheDocument();
    expect(
      within(blastSection).getByText(/Potentially affected components are not confirmed failures/i),
    ).toBeInTheDocument();

    // 7. Markdown report: GFM table rendered, script escaped, javascript: neutralized, safe link external
    const reportSection = screen.getByRole("region", { name: /Full Investigation Report/i });
    expect(within(reportSection).getByRole("table")).toBeInTheDocument();
    expect(reportSection.querySelector("script")).toBeNull();
    expect(within(reportSection).getByText(/<script>alert\('xss'\)<\/script>/)).toBeInTheDocument();
    const safeLink = within(reportSection).getByRole("link", { name: "Safe" });
    expect(safeLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(reportSection).queryByRole("link", { name: "Danger" })).toBeNull();
    expect(within(reportSection).getByText("Danger")).toBeInTheDocument();

    // Cross-linking into single global EvidenceDetailDrawer
    const chips = within(screen.getByRole("region", { name: "Root-Cause Diagnosis" })).getAllByRole(
      "button",
      { name: "Inspect evidence ev-001" },
    );
    await user.click(chips[0]!);
    const drawer = await screen.findByRole("dialog", { name: "Evidence Record" });
    expect(within(drawer).getByText("IAM policy diff removed write permission")).toBeInTheDocument();
  });

  it("handles empty counterfactuals, empty timeline/links, missing blast radius, insufficient_evidence, and empty Markdown honestly", () => {
    const emptySet = new Set<string>();
    const ambiguous = makeInvestigateResponse("ambiguous", true);

    render(
      <InvestigationProvider skipInitialHealthCheck>
        <DiagnosisOverview
          scenarioId="ambiguous"
          diagnosis={ambiguous.outcome.report.diagnosis}
          evidenceIdSet={emptySet}
          confidenceNote={ambiguous.confidence_note}
          confidenceRationale="Low score"
          reportLimitations={[]}
          recommendedNextChecks={[]}
        />
        <CounterfactualPanel scenarioId="ambiguous" counterfactuals={[]} evidenceIdSet={emptySet} />
        <CausalTimeline
          scenarioId="ambiguous"
          timeline={[]}
          causalLinks={[]}
          evidenceIdSet={emptySet}
        />
        <BlastRadiusPanel scenarioId="ambiguous" blastRadius={null} evidenceIdSet={emptySet} />
        <MarkdownReportViewer markdown="   " />
      </InvestigationProvider>,
    );

    expect(screen.getByText(/Insufficient evidence to support a root-cause claim/i)).toBeInTheDocument();
    expect(screen.getByText("Missing metrics artifact")).toBeInTheDocument();
    expect(screen.getByText("No counterfactual checks recorded")).toBeInTheDocument();
    expect(screen.getByText("No observed timeline events")).toBeInTheDocument();
    expect(screen.getByText("No inferred causal links")).toBeInTheDocument();
    expect(screen.getByText("No blast-radius assessment available")).toBeInTheDocument();
    expect(screen.getByText("No Markdown report available")).toBeInTheDocument();
  });

  it("triggers Markdown download helper with actual report content", () => {
    const createObjectURL = vi.fn(() => "blob:mock-md");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    downloadMarkdownFile("# Real Report\n", "test-report.md");

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-md");
  });
});
