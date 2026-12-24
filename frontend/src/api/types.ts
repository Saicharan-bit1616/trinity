/**
 * Exact TypeScript mirrors of the TRINITY FastAPI and Pydantic v2 domain schemas.
 * Source of truth: api/models.py and src/trinity/domain/{models,analysis,trace}.py.
 * Do not invent fields or omit properties returned by the backend.
 */

export type SeverityLevel = "critical" | "high" | "medium" | "low" | "info" | "unknown";

export type SourceKind =
  | "logs"
  | "metrics"
  | "metadata"
  | "configuration"
  | "execution_history"
  | "git"
  | "bundle"
  | "alert"
  | "other";

export type TrustLevel = "untrusted" | "system_generated";

export type HypothesisStatus =
  | "proposed"
  | "investigating"
  | "supported"
  | "refuted"
  | "inconclusive"
  | "superseded";

export type StepStatus = "started" | "completed" | "failed" | "skipped";

export type DiagnosisStatus =
  | "confirmed_likely"
  | "probable"
  | "inconclusive"
  | "insufficient_evidence";

export type DetectionStatus =
  | "confirmed_incident"
  | "possible_anomaly"
  | "no_incident_detected"
  | "insufficient_evidence";

export type FailureDomain =
  | "data_pipeline"
  | "schema_contract"
  | "sql_transformation"
  | "auth_permission"
  | "api_dependency"
  | "infra_config"
  | "unknown";

export type TerminationReason =
  | "sufficient_evidence"
  | "no_incident_detected"
  | "no_more_actions"
  | "information_saturated"
  | "budget_exhausted_steps"
  | "budget_exhausted_tool_calls"
  | "budget_exhausted_time";

export type CounterfactualStatus = "passed" | "warning" | "failed";

export type TimelinePhase =
  | "change"
  | "trigger"
  | "symptom"
  | "impact"
  | "verification"
  | "context";

export type TraceEventKind =
  | "investigation_started"
  | "step_started"
  | "step_completed"
  | "step_failed"
  | "tool_invoked"
  | "evidence_recorded"
  | "hypothesis_updated"
  | "diagnosis_recorded"
  | "redaction_applied"
  | "investigation_completed"
  | "investigation_aborted";

export type ConfidenceBand = "high" | "medium" | "low";

// ---- Error envelope (api/models.py) ----

export interface ErrorDetail {
  readonly code: string;
  readonly message: string;
}

export interface ErrorResponse {
  readonly error: ErrorDetail;
}

// ---- System & Scenario schemas (api/models.py) ----

export interface HealthResponse {
  readonly status: "ok";
  readonly engine_version: string;
  readonly api_version: string;
}

export interface ScenarioSummary {
  readonly scenario_id: string;
  readonly bundle_id: string;
  readonly name: string;
  readonly description: string;
  readonly created_at: string | null;
  readonly evidence_categories: readonly string[];
  readonly artifact_count: number;
  readonly synthetic: boolean;
}

export interface ScenarioListResponse {
  readonly scenarios: readonly ScenarioSummary[];
}

export interface ManifestArtifactSummary {
  readonly artifact_id: string;
  readonly name: string;
  readonly relative_path: string;
  readonly kind: string;
  readonly media_type: string;
  readonly size_bytes: number;
  readonly sha256: string | null;
  readonly trust_level: TrustLevel;
}

export interface ScenarioManifestResponse {
  readonly scenario_id: string;
  readonly bundle_id: string;
  readonly schema_version: string;
  readonly created_at: string | null;
  readonly description: string;
  readonly artifact_count: number;
  readonly total_size_bytes: number;
  readonly evidence_categories: readonly string[];
  readonly artifacts: readonly ManifestArtifactSummary[];
  readonly synthetic: boolean;
}

// ---- Core domain models (src/trinity/domain/models.py) ----

export interface SourceReference {
  readonly source_kind: SourceKind;
  readonly source_name: string;
  readonly location: string;
  readonly record_id: string | null;
  readonly line_start: number | null;
  readonly line_end: number | null;
  readonly time_range_start: string | null;
  readonly time_range_end: string | null;
  readonly content_hash: string | null;
}

export interface Provenance {
  readonly connector_name: string;
  readonly source: SourceReference;
  readonly collected_at: string;
  readonly read_only: true;
  readonly trust_level: TrustLevel;
  readonly redacted: boolean;
  readonly redaction_count: number;
  readonly retrieval_query_hash: string | null;
  readonly raw_sha256: string | null;
}

export interface UncertaintyAssessment {
  readonly confidence: number;
  readonly data_gaps: readonly string[];
  readonly assumptions: readonly string[];
  readonly limitations: readonly string[];
  readonly competing_explanations_remain: boolean;
  readonly notes: string;
}

export interface IncidentSignal {
  readonly signal_id: string;
  readonly title: string;
  readonly summary: string;
  readonly severity: SeverityLevel;
  readonly incident_class: string;
  readonly detected_at: string;
  readonly received_at: string;
  readonly affected_components: readonly string[];
  readonly source: SourceReference;
  readonly tags: readonly string[];
  readonly raw_metadata: Readonly<Record<string, unknown>>;
  readonly trust_level: TrustLevel;
}

export interface Evidence {
  readonly evidence_id: string;
  readonly summary: string;
  readonly content: string | Readonly<Record<string, unknown>>;
  readonly observed_at: string | null;
  readonly recorded_at: string;
  readonly provenance: Provenance;
  readonly content_sha256: string;
  readonly trust_level: TrustLevel;
  readonly tags: readonly string[];
  readonly redaction_applied: boolean;
  readonly redaction_events: readonly string[];
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface Hypothesis {
  readonly hypothesis_id: string;
  readonly statement: string;
  readonly category: string;
  readonly status: HypothesisStatus;
  readonly confidence: number;
  readonly supporting_evidence_ids: readonly string[];
  readonly refuting_evidence_ids: readonly string[];
  readonly inconclusive_evidence_ids: readonly string[];
  readonly competing_with: readonly string[];
  readonly assumptions: readonly string[];
  readonly missing_evidence: readonly string[];
  readonly uncertainty_notes: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface InvestigationStep {
  readonly step_id: string;
  readonly sequence: number;
  readonly name: string;
  readonly objective: string;
  readonly status: StepStatus;
  readonly started_at: string;
  readonly completed_at: string | null;
  readonly tool_name: string | null;
  readonly connector_name: string | null;
  readonly read_only: true;
  readonly input_summary: Readonly<Record<string, unknown>>;
  readonly input_sha256: string | null;
  readonly output_summary: string;
  readonly output_sha256: string | null;
  readonly evidence_ids_produced: readonly string[];
  readonly evidence_ids_cited: readonly string[];
  readonly hypothesis_ids_affected: readonly string[];
  readonly error_message: string | null;
}

export interface RootCauseDiagnosis {
  readonly diagnosis_id: string;
  readonly status: DiagnosisStatus;
  readonly summary: string;
  readonly root_cause_statement: string | null;
  readonly primary_hypothesis_id: string | null;
  readonly alternative_hypothesis_ids: readonly string[];
  readonly supporting_evidence_ids: readonly string[];
  readonly contradicting_evidence_ids: readonly string[];
  readonly causal_chain: readonly string[];
  readonly uncertainty: UncertaintyAssessment;
  readonly diagnosed_at: string;
}

export interface IncidentReport {
  readonly schema_version: string;
  readonly report_id: string;
  readonly signal: IncidentSignal;
  readonly diagnosis: RootCauseDiagnosis;
  readonly hypotheses: readonly Hypothesis[];
  readonly evidence: readonly Evidence[];
  readonly steps: readonly InvestigationStep[];
  readonly trace_id: string;
  readonly generated_at: string;
  readonly limitations: readonly string[];
  readonly recommended_next_checks: readonly string[];
  readonly reproducibility_digest: string | null;
}

// ---- Trace models (src/trinity/domain/trace.py) ----

export interface ReproducibilityMetadata {
  readonly schema_version: string;
  readonly framework_version: string;
  readonly strategy_name: string;
  readonly strategy_version: string;
  readonly random_seed: number | null;
  readonly config_snapshot: Readonly<Record<string, unknown>>;
  readonly config_sha256: string;
  readonly environment_fingerprint: Readonly<Record<string, string>>;
}

export interface ToolInvocationRecord {
  readonly invocation_id: string;
  readonly step_id: string;
  readonly tool_name: string;
  readonly connector_name: string | null;
  readonly read_only: true;
  readonly untrusted_output: boolean;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly parameters_sha256: string;
  readonly output_sha256: string | null;
  readonly started_at: string;
  readonly duration_ms: number;
  readonly succeeded: boolean;
  readonly error_type: string | null;
  readonly error_message: string | null;
  readonly evidence_ids_emitted: readonly string[];
}

export interface TraceEvent {
  readonly event_id: string;
  readonly sequence: number;
  readonly kind: TraceEventKind;
  readonly timestamp: string;
  readonly step_id: string | null;
  readonly message: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly evidence_ids: readonly string[];
  readonly hypothesis_ids: readonly string[];
}

export interface InvestigationTrace {
  readonly trace_id: string;
  readonly signal_id: string;
  readonly started_at: string;
  readonly completed_at: string | null;
  readonly reproducibility: ReproducibilityMetadata;
  readonly steps: readonly InvestigationStep[];
  readonly tool_invocations: readonly ToolInvocationRecord[];
  readonly events: readonly TraceEvent[];
  readonly evidence_ids: readonly string[];
}

// ---- Analysis & Outcome models (src/trinity/domain/analysis.py) ----

export interface InvestigationBudget {
  readonly max_steps?: number;
  readonly max_tool_calls?: number;
  readonly max_seconds?: number;
  readonly min_confidence_to_stop?: number;
  readonly min_margin_to_stop?: number;
}

export interface ResourceUsage {
  readonly steps_executed: number;
  readonly tool_calls_executed: number;
  readonly artifacts_inspected: number;
  readonly artifacts_available: number;
  readonly evidence_recorded: number;
  readonly elapsed_ms: number;
}

export interface DetectionResult {
  readonly status: DetectionStatus;
  readonly severity: SeverityLevel;
  readonly primary_domain: FailureDomain;
  readonly candidate_domains: readonly FailureDomain[];
  readonly affected_components: readonly string[];
  readonly anomaly_evidence_ids: readonly string[];
  readonly healthy_evidence_ids: readonly string[];
  readonly rationale: string;
  readonly confidence: number;
}

export interface TimelineEvent {
  readonly event_id: string;
  readonly evidence_id: string;
  readonly timestamp: string | null;
  readonly phase: TimelinePhase;
  readonly source_kind: SourceKind;
  readonly domain: FailureDomain;
  readonly summary: string;
  readonly components: readonly string[];
  readonly is_observed_fact: true;
}

export interface InferredCausalLink {
  readonly from_evidence_id: string;
  readonly to_evidence_id: string;
  readonly from_component: string | null;
  readonly to_component: string | null;
  readonly temporal_delta_seconds: number | null;
  readonly confidence: number;
  readonly rationale: string;
  readonly inferred: true;
}

export interface BlastRadiusAssessment {
  readonly directly_affected_components: readonly string[];
  readonly observed_downstream_components: readonly string[];
  readonly potentially_affected_components: readonly string[];
  readonly propagation_paths: readonly (readonly string[])[];
  readonly supporting_evidence_ids: readonly string[];
  readonly confidence: number;
  readonly summary: string;
}

export interface CounterfactualCheck {
  readonly check_id: string;
  readonly name: string;
  readonly status: CounterfactualStatus;
  readonly hypothesis_id: string;
  readonly question: string;
  readonly finding: string;
  readonly falsification_criterion: string;
  readonly evidence_ids_checked: readonly string[];
  readonly confidence_delta: number;
}

export interface ReplayedAction {
  readonly sequence: number;
  readonly step_id: string;
  readonly name: string;
  readonly tool_name: string | null;
  readonly status: string;
  readonly evidence_ids_produced: readonly string[];
  readonly selection_rationale: string;
}

export interface HypothesisTransition {
  readonly sequence: number;
  readonly timestamp: string;
  readonly hypothesis_id: string;
  readonly message: string;
  readonly status: string | null;
  readonly confidence: number | null;
}

export interface ReplayVerification {
  readonly valid: boolean;
  readonly trace_id: string;
  readonly computed_digest: string;
  readonly checks_passed: readonly string[];
  readonly discrepancies: readonly string[];
  readonly reconstructed_actions: readonly ReplayedAction[];
  readonly hypothesis_transitions: readonly HypothesisTransition[];
  readonly termination_reason: string | null;
  readonly resource_usage: Readonly<Record<string, unknown>>;
}

export interface InvestigationOutcome {
  readonly bundle_id: string;
  readonly report: IncidentReport;
  readonly trace: InvestigationTrace;
  readonly detection: DetectionResult;
  readonly timeline: readonly TimelineEvent[];
  readonly causal_links: readonly InferredCausalLink[];
  readonly blast_radius: BlastRadiusAssessment;
  readonly counterfactuals: readonly CounterfactualCheck[];
  readonly termination_reason: TerminationReason;
  readonly termination_rationale: string;
  readonly resource_usage: ResourceUsage;
  readonly confidence_rationale: string;
}

// ---- Request & Response envelopes (api/models.py) ----

export interface InvestigateRequest {
  readonly scenario_id: string;
  readonly budget?: InvestigationBudget;
  readonly random_seed?: number;
}

export interface InvestigateResponse {
  readonly scenario_id: string;
  readonly bundle_id: string;
  readonly confidence_note: string;
  readonly outcome: InvestigationOutcome;
  readonly markdown_report: string;
}

export interface ReplayRequest {
  readonly trace: InvestigationTrace;
  readonly report?: IncidentReport;
}

export interface ReplayResponse {
  readonly verification: ReplayVerification;
  readonly verification_scope: string;
  readonly report_fully_authenticated: false;
  readonly limitations: readonly string[];
}

export interface LiveStatusResponse {
  readonly configured: boolean;
  readonly reachable: boolean;
  readonly source: "prometheus";
  readonly target_service_hint: string;
  readonly fallback: "offline_bundles";
  readonly message: string;
}

export interface LiveInvestigateRequest {
  readonly service?: string;
  readonly lookback_minutes?: number;
  readonly baseline_minutes?: number;
  readonly budget?: InvestigationBudget;
  readonly random_seed?: number;
}

export interface AttestationPayload {
  readonly schema_version: string;
  readonly algorithm: "Ed25519";
  readonly key_id: string;
  readonly report_id: string;
  readonly trace_id: string;
  readonly trace_digest: string;
  readonly signal_sha256: string;
  readonly diagnosis_sha256: string;
  readonly hypotheses_sha256: string;
  readonly evidence_entries_sha256: string;
  readonly counterfactuals_sha256: string;
  readonly timeline_sha256: string;
  readonly blast_radius_sha256: string;
  readonly termination_reason: string;
  readonly signed_at: string;
}

export interface ReportAttestation {
  readonly payload: AttestationPayload;
  readonly signature_b64: string;
  readonly public_key_b64: string;
  readonly signer_trust: "server_configured" | "ephemeral_local_key";
  readonly scope: string;
}

export interface LiveInvestigateResponse extends InvestigateResponse {
  readonly source_mode: "live_prometheus" | "custom_evidence";
  readonly attestation: ReportAttestation;
}

export interface AttestationVerificationResult {
  readonly valid: boolean;
  readonly signature_valid: boolean;
  readonly bindings_checked: readonly string[];
  readonly mismatches: readonly string[];
  readonly key_id: string;
  readonly key_trust:
    | "caller_pinned"
    | "server_configured"
    | "ephemeral_local_key"
    | "embedded_untrusted_key";
  readonly scope: string;
}

// ---- Client wrapper metadata ----

export interface ApiResult<T> {
  readonly data: T;
  readonly requestId: string | null;
}
