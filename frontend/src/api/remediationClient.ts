import { API_BASE_PATH, type RequestOptions } from "./client";
import { ApiError } from "./errors";
import type {
  ApprovalDecisionRecord,
  ApprovalDecisionRequest,
  ApprovalDecisionResponse,
  ApprovalPackage,
  ApprovalPackageResponse,
  ApprovalPackageSignature,
  ApprovalSignatureVerificationResult,
  DecisionReceiptSignature,
  GenerateApprovalPackageRequest,
  RemediationStatusResponse,
  SignApprovalPackageResponse,
} from "./remediationTypes";
import type { ApiResult, ErrorResponse } from "./types";

const SIGNATURE_STATUSES = new Set([
  "valid_caller_pinned",
  "valid_embedded_untrusted_key",
  "invalid_signature",
  "missing_signature",
  "unknown_signing_key",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isArrayOf(value: unknown, check: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(check);
}

function isErrorEnvelope(value: unknown): value is ErrorResponse {
  return (
    isRecord(value) &&
    isRecord(value.error) &&
    isString(value.error.code) &&
    isString(value.error.message)
  );
}

function isRemediationAction(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.action_id) &&
    isString(value.title) &&
    isString(value.description) &&
    isString(value.category) &&
    isString(value.target_component) &&
    isNullableString(value.hypothesis_id) &&
    isStringArray(value.supporting_evidence_ids) &&
    isStringArray(value.contradicting_evidence_ids) &&
    isString(value.rationale) &&
    isNumber(value.priority) &&
    isBoolean(value.read_only_action) &&
    isString(value.manual_guidance)
  );
}

function isRiskFactor(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.factor_id) &&
    isString(value.name) &&
    isString(value.level) &&
    isString(value.description) &&
    isStringArray(value.evidence_ids)
  );
}

function isValidationCheck(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.check_id) &&
    isString(value.name) &&
    isString(value.description) &&
    isString(value.success_criterion) &&
    value.read_only === true &&
    isNullableString(value.target_component)
  );
}

function isApprovalPackage(value: unknown): value is ApprovalPackage {
  if (!isRecord(value)) {
    return false;
  }
  const risk = value.risk_assessment;
  const impact = value.impact_analysis;
  const validation = value.validation_plan;
  const rollback = value.rollback_plan;
  const req = value.approval_requirements;
  return (
    isString(value.schema_version) &&
    isString(value.package_id) &&
    isString(value.source_report_id) &&
    isString(value.source_trace_id) &&
    isString(value.source_trace_digest) &&
    isString(value.source_diagnosis_digest) &&
    isString(value.source_diagnosis_status) &&
    isStringArray(value.source_evidence_ids) &&
    isStringArray(value.source_hypothesis_ids) &&
    isString(value.source_investigation_trust) &&
    isString(value.title) &&
    isString(value.summary) &&
    isBoolean(value.approval_eligible) &&
    isString(value.eligibility_note) &&
    isStringArray(value.preconditions) &&
    isArrayOf(value.actions, isRemediationAction) &&
    isRecord(risk) &&
    isString(risk.overall_level) &&
    isNumber(risk.score) &&
    isString(risk.summary) &&
    isArrayOf(risk.factors, isRiskFactor) &&
    isString(risk.target_environment) &&
    isString(risk.uncertainty_note) &&
    isRecord(impact) &&
    isStringArray(impact.directly_affected_components) &&
    isStringArray(impact.observed_downstream_components) &&
    isStringArray(impact.potentially_affected_components) &&
    isArrayOf(impact.propagation_paths, isStringArray) &&
    isString(impact.expected_disruption) &&
    isString(impact.recovery_expectations) &&
    isStringArray(impact.supporting_evidence_ids) &&
    isNumber(impact.blast_radius_confidence) &&
    isRecord(validation) &&
    isString(validation.summary) &&
    isNumber(validation.observation_window_minutes) &&
    isArrayOf(validation.checks, isValidationCheck) &&
    isString(validation.overall_success_criteria) &&
    isRecord(rollback) &&
    isString(rollback.summary) &&
    isStringArray(rollback.preconditions) &&
    isStringArray(rollback.reversal_steps) &&
    isStringArray(rollback.abort_triggers) &&
    isNumber(rollback.estimated_rollback_minutes) &&
    isBoolean(rollback.reversible) &&
    isRecord(req) &&
    isStringArray(req.required_reviewer_roles) &&
    isNumber(req.minimum_approvers) &&
    req.rationale_required === true &&
    isBoolean(req.separation_of_duties_recommended) &&
    isString(req.notes) &&
    isString(value.status) &&
    value.execution_enabled === false &&
    isString(value.created_at) &&
    isString(value.expires_at) &&
    isStringArray(value.limitations) &&
    isString(value.package_sha256)
  );
}

function isPackageSignature(value: unknown): value is ApprovalPackageSignature {
  return (
    isRecord(value) &&
    isRecord(value.payload) &&
    value.payload.signature_kind === "approval_package" &&
    value.payload.algorithm === "Ed25519" &&
    value.payload.execution_enabled === false &&
    isString(value.payload.key_id) &&
    isString(value.payload.package_sha256) &&
    isString(value.signature_b64) &&
    isNullableString(value.public_key_b64) &&
    isString(value.signer_trust) &&
    isString(value.scope)
  );
}

function isDecisionSignature(value: unknown): value is DecisionReceiptSignature {
  return (
    isRecord(value) &&
    isRecord(value.payload) &&
    value.payload.signature_kind === "approval_decision_receipt" &&
    value.payload.algorithm === "Ed25519" &&
    value.payload.execution_enabled === false &&
    value.payload.single_decision_enforced === false &&
    value.payload.approver_identity_trust === "self_asserted_demo_actor" &&
    isString(value.payload.key_id) &&
    isString(value.payload.decision_id) &&
    isString(value.payload.package_sha256) &&
    isString(value.signature_b64) &&
    isNullableString(value.public_key_b64) &&
    isString(value.signer_trust) &&
    isString(value.scope)
  );
}

function isRemediationStatusResponse(value: unknown): value is RemediationStatusResponse {
  return (
    isRecord(value) &&
    value.execution_enabled === false &&
    value.read_only === true &&
    value.stateless_mode === true &&
    value.single_decision_enforced === false &&
    isBoolean(value.signing_configured) &&
    isNullableString(value.signing_key_id) &&
    isNullableString(value.signing_public_key_b64) &&
    isNullableString(value.signer_trust) &&
    isString(value.message)
  );
}

function isApprovalPackageResponse(value: unknown): value is ApprovalPackageResponse {
  return (
    isRecord(value) &&
    isString(value.package_id) &&
    isString(value.package_sha256) &&
    isString(value.approval_status) &&
    isString(value.signature_status) &&
    SIGNATURE_STATUSES.has(value.signature_status) &&
    isString(value.investigation_trust) &&
    value.execution_enabled === false &&
    value.read_only === true &&
    value.single_decision_enforced === false &&
    isApprovalPackage(value.package) &&
    (value.signature === null || isPackageSignature(value.signature)) &&
    isString(value.markdown) &&
    isStringArray(value.limitations)
  );
}

function isSignApprovalPackageResponse(value: unknown): value is SignApprovalPackageResponse {
  return (
    isRecord(value) &&
    isString(value.package_id) &&
    isString(value.package_sha256) &&
    isString(value.signature_status) &&
    SIGNATURE_STATUSES.has(value.signature_status) &&
    value.execution_enabled === false &&
    isPackageSignature(value.signature) &&
    isString(value.markdown)
  );
}

function isDecisionRecord(value: unknown): value is ApprovalDecisionRecord {
  return (
    isRecord(value) &&
    isString(value.decision_id) &&
    isString(value.package_id) &&
    isString(value.package_sha256) &&
    isString(value.decision) &&
    isString(value.reviewer_name) &&
    isString(value.reviewer_role) &&
    value.approver_identity_trust === "self_asserted_demo_actor" &&
    isString(value.rationale) &&
    value.acknowledgment_read_only === true &&
    isString(value.decided_at) &&
    value.execution_enabled === false &&
    value.single_decision_enforced === false &&
    isString(value.stateless_limitation_note) &&
    isString(value.decision_sha256)
  );
}

function isAuditEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.event_id) &&
    isNumber(value.sequence) &&
    isString(value.event_kind) &&
    isString(value.timestamp) &&
    isString(value.package_id) &&
    isString(value.package_sha256) &&
    isString(value.actor_label) &&
    isString(value.actor_identity_trust) &&
    isString(value.summary) &&
    isString(value.event_sha256)
  );
}

function isApprovalDecisionResponse(value: unknown): value is ApprovalDecisionResponse {
  return (
    isRecord(value) &&
    isString(value.package_id) &&
    isString(value.package_sha256) &&
    isString(value.decision_id) &&
    isString(value.approval_status) &&
    value.approver_identity_trust === "self_asserted_demo_actor" &&
    isString(value.signature_status) &&
    SIGNATURE_STATUSES.has(value.signature_status) &&
    isBoolean(value.signed) &&
    value.execution_enabled === false &&
    value.read_only === true &&
    value.single_decision_enforced === false &&
    isString(value.stateless_limitation_note) &&
    isDecisionRecord(value.decision) &&
    (value.signature === null || isDecisionSignature(value.signature)) &&
    isAuditEvent(value.audit_event) &&
    isStringArray(value.limitations)
  );
}

function isVerificationResult(value: unknown): value is ApprovalSignatureVerificationResult {
  return (
    isRecord(value) &&
    isBoolean(value.valid) &&
    isBoolean(value.signature_valid) &&
    isString(value.status) &&
    SIGNATURE_STATUSES.has(value.status) &&
    isNullableString(value.key_id) &&
    isString(value.key_trust) &&
    isBoolean(value.key_pinned) &&
    value.reviewer_identity_authenticated === false &&
    value.single_decision_enforced === false &&
    isStringArray(value.bindings_checked) &&
    isStringArray(value.mismatches) &&
    isString(value.scope)
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

async function requestRemediationJson<T>(
  path: string,
  init: RequestInit,
  validate: (payload: unknown) => payload is T,
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_PATH}${path}`, {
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
  const rawText = await response.text();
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
    throw new ApiError({
      kind: parseError !== null ? "parse" : "http",
      status: response.status,
      code: `http_${response.status}`,
      message: `Backend request failed with HTTP ${response.status}.`,
      requestId,
    });
  }

  if (rawText.length === 0 || parseError !== null) {
    throw new ApiError({
      kind: "parse",
      status: response.status,
      code: "invalid_json",
      message: "Backend returned a non-JSON or empty response.",
      requestId,
    });
  }

  if (!validate(parsed)) {
    throw new ApiError({
      kind: "malformed",
      status: response.status,
      code: "malformed_response",
      message: "Backend remediation response did not match the expected safe schema.",
      requestId,
    });
  }

  return { data: parsed, requestId };
}

export async function getRemediationStatus(
  options?: RequestOptions,
): Promise<ApiResult<RemediationStatusResponse>> {
  return requestRemediationJson(
    "/remediation/status",
    { method: "GET", signal: options?.signal },
    isRemediationStatusResponse,
  );
}

export async function generateApprovalPackage(
  payload: GenerateApprovalPackageRequest,
  options?: RequestOptions,
): Promise<ApiResult<ApprovalPackageResponse>> {
  return requestRemediationJson(
    "/remediation/packages",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isApprovalPackageResponse,
  );
}

export async function signApprovalPackage(
  payload: {
    readonly package: ApprovalPackage;
    readonly include_public_key?: boolean;
  },
  options?: RequestOptions,
): Promise<ApiResult<SignApprovalPackageResponse>> {
  return requestRemediationJson(
    "/remediation/packages/sign",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isSignApprovalPackageResponse,
  );
}

export async function verifyApprovalPackage(
  payload: {
    readonly package: ApprovalPackage;
    readonly signature: ApprovalPackageSignature | null;
    readonly trusted_public_key_b64?: string;
    readonly require_pinned_key?: boolean;
  },
  options?: RequestOptions,
): Promise<ApiResult<ApprovalSignatureVerificationResult>> {
  return requestRemediationJson(
    "/remediation/packages/verify",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isVerificationResult,
  );
}

export async function submitApprovalDecision(
  payload: {
    readonly package: ApprovalPackage;
    readonly decision_request: ApprovalDecisionRequest;
    readonly require_signature?: boolean;
    readonly include_public_key?: boolean;
  },
  options?: RequestOptions,
): Promise<ApiResult<ApprovalDecisionResponse>> {
  return requestRemediationJson(
    "/remediation/decisions",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isApprovalDecisionResponse,
  );
}

export async function verifyDecisionReceipt(
  payload: {
    readonly package: ApprovalPackage;
    readonly decision: ApprovalDecisionRecord;
    readonly signature: DecisionReceiptSignature | null;
    readonly trusted_public_key_b64?: string;
    readonly require_pinned_key?: boolean;
  },
  options?: RequestOptions,
): Promise<ApiResult<ApprovalSignatureVerificationResult>> {
  return requestRemediationJson(
    "/remediation/decisions/verify",
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    isVerificationResult,
  );
}
