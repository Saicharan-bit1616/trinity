import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import type {
  ApprovalDecisionResponse,
  ApprovalPackage,
  ApprovalPackageResponse,
  ApprovalPackageSignature,
  ApprovalSignatureVerificationResult,
  DecisionReceiptSignature,
  InvestigateResponse,
  RemediationStatusResponse,
} from "../api";
import * as downloadHelpers from "../lib/download";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);
const HASH_D = "d".repeat(64);
const FUTURE_TS = "2099-01-01T12:00:00Z";
const PAST_TS = "2020-01-01T10:00:00Z";
const NOW_TS = "2026-12-28T10:00:00Z";

function makeInvestigateResponse(scenarioId = "auth_permission_failure"): InvestigateResponse {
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
          title: "Auth spike",
          summary: "403 denials increased",
          severity: "high",
          incident_class: "unknown",
          detected_at: NOW_TS,
          received_at: NOW_TS,
          affected_components: ["orders-api"],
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
          summary: "IAM policy removed write scope.",
          root_cause_statement: "IAM change removed orders-api token scope.",
          primary_hypothesis_id: "hyp-auth_permission",
          alternative_hypothesis_ids: [],
          supporting_evidence_ids: ["ev-001"],
          contradicting_evidence_ids: ["ev-002"],
          causal_chain: [],
          uncertainty: {
            confidence: 0.81,
            data_gaps: [],
            assumptions: [],
            limitations: [],
            competing_explanations_remain: false,
            notes: "",
          },
          diagnosed_at: NOW_TS,
        },
        hypotheses: [],
        evidence: [
          {
            evidence_id: "ev-001",
            summary: "403 errors after IAM change",
            content: { code: 403 },
            observed_at: NOW_TS,
            recorded_at: NOW_TS,
            provenance: {
              connector_name: "bundle",
              source: {
                source_kind: "logs",
                source_name: "app.log",
                location: "logs/app.log",
                record_id: null,
                line_start: null,
                line_end: null,
                time_range_start: null,
                time_range_end: null,
                content_hash: HASH_A,
              },
              collected_at: NOW_TS,
              read_only: true,
              trust_level: "untrusted",
              redacted: false,
              redaction_count: 0,
              retrieval_query_hash: null,
              raw_sha256: HASH_A,
            },
            content_sha256: HASH_A,
            trust_level: "untrusted",
            tags: [],
            redaction_applied: false,
            redaction_events: [],
            metadata: {},
          },
        ],
        steps: [],
        trace_id: "trace-1",
        generated_at: NOW_TS,
        limitations: [],
        recommended_next_checks: [],
        reproducibility_digest: HASH_B,
      },
      trace: {
        trace_id: "trace-1",
        signal_id: "sig-1",
        started_at: NOW_TS,
        completed_at: NOW_TS,
        reproducibility: {
          schema_version: "1.0.0",
          framework_version: "0.3.0",
          strategy_name: "generic",
          strategy_version: "0.3.0",
          random_seed: 0,
          config_snapshot: {
            budget: { max_steps: 10, max_tool_calls: 12, max_seconds: 15.0 },
          },
          config_sha256: HASH_A,
          environment_fingerprint: {},
        },
        steps: [],
        tool_invocations: [],
        events: [],
        evidence_ids: ["ev-001"],
      },
      detection: {
        status: "confirmed_incident",
        severity: "high",
        primary_domain: "auth_permission",
        candidate_domains: ["auth_permission"],
        affected_components: ["orders-api"],
        anomaly_evidence_ids: ["ev-001"],
        healthy_evidence_ids: [],
        rationale: "403 surge",
        confidence: 0.85,
      },
      timeline: [],
      causal_links: [],
      blast_radius: {
        directly_affected_components: ["orders-api"],
        observed_downstream_components: ["checkout-worker"],
        potentially_affected_components: [],
        propagation_paths: [["orders-api", "checkout-worker"]],
        supporting_evidence_ids: ["ev-001"],
        confidence: 0.72,
        summary: "orders-api affects checkout-worker.",
      },
      counterfactuals: [],
      termination_reason: "sufficient_evidence",
      termination_rationale: "Threshold met",
      resource_usage: {
        steps_executed: 2,
        tool_calls_executed: 2,
        artifacts_inspected: 2,
        artifacts_available: 2,
        evidence_recorded: 1,
        elapsed_ms: 12.0,
      },
      confidence_rationale: "Heuristic",
    },
    markdown_report: "# Investigation Report",
  };
}

function makeApprovalPackage(overrides?: Partial<ApprovalPackage>): ApprovalPackage {
  return {
    schema_version: "1.0.0",
    package_id: "pkg-auth-12345678-87654321",
    source_report_id: "rep-auth_permission_failure",
    source_trace_id: "trace-1",
    source_trace_digest: HASH_B,
    source_diagnosis_digest: HASH_C,
    source_diagnosis_status: "confirmed_likely",
    source_evidence_ids: ["ev-001", "ev-002"],
    source_hypothesis_ids: ["hyp-auth_permission"],
    source_investigation_trust: "replay_verified_unsigned",
    source_attestation_key_id: null,
    source_attestation_payload_sha256: null,
    title: "Manual remediation proposal (authentication / permission): orders-api",
    summary: "Evidence-backed manual remediation proposal for orders-api.",
    approval_eligible: true,
    eligibility_note: "Eligible for human review.",
    preconditions: ["Capture read-only policy export before change."],
    actions: [
      {
        action_id: "act-primary",
        title: "Review and restore least-privilege identity/access binding",
        description: "Compare IAM binding against previous working revision.",
        category: "policy_change",
        target_component: "orders-api",
        hypothesis_id: "hyp-auth_permission",
        supporting_evidence_ids: ["ev-001"],
        contradicting_evidence_ids: ["ev-002"],
        rationale: "Targets implicated IAM policy boundary.",
        priority: 1,
        read_only_action: false,
        manual_guidance: "Apply exclusively through peer-reviewed IaC PR.",
      },
      {
        action_id: "act-check",
        title: "Re-verify auth error rate read-only",
        description: "Inspect 403 metrics before and after manual change.",
        category: "read_only_check",
        target_component: "orders-api",
        hypothesis_id: "hyp-auth_permission",
        supporting_evidence_ids: ["ev-001"],
        contradicting_evidence_ids: [],
        rationale: "Confirms recovery using read-only telemetry.",
        priority: 2,
        read_only_action: true,
        manual_guidance: "Read-only query only.",
      },
    ],
    risk_assessment: {
      overall_level: "high",
      score: 0.68,
      summary: "Production IAM changes carry elevated operational risk.",
      factors: [
        {
          factor_id: "rf-env",
          name: "Target environment",
          level: "high",
          description: "Production environment increases blast-radius exposure.",
          evidence_ids: ["ev-001"],
        },
      ],
      target_environment: "production",
      uncertainty_note: "Heuristic risk score is not a calibrated probability.",
    },
    impact_analysis: {
      directly_affected_components: ["orders-api"],
      observed_downstream_components: ["checkout-worker"],
      potentially_affected_components: [],
      propagation_paths: [["orders-api", "checkout-worker"]],
      expected_disruption: "Brief authorization propagation window.",
      recovery_expectations: "Error rate stabilizes after policy propagation.",
      supporting_evidence_ids: ["ev-001"],
      blast_radius_confidence: 0.72,
    },
    validation_plan: {
      summary: "Read-only verification plan.",
      observation_window_minutes: 15,
      checks: [
        {
          check_id: "chk-403",
          name: "403 denial rate",
          description: "Confirm 403 denials return to baseline.",
          success_criterion: "403 rate remains at baseline for 15 minutes.",
          read_only: true,
          target_component: "orders-api",
        },
      ],
      overall_success_criteria: "All read-only checks green.",
    },
    rollback_plan: {
      summary: "TRACEFORGE cannot execute rollback. Revert manually via IaC.",
      preconditions: ["Previous IAM policy revision retained."],
      reversal_steps: ["Revert policy PR manually.", "Confirm 403 rate via read-only metrics."],
      abort_triggers: ["Unexpected 5xx spike."],
      estimated_rollback_minutes: 15,
      reversible: true,
    },
    approval_requirements: {
      required_reviewer_roles: ["Incident Commander", "SRE On-Call"],
      minimum_approvers: 1,
      rationale_required: true,
      separation_of_duties_recommended: true,
      notes: "Read-only approval gate.",
    },
    status: "pending_human_review",
    execution_enabled: false,
    created_at: NOW_TS,
    expires_at: FUTURE_TS,
    limitations: ["Heuristic recommendation — not a proven fix."],
    package_sha256: HASH_D,
    ...overrides,
  };
}

function makeSignature(pkg: ApprovalPackage): ApprovalPackageSignature {
  return {
    payload: {
      schema_version: "1.0.0",
      signature_kind: "approval_package",
      algorithm: "Ed25519",
      key_id: "1234567890abcdef",
      package_id: pkg.package_id,
      package_sha256: pkg.package_sha256,
      package_canonical_sha256: pkg.package_sha256,
      source_report_id: pkg.source_report_id,
      source_trace_id: pkg.source_trace_id,
      source_trace_digest: pkg.source_trace_digest,
      source_diagnosis_digest: pkg.source_diagnosis_digest,
      source_investigation_trust: pkg.source_investigation_trust,
      status: pkg.status,
      execution_enabled: false,
      created_at: pkg.created_at,
      expires_at: pkg.expires_at,
      signed_at: NOW_TS,
    },
    signature_b64: "A".repeat(88),
    public_key_b64: "B".repeat(44),
    signer_trust: "server_configured",
    scope: "Ed25519 package binding scope.",
  };
}

function makePackageResponse(
  overrides?: Partial<ApprovalPackageResponse>,
  pkgOverrides?: Partial<ApprovalPackage>,
): ApprovalPackageResponse {
  const pkg = makeApprovalPackage(pkgOverrides);
  const sig = overrides?.signature !== undefined ? overrides.signature : makeSignature(pkg);
  return {
    package_id: pkg.package_id,
    package_sha256: pkg.package_sha256,
    approval_status: pkg.status,
    signature_status: sig ? "valid_embedded_untrusted_key" : "missing_signature",
    investigation_trust: pkg.source_investigation_trust,
    execution_enabled: false,
    read_only: true,
    single_decision_enforced: false,
    package: pkg,
    signature: sig,
    markdown: "# Approval Package\n\n- execution_enabled: false\n",
    limitations: pkg.limitations,
    ...overrides,
  };
}

function makeDecisionResponse(pkg: ApprovalPackage): ApprovalDecisionResponse {
  return {
    package_id: pkg.package_id,
    package_sha256: pkg.package_sha256,
    decision_id: "dec-dddddddd-0001",
    approval_status: "approved_for_manual_change",
    approver_identity_trust: "self_asserted_demo_actor",
    signature_status: "valid_embedded_untrusted_key",
    signed: true,
    execution_enabled: false,
    read_only: true,
    single_decision_enforced: false,
    stateless_limitation_note: "Stateless deployment cannot enforce global uniqueness.",
    decision: {
      schema_version: "1.0.0",
      decision_id: "dec-dddddddd-0001",
      package_id: pkg.package_id,
      package_sha256: pkg.package_sha256,
      decision: "approved_for_manual_change",
      reviewer_name: "Alex Demo",
      reviewer_role: "Incident Commander",
      approver_identity_trust: "self_asserted_demo_actor",
      rationale: "Evidence verified and rollback preconditions confirmed.",
      acknowledgment_read_only: true,
      decided_at: NOW_TS,
      execution_enabled: false,
      previous_decision_id: null,
      previous_decision_sha256: null,
      single_decision_enforced: false,
      stateless_limitation_note: "Stateless deployment cannot enforce global uniqueness.",
      decision_sha256: HASH_C,
    },
    signature: null,
    audit_event: {
      event_id: "evt-1",
      sequence: 0,
      event_kind: "decision_recorded",
      timestamp: NOW_TS,
      package_id: pkg.package_id,
      package_sha256: pkg.package_sha256,
      actor_label: "Alex Demo",
      actor_identity_trust: "self_asserted_demo_actor",
      summary: "Decision recorded.",
      decision_id: "dec-dddddddd-0001",
      previous_event_sha256: null,
      event_sha256: HASH_A,
    },
    limitations: ["Self-asserted demo actor only."],
  };
}

function makeDecisionSignature(
  decision: ApprovalDecisionResponse["decision"],
): DecisionReceiptSignature {
  return {
    payload: {
      schema_version: "1.0.0",
      signature_kind: "approval_decision_receipt",
      algorithm: "Ed25519",
      key_id: "1234567890abcdef",
      decision_id: decision.decision_id,
      decision_sha256: decision.decision_sha256,
      decision_canonical_sha256: decision.decision_sha256,
      package_id: decision.package_id,
      package_sha256: decision.package_sha256,
      decision: decision.decision,
      approver_identity_trust: "self_asserted_demo_actor",
      decided_at: decision.decided_at,
      execution_enabled: false,
      single_decision_enforced: false,
      previous_decision_id: decision.previous_decision_id,
      previous_decision_sha256: decision.previous_decision_sha256,
      signed_at: NOW_TS,
    },
    signature_b64: "C".repeat(88),
    public_key_b64: "B".repeat(44),
    signer_trust: "server_configured",
    scope: "Ed25519 receipt binding scope.",
  };
}

function makeStatus(signingConfigured = true): RemediationStatusResponse {
  return {
    execution_enabled: false,
    read_only: true,
    stateless_mode: true,
    single_decision_enforced: false,
    signing_configured: signingConfigured,
    signing_key_id: signingConfigured ? "1234567890abcdef" : null,
    signing_public_key_b64: signingConfigured ? "B".repeat(44) : null,
    signer_trust: signingConfigured ? "server_configured" : null,
    message: signingConfigured ? "Signing ready." : "Unsigned mode.",
  };
}

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": "req-rem" },
  });
}

function setupCommonFetch(handlers: {
  status?: () => Response;
  generate?: () => Response;
  decision?: () => Response;
  verifyPkg?: (body: Record<string, unknown>) => Response;
  verifyDecision?: (body: Record<string, unknown>) => Response;
}) {
  return vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/health") {
      return Promise.resolve(
        jsonResp({ status: "ok", engine_version: "0.3.0", api_version: "0.1.0" }),
      );
    }
    if (url === "/api/scenarios") {
      return Promise.resolve(
        jsonResp({
          scenarios: [
            {
              scenario_id: "auth_permission_failure",
              bundle_id: "bundle-auth_permission_failure",
              name: "Auth & Permission Failure",
              description: "Auth fixture.",
              created_at: NOW_TS,
              evidence_categories: ["logs"],
              artifact_count: 1,
              synthetic: true,
            },
          ],
        }),
      );
    }
    if (url.endsWith("/manifest")) {
      return Promise.resolve(
        jsonResp({
          scenario_id: "auth_permission_failure",
          bundle_id: "bundle-auth_permission_failure",
          schema_version: "1.0.0",
          created_at: NOW_TS,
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
      return Promise.resolve(jsonResp(makeInvestigateResponse()));
    }
    if (url === "/api/remediation/status") {
      return Promise.resolve(handlers.status ? handlers.status() : jsonResp(makeStatus(true)));
    }
    if (url === "/api/remediation/packages") {
      return Promise.resolve(
        handlers.generate ? handlers.generate() : jsonResp(makePackageResponse()),
      );
    }
    if (url === "/api/remediation/decisions") {
      const pkg = makeApprovalPackage();
      return Promise.resolve(
        handlers.decision ? handlers.decision() : jsonResp(makeDecisionResponse(pkg)),
      );
    }
    if (url === "/api/remediation/packages/verify") {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      return Promise.resolve(
        handlers.verifyPkg
          ? handlers.verifyPkg(body)
          : jsonResp({
              valid: true,
              signature_valid: true,
              status: body.trusted_public_key_b64
                ? "valid_caller_pinned"
                : "valid_embedded_untrusted_key",
              key_id: "1234567890abcdef",
              key_trust: body.trusted_public_key_b64 ? "caller_pinned" : "embedded_untrusted_key",
              key_pinned: Boolean(body.trusted_public_key_b64),
              reviewer_identity_authenticated: false,
              single_decision_enforced: false,
              bindings_checked: ["package_digest_verified", "package_sha256_matches"],
              mismatches: [],
              scope: "Ed25519 package scope.",
            } satisfies ApprovalSignatureVerificationResult),
      );
    }
    if (url === "/api/remediation/decisions/verify") {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      return Promise.resolve(
        handlers.verifyDecision
          ? handlers.verifyDecision(body)
          : jsonResp({
              valid: false,
              signature_valid: false,
              status: "missing_signature",
              key_id: null,
              key_trust: "none",
              key_pinned: false,
              reviewer_identity_authenticated: false,
              single_decision_enforced: false,
              bindings_checked: [],
              mismatches: ["Decision receipt signature is missing"],
              scope: "Ed25519 receipt scope.",
            } satisfies ApprovalSignatureVerificationResult),
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  });
}

async function openRemediationAfterInvestigation() {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/investigate/auth_permission_failure/remediation"]}>
      <App />
    </MemoryRouter>,
  );

  await screen.findByText(
    /Run the investigation before generating an approval package/i,
    {},
    { timeout: 5000 },
  );
  await user.click(screen.getAllByRole("button", { name: /Start Investigation/i })[0]!);
  await screen.findByRole("button", { name: /Generate Approval Package/i });
  return user;
}

describe("Level 2 Phase 5 Remediation Workspace", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("generates package, renders risk/impact/actions/validation/rollback, submits confirmed decision, verifies, and exports", async () => {
    const jsonSpy = vi.spyOn(downloadHelpers, "downloadJsonFile").mockImplementation(() => {});
    const mdSpy = vi.spyOn(downloadHelpers, "downloadMarkdownFile").mockImplementation(() => {});
    vi.stubGlobal("fetch", setupCommonFetch({}));

    const user = await openRemediationAfterInvestigation();
    await user.selectOptions(screen.getByLabelText(/Target Environment/i), "production");
    await user.click(screen.getByRole("button", { name: /Generate Approval Package/i }));

    // Header, identity, trust, read-only status
    expect(
      await screen.findByRole("heading", { name: /Manual remediation proposal/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("execution_enabled: false").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("replay_verified_unsigned")).toBeInTheDocument();
    expect(screen.getAllByText(/Embedded untrusted key/i).length).toBeGreaterThanOrEqual(1);

    // Risk & impact disclosures
    expect(screen.getAllByText(/not a calibrated probability/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("0.68 / 1.00 (high)")).toBeInTheDocument();
    expect(screen.getByText("Brief authorization propagation window.")).toBeInTheDocument();

    // Actions distinguish manual change vs read-only check
    expect(screen.getByText("Proposed manual change")).toBeInTheDocument();
    expect(screen.getByText("Read-only check")).toBeInTheDocument();

    // Validation & rollback disclaimers
    expect(screen.getByText("403 denial rate")).toBeInTheDocument();
    expect(screen.getAllByText(/TRACEFORGE cannot execute rollback/i).length).toBeGreaterThanOrEqual(1);

    // Exports use backend data
    await user.click(screen.getByRole("button", { name: "Download JSON" }));
    expect(jsonSpy).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Download Markdown" }));
    expect(mdSpy).toHaveBeenCalledWith(
      expect.stringContaining("# Approval Package"),
      expect.stringMatching(/\.md$/),
    );

    // Two-step decision submission
    await user.type(screen.getByLabelText(/Reviewer Name/i), "Alex Demo");
    await user.type(screen.getByLabelText(/Decision Rationale/i), "Verified evidence and rollback.");
    await user.click(
      screen.getByRole("checkbox", { name: /I acknowledge that TRACEFORGE is strictly read-only/i }),
    );
    await user.click(screen.getByRole("button", { name: /Review & Confirm Decision/i }));
    const confirmBox = await screen.findByRole("region", { name: /Confirm human decision/i });
    expect(within(confirmBox).getByText(HASH_D)).toBeInTheDocument();
    await user.click(within(confirmBox).getByRole("button", { name: /Confirm & Submit Decision/i }));

    // Returned receipt displays honest actor & stateless flags
    expect((await screen.findAllByText("dec-dddddddd-0001")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("self_asserted_demo_actor").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/single_decision_enforced: false/i).length).toBeGreaterThanOrEqual(1);

    // Cryptographic verification: embedded first, then caller-pinned
    await user.click(screen.getByRole("button", { name: /Verify Package Signature/i }));
    const pkgVerifyRegion = await screen.findByRole("region", {
      name: "Package Verification Result",
    });
    expect(within(pkgVerifyRegion).getByText(/NOT independently trusted/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Use server-reported public key/i }));
    await user.click(screen.getByRole("button", { name: /Verify Package Signature/i }));
    expect(await within(pkgVerifyRegion).findByText("Valid (caller-pinned key)")).toBeInTheDocument();

    // Decision receipt verification reports missing_signature honestly
    await user.click(screen.getByRole("button", { name: /Verify Decision Receipt/i }));
    const decVerifyRegion = await screen.findByRole("region", {
      name: "Decision Receipt Verification Result",
    });
    expect(within(decVerifyRegion).getByText("Unsigned (missing signature)")).toBeInTheDocument();
  });

  it("restricts approval on ineligible packages and disables controls when expired", async () => {
    vi.stubGlobal(
      "fetch",
      setupCommonFetch({
        generate: () =>
          jsonResp(
            makePackageResponse(
              {},
              {
                approval_eligible: false,
                eligibility_note: "Insufficient evidence for manual mutation.",
                expires_at: PAST_TS,
              },
            ),
          ),
      }),
    );

    const user = await openRemediationAfterInvestigation();
    await user.click(screen.getByRole("button", { name: /Generate Approval Package/i }));

    expect(await screen.findByText(/Package expired:/i)).toBeInTheDocument();
    expect(screen.getByText(/Insufficient evidence for manual mutation/i)).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: /Approved for manual change/i }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Review & Confirm Decision/i }),
    ).toBeDisabled();
  });

  it("surfaces API 503 error and rejects malformed execution_enabled: true payloads", async () => {
    const fetchMock = setupCommonFetch({
      generate: () =>
        jsonResp(
          { error: { code: "signing_key_unavailable", message: "Approval signing key missing." } },
          503,
        ),
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = await openRemediationAfterInvestigation();
    await user.click(screen.getByRole("button", { name: /Generate Approval Package/i }));
    expect(await screen.findByText(/Approval signing key missing/i)).toBeInTheDocument();

    // Now return malformed package claiming execution_enabled: true -> rejected by runtime guard!
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/remediation/packages") {
        const bad = makePackageResponse();
        return Promise.resolve(
          jsonResp({ ...bad, execution_enabled: true, package: { ...bad.package, execution_enabled: true } }),
        );
      }
      return Promise.resolve(jsonResp(makeStatus(false)));
    });

    await user.click(screen.getByRole("button", { name: /Retry/i }));
    expect(
      await screen.findByText(/did not match the expected safe schema/i),
    ).toBeInTheDocument();
  });

  it("uploads and verifies a signed decision receipt with embedded, required-pinned, and caller-pinned key modes", async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    const fetchMock = setupCommonFetch({
      verifyDecision: (body) => {
        capturedBodies.push(body);
        const hasKey = Boolean(body.trusted_public_key_b64);
        const requirePinned = Boolean(body.require_pinned_key);
        if (!body.signature) {
          return jsonResp({
            valid: false,
            signature_valid: false,
            status: "missing_signature",
            key_id: null,
            key_trust: "none",
            key_pinned: false,
            reviewer_identity_authenticated: false,
            single_decision_enforced: false,
            bindings_checked: [],
            mismatches: ["Decision receipt signature is missing"],
            scope: "Ed25519 receipt scope.",
          } satisfies ApprovalSignatureVerificationResult);
        }
        if (requirePinned && !hasKey) {
          return jsonResp({
            valid: false,
            signature_valid: false,
            status: "unknown_signing_key",
            key_id: "1234567890abcdef",
            key_trust: "embedded_untrusted_key",
            key_pinned: false,
            reviewer_identity_authenticated: false,
            single_decision_enforced: false,
            bindings_checked: [],
            mismatches: ["Caller-pinned public key is required."],
            scope: "Ed25519 receipt scope.",
          } satisfies ApprovalSignatureVerificationResult);
        }
        return jsonResp({
          valid: true,
          signature_valid: true,
          status: hasKey ? "valid_caller_pinned" : "valid_embedded_untrusted_key",
          key_id: "1234567890abcdef",
          key_trust: hasKey ? "caller_pinned" : "embedded_untrusted_key",
          key_pinned: hasKey,
          reviewer_identity_authenticated: false,
          single_decision_enforced: false,
          bindings_checked: ["decision_digest_verified", "package_sha256_matches"],
          mismatches: [],
          scope: "Ed25519 receipt scope.",
        } satisfies ApprovalSignatureVerificationResult);
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = await openRemediationAfterInvestigation();
    await user.click(screen.getByRole("button", { name: /Generate Approval Package/i }));
    await screen.findByRole("region", { name: /Verify Decision Receipt/i });

    const pkg = makeApprovalPackage();
    const baseDecision = makeDecisionResponse(pkg);
    const signedReceipt: ApprovalDecisionResponse = {
      ...baseDecision,
      signature: makeDecisionSignature(baseDecision.decision),
    };

    const fileInput = screen.getByLabelText(/Upload Decision Receipt JSON/i);
    const signedFile = new File([JSON.stringify(signedReceipt)], "traceforge-decision-valid.json", {
      type: "application/json",
    });
    await user.upload(fileInput, signedFile);

    const verifyRegion = screen.getByRole("region", { name: /Verify Decision Receipt/i });
    expect(await within(verifyRegion).findByText("traceforge-decision-valid.json")).toBeInTheDocument();
    expect(within(verifyRegion).getByText("signature attached")).toBeInTheDocument();
    expect(within(verifyRegion).getByText("dec-dddddddd-0001")).toBeInTheDocument();

    // 1. Embedded untrusted key (blank key, requirePinned unchecked)
    await user.click(within(verifyRegion).getByRole("button", { name: /Verify Uploaded Receipt/i }));
    const resultCard = await screen.findByRole("region", {
      name: "Uploaded Decision Receipt Verification Result",
    });
    expect(within(resultCard).getByText(/NOT independently trusted/i)).toBeInTheDocument();
    expect(within(resultCard).getByText(/decision_id: dec-dddddddd-0001/i)).toBeInTheDocument();
    expect(within(resultCard).getByText(/key_pinned: false/i)).toBeInTheDocument();
    expect(within(resultCard).getByText(/reviewer_identity_authenticated: false/i)).toBeInTheDocument();
    expect(capturedBodies[0]).toMatchObject({
      package: { package_id: pkg.package_id, package_sha256: pkg.package_sha256 },
      decision: { decision_id: "dec-dddddddd-0001" },
      signature: { signature_b64: "C".repeat(88) },
      require_pinned_key: false,
    });
    expect(capturedBodies[0]).not.toHaveProperty("trusted_public_key_b64");

    // 2. Require caller-pinned key without providing one -> unknown_signing_key
    await user.click(
      screen.getByRole("checkbox", { name: /Require caller-pinned public key/i }),
    );
    await user.click(within(verifyRegion).getByRole("button", { name: /Verify Uploaded Receipt/i }));
    expect(
      await screen.findByText(/Caller-pinned public key is required/i),
    ).toBeInTheDocument();
    expect(capturedBodies[1]).toMatchObject({ require_pinned_key: true });

    // 3. Reuse existing caller-pinned key input -> valid_caller_pinned
    await user.click(screen.getByRole("button", { name: /Use server-reported public key/i }));
    await user.click(within(verifyRegion).getByRole("button", { name: /Verify Uploaded Receipt/i }));
    const pinnedCard = await screen.findByRole("region", {
      name: "Uploaded Decision Receipt Verification Result",
    });
    expect(within(pinnedCard).getByText("Valid (caller-pinned key)")).toBeInTheDocument();
    expect(within(pinnedCard).getByText(/key_pinned: true/i)).toBeInTheDocument();
    expect(capturedBodies[2]).toMatchObject({
      trusted_public_key_b64: "B".repeat(44),
      require_pinned_key: true,
    });

    // Clear removes loaded receipt and result card
    await user.click(within(verifyRegion).getByRole("button", { name: /Clear/i }));
    expect(
      screen.queryByRole("region", { name: "Uploaded Decision Receipt Verification Result" }),
    ).not.toBeInTheDocument();
    expect(within(verifyRegion).queryByText("traceforge-decision-valid.json")).not.toBeInTheDocument();

    // 4. Unsigned receipt -> missing_signature
    const unsignedFile = new File(
      [JSON.stringify({ decision: baseDecision.decision, signature: null })],
      "traceforge-decision-unsigned.json",
      { type: "application/json" },
    );
    await user.upload(fileInput, unsignedFile);
    expect(await within(verifyRegion).findByText("unsigned")).toBeInTheDocument();
    await user.click(within(verifyRegion).getByRole("button", { name: /Verify Uploaded Receipt/i }));
    const unsignedCard = await screen.findByRole("region", {
      name: "Uploaded Decision Receipt Verification Result",
    });
    expect(within(unsignedCard).getByText("Unsigned (missing signature)")).toBeInTheDocument();
  });

  it("handles tampered decision receipts (invalid_signature and HTTP 422), invalid JSON, and package mismatch warnings", async () => {
    let return422 = false;
    vi.stubGlobal(
      "fetch",
      setupCommonFetch({
        verifyDecision: () => {
          if (return422) {
            return jsonResp(
              {
                error: {
                  code: "validation_error",
                  message: "decision_sha256 does not match canonical decision payload.",
                },
              },
              422,
            );
          }
          return jsonResp({
            valid: false,
            signature_valid: false,
            status: "invalid_signature",
            key_id: "1234567890abcdef",
            key_trust: "caller_pinned",
            key_pinned: true,
            reviewer_identity_authenticated: false,
            single_decision_enforced: false,
            bindings_checked: ["decision_digest_verified"],
            mismatches: ["Ed25519 signature verification failed for decision receipt."],
            scope: "Ed25519 receipt scope.",
          } satisfies ApprovalSignatureVerificationResult);
        },
      }),
    );

    const user = await openRemediationAfterInvestigation();
    await user.click(screen.getByRole("button", { name: /Generate Approval Package/i }));
    await screen.findByRole("region", { name: /Verify Decision Receipt/i });

    const verifyRegion = screen.getByRole("region", { name: /Verify Decision Receipt/i });
    const fileInput = screen.getByLabelText(/Upload Decision Receipt JSON/i);

    // Invalid JSON upload shows inline alert without calling backend
    const badJsonFile = new File(["{not valid json"], "broken.json", { type: "application/json" });
    await user.upload(fileInput, badJsonFile);
    expect(await within(verifyRegion).findByRole("alert")).toHaveTextContent(
      /not valid JSON/i,
    );

    // Missing decision object shows inline alert
    const missingDecisionFile = new File([JSON.stringify({ hello: "world" })], "wrong.json", {
      type: "application/json",
    });
    await user.upload(fileInput, missingDecisionFile);
    expect(await within(verifyRegion).findByRole("alert")).toHaveTextContent(
      /Missing valid 'decision' object/i,
    );

    // Tampered receipt bound to a different package shows warning & backend invalid_signature result
    const pkg = makeApprovalPackage();
    const tamperedBase = makeDecisionResponse(pkg);
    const tamperedReceipt: ApprovalDecisionResponse = {
      ...tamperedBase,
      decision: {
        ...tamperedBase.decision,
        package_sha256: HASH_A,
      },
      signature: makeDecisionSignature({
        ...tamperedBase.decision,
        package_sha256: HASH_A,
      }),
    };
    const tamperedFile = new File(
      [JSON.stringify(tamperedReceipt)],
      "traceforge-decision-tampered.json",
      { type: "application/json" },
    );
    await user.upload(fileInput, tamperedFile);
    expect(
      await within(verifyRegion).findByText(/references a different package ID or SHA-256/i),
    ).toBeInTheDocument();

    await user.click(within(verifyRegion).getByRole("button", { name: /Verify Uploaded Receipt/i }));
    const tamperedCard = await screen.findByRole("region", {
      name: "Uploaded Decision Receipt Verification Result",
    });
    expect(within(tamperedCard).getByText("Invalid signature")).toBeInTheDocument();
    expect(within(tamperedCard).getByText(/valid: false · signature_valid: false/i)).toBeInTheDocument();
    expect(
      within(tamperedCard).getByText(/Ed25519 signature verification failed for decision receipt/i),
    ).toBeInTheDocument();

    // Unrehashed tampered receipt returning HTTP 422 displays ErrorBanner cleanly
    return422 = true;
    await user.click(within(verifyRegion).getByRole("button", { name: /Verify Uploaded Receipt/i }));
    expect(
      await screen.findByText(/decision_sha256 does not match canonical decision payload/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Uploaded Decision Receipt Verification Result" }),
    ).not.toBeInTheDocument();
  });

  it("wraps require-pinned-key checkbox text and inline code in a single span for clean mobile wrapping", async () => {
    vi.stubGlobal("fetch", setupCommonFetch({}));

    const user = await openRemediationAfterInvestigation();
    await user.click(screen.getByRole("button", { name: /Generate Approval Package/i }));

    const checkbox = await screen.findByRole("checkbox", {
      name: /Require caller-pinned public key/i,
    });
    const label = checkbox.closest("label");
    expect(label).not.toBeNull();
    expect(label).toHaveClass("flex", "items-start", "gap-2");
    expect(checkbox).toHaveClass("shrink-0");

    // Ensure the descriptive text and inline <code> share a single direct <span> child
    // rather than splitting into separate flex columns at narrow (375px) viewports.
    const directChildren = Array.from(label!.children);
    expect(directChildren).toHaveLength(2);
    expect(directChildren[0]).toBe(checkbox);
    const textWrapper = directChildren[1];
    expect(textWrapper?.tagName).toBe("SPAN");
    expect(textWrapper).toHaveClass("min-w-0");
    expect(textWrapper).toHaveTextContent(
      /Require caller-pinned public key \(reject embedded-only signatures as unknown_signing_key\)/,
    );
    expect(textWrapper?.querySelector("code")?.textContent).toBe("unknown_signing_key");
  });
});
