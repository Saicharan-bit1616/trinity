import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type { InvestigateResponse, ReplayResponse, ScenarioManifestResponse } from "../api";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const TS = "2026-01-01T10:00:00Z";

function makeManifest(scenarioId: string): ScenarioManifestResponse {
  return {
    scenario_id: scenarioId,
    bundle_id: "syn-auth-permission-failure",
    schema_version: "1.0.0",
    created_at: TS,
    description: "Mocked HTTP fixture for frontend integration test only.",
    artifact_count: 2,
    total_size_bytes: 1024,
    evidence_categories: ["logs", "configuration"],
    artifacts: [
      {
        artifact_id: "art-1",
        name: "app.log",
        relative_path: "logs/app.log",
        kind: "logs",
        media_type: "text/plain",
        size_bytes: 512,
        sha256: HASH_A,
        trust_level: "untrusted",
      },
    ],
    synthetic: true,
  };
}

function makeInvestigateResponse(scenarioId: string): InvestigateResponse {
  const trace = {
    trace_id: "trace-test-1",
    signal_id: "sig-test-1",
    started_at: TS,
    completed_at: TS,
    reproducibility: {
      schema_version: "1.0.0",
      framework_version: "0.3.0",
      strategy_name: "generic",
      strategy_version: "0.3.0",
      random_seed: 0,
      config_snapshot: {},
      config_sha256: HASH_A,
      environment_fingerprint: {},
    },
    steps: [],
    tool_invocations: [],
    events: [],
    evidence_ids: ["ev-001"],
  };

  const report = {
    schema_version: "1.0.0",
    report_id: "rep-test-1",
    signal: {
      signal_id: "sig-test-1",
      title: "Test signal",
      summary: "Test signal summary",
      severity: "high" as const,
      incident_class: "unknown",
      detected_at: TS,
      received_at: TS,
      affected_components: ["auth-service"],
      source: {
        source_kind: "alert" as const,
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
      trust_level: "untrusted" as const,
    },
    diagnosis: {
      diagnosis_id: "diag-test-1",
      status: "confirmed_likely" as const,
      summary: "IAM policy regression blocked token verification.",
      root_cause_statement: "Policy update removed read permission.",
      primary_hypothesis_id: "hyp-1",
      alternative_hypothesis_ids: [],
      supporting_evidence_ids: ["ev-001"],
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
      diagnosed_at: TS,
    },
    hypotheses: [
      {
        hypothesis_id: "hyp-1",
        statement: "IAM policy regression",
        category: "auth_permission",
        status: "supported" as const,
        confidence: 0.85,
        supporting_evidence_ids: ["ev-001"],
        refuting_evidence_ids: [],
        inconclusive_evidence_ids: [],
        competing_with: [],
        assumptions: [],
        missing_evidence: [],
        uncertainty_notes: "",
        created_at: TS,
        updated_at: TS,
      },
    ],
    evidence: [
      {
        evidence_id: "ev-001",
        summary: "Permission denied log line",
        content: "AccessDenied on role",
        observed_at: TS,
        recorded_at: TS,
        provenance: {
          connector_name: "filesystem_bundle",
          source: {
            source_kind: "logs" as const,
            source_name: "app.log",
            location: "logs/app.log",
            record_id: null,
            line_start: 1,
            line_end: 1,
            time_range_start: null,
            time_range_end: null,
            content_hash: HASH_A,
          },
          collected_at: TS,
          read_only: true as const,
          trust_level: "untrusted" as const,
          redacted: false,
          redaction_count: 0,
          retrieval_query_hash: null,
          raw_sha256: HASH_A,
        },
        content_sha256: HASH_A,
        trust_level: "untrusted" as const,
        tags: [],
        redaction_applied: false,
        redaction_events: [],
        metadata: {},
      },
    ],
    steps: [],
    trace_id: "trace-test-1",
    generated_at: TS,
    limitations: [],
    recommended_next_checks: [],
    reproducibility_digest: HASH_B,
  };

  return {
    scenario_id: scenarioId,
    bundle_id: "syn-auth-permission-failure",
    confidence_note: "Heuristic score bounded in [0.05, 0.92]; not a calibrated probability.",
    outcome: {
      bundle_id: "syn-auth-permission-failure",
      report,
      trace,
      detection: {
        status: "confirmed_incident",
        severity: "high",
        primary_domain: "auth_permission",
        candidate_domains: ["auth_permission"],
        affected_components: ["auth-service"],
        anomaly_evidence_ids: ["ev-001"],
        healthy_evidence_ids: [],
        rationale: "AccessDenied anomalies detected.",
        confidence: 0.85,
      },
      timeline: [],
      causal_links: [],
      blast_radius: {
        directly_affected_components: ["auth-service"],
        observed_downstream_components: [],
        potentially_affected_components: [],
        propagation_paths: [],
        supporting_evidence_ids: ["ev-001"],
        confidence: 0.7,
        summary: "Auth service impacted.",
      },
      counterfactuals: [],
      termination_reason: "no_more_actions",
      termination_rationale: "All artifacts inspected.",
      resource_usage: {
        steps_executed: 2,
        tool_calls_executed: 2,
        artifacts_inspected: 2,
        artifacts_available: 2,
        evidence_recorded: 1,
        elapsed_ms: 14.2,
      },
      confidence_rationale: "Heuristic confidence=0.85.",
    },
    markdown_report: "# Report",
  };
}

function makeReplayResponse(): ReplayResponse {
  return {
    verification: {
      valid: true,
      trace_id: "trace-test-1",
      computed_digest: HASH_B,
      checks_passed: ["config_sha256_verified", "all_steps_and_tools_read_only"],
      discrepancies: [],
      reconstructed_actions: [],
      hypothesis_transitions: [],
      termination_reason: "no_more_actions",
      resource_usage: {},
    },
    verification_scope:
      "Does NOT cryptographically authenticate report.diagnosis narrative or metadata.",
    report_fully_authenticated: false,
    limitations: [
      "Diagnosis narrative, hypotheses, evidence summaries, metadata, and provenance are not cryptographically authenticated.",
    ],
  };
}

function jsonResponse(body: unknown, status = 200, requestId = "req-int-1") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": requestId },
  });
}

describe("Live backend integration flows (mocked HTTP boundary)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows connected health state and handles failed health checks safely", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }, 200, "req-h"),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );

    expect((await screen.findAllByText("API: Connected · v0.3.0")).length).toBeGreaterThanOrEqual(1);
    unmount();

    const failMock = vi.fn().mockRejectedValueOnce(new TypeError("Connection refused"));
    vi.stubGlobal("fetch", failMock);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );

    expect((await screen.findAllByText("API: Disconnected")).length).toBeGreaterThanOrEqual(1);
  });

  it("loads scenarios, prevents duplicate investigation posts, retains state, and sends original trace+report to replay", async () => {
    const invPayload = makeInvestigateResponse("auth_permission_failure");
    const manifestPayload = makeManifest("auth_permission_failure");
    const replayPayload = makeReplayResponse();

    let resolveInvestigate: ((res: Response) => void) | null = null;
    let investigateCalls = 0;
    let capturedReplayBody: unknown = null;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/health") {
        return jsonResponse(
          { status: "ok", engine_version: "0.3.0", api_version: "0.1.0" },
          200,
          "req-health",
        );
      }
      if (url === "/api/scenarios") {
        return jsonResponse(
          {
            scenarios: [
              {
                scenario_id: "auth_permission_failure",
                bundle_id: "syn-auth-permission-failure",
                name: "Auth & Permission Failure",
                description: "Synthetic IAM test bundle.",
                created_at: TS,
                evidence_categories: ["logs", "configuration"],
                artifact_count: 2,
                synthetic: true,
              },
            ],
          },
          200,
          "req-scenarios",
        );
      }
      if (url === "/api/scenarios/auth_permission_failure/manifest") {
        return jsonResponse(manifestPayload, 200, "req-manifest");
      }
      if (url === "/api/investigate") {
        investigateCalls += 1;
        return new Promise<Response>((resolve) => {
          resolveInvestigate = resolve;
        });
      }
      if (url === "/api/replay") {
        capturedReplayBody = JSON.parse(String(init?.body ?? "{}"));
        return jsonResponse(replayPayload, 200, "req-replay");
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/scenarios"]}>
        <App />
      </MemoryRouter>,
    );

    // Scenarios load from backend
    expect(await screen.findByText("Auth & Permission Failure")).toBeInTheDocument();
    expect(screen.getByText("auth_permission_failure")).toBeInTheDocument();

    // Navigate into workspace
    await user.click(screen.getByRole("button", { name: /^Investigate$/i }));
    expect(await screen.findByText(/bundle: syn-auth-permission-failure/i)).toBeInTheDocument();

    // Start investigation twice rapidly -> only 1 POST /api/investigate
    const startButtons = screen.getAllByRole("button", { name: /Start Investigation/i });
    const startBtn = startButtons[0];
    expect(startBtn).toBeDefined();
    await user.click(startBtn!);
    await user.click(startBtn!);
    expect(investigateCalls).toBe(1);
    expect(screen.getByText(/no live streaming/i)).toBeInTheDocument();

    // Complete investigation
    expect(resolveInvestigate).not.toBeNull();
    resolveInvestigate!(jsonResponse(invPayload, 200, "req-inv-ok"));

    expect(await screen.findByText(/outcome: confirmed_likely/i)).toBeInTheDocument();
    expect(screen.getByText(/0\.85 \(high\)/i)).toBeInTheDocument();

    // Switch to Evidence tab -> real data retained
    await user.click(screen.getByRole("link", { name: "Evidence" }));
    expect(await screen.findByText("ev-001")).toBeInTheDocument();
    expect(screen.getByText("Permission denied log line")).toBeInTheDocument();

    // Switch to Replay tab -> verify exact original trace + report payload & disclosures
    await user.click(screen.getByRole("link", { name: "Forensic Replay" }));
    await user.click(await screen.findByRole("button", { name: /Verify Trace \+ Report/i }));

    await waitFor(() => {
      expect(screen.getByText(/report_fully_authenticated: false/i)).toBeInTheDocument();
    });
    expect(capturedReplayBody).toEqual({
      trace: invPayload.outcome.trace,
      report: invPayload.outcome.report,
    });
    expect(
      screen.getByText(/Does NOT cryptographically authenticate report\.diagnosis narrative/i),
    ).toBeInTheDocument();
    expect(screen.getByText("config_sha256_verified")).toBeInTheDocument();
  });
});
