import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type { Evidence, Hypothesis, InvestigateResponse, ScenarioManifestResponse } from "../api";
import { HypothesisAnalysis } from "../components/hypotheses";
import { InvestigationProvider } from "../state";

const HASH_1 = "1".repeat(64);
const HASH_2 = "2".repeat(64);
const TS = "2026-01-01T10:00:00Z";

function makeEvidence(overrides: Partial<Evidence>): Evidence {
  return {
    evidence_id: "ev-1",
    summary: "Default evidence summary",
    content: "Log line text",
    observed_at: TS,
    recorded_at: TS,
    provenance: {
      connector_name: "filesystem_bundle",
      source: {
        source_kind: "logs",
        source_name: "writer.log",
        location: "logs/writer.log",
        record_id: null,
        line_start: 1,
        line_end: 2,
        time_range_start: null,
        time_range_end: null,
        content_hash: HASH_1,
      },
      collected_at: TS,
      read_only: true,
      trust_level: "untrusted",
      redacted: false,
      redaction_count: 0,
      retrieval_query_hash: null,
      raw_sha256: HASH_1,
    },
    content_sha256: HASH_1,
    trust_level: "untrusted",
    tags: ["auth"],
    redaction_applied: false,
    redaction_events: [],
    metadata: {},
    ...overrides,
  };
}

function makeManifest(scenarioId: string): ScenarioManifestResponse {
  return {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    schema_version: "1.0.0",
    created_at: TS,
    description: `Manifest description for ${scenarioId}`,
    artifact_count: 3,
    total_size_bytes: 1500,
    evidence_categories: ["logs", "configuration"],
    artifacts: [
      {
        artifact_id: "art-1",
        name: "writer.log",
        relative_path: "logs/writer.log",
        kind: "logs",
        media_type: "text/plain",
        size_bytes: 500,
        sha256: HASH_1,
        trust_level: "untrusted",
      },
    ],
    synthetic: true,
  };
}

function makeOutcome(
  scenarioId: string,
  opts: {
    ambiguous?: boolean;
    evidence?: Evidence[];
    hypotheses?: Hypothesis[];
  } = {},
): InvestigateResponse {
  const evidence = opts.evidence ?? [
    makeEvidence({
      evidence_id: "ev-log-1",
      summary: "AccessDenied policy log",
      tags: ["iam", "denied"],
      redaction_applied: true,
      redaction_events: ["aws_key"],
      provenance: {
        ...makeEvidence({}).provenance,
        connector_name: "fs_log_reader",
        redacted: true,
        redaction_count: 1,
        source: {
          ...makeEvidence({}).provenance.source,
          source_kind: "logs",
          source_name: "writer.log",
        },
      },
    }),
    makeEvidence({
      evidence_id: "ev-cfg-2",
      summary: "Service account role binding",
      tags: ["config"],
      observed_at: null,
      trust_level: "system_generated",
      content_sha256: HASH_2,
      provenance: {
        ...makeEvidence({}).provenance,
        connector_name: "fs_cfg_reader",
        trust_level: "system_generated",
        source: {
          ...makeEvidence({}).provenance.source,
          source_kind: "configuration",
          source_name: "service_account.json",
        },
      },
    }),
  ];

  const hypotheses: Hypothesis[] =
    opts.hypotheses ??
    (opts.ambiguous
      ? [
          {
            hypothesis_id: "hyp-unknown",
            statement: "Insufficient evidence to distinguish causes.",
            category: "unknown",
            status: "inconclusive",
            confidence: 0.31,
            supporting_evidence_ids: ["ev-log-1"],
            refuting_evidence_ids: [],
            inconclusive_evidence_ids: ["ev-cfg-2"],
            competing_with: [],
            assumptions: ["Logs are incomplete"],
            missing_evidence: ["Metrics snapshot", "Recent deploy diff"],
            uncertainty_notes: "Multiple causes remain plausible.",
            created_at: TS,
            updated_at: TS,
          },
        ]
      : [
          {
            hypothesis_id: "hyp-auth",
            statement: "IAM policy update removed archive write permission.",
            category: "auth_permission",
            status: "supported",
            confidence: 0.92,
            supporting_evidence_ids: ["ev-log-1", "ev-cfg-2"],
            refuting_evidence_ids: [],
            inconclusive_evidence_ids: [],
            competing_with: ["hyp-api"],
            assumptions: ["Policy propagated before first error"],
            missing_evidence: [],
            uncertainty_notes: "Corroborated across logs and config.",
            created_at: TS,
            updated_at: TS,
          },
          {
            hypothesis_id: "hyp-api",
            statement: "External API throttling caused request failures.",
            category: "api_dependency",
            status: "refuted",
            confidence: 0.05,
            supporting_evidence_ids: [],
            refuting_evidence_ids: ["ev-log-1", "ev-missing-999"],
            inconclusive_evidence_ids: ["ev-cfg-2"],
            competing_with: ["hyp-auth"],
            assumptions: [],
            missing_evidence: ["HTTP 429 rate-limit headers"],
            uncertainty_notes: "No rate-limit signal observed.",
            created_at: TS,
            updated_at: TS,
          },
        ]);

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
          severity: opts.ambiguous ? "medium" : "high",
          incident_class: "unknown",
          detected_at: TS,
          received_at: TS,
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
          status: opts.ambiguous ? "insufficient_evidence" : "confirmed_likely",
          summary: opts.ambiguous ? "Evidence insufficient." : "IAM denial diagnosed.",
          root_cause_statement: opts.ambiguous ? null : "Policy removed permission.",
          primary_hypothesis_id: hypotheses[0]?.hypothesis_id ?? null,
          alternative_hypothesis_ids: opts.ambiguous ? [] : ["hyp-api"],
          supporting_evidence_ids: ["ev-log-1"],
          contradicting_evidence_ids: [],
          causal_chain: [],
          uncertainty: {
            confidence: opts.ambiguous ? 0.31 : 0.92,
            data_gaps: opts.ambiguous ? ["Missing metrics"] : [],
            assumptions: [],
            limitations: [],
            competing_explanations_remain: Boolean(opts.ambiguous),
            notes: "",
          },
          diagnosed_at: TS,
        },
        hypotheses,
        evidence,
        steps: [],
        trace_id: `tr-${scenarioId}`,
        generated_at: TS,
        limitations: [],
        recommended_next_checks: [],
        reproducibility_digest: HASH_1,
      },
      trace: {
        trace_id: `tr-${scenarioId}`,
        signal_id: "sig-1",
        started_at: TS,
        completed_at: TS,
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
        evidence_ids: evidence.map((e) => e.evidence_id),
      },
      detection: {
        status: opts.ambiguous ? "possible_anomaly" : "confirmed_incident",
        severity: opts.ambiguous ? "medium" : "high",
        primary_domain: opts.ambiguous ? "unknown" : "auth_permission",
        candidate_domains: opts.ambiguous ? [] : ["auth_permission"],
        affected_components: ["shipment_archive_writer"],
        anomaly_evidence_ids: ["ev-log-1"],
        healthy_evidence_ids: [],
        rationale: "Detected.",
        confidence: opts.ambiguous ? 0.42 : 0.71,
      },
      timeline: [],
      causal_links: [],
      blast_radius: {
        directly_affected_components: ["shipment_archive_writer"],
        observed_downstream_components: [],
        potentially_affected_components: [],
        propagation_paths: [],
        supporting_evidence_ids: ["ev-log-1"],
        confidence: 0.7,
        summary: "Impacted writer.",
      },
      counterfactuals: [],
      termination_reason: "no_more_actions",
      termination_rationale: "All artifacts inspected.",
      resource_usage: {
        steps_executed: 2,
        tool_calls_executed: 2,
        artifacts_inspected: 2,
        artifacts_available: 2,
        evidence_recorded: evidence.length,
        elapsed_ms: 10,
      },
      confidence_rationale: "Heuristic score.",
    },
    markdown_report: "# Report",
  };
}

function jsonResponse(body: unknown, status = 200, requestId = "req-t33") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": requestId },
  });
}

describe("Workspace header and configuration drawer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows honest pre-run state, validates config bounds without auto-starting, sends config on explicit Start, and displays post-run detection", async () => {
    let investigateCalls = 0;
    let capturedBody: unknown = null;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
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
          investigateCalls += 1;
          capturedBody = JSON.parse(String(init?.body ?? "{}"));
          return Promise.resolve(jsonResponse(makeOutcome("auth_permission_failure")));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/auth_permission_failure/evidence"]}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Not started")).toBeInTheDocument();
    expect(screen.queryByText(/severity:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/domain:/i)).not.toBeInTheDocument();

    // Open config drawer -> invalid value rejected -> valid values applied (no auto-start)
    await user.click(screen.getByRole("button", { name: "Configure investigation" }));
    const dialog = await screen.findByRole("dialog", { name: "Investigation Configuration" });
    const stepsInput = within(dialog).getByLabelText(/Step budget/i);
    await user.clear(stepsInput);
    await user.type(stepsInput, "999");
    await user.click(within(dialog).getByRole("button", { name: "Apply configuration" }));
    expect(within(dialog).getByText(/between 1 and 200/i)).toBeInTheDocument();
    expect(investigateCalls).toBe(0);

    await user.clear(stepsInput);
    await user.type(stepsInput, "8");
    const toolsInput = within(dialog).getByLabelText(/Tool call budget/i);
    await user.clear(toolsInput);
    await user.type(toolsInput, "12");
    const timeInput = within(dialog).getByLabelText(/Max duration seconds/i);
    await user.clear(timeInput);
    await user.type(timeInput, "10.5");
    const seedInput = within(dialog).getByLabelText(/Random seed/i);
    await user.clear(seedInput);
    await user.type(seedInput, "42");
    await user.click(within(dialog).getByRole("button", { name: "Apply configuration" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(investigateCalls).toBe(0);
    expect(
      screen.getByText(/steps ≤ 8 · tools ≤ 12 · time ≤ 10\.5s · seed 42/i),
    ).toBeInTheDocument();

    // Explicit start sends exact config
    await user.click(screen.getByRole("button", { name: /Start Investigation/i }));
    expect(await screen.findByText(/detection: confirmed_incident/i)).toBeInTheDocument();
    const severityTerm = screen.getByText("Severity");
    expect(severityTerm.nextElementSibling).toHaveTextContent(/^high$/i);
    const domainTerm = screen.getByText("Domain");
    expect(domainTerm.nextElementSibling).toHaveTextContent(/^auth permission$/i);
    expect(screen.getByText("shipment_archive_writer")).toBeInTheDocument();
    expect(
      screen.getByText("Confidence is a heuristic score, not a calibrated probability."),
    ).toBeInTheDocument();
    expect(capturedBody).toEqual({
      scenario_id: "auth_permission_failure",
      budget: { max_steps: 8, max_tool_calls: 12, max_seconds: 10.5 },
      random_seed: 42,
    });
  });
});

describe("Evidence Explorer and Hypothesis Analysis", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("filters evidence across search/trust/source/redaction, handles missing timestamps, cross-links hypotheses into global drawer, and preserves state across tabs", async () => {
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
          return Promise.resolve(jsonResponse(makeOutcome("auth_permission_failure")));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/auth_permission_failure/evidence"]}>
        <App />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: /Start Investigation/i }));

    // Summary strip
    expect(await screen.findByText("Showing 2 of 2 records")).toBeInTheDocument();
    expect(screen.getByText("untrusted: 1")).toBeInTheDocument();
    expect(screen.getByText("system_generated: 1")).toBeInTheDocument();
    expect(screen.getByText("Not recorded")).toBeInTheDocument();

    // Search by connector name
    const search = screen.getByLabelText("Search evidence records");
    await user.type(search, "fs_cfg_reader");
    expect(screen.getByText("Showing 1 of 2 records")).toBeInTheDocument();
    expect(screen.getByText("Service account role binding")).toBeInTheDocument();
    expect(screen.queryByText("AccessDenied policy log")).not.toBeInTheDocument();

    // Combine with redaction filter -> empty state -> clear filters
    await user.click(screen.getByRole("button", { name: "Redacted" }));
    expect(screen.getByText("No matching evidence records")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Clear filters" })[0]!);
    expect(screen.getByText("Showing 2 of 2 records")).toBeInTheDocument();

    // Filter by source kind + trust level
    await user.click(screen.getByRole("button", { name: "configuration" }));
    expect(screen.getByText("Showing 1 of 2 records")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    // Switch to Hypotheses tab -> state retained
    await user.click(screen.getByRole("link", { name: "Hypotheses" }));
    expect(
      await screen.findByText(/Competing Hypothesis Comparison \(Heuristic\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/margin vs runner-up: 0\.87/i)).toBeInTheDocument();
    expect(screen.getByText(/Highest heuristic score ≠ proven root cause/i)).toBeInTheDocument();
    expect(screen.getByText("ev-missing-999 (unavailable)")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Inspect evidence ev-missing-999/i }),
    ).not.toBeInTheDocument();

    // Clicking valid evidence chip inside hypothesis opens global EvidenceDetailDrawer
    const evChips = screen.getAllByRole("button", { name: "Inspect evidence ev-log-1" });
    await user.click(evChips[0]!);
    const drawer = await screen.findByRole("dialog", { name: "Evidence Record" });
    expect(within(drawer).getByText("AccessDenied policy log")).toBeInTheDocument();
    expect(within(drawer).getByText("aws_key")).toBeInTheDocument();
  });

  it("represents ambiguous insufficient_evidence scenario honestly with assumptions and missing evidence", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
          );
        }
        if (url === "/api/scenarios/ambiguous_insufficient_evidence/manifest") {
          return Promise.resolve(jsonResponse(makeManifest("ambiguous_insufficient_evidence")));
        }
        if (url === "/api/investigate") {
          return Promise.resolve(
            jsonResponse(makeOutcome("ambiguous_insufficient_evidence", { ambiguous: true })),
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/ambiguous_insufficient_evidence/hypotheses"]}>
        <App />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("button", { name: /Start Investigation/i }));

    expect(await screen.findByText(/outcome: insufficient_evidence/i)).toBeInTheDocument();
    expect(screen.getByText("Outcome remains unresolved / uncertain.")).toBeInTheDocument();
    expect(screen.getByText("Missing Evidence")).toBeInTheDocument();
    expect(screen.getByText("Metrics snapshot")).toBeInTheDocument();
    expect(screen.getByText("Assumptions")).toBeInTheDocument();
    expect(screen.getByText("Logs are incomplete")).toBeInTheDocument();
    expect(screen.getByText("Multiple causes remain plausible.")).toBeInTheDocument();
  });

  it("handles missing/non-finite confidence values safely in HypothesisAnalysis", () => {
    const weirdHypothesis = {
      hypothesis_id: "hyp-unscored",
      statement: "Hypothesis with non-finite score.",
      category: "unknown",
      status: "inconclusive" as const,
      confidence: Number.NaN,
      supporting_evidence_ids: [],
      refuting_evidence_ids: [],
      inconclusive_evidence_ids: [],
      competing_with: [],
      assumptions: [],
      missing_evidence: [],
      uncertainty_notes: "",
      created_at: TS,
      updated_at: TS,
    };

    render(
      <InvestigationProvider skipInitialHealthCheck>
        <HypothesisAnalysis
          scenarioId="s1"
          hypotheses={[weirdHypothesis]}
          evidence={[]}
          diagnosisStatus="inconclusive"
          confidenceNote="Heuristic note."
        />
      </InvestigationProvider>,
    );

    expect(screen.getByText("Confidence not recorded")).toBeInTheDocument();
    expect(screen.getByText("heuristic: not recorded")).toBeInTheDocument();
    expect(screen.getByText("No heuristic score available.")).toBeInTheDocument();
  });
});
