"""Pydantic v2 request and response schemas for the TRINITY FastAPI backend."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from trinity.connectors.base import ConnectorRecord
from trinity.domain.analysis import (
    InvestigationBudget,
    InvestigationOutcome,
    ReplayVerification,
)
from trinity.domain.models import IncidentReport, IncidentSignal, TrustLevel
from trinity.domain.trace import InvestigationTrace
from trinity.security.signing import ReportAttestation

MAX_JSON_NESTING_DEPTH = 32
MAX_REPLAY_EVENTS = 1000
MAX_REPLAY_STEPS = 200
MAX_REPLAY_TOOL_INVOCATIONS = 500
MAX_REPLAY_EVIDENCE = 500
MAX_REPLAY_HYPOTHESES = 50
MAX_REPLAY_EVIDENCE_IDS = 1000

CONFIDENCE_SCORE_NOTE = (
    "Heuristic score bounded in [0.05, 0.92] reflecting relative evidentiary support; "
    "not a calibrated probability."
)

REPLAY_VERIFICATION_SCOPE = (
    "Verifies trace config_sha256, read_only flags, termination_reason presence, "
    "report.trace_id linkage, report.reproducibility_digest == trace.compute_digest(), "
    "presence of trace.evidence_ids in report.evidence, and report.evidence[*].content_sha256. "
    "Does NOT cryptographically authenticate report.diagnosis narrative, report.hypotheses, "
    "report.evidence[*].summary, report.evidence[*].metadata, or report.evidence[*].provenance."
)

TRACE_ONLY_REPLAY_LIMITATION = (
    "Trace-only replay (report omitted) does NOT verify evidence content hashes or "
    "cross-check trace.evidence_ids against step/tool emissions or an external ledger."
)


class ErrorDetail(BaseModel):
    """Consistent, sanitized error payload returned by all error handlers."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    code: str = Field(min_length=1)
    message: str = Field(min_length=1)


class ErrorResponse(BaseModel):
    """Top-level HTTP error envelope."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    error: ErrorDetail


class HealthResponse(BaseModel):
    """Safe API liveness response exposing no secrets, env vars, or paths."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    status: Literal["ok"] = "ok"
    engine_version: str = Field(min_length=1)
    api_version: str = Field(min_length=1)


class ScenarioSummary(BaseModel):
    """Metadata summary of an allowlisted incident bundle (no precomputed diagnosis)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    scenario_id: str = Field(min_length=1)
    bundle_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    description: str = ""
    created_at: datetime | None = None
    evidence_categories: tuple[str, ...] = ()
    artifact_count: int = Field(ge=0)
    synthetic: bool = False


class ScenarioListResponse(BaseModel):
    """List of allowlisted incident scenarios available for investigation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    scenarios: tuple[ScenarioSummary, ...]


class ManifestArtifactSummary(BaseModel):
    """Safe preview of a manifest-declared artifact (no host filesystem paths)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    artifact_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    relative_path: str = Field(min_length=1)
    kind: str = Field(min_length=1)
    media_type: str = Field(min_length=1)
    size_bytes: int = Field(ge=0)
    sha256: str | None = None
    trust_level: TrustLevel = TrustLevel.UNTRUSTED


class ScenarioManifestResponse(BaseModel):
    """Validated manifest preview for an allowlisted scenario."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    scenario_id: str = Field(min_length=1)
    bundle_id: str = Field(min_length=1)
    schema_version: str = Field(min_length=1)
    created_at: datetime | None = None
    description: str = ""
    artifact_count: int = Field(ge=0)
    total_size_bytes: int = Field(ge=0)
    evidence_categories: tuple[str, ...] = ()
    artifacts: tuple[ManifestArtifactSummary, ...] = ()
    synthetic: bool = False


class InvestigateRequest(BaseModel):
    """Request body for executing a real read-only investigation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    scenario_id: str = Field(min_length=1, max_length=128)
    budget: InvestigationBudget | None = None
    random_seed: int = Field(default=0, ge=0, le=2_147_483_647)


class InvestigateResponse(BaseModel):
    """Complete real output produced by InvestigationEngine and ReportFormatter."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    scenario_id: str = Field(min_length=1)
    bundle_id: str = Field(min_length=1)
    confidence_note: str = CONFIDENCE_SCORE_NOTE
    outcome: InvestigationOutcome
    markdown_report: str = Field(min_length=1)


class ReplayRequest(BaseModel):
    """Bounded request body for replaying and verifying a recorded trace."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    trace: InvestigationTrace
    report: IncidentReport | None = None

    @model_validator(mode="after")
    def _validate_collection_bounds(self) -> Self:
        if len(self.trace.events) > MAX_REPLAY_EVENTS:
            raise ValueError(f"trace.events exceeds maximum of {MAX_REPLAY_EVENTS} items")
        if len(self.trace.steps) > MAX_REPLAY_STEPS:
            raise ValueError(f"trace.steps exceeds maximum of {MAX_REPLAY_STEPS} items")
        if len(self.trace.tool_invocations) > MAX_REPLAY_TOOL_INVOCATIONS:
            raise ValueError(
                f"trace.tool_invocations exceeds maximum of {MAX_REPLAY_TOOL_INVOCATIONS} items"
            )
        if len(self.trace.evidence_ids) > MAX_REPLAY_EVIDENCE_IDS:
            raise ValueError(
                f"trace.evidence_ids exceeds maximum of {MAX_REPLAY_EVIDENCE_IDS} items"
            )
        if self.report is not None:
            if len(self.report.evidence) > MAX_REPLAY_EVIDENCE:
                raise ValueError(f"report.evidence exceeds maximum of {MAX_REPLAY_EVIDENCE} items")
            if len(self.report.steps) > MAX_REPLAY_STEPS:
                raise ValueError(f"report.steps exceeds maximum of {MAX_REPLAY_STEPS} items")
            if len(self.report.hypotheses) > MAX_REPLAY_HYPOTHESES:
                raise ValueError(
                    f"report.hypotheses exceeds maximum of {MAX_REPLAY_HYPOTHESES} items"
                )
        return self


class ReplayResponse(BaseModel):
    """Real ReplayVerification paired with explicit verification-scope disclosures."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    verification: ReplayVerification
    verification_scope: str = REPLAY_VERIFICATION_SCOPE
    report_fully_authenticated: Literal[False] = False
    limitations: tuple[str, ...] = ()


MAX_CUSTOM_EVIDENCE_RECORDS = 50


class LiveStatusResponse(BaseModel):
    """Read-only availability summary for the server-configured Prometheus backend."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    configured: bool
    reachable: bool
    source: Literal["prometheus"] = "prometheus"
    target_service_hint: str = "orders-api"
    fallback: Literal["offline_bundles"] = "offline_bundles"
    message: str


class LiveInvestigateRequest(BaseModel):
    """Request body for investigating a server-configured Prometheus service window."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    service: str = Field(
        default="orders-api",
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$",
    )
    lookback_minutes: int = Field(default=5, ge=1, le=60)
    baseline_minutes: int = Field(default=20, ge=5, le=180)
    budget: InvestigationBudget | None = None
    random_seed: int = Field(default=0, ge=0, le=2_147_483_647)


class CustomEvidenceInvestigateRequest(BaseModel):
    """Generalized investigation request accepting arbitrary normalized evidence."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    bundle_id: str | None = Field(default=None, min_length=1, max_length=128)
    signal: IncidentSignal
    evidence_records: tuple[ConnectorRecord, ...] = Field(
        min_length=1,
        max_length=MAX_CUSTOM_EVIDENCE_RECORDS,
    )
    budget: InvestigationBudget | None = None
    random_seed: int = Field(default=0, ge=0, le=2_147_483_647)


class LiveInvestigateResponse(BaseModel):
    """Investigation response enriched with source mode and full-report Ed25519 attestation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    scenario_id: str = Field(min_length=1)
    bundle_id: str = Field(min_length=1)
    confidence_note: str = CONFIDENCE_SCORE_NOTE
    outcome: InvestigationOutcome
    markdown_report: str = Field(min_length=1)
    source_mode: Literal["live_prometheus", "custom_evidence"]
    attestation: ReportAttestation


class VerifyAttestationRequest(BaseModel):
    """Verify an Ed25519 attestation over a complete investigation outcome."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    outcome: InvestigationOutcome
    attestation: ReportAttestation
    trusted_public_key_b64: str | None = Field(default=None, min_length=1, max_length=128)
