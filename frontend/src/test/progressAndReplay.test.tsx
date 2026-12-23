import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type {
  Evidence,
  InvestigateResponse,
  InvestigationStep,
  InvestigationTrace,
  ReplayedAction,
  ReplayResponse,
  ScenarioManifestResponse,
  StepStatus,
} from "../api";
import { InvestigationExecutionSummary, TracePlayback } from "../components/progress";
import { ReconstructedActions, ReplayVerificationSummary } from "../components/replay";
import { InvestigationProvider } from "../state";

const HASH_1 = "1".repeat(64);
const HASH_2 = "2".repeat(64);
const TS = "2026-01-01T10:00:00Z";

function makeEvidence(id: string, summary: string): Evidence {
  return {
    evidence_id: id,
    summary,
    content: `content for ${id}`,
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
        line_end: 1,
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
    tags: [],
    redaction_applied: false,
    redaction_events: [],
    metadata: {},
  };
}

function makeSteps(): InvestigationStep[] {
  return [
    {
      step_id: "step-000-signal",
      sequence: 0,
      name: "Ingest incident signal",
      objective: "Read initial incident alert signal.",
      status: "completed",
      started_at: TS,
      completed_at: TS,
      tool_name: "read_signal",
      connector_name: "filesystem_bundle",
      read_only: true,
      input_summary: { bundle_id: "syn-auth" },
      input_sha256: HASH_1,
      output_summary: "Signal ingested.",
      output_sha256: HASH_2,
      evidence_ids_produced: ["ev-001"],
      evidence_ids_cited: [],
      hypothesis_ids_affected: [],
      error_message: null,
    },
    {
      step_id: "step-001-logs",
      sequence: 1,
      name: "Inspect logs/writer.log",
      objective: "Collect error logs from archive writer.",
      status: "completed",
      started_at: TS,
      completed_at: TS,
      tool_name: "read_logs",
      connector_name: "filesystem_bundle",
      read_only: true,
      input_summary: {
        artifact_id: "art-logs",
        relative_path: "logs/writer.log",
        artifact_kind: "logs",
        priority_score: 1.3406,
        selection_rationale: "Unseen source category with high info gain.",
      },
      input_sha256: HASH_1,
      output_summary: "Observed AccessDenied entries.",
      output_sha256: HASH_2,
      evidence_ids_produced: ["ev-002", "ev-missing-77"],
      evidence_ids_cited: ["ev-001"],
      hypothesis_ids_affected: ["hyp-auth"],
      error_message: null,
    },
    {
      step_id: "step-002-diff",
      sequence: 2,
      name: "Inspect git/iam_policy.diff",
      objective: "Check recent IAM policy modifications.",
      status: "completed",
      started_at: TS,
      completed_at: TS,
      tool_name: "read_git_diff",
      connector_name: "filesystem_bundle",
      read_only: true,
      input_summary: {
        artifact_id: "art-diff",
        relative_path: "git/iam_policy.diff",
        artifact_kind: "git_diff",
        priority_score: 1.5254,
        selection_rationale: "Discriminates hyp-auth from hyp-api.",
      },
      input_sha256: HASH_1,
      output_summary: "Confirmed write scope removal.",
      output_sha256: HASH_2,
      evidence_ids_produced: [],
      evidence_ids_cited: ["ev-002"],
      hypothesis_ids_affected: ["hyp-auth", "hyp-api"],
      error_message: null,
    },
  ];
}

function makeTrace(traceId: string, steps: InvestigationStep[]): InvestigationTrace {
  return {
    trace_id: traceId,
    signal_id: "sig-1",
    started_at: TS,
    completed_at: TS,
    reproducibility: {
      schema_version: "1.0.0",
      framework_version: "0.3.0",
      strategy_name: "generic",
      strategy_version: "0.3.0",
      random_seed: 0,
      config_snapshot: {
        budget: { max_steps: 10, max_tool_calls: 12, max_seconds: 15.0 },
      },
      config_sha256: HASH_1,
      environment_fingerprint: {},
    },
    steps,
    tool_invocations: [],
    events: [],
    evidence_ids: ["ev-001", "ev-002"],
  };
}

function makeManifest(scenarioId: string): ScenarioManifestResponse {
  return {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    schema_version: "1.0.0",
    created_at: TS,
    description: "Manifest fixture.",
    artifact_count: 3,
    total_size_bytes: 1200,
    evidence_categories: ["logs"],
    artifacts: [],
    synthetic: true,
  };
}

function makeOutcome(
  scenarioId: string,
  traceId: string,
  steps = makeSteps(),
  budgetExhausted = false,
): { rawJson: string; parsed: InvestigateResponse } {
  const ev1 = makeEvidence("ev-001", "Initial alert signal");
  const ev2 = makeEvidence("ev-002", "AccessDenied log entry");
  const obj: InvestigateResponse = {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    confidence_note: "Heuristic score; not a calibrated probability.",
    outcome: {
      bundle_id: `bundle-${scenarioId}`,
      report: {
        schema_version: "1.0.0",
        report_id: `rep-${traceId}`,
        signal: {
          signal_id: "sig-1",
          title: "Signal",
          summary: "Summary",
          severity: "high",
          incident_class: "unknown",
          detected_at: TS,
          received_at: TS,
          affected_components: ["writer"],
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
          status: "confirmed_likely",
          summary: "IAM policy denial.",
          root_cause_statement: "Write scope removed.",
          primary_hypothesis_id: "hyp-auth",
          alternative_hypothesis_ids: [],
          supporting_evidence_ids: ["ev-002"],
          contradicting_evidence_ids: [],
          causal_chain: [],
          uncertainty: {
            confidence: 0.92,
            data_gaps: [],
            assumptions: [],
            limitations: [],
            competing_explanations_remain: false,
            notes: "",
          },
          diagnosed_at: TS,
        },
        hypotheses: [],
        evidence: [ev1, ev2],
        steps,
        trace_id: traceId,
        generated_at: TS,
        limitations: [],
        recommended_next_checks: [],
        reproducibility_digest: HASH_2,
      },
      trace: makeTrace(traceId, steps),
      detection: {
        status: "confirmed_incident",
        severity: "high",
        primary_domain: "auth_permission",
        candidate_domains: ["auth_permission"],
        affected_components: ["writer"],
        anomaly_evidence_ids: ["ev-002"],
        healthy_evidence_ids: [],
        rationale: "Detected.",
        confidence: 0.8,
      },
      timeline: [],
      causal_links: [],
      blast_radius: {
        directly_affected_components: ["writer"],
        observed_downstream_components: [],
        potentially_affected_components: [],
        propagation_paths: [],
        supporting_evidence_ids: ["ev-002"],
        confidence: 0.7,
        summary: "Writer affected.",
      },
      counterfactuals: [],
      termination_reason: budgetExhausted ? "budget_exhausted_steps" : "sufficient_evidence",
      termination_rationale: budgetExhausted
        ? "Reached configured max_steps limit."
        : "Evidence threshold met.",
      resource_usage: {
        steps_executed: steps.length,
        tool_calls_executed: steps.length,
        artifacts_inspected: 2,
        artifacts_available: 3,
        evidence_recorded: 2,
        elapsed_ms: 14.5,
      },
      confidence_rationale: "Heuristic.",
    },
    markdown_report: "# Report",
  };

  const rawJson = JSON.stringify(obj).replace('"max_seconds":15', '"max_seconds":15.0');
  return { rawJson, parsed: JSON.parse(rawJson) as InvestigateResponse };
}

function makeReplayResponse(valid = true, traceOnly = false): ReplayResponse {
  return {
    verification: {
      valid,
      trace_id: "trace-1",
      computed_digest: HASH_2,
      checks_passed: valid
        ? ["config_sha256_verified", "all_steps_and_tools_read_only"]
        : ["all_steps_and_tools_read_only"],
      discrepancies: valid ? [] : ["Reproducibility config_sha256 does not match config_snapshot"],
      reconstructed_actions: [
        {
          sequence: 1,
          step_id: "step-001-logs",
          name: "Inspect logs/writer.log",
          tool_name: "read_logs",
          status: "completed",
          evidence_ids_produced: ["ev-002", "ev-missing-88"],
          selection_rationale: "Unseen source category.",
        },
      ],
      hypothesis_transitions: [
        {
          sequence: 7,
          timestamp: TS,
          hypothesis_id: "hyp-auth",
          message: "Supported by AccessDenied logs.",
          status: "supported",
          confidence: 0.92,
        },
      ],
      termination_reason: "sufficient_evidence",
      resource_usage: { steps_executed: 3, elapsed_ms: 14.5 },
    },
    verification_scope: "Does NOT cryptographically authenticate report.diagnosis narrative.",
    report_fully_authenticated: false,
    limitations: [
      traceOnly
        ? "Trace-only replay does NOT verify evidence content hashes."
        : "Diagnosis narrative is not cryptographically authenticated.",
    ],
  };
}

function rawResponse(body: string, status = 200) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": "req-t35" },
  });
}

describe("TracePlayback and InvestigationExecutionSummary", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders configured vs consumed budget and budget-exhausted termination", () => {
    const { parsed } = makeOutcome("auth", "tr-budget", makeSteps(), true);
    render(<InvestigationExecutionSummary outcome={parsed.outcome} />);

    expect(screen.getByText("Stopped: budget exhausted")).toBeInTheDocument();
    expect(screen.getByText("3 / 10")).toBeInTheDocument();
    expect(screen.getByText("3 / 12")).toBeInTheDocument();
    expect(screen.getByText("14.5 ms / 15s")).toBeInTheDocument();
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getByText("Reached configured max_steps limit.")).toBeInTheDocument();
  });

  it("handles empty trace honestly", () => {
    render(
      <InvestigationProvider skipInitialHealthCheck>
        <TracePlayback
          scenarioId="auth"
          trace={makeTrace("tr-empty", [])}
          evidenceIdSet={new Set()}
        />
      </InvestigationProvider>,
    );

    expect(screen.getByText("No recorded steps in trace")).toBeInTheDocument();
  });

  it("supports direct step selection, play/pause, auto-completion, restart, speed selection, unavailable evidence IDs, and zero API calls during playback", () => {
    vi.useFakeTimers();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const trace = makeTrace("tr-play", makeSteps());
    render(
      <InvestigationProvider skipInitialHealthCheck>
        <TracePlayback
          scenarioId="auth"
          trace={trace}
          evidenceIdSet={new Set(["ev-001", "ev-002"])}
        />
      </InvestigationProvider>,
    );

    expect(screen.getByText("Step 1 / 3")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ingest incident signal" })).toBeInTheDocument();

    // Switch to 2x speed (450ms) and play through to completion
    fireEvent.click(screen.getByRole("button", { name: "2x" }));
    fireEvent.click(screen.getByRole("button", { name: "Play trace" }));
    expect(screen.getByRole("button", { name: "Pause playback" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(460);
    });
    expect(screen.getByText("Step 2 / 3")).toBeInTheDocument();
    expect(
      screen.getByText("Unseen source category with high info gain."),
    ).toBeInTheDocument();
    expect(screen.getByText("ev-missing-77 (unavailable)")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Inspect evidence ev-missing-77/i }),
    ).not.toBeInTheDocument();

    // Pause keeps selected step visible
    fireEvent.click(screen.getByRole("button", { name: "Pause playback" }));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText("Step 2 / 3")).toBeInTheDocument();

    // Next step reaches end and Restart resets to Step 1
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 3 / 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Restart playback" }));
    expect(screen.getByText("Step 1 / 3")).toBeInTheDocument();

    // Playback must never trigger network requests
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("resets playback state when a new investigation replaces the old trace", async () => {
    let invCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            rawResponse(
              JSON.stringify({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
            ),
          );
        }
        if (url === "/api/scenarios/auth_permission_failure/manifest") {
          return Promise.resolve(rawResponse(JSON.stringify(makeManifest("auth_permission_failure"))));
        }
        if (url === "/api/investigate") {
          invCount += 1;
          return Promise.resolve(
            rawResponse(makeOutcome("auth_permission_failure", `trace-run-${invCount}`).rawJson),
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/auth_permission_failure/progress"]}>
        <App />
      </MemoryRouter>,
    );

    await user.click((await screen.findAllByRole("button", { name: /Start Investigation/i }))[0]!);
    expect(await screen.findByText("Step 1 / 3")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 / 3")).toBeInTheDocument();

    // Re-run produces new trace_id -> playback resets to Step 1
    await user.click(screen.getByRole("button", { name: /Re-run Investigation/i }));
    await waitFor(() => {
      expect(screen.getByText("Step 1 / 3")).toBeInTheDocument();
      expect(screen.getByText("trace_id: trace-run-2")).toBeInTheDocument();
    });
  });
});

describe("Enhanced Forensic ReplayTab", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("supports full replay (preserving raw 15.0 float), trace_only mode, discrepancies, error/retry, and permanent unauthenticated disclosure", async () => {
    const { rawJson } = makeOutcome("auth_permission_failure", "trace-1");
    const replayBodies: string[] = [];
    let replayAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            rawResponse(
              JSON.stringify({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
            ),
          );
        }
        if (url === "/api/scenarios/auth_permission_failure/manifest") {
          return Promise.resolve(rawResponse(JSON.stringify(makeManifest("auth_permission_failure"))));
        }
        if (url === "/api/investigate") {
          return Promise.resolve(rawResponse(rawJson));
        }
        if (url === "/api/replay") {
          replayAttempt += 1;
          const body = String(init?.body ?? "");
          replayBodies.push(body);
          if (replayAttempt === 1) {
            return Promise.resolve(
              rawResponse(
                JSON.stringify({ error: { code: "internal_error", message: "Replay failed." } }),
                500,
              ),
            );
          }
          if (replayAttempt === 2) {
            return Promise.resolve(rawResponse(JSON.stringify(makeReplayResponse(true, false))));
          }
          return Promise.resolve(rawResponse(JSON.stringify(makeReplayResponse(false, true))));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/auth_permission_failure/replay"]}>
        <App />
      </MemoryRouter>,
    );

    await user.click((await screen.findAllByRole("button", { name: /Start Investigation/i }))[0]!);
    await user.click(await screen.findByRole("button", { name: /Verify Trace \+ Report/i }));

    // 1. Error + retry
    expect(await screen.findByText("Replay failed.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));

    // 2. Full replay valid with raw JSON preserved & permanent disclosure
    expect(
      await screen.findByText(/report_fully_authenticated: false/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Report included (full)")).toBeInTheDocument();
    expect(screen.getByText("config_sha256_verified")).toBeInTheDocument();
    expect(screen.getByText("ev-missing-88 (unavailable)")).toBeInTheDocument();
    const transitionsSection = screen.getByRole("region", { name: "Hypothesis Transitions" });
    expect(within(transitionsSection).getByText("Supported by AccessDenied logs.")).toBeInTheDocument();
    expect(within(transitionsSection).getByText("0.92 (high)")).toBeInTheDocument();
    expect(replayBodies[1]).toContain('"max_seconds":15.0');
    expect(replayBodies[1]).toContain('"report":');

    // Cross-link reconstructed action evidence chip into global drawer
    const actionsSection = screen.getByRole("region", { name: "Reconstructed Actions" });
    await user.click(within(actionsSection).getByRole("button", { name: "Inspect evidence ev-002" }));
    const drawer = await screen.findByRole("dialog", { name: "Evidence Record" });
    expect(within(drawer).getByText("AccessDenied log entry")).toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: "Close drawer" }));

    // 3. Trace-only invalid replay shows discrepancies & trace-only limitation
    await user.click(screen.getByRole("button", { name: /Verify Trace Only/i }));
    expect(await screen.findByText("Replay Verification Failed")).toBeInTheDocument();
    expect(screen.getByText("Trace only (no report)")).toBeInTheDocument();
    expect(
      screen.getByText("Reproducibility config_sha256 does not match config_snapshot"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Trace-only replay does NOT verify evidence content hashes/i),
    ).toBeInTheDocument();
    expect(replayBodies[2]).toContain('"max_seconds":15.0');
    expect(replayBodies[2]).not.toContain('"report":');
  });

  it("handles null termination_reason and empty resource_usage while keeping unauthenticated disclosure", () => {
    const base = makeReplayResponse(true, false);
    const response: ReplayResponse = {
      ...base,
      verification: {
        ...base.verification,
        termination_reason: null,
        resource_usage: {},
      },
    };

    render(
      <ReplayVerificationSummary response={response} mode="full" requestId="req-null-usage" />,
    );

    expect(screen.getByText("Missing")).toBeInTheDocument();
    expect(screen.queryByText("Reported Resource Usage")).not.toBeInTheDocument();
    expect(screen.getByText(/report_fully_authenticated: false/i)).toBeInTheDocument();
  });
});

describe("Task 3.5.1 regression tests", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("automatically advances to the final step and stops without manual Next", () => {
    vi.useFakeTimers();

    render(
      <InvestigationProvider skipInitialHealthCheck>
        <TracePlayback
          scenarioId="auth"
          trace={makeTrace("tr-auto-stop", makeSteps())}
          evidenceIdSet={new Set(["ev-001", "ev-002"])}
        />
      </InvestigationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Play trace" }));
    expect(screen.getByRole("button", { name: "Pause playback" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.getByText("Step 2 / 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause playback" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.getByText("Step 3 / 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play trace" })).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resets the active timer when playback speed changes while playing", () => {
    vi.useFakeTimers();

    render(
      <InvestigationProvider skipInitialHealthCheck>
        <TracePlayback
          scenarioId="auth"
          trace={makeTrace("tr-speed-change", makeSteps())}
          evidenceIdSet={new Set(["ev-001", "ev-002"])}
        />
      </InvestigationProvider>,
    );

    // Start at default 1x (900ms)
    fireEvent.click(screen.getByRole("button", { name: "Play trace" }));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByText("Step 1 / 3")).toBeInTheDocument();

    // Switch to 2x (450ms) mid-play: old 300ms remaining must be cleared
    fireEvent.click(screen.getByRole("button", { name: "2x" }));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.getByText("Step 1 / 3")).toBeInTheDocument();

    // Advances after the fresh 450ms interval
    act(() => {
      vi.advanceTimersByTime(110);
    });
    expect(screen.getByText("Step 2 / 3")).toBeInTheDocument();
  });

  it("handles a single-step trace without allowing playback or boundary navigation", () => {
    const singleStep = [makeSteps()[0]!];

    render(
      <InvestigationProvider skipInitialHealthCheck>
        <TracePlayback
          scenarioId="auth"
          trace={makeTrace("tr-single", singleStep)}
          evidenceIdSet={new Set(["ev-001"])}
        />
      </InvestigationProvider>,
    );

    expect(screen.getByText("Step 1 / 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play trace" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous step" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Ingest incident signal" })).toBeInTheDocument();
  });

  it("resets playback state when switching from scenario A to scenario B", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            rawResponse(
              JSON.stringify({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
            ),
          );
        }
        if (url === "/api/scenarios") {
          return Promise.resolve(
            rawResponse(
              JSON.stringify({
                scenarios: [
                  {
                    scenario_id: "scenario_a",
                    bundle_id: "bundle-scenario_a",
                    name: "Scenario A",
                    description: "First scenario.",
                    created_at: TS,
                    evidence_categories: ["logs"],
                    artifact_count: 3,
                    synthetic: true,
                  },
                  {
                    scenario_id: "scenario_b",
                    bundle_id: "bundle-scenario_b",
                    name: "Scenario B",
                    description: "Second scenario.",
                    created_at: TS,
                    evidence_categories: ["logs"],
                    artifact_count: 3,
                    synthetic: true,
                  },
                ],
              }),
            ),
          );
        }
        if (url === "/api/scenarios/scenario_a/manifest") {
          return Promise.resolve(rawResponse(JSON.stringify(makeManifest("scenario_a"))));
        }
        if (url === "/api/scenarios/scenario_b/manifest") {
          return Promise.resolve(rawResponse(JSON.stringify(makeManifest("scenario_b"))));
        }
        if (url === "/api/investigate") {
          const parsedBody = JSON.parse(String(init?.body ?? "{}")) as { scenario_id?: string };
          const id = parsedBody.scenario_id ?? "scenario_a";
          return Promise.resolve(rawResponse(makeOutcome(id, `trace-${id}`).rawJson));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/scenario_a/progress"]}>
        <App />
      </MemoryRouter>,
    );

    // Run scenario A and advance to Step 2
    await user.click((await screen.findAllByRole("button", { name: /Start Investigation/i }))[0]!);
    expect(await screen.findByText("Step 1 / 3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 / 3")).toBeInTheDocument();

    // Navigate to scenarios dashboard and switch to scenario B
    await user.click(screen.getAllByRole("link", { name: /Scenarios/i })[0]!);
    const scenarioBHeading = await screen.findByRole("heading", { name: "Scenario B" });
    const scenarioBCard = scenarioBHeading.closest("article") ?? scenarioBHeading.parentElement!.parentElement!.parentElement!;
    await user.click(within(scenarioBCard).getByRole("button", { name: /Start investigation/i }));

    // Run scenario B and confirm playback starts at Step 1 / 3
    await user.click((await screen.findAllByRole("button", { name: /Start Investigation/i }))[0]!);
    await waitFor(() => {
      expect(screen.getByText("Step 1 / 3")).toBeInTheDocument();
      expect(screen.getByText("trace_id: trace-scenario_b")).toBeInTheDocument();
    });
  });

  it("plays, advances one step per tick, and stops cleanly under React.StrictMode", () => {
    vi.useFakeTimers();

    render(
      <StrictMode>
        <InvestigationProvider skipInitialHealthCheck>
          <TracePlayback
            scenarioId="auth"
            trace={makeTrace("tr-strict", makeSteps())}
            evidenceIdSet={new Set(["ev-001", "ev-002"])}
          />
        </InvestigationProvider>
      </StrictMode>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Play trace" }));

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.getByText("Step 2 / 3")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.getByText("Step 3 / 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play trace" })).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cleans up pending timers when unmounted while playing", () => {
    vi.useFakeTimers();

    const { unmount } = render(
      <InvestigationProvider skipInitialHealthCheck>
        <TracePlayback
          scenarioId="auth"
          trace={makeTrace("tr-unmount", makeSteps())}
          evidenceIdSet={new Set(["ev-001", "ev-002"])}
        />
      </InvestigationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Play trace" }));
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("maps ReconstructedActions status badges semantically instead of defaulting to verified", () => {
    const actions: ReplayedAction[] = [
      {
        sequence: 0,
        step_id: "s-completed",
        name: "Completed step",
        tool_name: "read_logs",
        status: "completed",
        evidence_ids_produced: [],
        selection_rationale: "",
      },
      {
        sequence: 1,
        step_id: "s-failed",
        name: "Failed step",
        tool_name: "read_logs",
        status: "failed",
        evidence_ids_produced: [],
        selection_rationale: "",
      },
      {
        sequence: 2,
        step_id: "s-skipped",
        name: "Skipped step",
        tool_name: "read_logs",
        status: "skipped",
        evidence_ids_produced: [],
        selection_rationale: "",
      },
      {
        sequence: 3,
        step_id: "s-started",
        name: "Started step",
        tool_name: "read_logs",
        status: "started",
        evidence_ids_produced: [],
        selection_rationale: "",
      },
      {
        sequence: 4,
        step_id: "s-unknown",
        name: "Unknown step",
        tool_name: "read_logs",
        status: "unexpected_status" as StepStatus,
        evidence_ids_produced: [],
        selection_rationale: "",
      },
    ];

    render(
      <InvestigationProvider skipInitialHealthCheck>
        <ReconstructedActions scenarioId="auth" actions={actions} evidenceIdSet={new Set()} />
      </InvestigationProvider>,
    );

    expect(screen.getByText("completed").className).toContain("text-verified");
    expect(screen.getByText("failed").className).toContain("text-danger");
    expect(screen.getByText("skipped").className).toContain("text-warning");
    expect(screen.getByText("started").className).toContain("text-brand");
    expect(screen.getByText("unexpected_status").className).toContain("text-text-secondary");
    expect(screen.getByText("unexpected_status").className).not.toContain("text-verified");
  });

  it("rejects missing, zero, negative configured budgets and non-finite consumed usage while validating valid progressbar ARIA attributes", () => {
    // 1. Valid budget & normal progress
    const validOutcome = makeOutcome("auth", "tr-valid-budget").parsed.outcome;
    const { unmount } = render(<InvestigationExecutionSummary outcome={validOutcome} />);

    const stepsBar = screen.getByRole("progressbar", { name: "Steps" });
    expect(stepsBar).toHaveAttribute("aria-valuenow", "3");
    expect(stepsBar).toHaveAttribute("aria-valuemax", "10");
    expect(stepsBar).toHaveAttribute("aria-valuetext", "3 / 10");

    const artifactsBar = screen.getByRole("progressbar", { name: "Artifacts inspected" });
    expect(artifactsBar).toHaveAttribute("aria-valuenow", "2");
    expect(artifactsBar).toHaveAttribute("aria-valuemax", "3");
    expect(artifactsBar).toHaveAttribute("aria-valuetext", "2 / 3");
    unmount();

    // 2. Missing configured budget
    const missingBudgetOutcome = makeOutcome("auth", "tr-missing-budget").parsed.outcome;
    const missingConfig: InvestigateResponse["outcome"] = {
      ...missingBudgetOutcome,
      trace: {
        ...missingBudgetOutcome.trace,
        reproducibility: {
          ...missingBudgetOutcome.trace.reproducibility,
          config_snapshot: {},
        },
      },
    };
    const { unmount: unmountMissing } = render(
      <InvestigationExecutionSummary outcome={missingConfig} />,
    );
    expect(screen.queryByRole("progressbar", { name: "Steps" })).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "Tool calls" })).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "Duration" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Valid configured budget not recorded")).toHaveLength(3);
    unmountMissing();

    // 3. Zero and negative configured limits + non-finite consumed usage
    const invalidOutcome = makeOutcome("auth", "tr-invalid-budget").parsed.outcome;
    const invalidConfig: InvestigateResponse["outcome"] = {
      ...invalidOutcome,
      trace: {
        ...invalidOutcome.trace,
        reproducibility: {
          ...invalidOutcome.trace.reproducibility,
          config_snapshot: {
            budget: { max_steps: 0, max_tool_calls: -5, max_seconds: 15.0 },
          },
        },
      },
      resource_usage: {
        ...invalidOutcome.resource_usage,
        elapsed_ms: Number.NaN,
      },
    };
    render(<InvestigationExecutionSummary outcome={invalidConfig} />);
    expect(screen.queryByRole("progressbar", { name: "Steps" })).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "Tool calls" })).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "Duration" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Valid configured budget not recorded")).toHaveLength(2);
    expect(screen.getByText("Not recorded")).toBeInTheDocument();
    expect(screen.getByText("Consumed value not recorded")).toBeInTheDocument();
  });

  it("renders a plain stat without a synthetic progressbar when artifacts_available is zero", () => {
    const base = makeOutcome("auth", "tr-zero-artifacts").parsed.outcome;
    const zeroArtifacts: InvestigateResponse["outcome"] = {
      ...base,
      resource_usage: {
        ...base.resource_usage,
        artifacts_inspected: 0,
        artifacts_available: 0,
      },
    };

    render(<InvestigationExecutionSummary outcome={zeroArtifacts} />);

    expect(screen.queryByRole("progressbar", { name: "Artifacts inspected" })).not.toBeInTheDocument();
    expect(screen.getByText("0 / 0")).toBeInTheDocument();
    expect(screen.getByText("No artifacts available")).toBeInTheDocument();
  });
});
