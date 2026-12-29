import { lazy, Suspense } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type { Hypothesis, InvestigateResponse } from "../api";
import { HypothesisAnalysis } from "../components/hypotheses";
import { RouteErrorBoundary } from "../components/ui";
import { InvestigationProvider } from "../state";

const HASH_1 = "1".repeat(64);
const HASH_2 = "2".repeat(64);
const TS = "2026-01-01T10:00:00Z";

function makeInvestigateResponse(scenarioId: string): InvestigateResponse {
  return {
    scenario_id: scenarioId,
    bundle_id: `bundle-${scenarioId}`,
    confidence_note: "Heuristic score; not a calibrated probability.",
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
          status: "probable",
          summary: "IAM write scope removed.",
          root_cause_statement: "Recent IAM policy update removed write access for archive writer.",
          primary_hypothesis_id: "hyp-auth",
          alternative_hypothesis_ids: [],
          supporting_evidence_ids: ["ev-001"],
          contradicting_evidence_ids: [],
          causal_chain: [],
          uncertainty: {
            confidence: 0.78,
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
        trace_id: "trace-ctx-1",
        generated_at: TS,
        limitations: [],
        recommended_next_checks: [],
        reproducibility_digest: HASH_2,
      },
      trace: {
        trace_id: "trace-ctx-1",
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
        affected_components: ["writer"],
        anomaly_evidence_ids: ["ev-001"],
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
        supporting_evidence_ids: ["ev-001"],
        confidence: 0.7,
        summary: "Writer affected.",
      },
      counterfactuals: [],
      termination_reason: "sufficient_evidence",
      termination_rationale: "Evidence threshold met.",
      resource_usage: {
        steps_executed: 1,
        tool_calls_executed: 1,
        artifacts_inspected: 1,
        artifacts_available: 1,
        evidence_recorded: 1,
        elapsed_ms: 5.0,
      },
      confidence_rationale: "Heuristic.",
    },
    markdown_report: "# Report",
  };
}

function jsonResponse(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json", "X-Request-ID": "req-t36" },
  });
}

describe("Task 3.6 Remediation Preview and Accessibility", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders honest non-executing Level 2 overview without executable controls or nested interactive elements", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/remediation"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { name: /Remediation & Human Approval Workflow/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Level 2 · Implemented/i)).toBeInTheDocument();
    expect(screen.getByText(/Strictly non-executing/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Run a Level 1 investigation to open its Remediation workspace/i),
    ).toBeInTheDocument();

    // No nested <button> inside <a>
    expect(container.querySelectorAll("a button")).toHaveLength(0);
    expect(screen.getByRole("link", { name: "Choose Scenario to Investigate" })).toHaveAttribute(
      "href",
      "/scenarios",
    );
    expect(screen.getByRole("link", { name: "Open Scenarios" })).toHaveAttribute(
      "href",
      "/scenarios",
    );

    // All 7 workflow stages present
    for (const stage of [
      "Root Cause Diagnosis",
      "Remediation Recommendation",
      "Impact & Risk Analysis",
      "Validation Plan",
      "Rollback Strategy",
      "Approval Package Generation",
      "Human Review & Approval Gate",
    ]) {
      expect(screen.getByRole("heading", { name: stage })).toBeInTheDocument();
    }

    // All 8 approval package fields present
    expect(screen.getByText("Enforced by Level 2 schema")).toBeInTheDocument();
    for (const field of [
      "Proposed remediation",
      "Expected impact",
      "Risk assessment",
      "Preconditions",
      "Validation steps",
      "Rollback strategy",
      "Evidence supporting the recommendation",
      "Human approval & cryptographic verification",
    ]) {
      expect(screen.getByRole("heading", { name: field })).toBeInTheDocument();
    }

    // Must never render functional approve/execute/reject buttons on overview page
    expect(screen.queryByRole("button", { name: /^approve/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^execute/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^reject/i })).not.toBeInTheDocument();
  });

  it("renders LandingPage CTA as a single styled Link without nested interactive elements", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    const startLinks = await screen.findAllByRole("link", { name: "Start Investigation" });
    expect(startLinks.length).toBeGreaterThanOrEqual(1);
    expect(startLinks[0]).toHaveAttribute("href", "/scenarios");
    expect(container.querySelectorAll("a button")).toHaveLength(0);
  });

  it("resolves real scenario display name from state.scenarios on RemediationPage and falls back cleanly", async () => {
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
          return Promise.resolve(
            jsonResponse({
              scenarios: [
                {
                  scenario_id: "auth_permission_failure",
                  bundle_id: "bundle-auth_permission_failure",
                  name: "Auth & Permission Failure",
                  description: "Auth fixture.",
                  created_at: TS,
                  evidence_categories: ["logs"],
                  artifact_count: 1,
                  synthetic: true,
                },
              ],
            }),
          );
        }
        if (url === "/api/scenarios/auth_permission_failure/manifest") {
          return Promise.resolve(
            jsonResponse({
              scenario_id: "auth_permission_failure",
              bundle_id: "bundle-auth_permission_failure",
              schema_version: "1.0.0",
              created_at: TS,
              description: "Auth fixture.",
              artifact_count: 1,
              total_size_bytes: 512,
              evidence_categories: ["logs"],
              artifacts: [],
              synthetic: true,
            }),
          );
        }
        if (url === "/api/investigate") {
          return Promise.resolve(jsonResponse(makeInvestigateResponse("auth_permission_failure")));
        }
        throw new Error(`Unexpected URL: ${url}`);
      }),
    );

    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter initialEntries={["/scenarios"]}>
        <App />
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "Auth & Permission Failure" });
    await user.click(screen.getByRole("button", { name: /^Investigate$/i }));
    await screen.findByRole("navigation", { name: "Workspace sections" });
    await user.click(screen.getAllByRole("button", { name: /Start Investigation/i })[0]!);
    expect(await screen.findByText(/outcome: probable/i)).toBeInTheDocument();

    // Navigate to Remediation preview via StaggeredMenu -> uses real scenario name & zero nested buttons
    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    await user.click(
      within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", {
        name: /Remediation/i,
      }),
    );
    const contextSection = await screen.findByRole("region", {
      name: /Level 1 Diagnosis Context/i,
    });
    expect(within(contextSection).getByText("Real engine output available")).toBeInTheDocument();
    expect(
      within(contextSection).getByRole("heading", { name: "Auth & Permission Failure" }),
    ).toBeInTheDocument();
    expect(
      within(contextSection).getByText(
        "Recent IAM policy update removed write access for archive writer.",
      ),
    ).toBeInTheDocument();
    expect(within(contextSection).getByText("heuristic: 0.78 (medium)")).toBeInTheDocument();
    expect(
      within(contextSection).getByText(/Open the Remediation tab on this investigation/i),
    ).toBeInTheDocument();
    expect(
      within(contextSection).getByRole("link", { name: /Generate Approval Package/i }),
    ).toHaveAttribute("href", "/investigate/auth_permission_failure/remediation");
    expect(container.querySelectorAll("a button")).toHaveLength(0);
  });

  it("provides skip link, closes StaggeredMenu on Escape from inside and outside focus, restores focus, and cleans up listener on unmount", async () => {
    const removeSpy = vi.spyOn(document, "removeEventListener");
    const user = userEvent.setup();
    const { unmount } = render(
      <MemoryRouter initialEntries={["/"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    const skipLink = await screen.findByRole("link", { name: "Skip to main content" });
    expect(skipLink).toHaveAttribute("href", "#main-content");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");

    const menuButton = screen.getByRole("button", { name: "Open navigation menu" });
    expect(menuButton).toHaveAttribute("aria-controls", "staggered-menu-panel");
    expect(menuButton).toHaveAttribute("aria-expanded", "false");

    // 1. Escape when focus is INSIDE the menu panel
    await user.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");
    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    within(nav).getByRole("link", { name: /Home/i }).focus();
    await user.keyboard("{Escape}");
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(menuButton).toHaveFocus();
    const removalsAfterFirstClose = removeSpy.mock.calls.filter(
      ([type]) => type === "keydown",
    ).length;
    expect(removalsAfterFirstClose).toBeGreaterThanOrEqual(1);

    // 2. Escape when focus is OUTSIDE the menu wrapper (document.body)
    await user.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard("{Escape}");
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(menuButton).toHaveFocus();
    const removalsAfterSecondClose = removeSpy.mock.calls.filter(
      ([type]) => type === "keydown",
    ).length;
    expect(removalsAfterSecondClose).toBe(removalsAfterFirstClose + 1);

    // 3. Listener removed on unmount while open
    await user.click(menuButton);
    unmount();
    expect(removeSpy.mock.calls.filter(([type]) => type === "keydown").length).toBe(
      removalsAfterSecondClose + 1,
    );
  });

  it("catches route rendering errors in RouteErrorBoundary without exposing stack traces and recovers on retry", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;

    function FlakyView() {
      if (shouldThrow) {
        throw new Error("SECRET_INTERNAL_STACK_DETAIL");
      }
      return <div>Recovered view content</div>;
    }

    const user = userEvent.setup();
    render(
      <RouteErrorBoundary resetKey="/flaky">
        <FlakyView />
      </RouteErrorBoundary>,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Unable to display this view" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_INTERNAL_STACK_DETAIL/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload page" })).toBeInTheDocument();

    shouldThrow = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Recovered view content")).toBeInTheDocument();
    consoleErrorSpy.mockRestore();
  });

  it("clears a prior RouteErrorBoundary error when navigating to another route", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    function BrokenRoute() {
      const shouldThrow = true;
      if (shouldThrow) {
        throw new Error("BROKEN_ROUTE_INTERNAL_ERROR");
      }
      return null;
    }

    function Harness() {
      const location = useLocation();
      return (
        <div>
          <nav>
            <Link to="/healthy">Go healthy</Link>
          </nav>
          <RouteErrorBoundary resetKey={location.pathname}>
            <Routes>
              <Route path="/broken" element={<BrokenRoute />} />
              <Route path="/healthy" element={<div>Healthy route rendered</div>} />
            </Routes>
          </RouteErrorBoundary>
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/broken"]}>
        <Harness />
      </MemoryRouter>,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/BROKEN_ROUTE_INTERNAL_ERROR/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Go healthy" }));
    expect(await screen.findByText("Healthy route rendered")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    consoleErrorSpy.mockRestore();
  });

  it("renders Suspense fallback while a lazy chunk is pending and catches lazy-import rejection", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const deferred: { reject: ((err: Error) => void) | null } = { reject: null };
    const LazyFailingRoute = lazy(
      () =>
        new Promise<{ default: () => null }>((_resolve, reject) => {
          deferred.reject = reject;
        }),
    );

    render(
      <RouteErrorBoundary resetKey="/lazy-fail">
        <Suspense fallback={<div role="status">Loading view…</div>}>
          <LazyFailingRoute />
        </Suspense>
      </RouteErrorBoundary>,
    );

    // Pending lazy import shows Suspense fallback
    expect(screen.getByRole("status")).toHaveTextContent("Loading view…");

    // Rejected lazy import is caught cleanly without exposing stack trace
    deferred.reject?.(new Error("CHUNK_LOAD_SECRET_STACK"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Unable to display this view" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/CHUNK_LOAD_SECRET_STACK/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload page" })).toBeInTheDocument();
    consoleErrorSpy.mockRestore();
  });

  it("renders each hypothesis comparison score only once visually while keeping aria-valuetext", () => {
    const hypotheses: Hypothesis[] = [
      {
        hypothesis_id: "hyp-auth",
        statement: "Auth failure.",
        category: "auth_permission",
        status: "supported",
        confidence: 0.92,
        supporting_evidence_ids: [],
        refuting_evidence_ids: [],
        inconclusive_evidence_ids: [],
        assumptions: [],
        missing_evidence: [],
        uncertainty_notes: "",
        competing_with: [],
        created_at: TS,
        updated_at: TS,
      },
    ];

    render(
      <InvestigationProvider skipInitialHealthCheck>
        <HypothesisAnalysis
          scenarioId="auth"
          hypotheses={hypotheses}
          evidence={[]}
          diagnosisStatus="confirmed_likely"
          confidenceNote="Heuristic score, not a calibrated probability."
        />
      </InvestigationProvider>,
    );

    const comparison = screen.getByRole("list", {
      name: "Hypothesis heuristic score comparison",
    });
    expect(within(comparison).getAllByText("0.92 (high · heuristic)")).toHaveLength(1);
    const bar = within(comparison).getByRole("progressbar", {
      name: "hyp-auth heuristic confidence",
    });
    expect(bar).toHaveAttribute("aria-valuetext", "0.92 (high · heuristic)");
  });

  it("resets workspace-local config drawer and manifest artifacts toggle when switching scenarios", async () => {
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
          return Promise.resolve(
            jsonResponse({
              scenarios: [
                {
                  scenario_id: "scenario_a",
                  bundle_id: "bundle-a",
                  name: "Scenario A",
                  description: "First.",
                  created_at: TS,
                  evidence_categories: ["logs"],
                  artifact_count: 1,
                  synthetic: true,
                },
                {
                  scenario_id: "scenario_b",
                  bundle_id: "bundle-b",
                  name: "Scenario B",
                  description: "Second.",
                  created_at: TS,
                  evidence_categories: ["logs"],
                  artifact_count: 1,
                  synthetic: true,
                },
              ],
            }),
          );
        }
        if (url.endsWith("/manifest")) {
          const sid = url.includes("scenario_b") ? "scenario_b" : "scenario_a";
          return Promise.resolve(
            jsonResponse({
              scenario_id: sid,
              bundle_id: `bundle-${sid}`,
              schema_version: "1.0.0",
              created_at: TS,
              description: `Manifest ${sid}`,
              artifact_count: 1,
              total_size_bytes: 256,
              evidence_categories: ["logs"],
              artifacts: [
                {
                  artifact_id: `art-${sid}`,
                  name: `${sid}.log`,
                  relative_path: `logs/${sid}.log`,
                  kind: "logs",
                  media_type: "text/plain",
                  size_bytes: 256,
                  sha256: HASH_1,
                  trust_level: "untrusted",
                },
              ],
              synthetic: true,
            }),
          );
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

    // Wait for manifest and expand artifacts table on scenario A
    await screen.findByText(/bundle: bundle-scenario_a/i);
    await user.click(screen.getByRole("button", { name: /Inspect Manifest Artifacts/i }));
    expect(screen.getByText("logs/scenario_a.log")).toBeInTheDocument();

    // Update configuration on scenario A
    await user.click(screen.getByRole("button", { name: "Configure investigation" }));
    const maxStepsInput = screen.getByLabelText(/Step budget/i);
    await user.clear(maxStepsInput);
    await user.type(maxStepsInput, "42");
    await user.click(screen.getByRole("button", { name: /Apply configuration/i }));
    expect(screen.getByText(/steps ≤ 42/i)).toBeInTheDocument();

    // Navigate to scenario B via Incidents registry
    await user.click(screen.getAllByRole("link", { name: "Incidents" })[0]!);
    const bHeading = await screen.findByRole("heading", { name: "Scenario B" });
    let bCard: HTMLElement | null = bHeading;
    while (bCard && bCard.querySelectorAll("button").length === 0) {
      bCard = bCard.parentElement;
    }
    if (!bCard) {
      throw new Error("Scenario B card not found");
    }
    await user.click(within(bCard).getByRole("button", { name: /^Investigate$/i }));

    await screen.findByText(/bundle: bundle-scenario_b/i);
    // Config reset back to default (16), artifacts table collapsed, config drawer closed
    expect(screen.getByText(/steps ≤ 16/i)).toBeInTheDocument();
    expect(screen.queryByText("logs/scenario_b.log")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
