import { StrictMode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type {
  InvestigateResponse,
  ScenarioManifestResponse,
  ScenarioSummary,
} from "../api";

const HASH_1 = "1".repeat(64);
const HASH_2 = "2".repeat(64);
const TS = "2026-01-01T10:00:00Z";

const REALISTIC_SCENARIOS: ScenarioSummary[] = [
  {
    scenario_id: "auth_permission_failure",
    bundle_id: "syn-auth-permission-failure",
    name: "Auth & Permission Failure",
    description: "Synthetic IAM policy denial scenario with fake credentials.",
    created_at: TS,
    evidence_categories: ["configuration", "git_diff", "logs", "metrics"],
    artifact_count: 4,
    synthetic: true,
  },
  {
    scenario_id: "data_pipeline_failure",
    bundle_id: "syn-data-pipeline-failure",
    name: "Data Pipeline Failure",
    description: "Synthetic missing-partition ETL failure scenario.",
    created_at: TS,
    evidence_categories: ["execution_history", "logs", "metadata", "metrics"],
    artifact_count: 4,
    synthetic: true,
  },
  {
    scenario_id: "ambiguous_insufficient_evidence",
    bundle_id: "syn-ambiguous",
    name: "Ambiguous / Insufficient Evidence",
    description: "Synthetic ambiguous incident with insufficient evidence.",
    created_at: TS,
    evidence_categories: ["logs", "metadata"],
    artifact_count: 2,
    synthetic: true,
  },
];

function makeManifest(
  scenarioId: string,
  opts: { empty?: boolean; description?: string; hash?: string } = {},
): ScenarioManifestResponse {
  const artifacts = opts.empty
    ? []
    : [
        {
          artifact_id: `art-${scenarioId}`,
          name: `${scenarioId}.log`,
          relative_path: `logs/${scenarioId}.log`,
          kind: "logs",
          media_type: "text/plain",
          size_bytes: 1024,
          sha256: opts.hash ?? HASH_1,
          trust_level: "untrusted" as const,
        },
      ];
  return {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    schema_version: "1.0.0",
    created_at: TS,
    description: opts.description ?? `Manifest for ${scenarioId}`,
    artifact_count: artifacts.length,
    total_size_bytes: artifacts.reduce((sum, a) => sum + a.size_bytes, 0),
    evidence_categories: artifacts.length > 0 ? ["logs"] : [],
    artifacts,
    synthetic: true,
  };
}

function makeInvestigateResponse(scenarioId: string): InvestigateResponse {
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
          status: "insufficient_evidence",
          summary: "Evidence is insufficient.",
          root_cause_statement: null,
          primary_hypothesis_id: null,
          alternative_hypothesis_ids: [],
          supporting_evidence_ids: [],
          contradicting_evidence_ids: [],
          causal_chain: [],
          uncertainty: {
            confidence: 0.31,
            data_gaps: ["Missing metrics"],
            assumptions: [],
            limitations: [],
            competing_explanations_remain: true,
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
        reproducibility_digest: HASH_1,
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
          config_snapshot: {},
          config_sha256: HASH_1,
          environment_fingerprint: {},
        },
        steps: [],
        tool_invocations: [],
        events: [],
        evidence_ids: [],
      },
      detection: {
        status: "possible_anomaly",
        severity: "medium",
        primary_domain: "unknown",
        candidate_domains: [],
        affected_components: ["svc"],
        anomaly_evidence_ids: [],
        healthy_evidence_ids: [],
        rationale: "Limited signal.",
        confidence: 0.42,
      },
      timeline: [],
      causal_links: [],
      blast_radius: {
        directly_affected_components: ["svc"],
        observed_downstream_components: [],
        potentially_affected_components: [],
        propagation_paths: [],
        supporting_evidence_ids: [],
        confidence: 0.3,
        summary: "Localized.",
      },
      counterfactuals: [],
      termination_reason: "no_more_actions",
      termination_rationale: "All artifacts inspected.",
      resource_usage: {
        steps_executed: 1,
        tool_calls_executed: 1,
        artifacts_inspected: 1,
        artifacts_available: 1,
        evidence_recorded: 0,
        elapsed_ms: 8.2,
      },
      confidence_rationale: "Heuristic score.",
    },
    markdown_report: "# Report",
  };
}

function jsonResponse(body: unknown, status = 200, requestId = "req-t32") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": requestId },
  });
}

describe("Landing page", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders TRACEFORGE identity, workflow, honest status split, repo link, and navigates to /scenarios", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
          );
        }
        if (url === "/api/scenarios") {
          return Promise.resolve(jsonResponse({ scenarios: REALISTIC_SCENARIOS }));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: "Don't guess. Investigate. Prove." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/TRACEFORGE · Evidence-First Autonomous Incident Investigation/i),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Backend connected · engine v0\.3\.0/i)).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Detect" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Investigate" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Diagnose" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Recommend" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Human Approval" }).length).toBeGreaterThanOrEqual(1);

    expect(screen.getByRole("heading", { name: "Incident Detection" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Evidence Collection" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hypothesis Generation & Testing" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Root Cause Diagnosis" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: "Remediation Recommendation" })).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: /Evidence Ledger/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Human-Controlled Remediation/i })).toBeInTheDocument();
    expect(screen.getByText(/Never executes changes\./i)).toBeInTheDocument();
    expect(screen.getByText("Level 2 · Read-Only")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^GitHub$/i }),
    ).toHaveAttribute("href", "https://github.com/Saicharan-bit1616/trinity");

    await user.click(screen.getAllByRole("link", { name: /Start Investigation/i })[0]!);
    expect(
      await screen.findByRole("heading", { name: "Investigation Scenarios" }),
    ).toBeInTheDocument();
  });

  it("shows honest disconnected health state when backend is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline"))),
    );

    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Backend disconnected")).toBeInTheDocument();
  });
});

describe("Scenarios dashboard and ManifestPreviewDrawer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("displays real API count, searches by ID/name/description/category, filters categories, and resets empty state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
          );
        }
        if (url === "/api/scenarios") {
          return Promise.resolve(jsonResponse({ scenarios: REALISTIC_SCENARIOS }));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/scenarios"]}>
          <App />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(await screen.findByText("3 scenarios")).toBeInTheDocument();
    expect(screen.getAllByText("synthetic")).toHaveLength(3);

    const search = screen.getByLabelText("Search scenarios");

    // Search by scenario ID
    await user.type(search, "data_pipeline");
    expect(screen.getByText("Data Pipeline Failure")).toBeInTheDocument();
    expect(screen.queryByText("Auth & Permission Failure")).not.toBeInTheDocument();

    // Search by description
    await user.clear(search);
    await user.type(search, "fake credentials");
    expect(screen.getByText("Auth & Permission Failure")).toBeInTheDocument();
    expect(screen.queryByText("Data Pipeline Failure")).not.toBeInTheDocument();

    // Search by category label
    await user.clear(search);
    await user.type(search, "execution history");
    expect(screen.getByText("Data Pipeline Failure")).toBeInTheDocument();
    expect(screen.queryByText("Auth & Permission Failure")).not.toBeInTheDocument();

    // Combine category chip + search -> empty state + reset
    await user.clear(search);
    await user.click(screen.getByRole("button", { name: "git diff" }));
    expect(screen.getByText("Showing 1 of 3 scenarios")).toBeInTheDocument();
    await user.type(search, "missing-partition");
    expect(screen.getByText("No matching scenarios")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByText("Showing 3 of 3 scenarios")).toBeInTheDocument();
  });

  it("opens ManifestPreviewDrawer without investigating, handles error/retry/empty, isolates scenarios, and navigates cleanly", async () => {
    let investigateCalls = 0;
    let authManifestCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
          );
        }
        if (url === "/api/scenarios") {
          return Promise.resolve(jsonResponse({ scenarios: REALISTIC_SCENARIOS }));
        }
        if (url === "/api/scenarios/auth_permission_failure/manifest") {
          authManifestCalls += 1;
          if (authManifestCalls === 1) {
            return Promise.resolve(
              jsonResponse(
                { error: { code: "bundle_error", message: "Temporary read failure." } },
                422,
                "req-err-1",
              ),
            );
          }
          return Promise.resolve(
            jsonResponse(
              makeManifest("auth_permission_failure", {
                description: "Auth manifest loaded.",
                hash: HASH_1,
              }),
              200,
              "req-auth-ok",
            ),
          );
        }
        if (url === "/api/scenarios/data_pipeline_failure/manifest") {
          return Promise.resolve(
            jsonResponse(
              makeManifest("data_pipeline_failure", {
                empty: true,
                description: "Empty pipeline manifest.",
              }),
              200,
              "req-pipe-empty",
            ),
          );
        }
        if (url === "/api/investigate") {
          investigateCalls += 1;
          return Promise.resolve(jsonResponse(makeInvestigateResponse("ambiguous_insufficient_evidence")));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/scenarios"]}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Auth & Permission Failure")).toBeInTheDocument();

    // Inspect auth -> fails first -> retry succeeds -> displays real artifact & SHA-256
    const inspectButtons = screen.getAllByRole("button", { name: /Inspect bundle/i });
    await user.click(inspectButtons[0]!);

    const dialog = await screen.findByRole("dialog", { name: "Auth & Permission Failure" });
    expect(await within(dialog).findByText("Temporary read failure.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Retry" }));

    expect(await within(dialog).findByText("Auth manifest loaded.")).toBeInTheDocument();
    expect(within(dialog).getByText("auth_permission_failure.log")).toBeInTheDocument();
    expect(within(dialog).getByText(HASH_1)).toBeInTheDocument();
    expect(investigateCalls).toBe(0);

    await user.click(within(dialog).getByRole("button", { name: "Close drawer" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Inspect pipeline -> empty artifacts, no leaked auth manifest data
    await user.click(inspectButtons[1]!);
    const pipeDialog = await screen.findByRole("dialog", { name: "Data Pipeline Failure" });
    expect(await within(pipeDialog).findByText("No artifacts declared")).toBeInTheDocument();
    expect(within(pipeDialog).queryByText("auth_permission_failure.log")).not.toBeInTheDocument();
    expect(investigateCalls).toBe(0);

    await user.click(within(pipeDialog).getByRole("button", { name: "Close drawer" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Start investigation on ambiguous scenario -> navigates to workspace -> run -> return to /scenarios
    const startButtons = screen.getAllByRole("button", { name: /^Investigate$/i });
    await user.click(startButtons[2]!);
    expect(
      await screen.findByRole("navigation", { name: "Workspace sections" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Ambiguous / Insufficient Evidence" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("ambiguous_insufficient_evidence").length).toBeGreaterThanOrEqual(1);

    const workspaceStart = screen.getAllByRole("button", { name: /Start Investigation/i })[0]!;
    await user.click(workspaceStart);
    expect(await screen.findByText(/outcome: insufficient_evidence/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    await user.click(
      within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", {
        name: /Scenarios/i,
      }),
    );
    expect(await screen.findByText("insufficient_evidence")).toBeInTheDocument();
    expect(screen.getByText("low (0.31)")).toBeInTheDocument();
    expect(screen.getByText("Heuristic score, not calibrated probability.")).toBeInTheDocument();
  });

  it("never leaks stale manifest hash when opening another scenario manifest", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/health") {
          return Promise.resolve(
            jsonResponse({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
          );
        }
        if (url === "/api/scenarios") {
          return Promise.resolve(jsonResponse({ scenarios: REALISTIC_SCENARIOS }));
        }
        if (url === "/api/scenarios/auth_permission_failure/manifest") {
          return Promise.resolve(
            jsonResponse(makeManifest("auth_permission_failure", { hash: HASH_1 })),
          );
        }
        if (url === "/api/scenarios/data_pipeline_failure/manifest") {
          return Promise.resolve(
            jsonResponse(makeManifest("data_pipeline_failure", { hash: HASH_2 })),
          );
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/scenarios"]}>
        <App />
      </MemoryRouter>,
    );

    const buttons = await screen.findAllByRole("button", { name: /Inspect bundle/i });
    await user.click(buttons[0]!);
    expect(await screen.findByText(HASH_1)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close drawer" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    await user.click(buttons[1]!);
    expect(await screen.findByText(HASH_2)).toBeInTheDocument();
    expect(screen.queryByText(HASH_1)).not.toBeInTheDocument();
  });
});
