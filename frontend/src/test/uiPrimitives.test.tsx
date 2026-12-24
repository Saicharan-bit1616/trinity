import { useState } from "react";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Evidence, InvestigateResponse } from "../api";
import { EvidenceChip, EvidenceDetailDrawer } from "../components/evidence";
import { CodeBlock, CopyButton, Drawer, ProgressBar } from "../components/ui";
import { sanitizeDownloadFilename } from "../lib";
import { InvestigationProvider, selectSelectedEvidence, useInvestigation } from "../state";

const HASH_1 = "1".repeat(64);
const HASH_2 = "2".repeat(64);
const HASH_3 = "3".repeat(64);
const TS = "2026-01-01T10:00:00Z";

function makeEvidence(overrides: Partial<Evidence> = {}): Evidence {
  return {
    evidence_id: "ev-000001-abc123",
    summary: "IAM access denied log entry.",
    content: "<script>alert('xss')</script> AccessDenied for role writer",
    observed_at: TS,
    recorded_at: TS,
    provenance: {
      connector_name: "filesystem_bundle",
      source: {
        source_kind: "logs",
        source_name: "writer.log",
        location: "logs/writer.log",
        record_id: "rec-42",
        line_start: 12,
        line_end: 18,
        time_range_start: TS,
        time_range_end: TS,
        content_hash: HASH_2,
      },
      collected_at: TS,
      read_only: true,
      trust_level: "untrusted",
      redacted: true,
      redaction_count: 2,
      retrieval_query_hash: HASH_3,
      raw_sha256: HASH_1,
    },
    content_sha256: HASH_2,
    trust_level: "untrusted",
    tags: ["auth", "iam"],
    redaction_applied: true,
    redaction_events: ["aws_access_key at line 14", "bearer_token at line 16"],
    metadata: { parser: "log_v1" },
    ...overrides,
  };
}

function makeInvestigateResponse(scenarioId: string, evidence: Evidence[]): InvestigateResponse {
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
        evidence_recorded: evidence.length,
        elapsed_ms: 10.0,
      },
      confidence_rationale: "Heuristic.",
    },
    markdown_report: "# Report",
  };
}

function DrawerHarness() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open Test Drawer
      </button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Inspect Item" subtitle="item-1">
        <p>Drawer body content</p>
        <button type="button">Inner Action</button>
      </Drawer>
    </div>
  );
}

describe("Drawer, CopyButton, ProgressBar, and CodeBlock", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens, focuses inside, closes on Escape, and restores focus to trigger", async () => {
    const user = userEvent.setup();
    render(<DrawerHarness />);

    const trigger = screen.getByRole("button", { name: "Open Test Drawer" });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Inspect Item" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("Drawer body content")).toBeInTheDocument();

    const closeBtn = screen.getByRole("button", { name: "Close drawer" });
    expect(closeBtn).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Inspect Item" })).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it("handles CopyButton clipboard success and graceful failure", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<CopyButton value="sha256-sample" label="Copy Hash" />);

    await user.click(screen.getByRole("button", { name: "Copy Hash" }));
    expect(writeText).toHaveBeenCalledWith("sha256-sample");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copied" }));
    expect(await screen.findByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });

  it("renders CodeBlock safely as escaped text and ProgressBar with ARIA attributes", () => {
    const { container } = render(
      <div>
        <CodeBlock content='<img src=x onerror="alert(1)" />' label="untrusted" />
        <ProgressBar value={3} max={5} label="Artifacts inspected" valueText="3 / 5" showValue />
      </div>,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText('<img src=x onerror="alert(1)" />')).toBeInTheDocument();

    const bar = screen.getByRole("progressbar", { name: "Artifacts inspected" });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "5");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuetext", "3 / 5");
  });

  it("sanitizes download filenames safely", () => {
    expect(sanitizeDownloadFilename("../report: auth/fail?.json")).toBe("..-report-auth-fail-.json");
    expect(sanitizeDownloadFilename("   ")).toBe("trinity-export");
  });
});

describe("Global EvidenceDetailDrawer and scenario-scoped state", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("selects real evidence via EvidenceChip and renders provenance, hashes, redactions, and escaped string/object content", async () => {
    const evStr = makeEvidence();
    const evObj = makeEvidence({
      evidence_id: "ev-000002-obj",
      summary: "Structured metrics payload with missing optional fields.",
      content: { error_rate: 0.42, nested: { status: 403 } },
      observed_at: null,
      tags: [],
      redaction_applied: false,
      redaction_events: [],
      metadata: {},
      provenance: {
        connector_name: "filesystem_bundle",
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
        collected_at: TS,
        read_only: true,
        trust_level: "untrusted",
        redacted: false,
        redaction_count: 0,
        retrieval_query_hash: null,
        raw_sha256: null,
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify(makeInvestigateResponse("auth_failure", [evStr, evObj])), {
            status: 200,
            headers: { "Content-Type": "application/json", "X-Request-ID": "req-ev-1" },
          }),
        ),
      ),
    );

    function Harness() {
      const { runInvestigation } = useInvestigation();
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              void runInvestigation("auth_failure");
            }}
          >
            Load Run
          </button>
          <EvidenceChip evidenceId="ev-000001-abc123" scenarioId="auth_failure" />
          <EvidenceChip evidenceId="ev-000002-obj" scenarioId="auth_failure" tone="verified" />
          <EvidenceDetailDrawer scenarioId="auth_failure" />
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <InvestigationProvider skipInitialHealthCheck>
        <Harness />
      </InvestigationProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Load Run" }));
    await user.click(screen.getByRole("button", { name: "Inspect evidence ev-000001-abc123" }));

    const dialog = await screen.findByRole("dialog", { name: "Evidence Record" });
    expect(dialog).toBeInTheDocument();
    expect(dialog.querySelector("script")).toBeNull();
    expect(screen.getByText(/<script>alert\('xss'\)<\/script>/)).toBeInTheDocument();
    expect(screen.getByText("IAM access denied log entry.")).toBeInTheDocument();
    expect(screen.getByText(HASH_1)).toBeInTheDocument();
    expect(screen.getByText("Lines 12–18")).toBeInTheDocument();
    expect(screen.getByText("rec-42")).toBeInTheDocument();
    expect(screen.getByText("aws_access_key at line 14")).toBeInTheDocument();
    expect(screen.getByText("bearer_token at line 16")).toBeInTheDocument();
    expect(screen.getByText("Secret Redaction Applied (2)")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close drawer" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Evidence Record" })).not.toBeInTheDocument();
    });

    // Open structured object evidence with null optional fields.
    await user.click(screen.getByRole("button", { name: "Inspect evidence ev-000002-obj" }));
    expect(await screen.findByText(/Structured metrics payload/)).toBeInTheDocument();
    expect(screen.getByText(/"error_rate": 0\.42/)).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThanOrEqual(5);
  });

  it("clears selected evidence when switching scenarios and never leaks previous scenario evidence", async () => {
    const evA = makeEvidence({ evidence_id: "ev-scenario-a" });
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify(makeInvestigateResponse("scenario_a", [evA])), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      ),
    );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <InvestigationProvider skipInitialHealthCheck>{children}</InvestigationProvider>
    );
    const { result } = renderHook(() => useInvestigation(), { wrapper });

    await act(async () => {
      result.current.selectScenario("scenario_a");
      await result.current.runInvestigation("scenario_a");
    });

    act(() => {
      result.current.openEvidence("ev-scenario-a", "scenario_a");
    });
    expect(selectSelectedEvidence(result.current.state, "scenario_a")?.evidence_id).toBe(
      "ev-scenario-a",
    );
    expect(selectSelectedEvidence(result.current.state, "scenario_b")).toBeNull();

    // Switching scenario clears selection completely.
    act(() => {
      result.current.selectScenario("scenario_b");
    });
    expect(result.current.state.selectedEvidenceId).toBeNull();
    expect(result.current.state.selectedEvidenceScenarioId).toBeNull();
    expect(selectSelectedEvidence(result.current.state, "scenario_a")).toBeNull();
  });
});
