import { StrictMode } from "react";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type { InvestigateResponse, ReplayResponse, ScenarioManifestResponse } from "../api";
import { InvestigationProvider, useInvestigation } from "../state";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const TS = "2026-01-01T10:00:00Z";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function rawJsonResponse(rawBody: string, status = 200, requestId = "req-hard-1") {
  return new Response(rawBody, {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": requestId },
  });
}

function jsonResponse(body: unknown, status = 200, requestId = "req-hard-1") {
  return rawJsonResponse(JSON.stringify(body), status, requestId);
}

function makeManifest(scenarioId: string, description: string): ScenarioManifestResponse {
  return {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    schema_version: "1.0.0",
    created_at: TS,
    description,
    artifact_count: 1,
    total_size_bytes: 512,
    evidence_categories: ["logs"],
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

function makeInvestigateJsonWithFloats(scenarioId: string): {
  rawJson: string;
  parsed: InvestigateResponse;
} {
  const obj: InvestigateResponse = {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    confidence_note: "Heuristic score; not a calibrated probability.",
    outcome: {
      bundle_id: `bundle-${scenarioId}`,
      report: {
        schema_version: "1.0.0",
        report_id: "rep-1",
        signal: {
          signal_id: "sig-1",
          title: "Signal",
          summary: "Summary",
          severity: "high",
          incident_class: "unknown",
          detected_at: TS,
          received_at: TS,
          affected_components: ["svc"],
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
          summary: "Diagnosis summary.",
          root_cause_statement: "Root cause.",
          primary_hypothesis_id: null,
          alternative_hypothesis_ids: [],
          supporting_evidence_ids: [],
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
        hypotheses: [],
        evidence: [],
        steps: [],
        trace_id: "tr-1",
        generated_at: TS,
        limitations: [],
        recommended_next_checks: [],
        reproducibility_digest: HASH_B,
      },
      trace: {
        trace_id: "tr-1",
        signal_id: "sig-1",
        started_at: TS,
        completed_at: TS,
        reproducibility: {
          schema_version: "1.0.0",
          framework_version: "0.3.0",
          strategy_name: "generic",
          strategy_version: "0.3.0",
          random_seed: 0,
          config_snapshot: { max_seconds: 15, zero: 0 },
          config_sha256: HASH_A,
          environment_fingerprint: {},
        },
        steps: [],
        tool_invocations: [],
        events: [],
        evidence_ids: [],
      },
      detection: {
        status: "confirmed_incident",
        severity: "high",
        primary_domain: "auth_permission",
        candidate_domains: ["auth_permission"],
        affected_components: ["svc"],
        anomaly_evidence_ids: [],
        healthy_evidence_ids: [],
        rationale: "Detected.",
        confidence: 0.85,
      },
      timeline: [],
      causal_links: [],
      blast_radius: {
        directly_affected_components: ["svc"],
        observed_downstream_components: [],
        potentially_affected_components: [],
        propagation_paths: [],
        supporting_evidence_ids: [],
        confidence: 0.7,
        summary: "Impacted svc.",
      },
      counterfactuals: [],
      termination_reason: "no_more_actions",
      termination_rationale: "Done.",
      resource_usage: {
        steps_executed: 1,
        tool_calls_executed: 1,
        artifacts_inspected: 1,
        artifacts_available: 1,
        evidence_recorded: 0,
        elapsed_ms: 12.5,
      },
      confidence_rationale: "Heuristic.",
    },
    markdown_report: "# Report",
  };

  // Inject Python-style float formatting that JS JSON.parse/JSON.stringify would lose.
  const rawJson = JSON.stringify(obj)
    .replace('"max_seconds":15', '"max_seconds":15.0')
    .replace('"zero":0', '"zero":-0.0');
  return { rawJson, parsed: JSON.parse(rawJson) as InvestigateResponse };
}

function makeReplayResponse(traceOnly = false): ReplayResponse {
  return {
    verification: {
      valid: true,
      trace_id: "tr-1",
      computed_digest: HASH_B,
      checks_passed: ["config_sha256_verified"],
      discrepancies: [],
      reconstructed_actions: [],
      hypothesis_transitions: [],
      termination_reason: "no_more_actions",
      resource_usage: {},
    },
    verification_scope: "Does NOT authenticate report.diagnosis narrative.",
    report_fully_authenticated: false,
    limitations: traceOnly
      ? ["Trace-only replay does NOT verify evidence content hashes."]
      : ["Diagnosis narrative is not cryptographically authenticated."],
  };
}

describe("StrictMode lifecycle regression tests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads ScenariosPage under React.StrictMode without getting stuck loading", async () => {
    let scenarioCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
          );
        }
        if (url === "/api/scenarios") {
          scenarioCalls += 1;
          const signal = init?.signal;
          return new Promise<Response>((resolve, reject) => {
            if (signal?.aborted) {
              reject(new DOMException("Aborted", "AbortError"));
              return;
            }
            const timer = setTimeout(() => {
              resolve(
                jsonResponse({
                  scenarios: [
                    {
                      scenario_id: "auth_permission_failure",
                      bundle_id: "bundle-auth",
                      name: "Auth & Permission Failure",
                      description: "StrictMode load test.",
                      created_at: TS,
                      evidence_categories: ["logs"],
                      artifact_count: 1,
                      synthetic: true,
                    },
                  ],
                }),
              );
            }, 5);
            signal?.addEventListener("abort", () => {
              clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/scenarios"]}>
          <App />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(await screen.findByText("Auth & Permission Failure")).toBeInTheDocument();
    expect(scenarioCalls).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Loading incident scenarios/i)).not.toBeInTheDocument();
  });

  it("loads WorkspaceLayout manifest under React.StrictMode without getting stuck loading", async () => {
    let manifestCalls = 0;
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
          manifestCalls += 1;
          const signal = init?.signal;
          return new Promise<Response>((resolve, reject) => {
            if (signal?.aborted) {
              reject(new DOMException("Aborted", "AbortError"));
              return;
            }
            const timer = setTimeout(() => {
              resolve(jsonResponse(makeManifest("auth_permission_failure", "StrictMode manifest")));
            }, 5);
            signal?.addEventListener("abort", () => {
              clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/investigate/auth_permission_failure/progress"]}>
          <App />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(await screen.findByText("StrictMode manifest")).toBeInTheDocument();
    expect(manifestCalls).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Loading scenario manifest/i)).not.toBeInTheDocument();
  });
});

describe("Request sequencing and stale-response protection", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ignores older checkHealth, loadScenarios, and loadManifest responses and preserves forced lock", async () => {
    const health1 = deferred<Response>();
    const health2 = deferred<Response>();
    let healthCount = 0;

    const scen1 = deferred<Response>();
    const scen2 = deferred<Response>();
    let scenCount = 0;

    const man1 = deferred<Response>();
    const man2 = deferred<Response>();
    let manCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          healthCount += 1;
          return healthCount === 1 ? health1.promise : health2.promise;
        }
        if (url === "/api/scenarios") {
          scenCount += 1;
          return scenCount === 1 ? scen1.promise : scen2.promise;
        }
        if (url === "/api/scenarios/s1/manifest") {
          manCount += 1;
          return manCount === 1 ? man1.promise : man2.promise;
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <InvestigationProvider skipInitialHealthCheck>{children}</InvestigationProvider>
    );
    const { result } = renderHook(() => useInvestigation(), { wrapper });

    // Start overlapping health checks; resolve newer first, older failure second.
    let hp1!: Promise<void>;
    let hp2!: Promise<void>;
    act(() => {
      hp1 = result.current.checkHealth();
      hp2 = result.current.checkHealth();
    });
    await act(async () => {
      health2.resolve(
        jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }, 200, "h2"),
      );
      await hp2;
    });
    await act(async () => {
      health1.reject(new TypeError("stale failure"));
      await hp1;
    });
    expect(result.current.state.health.status).toBe("connected");
    if (result.current.state.health.status === "connected") {
      expect(result.current.state.health.requestId).toBe("h2");
    }

    // Start overlapping forced scenario loads; resolve newer first, older second.
    let sp1!: Promise<void>;
    let sp2!: Promise<void>;
    act(() => {
      sp1 = result.current.loadScenarios({ force: true });
      sp2 = result.current.loadScenarios({ force: true });
    });
    await act(async () => {
      scen2.resolve(jsonResponse({ scenarios: [] }, 200, "s2"));
      await sp2;
    });
    await act(async () => {
      scen1.resolve(
        jsonResponse(
          {
            scenarios: [
              {
                scenario_id: "stale",
                bundle_id: "b",
                name: "Stale",
                description: "",
                created_at: null,
                evidence_categories: [],
                artifact_count: 0,
                synthetic: true,
              },
            ],
          },
          200,
          "s1",
        ),
      );
      await sp1;
    });
    expect(result.current.state.scenarios.status).toBe("loaded");
    if (result.current.state.scenarios.status === "loaded") {
      expect(result.current.state.scenarios.scenarios).toHaveLength(0);
      expect(result.current.state.scenarios.requestId).toBe("s2");
    }

    // Forced manifest refresh: older request completes FIRST -> must NOT clear newer request lock!
    let mp1!: Promise<void>;
    let mp2!: Promise<void>;
    act(() => {
      mp1 = result.current.loadManifest("s1");
      mp2 = result.current.loadManifest("s1", { force: true });
    });
    await act(async () => {
      man1.resolve(jsonResponse(makeManifest("s1", "OLD"), 200, "m1"));
      await mp1;
    });
    // Non-forced call while mp2 is still in flight must NOT spawn a 3rd fetch!
    await act(async () => {
      await result.current.loadManifest("s1");
    });
    expect(manCount).toBe(2);

    await act(async () => {
      man2.resolve(jsonResponse(makeManifest("s1", "NEW"), 200, "m2"));
      await mp2;
    });
    const mState = result.current.state.manifestsById.s1;
    expect(mState?.status).toBe("loaded");
    if (mState?.status === "loaded") {
      expect(mState.data.description).toBe("NEW");
      expect(mState.requestId).toBe("m2");
    }
  });
});

describe("End-to-end replay float preservation and invalidation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("preserves exact 15.0 and -0.0 tokens over POST /api/replay, supports trace_only, and invalidates replay on re-run", async () => {
    const { rawJson } = makeInvestigateJsonWithFloats("auth_permission_failure");
    const replayBodies: string[] = [];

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
          return Promise.resolve(
            jsonResponse(makeManifest("auth_permission_failure", "Manifest OK")),
          );
        }
        if (url === "/api/investigate") {
          return Promise.resolve(rawJsonResponse(rawJson, 200, "inv-1"));
        }
        if (url === "/api/replay") {
          const body = String(init?.body ?? "");
          replayBodies.push(body);
          const isTraceOnly = !body.includes('"report":');
          return Promise.resolve(jsonResponse(makeReplayResponse(isTraceOnly), 200, "rep-1"));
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

    expect(await screen.findByText("Manifest OK")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Start Investigation/i }));
    await user.click(await screen.findByRole("button", { name: /Verify Trace \+ Report/i }));

    await waitFor(() => {
      expect(screen.getByText(/report_fully_authenticated: false/i)).toBeInTheDocument();
    });
    expect(replayBodies[0]).toContain('"max_seconds":15.0');
    expect(replayBodies[0]).toContain('"zero":-0.0');
    expect(replayBodies[0]).toContain('"report":');

    // Trace-only replay omits report and displays trace-only limitation.
    await user.click(screen.getByRole("button", { name: /Verify Trace Only/i }));
    await waitFor(() => {
      expect(screen.getByText(/Trace-only replay does NOT verify/i)).toBeInTheDocument();
    });
    expect(replayBodies[1]).toContain('"max_seconds":15.0');
    expect(replayBodies[1]).not.toContain('"report":');

    // Re-running investigation resets previous replay result so stale verification disappears.
    await user.click(screen.getByRole("button", { name: /Re-run Investigation/i }));
    await waitFor(() => {
      expect(screen.queryByText(/report_fully_authenticated: false/i)).not.toBeInTheDocument();
    });
  });
});
