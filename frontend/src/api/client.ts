import { ApiError } from "./errors";
import { extractRawReplaySlices, isRawJsonObject, type RawReplaySlices } from "./rawJson";
import type {
  ApiResult,
  AttestationVerificationResult,
  ErrorResponse,
  HealthResponse,
  InvestigateRequest,
  InvestigateResponse,
  InvestigationOutcome,
  LiveInvestigateRequest,
  LiveInvestigateResponse,
  LiveStatusResponse,
  ReplayRequest,
  ReplayResponse,
  ReportAttestation,
  ScenarioListResponse,
  ScenarioManifestResponse,
} from "./types";

export const API_BASE_PATH = "/api";

export interface RequestOptions {
  readonly signal?: AbortSignal;
}

export interface InvestigateApiResult extends ApiResult<InvestigateResponse> {
  readonly rawReplaySlices: RawReplaySlices | null;
}

// ---- Reusable runtime type guards ----

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isNumber(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isArrayOf(value: unknown, check: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(check);
}

function isErrorEnvelope(value: unknown): value is ErrorResponse {
  if (!isRecord(value) || !isRecord(value.error)) {
    return false;
  }
  return isString(value.error.code) && isString(value.error.message);
}

function isHealthResponse(value: unknown): value is HealthResponse {
  return (
    isRecord(value) &&
    value.status === "ok" &&
    isString(value.engine_version) &&
    isString(value.api_version)
  );
}

function isScenarioSummary(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.scenario_id) &&
    isString(value.bundle_id) &&
    isString(value.name) &&
    isString(value.description) &&
    isNullableString(value.created_at) &&
    isStringArray(value.evidence_categories) &&
    isNumber(value.artifact_count) &&
    isBoolean(value.synthetic)
  );
}

function isScenarioListResponse(value: unknown): value is ScenarioListResponse {
  return isRecord(value) && isArrayOf(value.scenarios, isScenarioSummary);
}

function isManifestArtifactSummary(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.artifact_id) &&
    isString(value.name) &&
    isString(value.relative_path) &&
    isString(value.kind) &&
    isString(value.media_type) &&
    isNumber(value.size_bytes) &&
    isNullableString(value.sha256) &&
    isString(value.trust_level)
  );
}

function isScenarioManifestResponse(value: unknown): value is ScenarioManifestResponse {
  return (
    isRecord(value) &&
    isString(value.scenario_id) &&
    isString(value.bundle_id) &&
    isString(value.schema_version) &&
    isNullableString(value.created_at) &&
    isString(value.description) &&
    isNumber(value.artifact_count) &&
    isNumber(value.total_size_bytes) &&
    isStringArray(value.evidence_categories) &&
    isArrayOf(value.artifacts, isManifestArtifactSummary) &&
    isBoolean(value.synthetic)
  );
}

function isSourceReference(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.source_kind) &&
    isString(value.source_name) &&
    isString(value.location) &&
    isNullableString(value.record_id) &&
    isNullableNumber(value.line_start) &&
    isNullableNumber(value.line_end) &&
    isNullableString(value.time_range_start) &&
    isNullableString(value.time_range_end) &&
    isNullableString(value.content_hash)
  );
}

function isProvenance(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.connector_name) &&
    isSourceReference(value.source) &&
    isString(value.collected_at) &&
    value.read_only === true &&
    isString(value.trust_level) &&
    isBoolean(value.redacted) &&
    isNumber(value.redaction_count) &&
    isNullableString(value.retrieval_query_hash) &&
    isNullableString(value.raw_sha256)
  );
}

function isEvidence(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.evidence_id) &&
    isString(value.summary) &&
    (isString(value.content) || isRecord(value.content)) &&
    isNullableString(value.observed_at) &&
    isString(value.recorded_at) &&
    isProvenance(value.provenance) &&
    isString(value.content_sha256) &&
    isString(value.trust_level) &&
    isStringArray(value.tags) &&
    isBoolean(value.redaction_applied) &&
    isStringArray(value.redaction_events) &&
    isRecord(value.metadata)
  );
}

function isHypothesis(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.hypothesis_id) &&
    isString(value.statement) &&
    isString(value.category) &&
    isString(value.status) &&
    isNumber(value.confidence) &&
    isStringArray(value.supporting_evidence_ids) &&
    isStringArray(value.refuting_evidence_ids) &&
    isStringArray(value.inconclusive_evidence_ids) &&
    isStringArray(value.competing_with) &&
    isStringArray(value.assumptions) &&
    isStringArray(value.missing_evidence) &&
    isString(value.uncertainty_notes) &&
    isString(value.created_at) &&
    isString(value.updated_at)
  );
}

function isInvestigationStep(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.step_id) &&
    isNumber(value.sequence) &&
    isString(value.name) &&
    isString(value.objective) &&
    isString(value.status) &&
    isString(value.started_at) &&
    isNullableString(value.completed_at) &&
    isNullableString(value.tool_name) &&
    isNullableString(value.connector_name) &&
    value.read_only === true &&
    isRecord(value.input_summary) &&
    isNullableString(value.input_sha256) &&
    isString(value.output_summary) &&
    isNullableString(value.output_sha256) &&
    isStringArray(value.evidence_ids_produced) &&
    isStringArray(value.evidence_ids_cited) &&
    isStringArray(value.hypothesis_ids_affected) &&
    isNullableString(value.error_message)
  );
}

function isUncertaintyAssessment(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNumber(value.confidence) &&
    isStringArray(value.data_gaps) &&
    isStringArray(value.assumptions) &&
    isStringArray(value.limitations) &&
    isBoolean(value.competing_explanations_remain) &&
    isString(value.notes)
  );
}

function isDiagnosis(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.diagnosis_id) &&
    isString(value.status) &&
    isString(value.summary) &&
    isNullableString(value.root_cause_statement) &&
    isNullableString(value.primary_hypothesis_id) &&
    isStringArray(value.alternative_hypothesis_ids) &&
    isStringArray(value.supporting_evidence_ids) &&
    isStringArray(value.contradicting_evidence_ids) &&
    isStringArray(value.causal_chain) &&
    isUncertaintyAssessment(value.uncertainty) &&
    isString(value.diagnosed_at)
  );
}

function isIncidentSignal(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.signal_id) &&
    isString(value.title) &&
    isString(value.summary) &&
    isString(value.severity) &&
    isString(value.incident_class) &&
    isString(value.detected_at) &&
    isString(value.received_at) &&
    isStringArray(value.affected_components) &&
    isSourceReference(value.source) &&
    isStringArray(value.tags) &&
    isRecord(value.raw_metadata) &&
    isString(value.trust_level)
  );
}

function isIncidentReport(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.schema_version) &&
    isString(value.report_id) &&
    isIncidentSignal(value.signal) &&
    isDiagnosis(value.diagnosis) &&
    isArrayOf(value.hypotheses, isHypothesis) &&
    isArrayOf(value.evidence, isEvidence) &&
    isArrayOf(value.steps, isInvestigationStep) &&
    isString(value.trace_id) &&
    isString(value.generated_at) &&
    isStringArray(value.limitations) &&
    isStringArray(value.recommended_next_checks) &&
    isNullableString(value.reproducibility_digest)
  );
}

function isToolInvocationRecord(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.invocation_id) &&
    isString(value.step_id) &&
    isString(value.tool_name) &&
    isNullableString(value.connector_name) &&
    value.read_only === true &&
    isBoolean(value.untrusted_output) &&
    isRecord(value.parameters) &&
    isString(value.parameters_sha256) &&
    isNullableString(value.output_sha256) &&
    isString(value.started_at) &&
    isNumber(value.duration_ms) &&
    isBoolean(value.succeeded) &&
    isNullableString(value.error_type) &&
    isNullableString(value.error_message) &&
    isStringArray(value.evidence_ids_emitted)
  );
}

function isTraceEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.event_id) &&
    isNumber(value.sequence) &&
    isString(value.kind) &&
    isString(value.timestamp) &&
    isNullableString(value.step_id) &&
    isString(value.message) &&
    isRecord(value.payload) &&
    isStringArray(value.evidence_ids) &&
    isStringArray(value.hypothesis_ids)
  );
}

function isInvestigationTrace(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.trace_id) &&
    isString(value.signal_id) &&
    isString(value.started_at) &&
    isNullableString(value.completed_at) &&
    isRecord(value.reproducibility) &&
    isString(value.reproducibility.config_sha256) &&
    isRecord(value.reproducibility.config_snapshot) &&
    isArrayOf(value.steps, isInvestigationStep) &&
    isArrayOf(value.tool_invocations, isToolInvocationRecord) &&
    isArrayOf(value.events, isTraceEvent) &&
    isStringArray(value.evidence_ids)
  );
}

function isDetectionResult(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.status) &&
    isString(value.severity) &&
    isString(value.primary_domain) &&
    isStringArray(value.candidate_domains) &&
    isStringArray(value.affected_components) &&
    isStringArray(value.anomaly_evidence_ids) &&
    isStringArray(value.healthy_evidence_ids) &&
    isString(value.rationale) &&
    isNumber(value.confidence)
  );
}

function isTimelineEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.event_id) &&
    isString(value.evidence_id) &&
    isNullableString(value.timestamp) &&
    isString(value.phase) &&
    isString(value.source_kind) &&
    isString(value.domain) &&
    isString(value.summary) &&
    isStringArray(value.components) &&
    value.is_observed_fact === true
  );
}

function isInferredCausalLink(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.from_evidence_id) &&
    isString(value.to_evidence_id) &&
    isNullableString(value.from_component) &&
    isNullableString(value.to_component) &&
    isNullableNumber(value.temporal_delta_seconds) &&
    isNumber(value.confidence) &&
    isString(value.rationale) &&
    value.inferred === true
  );
}

function isBlastRadius(value: unknown): boolean {
  return (
    isRecord(value) &&
    isStringArray(value.directly_affected_components) &&
    isStringArray(value.observed_downstream_components) &&
    isStringArray(value.potentially_affected_components) &&
    isArrayOf(value.propagation_paths, isStringArray) &&
    isStringArray(value.supporting_evidence_ids) &&
    isNumber(value.confidence) &&
    isString(value.summary)
  );
}

function isCounterfactualCheck(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.check_id) &&
    isString(value.name) &&
    isString(value.status) &&
    isString(value.hypothesis_id) &&
    isString(value.question) &&
    isString(value.finding) &&
    isString(value.falsification_criterion) &&
    isStringArray(value.evidence_ids_checked) &&
    isNumber(value.confidence_delta)
  );
}

function isResourceUsage(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNumber(value.steps_executed) &&
    isNumber(value.tool_calls_executed) &&
    isNumber(value.artifacts_inspected) &&
    isNumber(value.artifacts_available) &&
    isNumber(value.evidence_recorded) &&
    isNumber(value.elapsed_ms)
  );
}

function isInvestigateResponse(value: unknown): value is InvestigateResponse {
  if (
    !isRecord(value) ||
    !isString(value.scenario_id) ||
    !isString(value.bundle_id) ||
    !isString(value.confidence_note) ||
    !isString(value.markdown_report) ||
    !isRecord(value.outcome)
  ) {
    return false;
  }
  const outcome = value.outcome;
  return (
    isString(outcome.bundle_id) &&
    isIncidentReport(outcome.report) &&
    isInvestigationTrace(outcome.trace) &&
    isDetectionResult(outcome.detection) &&
    isArrayOf(outcome.timeline, isTimelineEvent) &&
    isArrayOf(outcome.causal_links, isInferredCausalLink) &&
    isBlastRadius(outcome.blast_radius) &&
    isArrayOf(outcome.counterfactuals, isCounterfactualCheck) &&
    isString(outcome.termination_reason) &&
    isString(outcome.termination_rationale) &&
    isResourceUsage(outcome.resource_usage) &&
    isString(outcome.confidence_rationale)
  );
}

function isReplayedAction(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNumber(value.sequence) &&
    isString(value.step_id) &&
    isString(value.name) &&
    isNullableString(value.tool_name) &&
    isString(value.status) &&
    isStringArray(value.evidence_ids_produced) &&
    isString(value.selection_rationale)
  );
}

function isHypothesisTransition(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNumber(value.sequence) &&
    isString(value.timestamp) &&
    isString(value.hypothesis_id) &&
    isString(value.message) &&
    isNullableString(value.status) &&
    isNullableNumber(value.confidence)
  );
}

function isReplayResponse(value: unknown): value is ReplayResponse {
  return (
    isRecord(value) &&
    isRecord(value.verification) &&
    isBoolean(value.verification.valid) &&
    isString(value.verification.trace_id) &&
    isString(value.verification.computed_digest) &&
    isStringArray(value.verification.checks_passed) &&
    isStringArray(value.verification.discrepancies) &&
    isArrayOf(value.verification.reconstructed_actions, isReplayedAction) &&
    isArrayOf(value.verification.hypothesis_transitions, isHypothesisTransition) &&
    isNullableString(value.verification.termination_reason) &&
    isRecord(value.verification.resource_usage) &&
    isString(value.verification_scope) &&
    value.report_fully_authenticated === false &&
    isStringArray(value.limitations)
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

interface RawApiResult<T> extends ApiResult<T> {
  readonly rawText: string;
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  validate: (payload: unknown) => payload is T,
): Promise<RawApiResult<T>> {
  const url = `${API_BASE_PATH}${path}`;
  let response: Response;

  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiError(
      {
        kind: "network",
        status: null,
        code: "network_error",
        message: "Unable to reach the TRACEFORGE backend API.",
        requestId: null,
      },
      { cause: error },
    );
  }

  const requestId = response.headers.get("x-request-id");
  let rawText: string;

  try {
    rawText = await response.text();
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiError(
      {
        kind: "network",
        status: response.status,
        code: "response_read_error",
        message: "Failed to read the response body from the TRACEFORGE backend API.",
        requestId,
      },
      { cause: error },
    );
  }

  let parsed: unknown = null;
  let parseError: unknown = null;
  if (rawText.length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      parseError = error;
    }
  }

  if (!response.ok) {
    if (parseError === null && isErrorEnvelope(parsed)) {
      throw new ApiError({
        kind: "http",
        status: response.status,
        code: parsed.error.code,
        message: parsed.error.message,
        requestId,
      });
    }
    throw new ApiError(
      {
        kind: parseError !== null ? "parse" : "http",
        status: response.status,
        code: `http_${response.status}`,
        message: `Backend request failed with HTTP ${response.status}.`,
        requestId,
      },
      parseError !== null ? { cause: parseError } : undefined,
    );
  }

  if (rawText.length === 0 || parseError !== null) {
    throw new ApiError(
      {
        kind: "parse",
        status: response.status,
        code: "invalid_json",
        message: "Backend returned a non-JSON or empty response.",
        requestId,
      },
      parseError !== null ? { cause: parseError } : undefined,
    );
  }

  if (!validate(parsed)) {
    throw new ApiError({
      kind: "malformed",
      status: response.status,
      code: "malformed_response",
      message: "Backend response did not match the expected schema.",
      requestId,
    });
  }

  return { data: parsed, requestId, rawText };
}

export async function getHealth(options?: RequestOptions): Promise<ApiResult<HealthResponse>> {
  const { data, requestId } = await requestJson(
    "/health",
    { method: "GET", signal: options?.signal },
    isHealthResponse,
  );
  return { data, requestId };
}

export async function listScenarios(
  options?: RequestOptions,
): Promise<ApiResult<ScenarioListResponse>> {
  const { data, requestId } = await requestJson(
    "/scenarios",
    { method: "GET", signal: options?.signal },
    isScenarioListResponse,
  );
  return { data, requestId };
}

export async function getScenarioManifest(
  bundleId: string,
  options?: RequestOptions,
): Promise<ApiResult<ScenarioManifestResponse>> {
  const encodedId = encodeURIComponent(bundleId);
  const { data, requestId } = await requestJson(
    `/scenarios/${encodedId}/manifest`,
    { method: "GET", signal: options?.signal },
    isScenarioManifestResponse,
  );
  return { data, requestId };
}

export async function investigate(
  payload: InvestigateRequest,
  options?: RequestOptions,
): Promise<InvestigateApiResult> {
  const { data, requestId, rawText } = await requestJson(
    "/investigate",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isInvestigateResponse,
  );
  return {
    data,
    requestId,
    rawReplaySlices: extractRawReplaySlices(rawText),
  };
}

export async function replay(
  payload: ReplayRequest,
  options?: RequestOptions,
): Promise<ApiResult<ReplayResponse>> {
  const { data, requestId } = await requestJson(
    "/replay",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isReplayResponse,
  );
  return { data, requestId };
}

/**
 * Submit verbatim backend-emitted JSON object slices for `trace` (and optionally `report`)
 * so canonical SHA-256 verification preserves Python `float` vs `int` tokens (e.g. `15.0`).
 */
export async function replayRaw(
  rawTraceJson: string,
  rawReportJson?: string,
  options?: RequestOptions,
): Promise<ApiResult<ReplayResponse>> {
  if (!isRawJsonObject(rawTraceJson)) {
    throw new ApiError({
      kind: "malformed",
      status: null,
      code: "invalid_raw_trace",
      message: "Replay trace payload must be a valid non-empty JSON object.",
      requestId: null,
    });
  }
  if (rawReportJson !== undefined && !isRawJsonObject(rawReportJson)) {
    throw new ApiError({
      kind: "malformed",
      status: null,
      code: "invalid_raw_report",
      message: "Replay report payload must be a valid non-empty JSON object.",
      requestId: null,
    });
  }

  const rawBody =
    rawReportJson !== undefined
      ? `{"trace":${rawTraceJson},"report":${rawReportJson}}`
      : `{"trace":${rawTraceJson}}`;

  const { data, requestId } = await requestJson(
    "/replay",
    {
      method: "POST",
      body: rawBody,
      signal: options?.signal,
    },
    isReplayResponse,
  );
  return { data, requestId };
}

function isLiveStatusResponse(value: unknown): value is LiveStatusResponse {
  return (
    isRecord(value) &&
    isBoolean(value.configured) &&
    isBoolean(value.reachable) &&
    value.source === "prometheus" &&
    isString(value.target_service_hint) &&
    value.fallback === "offline_bundles" &&
    isString(value.message)
  );
}

function isReportAttestation(value: unknown): value is ReportAttestation {
  return (
    isRecord(value) &&
    isRecord(value.payload) &&
    value.payload.algorithm === "Ed25519" &&
    isString(value.payload.key_id) &&
    isString(value.signature_b64) &&
    isString(value.public_key_b64) &&
    isString(value.signer_trust) &&
    isString(value.scope)
  );
}

function isLiveInvestigateResponse(value: unknown): value is LiveInvestigateResponse {
  return (
    isInvestigateResponse(value) &&
    isRecord(value) &&
    (value.source_mode === "live_prometheus" || value.source_mode === "custom_evidence") &&
    isReportAttestation(value.attestation)
  );
}

function isAttestationVerificationResult(value: unknown): value is AttestationVerificationResult {
  return (
    isRecord(value) &&
    isBoolean(value.valid) &&
    isBoolean(value.signature_valid) &&
    isStringArray(value.bindings_checked) &&
    isStringArray(value.mismatches) &&
    isString(value.key_id) &&
    isString(value.key_trust) &&
    isString(value.scope)
  );
}

export async function getLiveStatus(
  options?: RequestOptions,
): Promise<ApiResult<LiveStatusResponse>> {
  const { data, requestId } = await requestJson(
    "/live/status",
    { method: "GET", signal: options?.signal },
    isLiveStatusResponse,
  );
  return { data, requestId };
}

export async function investigateLive(
  payload: LiveInvestigateRequest,
  options?: RequestOptions,
): Promise<ApiResult<LiveInvestigateResponse>> {
  const { data, requestId } = await requestJson(
    "/investigate/live",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isLiveInvestigateResponse,
  );
  return { data, requestId };
}

export async function verifyAttestation(
  payload: {
    readonly outcome: InvestigationOutcome;
    readonly attestation: ReportAttestation;
    readonly trusted_public_key_b64?: string;
  },
  options?: RequestOptions,
): Promise<ApiResult<AttestationVerificationResult>> {
  const { data, requestId } = await requestJson(
    "/verify-attestation",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isAttestationVerificationResult,
  );
  return { data, requestId };
}
