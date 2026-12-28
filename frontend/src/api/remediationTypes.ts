/**
 * TypeScript mirrors for TRACEFORGE Level 2 remediation & approval contracts.
 * Field names match `src/trinity/domain/remediation.py`,
 * `src/trinity/security/approval_signing.py`, and `api/remediation_models.py`.
 */

export type TargetEnvironment = "staging" | "production" | "unspecified";

export type RiskLevel = "low" | "medium" | "high" | "critical";

export type ActionCategory =
  | "read_only_check"
  | "config_change"
  | "policy_change"
  | "rollback_change"
  | "capacity_change"
  | "code_fix"
  | "unknown";

export type ApprovalStatus =
  | "pending_human_review"
  | "approved_for_manual_change"
  | "rejected"
  | "needs_more_evidence"
  | "expired";

export type DecisionOutcomeLiteral =
  | "approved_for_manual_change"
  | "rejected"
  | "needs_more_evidence";

export type SourceInvestigationTrust =
  | "unverified_client_supplied"
  | "replay_verified_unsigned"
  | "attestation_embedded_untrusted_key"
  | "attestation_caller_pinned";

export type SignatureVerificationStatus =
  | "valid_caller_pinned"
  | "valid_embedded_untrusted_key"
  | "invalid_signature"
  | "missing_signature"
  | "unknown_signing_key";

export type KeyTrustMode =
  | "caller_pinned"
  | "server_configured"
  | "ephemeral_local_key"
  | "embedded_untrusted_key"
  | "none";

export interface RemediationAction {
  readonly action_id: string;
  readonly title: string;
  readonly description: string;
  readonly category: ActionCategory;
  readonly target_component: string;
  readonly hypothesis_id: string | null;
  readonly supporting_evidence_ids: readonly string[];
  readonly contradicting_evidence_ids: readonly string[];
  readonly rationale: string;
  readonly priority: number;
  readonly read_only_action: boolean;
  readonly manual_guidance: string;
}

export interface RiskFactor {
  readonly factor_id: string;
  readonly name: string;
  readonly level: RiskLevel;
  readonly description: string;
  readonly evidence_ids: readonly string[];
}

export interface RiskAssessment {
  readonly overall_level: RiskLevel;
  readonly score: number;
  readonly summary: string;
  readonly factors: readonly RiskFactor[];
  readonly target_environment: TargetEnvironment;
  readonly uncertainty_note: string;
}

export interface ImpactAnalysis {
  readonly directly_affected_components: readonly string[];
  readonly observed_downstream_components: readonly string[];
  readonly potentially_affected_components: readonly string[];
  readonly propagation_paths: readonly (readonly string[])[];
  readonly expected_disruption: string;
  readonly recovery_expectations: string;
  readonly supporting_evidence_ids: readonly string[];
  readonly blast_radius_confidence: number;
}

export interface ValidationCheck {
  readonly check_id: string;
  readonly name: string;
  readonly description: string;
  readonly success_criterion: string;
  readonly read_only: true;
  readonly target_component: string | null;
}

export interface ValidationPlan {
  readonly summary: string;
  readonly observation_window_minutes: number;
  readonly checks: readonly ValidationCheck[];
  readonly overall_success_criteria: string;
}

export interface RollbackPlan {
  readonly summary: string;
  readonly preconditions: readonly string[];
  readonly reversal_steps: readonly string[];
  readonly abort_triggers: readonly string[];
  readonly estimated_rollback_minutes: number;
  readonly reversible: boolean;
}

export interface ApprovalRequirements {
  readonly required_reviewer_roles: readonly string[];
  readonly minimum_approvers: number;
  readonly rationale_required: true;
  readonly separation_of_duties_recommended: boolean;
  readonly notes: string;
}

export interface ApprovalPackage {
  readonly schema_version: string;
  readonly package_id: string;
  readonly source_report_id: string;
  readonly source_trace_id: string;
  readonly source_trace_digest: string;
  readonly source_diagnosis_digest: string;
  readonly source_diagnosis_status: string;
  readonly source_evidence_ids: readonly string[];
  readonly source_hypothesis_ids: readonly string[];
  readonly source_investigation_trust: SourceInvestigationTrust;
  readonly source_attestation_key_id: string | null;
  readonly source_attestation_payload_sha256: string | null;
  readonly title: string;
  readonly summary: string;
  readonly approval_eligible: boolean;
  readonly eligibility_note: string;
  readonly preconditions: readonly string[];
  readonly actions: readonly RemediationAction[];
  readonly risk_assessment: RiskAssessment;
  readonly impact_analysis: ImpactAnalysis;
  readonly validation_plan: ValidationPlan;
  readonly rollback_plan: RollbackPlan;
  readonly approval_requirements: ApprovalRequirements;
  readonly status: ApprovalStatus;
  readonly execution_enabled: false;
  readonly created_at: string;
  readonly expires_at: string;
  readonly limitations: readonly string[];
  readonly package_sha256: string;
}

export interface ApprovalPackageSignaturePayload {
  readonly schema_version: string;
  readonly signature_kind: "approval_package";
  readonly algorithm: "Ed25519";
  readonly key_id: string;
  readonly package_id: string;
  readonly package_sha256: string;
  readonly package_canonical_sha256: string;
  readonly source_report_id: string;
  readonly source_trace_id: string;
  readonly source_trace_digest: string;
  readonly source_diagnosis_digest: string;
  readonly source_investigation_trust: SourceInvestigationTrust;
  readonly status: ApprovalStatus;
  readonly execution_enabled: false;
  readonly created_at: string;
  readonly expires_at: string;
  readonly signed_at: string;
}

export interface ApprovalPackageSignature {
  readonly payload: ApprovalPackageSignaturePayload;
  readonly signature_b64: string;
  readonly public_key_b64: string | null;
  readonly signer_trust: "server_configured" | "ephemeral_local_key";
  readonly scope: string;
}

export interface DecisionReceiptSignaturePayload {
  readonly schema_version: string;
  readonly signature_kind: "approval_decision_receipt";
  readonly algorithm: "Ed25519";
  readonly key_id: string;
  readonly decision_id: string;
  readonly decision_sha256: string;
  readonly decision_canonical_sha256: string;
  readonly package_id: string;
  readonly package_sha256: string;
  readonly decision: ApprovalStatus;
  readonly approver_identity_trust: "self_asserted_demo_actor";
  readonly decided_at: string;
  readonly execution_enabled: false;
  readonly single_decision_enforced: false;
  readonly previous_decision_id: string | null;
  readonly previous_decision_sha256: string | null;
  readonly signed_at: string;
}

export interface DecisionReceiptSignature {
  readonly payload: DecisionReceiptSignaturePayload;
  readonly signature_b64: string;
  readonly public_key_b64: string | null;
  readonly signer_trust: "server_configured" | "ephemeral_local_key";
  readonly scope: string;
}

export interface ApprovalAuditEvent {
  readonly event_id: string;
  readonly sequence: number;
  readonly event_kind:
    | "package_created"
    | "package_exported"
    | "decision_recorded"
    | "package_expired"
    | "verification_checked";
  readonly timestamp: string;
  readonly package_id: string;
  readonly package_sha256: string;
  readonly actor_label: string;
  readonly actor_identity_trust: "system_read_only" | "self_asserted_demo_actor";
  readonly summary: string;
  readonly decision_id: string | null;
  readonly previous_event_sha256: string | null;
  readonly event_sha256: string;
}

export interface ApprovalDecisionRequest {
  readonly package_id: string;
  readonly package_sha256: string;
  readonly decision: DecisionOutcomeLiteral;
  readonly reviewer_name: string;
  readonly reviewer_role: string;
  readonly rationale: string;
  readonly acknowledgment_read_only: true;
  readonly previous_decision_id?: string | null;
  readonly previous_decision_sha256?: string | null;
}

export interface ApprovalDecisionRecord {
  readonly schema_version: string;
  readonly decision_id: string;
  readonly package_id: string;
  readonly package_sha256: string;
  readonly decision: ApprovalStatus;
  readonly reviewer_name: string;
  readonly reviewer_role: string;
  readonly approver_identity_trust: "self_asserted_demo_actor";
  readonly rationale: string;
  readonly acknowledgment_read_only: true;
  readonly decided_at: string;
  readonly execution_enabled: false;
  readonly previous_decision_id: string | null;
  readonly previous_decision_sha256: string | null;
  readonly single_decision_enforced: false;
  readonly stateless_limitation_note: string;
  readonly decision_sha256: string;
}

export interface ApprovalSignatureVerificationResult {
  readonly valid: boolean;
  readonly signature_valid: boolean;
  readonly status: SignatureVerificationStatus;
  readonly key_id: string | null;
  readonly key_trust: KeyTrustMode;
  readonly key_pinned: boolean;
  readonly reviewer_identity_authenticated: false;
  readonly single_decision_enforced: false;
  readonly bindings_checked: readonly string[];
  readonly mismatches: readonly string[];
  readonly scope: string;
}

export interface RemediationStatusResponse {
  readonly execution_enabled: false;
  readonly read_only: true;
  readonly stateless_mode: true;
  readonly single_decision_enforced: false;
  readonly signing_configured: boolean;
  readonly signing_key_id: string | null;
  readonly signing_public_key_b64: string | null;
  readonly signer_trust: "server_configured" | "ephemeral_local_key" | null;
  readonly message: string;
}

export interface GenerateApprovalPackageRequest {
  readonly scenario_id: string;
  readonly target_environment?: TargetEnvironment;
  readonly ttl_minutes?: number;
  readonly random_seed?: number;
  readonly sign?: boolean;
}

export interface ApprovalPackageResponse {
  readonly package_id: string;
  readonly package_sha256: string;
  readonly approval_status: ApprovalStatus;
  readonly signature_status: SignatureVerificationStatus;
  readonly investigation_trust: SourceInvestigationTrust;
  readonly execution_enabled: false;
  readonly read_only: true;
  readonly single_decision_enforced: false;
  readonly package: ApprovalPackage;
  readonly signature: ApprovalPackageSignature | null;
  readonly markdown: string;
  readonly limitations: readonly string[];
}

export interface SignApprovalPackageResponse {
  readonly package_id: string;
  readonly package_sha256: string;
  readonly signature_status: SignatureVerificationStatus;
  readonly execution_enabled: false;
  readonly signature: ApprovalPackageSignature;
  readonly markdown: string;
}

export interface ApprovalDecisionResponse {
  readonly package_id: string;
  readonly package_sha256: string;
  readonly decision_id: string;
  readonly approval_status: ApprovalStatus;
  readonly approver_identity_trust: "self_asserted_demo_actor";
  readonly signature_status: SignatureVerificationStatus;
  readonly signed: boolean;
  readonly execution_enabled: false;
  readonly read_only: true;
  readonly single_decision_enforced: false;
  readonly stateless_limitation_note: string;
  readonly decision: ApprovalDecisionRecord;
  readonly signature: DecisionReceiptSignature | null;
  readonly audit_event: ApprovalAuditEvent;
  readonly limitations: readonly string[];
}
