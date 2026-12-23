"""Typed Pydantic v2 models for investigation analysis, planning, and replay."""

from __future__ import annotations

from enum import StrEnum
from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from trinity.domain._utils import Sha256Hex, UtcDatetime
from trinity.domain.models import (
    IncidentReport,
    SeverityLevel,
    SourceKind,
    TrustLevel,
)
from trinity.domain.trace import InvestigationTrace


class DetectionStatus(StrEnum):
    """Outcome classification of initial/ongoing abnormal incident detection."""

    CONFIRMED_INCIDENT = "confirmed_incident"
    POSSIBLE_ANOMALY = "possible_anomaly"
    NO_INCIDENT_DETECTED = "no_incident_detected"
    INSUFFICIENT_EVIDENCE = "insufficient_evidence"


class FailureDomain(StrEnum):
    """Generic failure-domain taxonomy (independent of specific incident IDs)."""

    DATA_PIPELINE = "data_pipeline"
    SCHEMA_CONTRACT = "schema_contract"
    SQL_TRANSFORMATION = "sql_transformation"
    AUTH_PERMISSION = "auth_permission"
    API_DEPENDENCY = "api_dependency"
    INFRA_CONFIG = "infra_config"
    UNKNOWN = "unknown"


class TerminationReason(StrEnum):
    """Explicit reason the adaptive investigation loop stopped."""

    SUFFICIENT_EVIDENCE = "sufficient_evidence"
    NO_INCIDENT_DETECTED = "no_incident_detected"
    NO_MORE_ACTIONS = "no_more_actions"
    INFORMATION_SATURATED = "information_saturated"
    BUDGET_EXHAUSTED_STEPS = "budget_exhausted_steps"
    BUDGET_EXHAUSTED_TOOL_CALLS = "budget_exhausted_tool_calls"
    BUDGET_EXHAUSTED_TIME = "budget_exhausted_time"


class CounterfactualStatus(StrEnum):
    """Result of a single counterfactual verification check."""

    PASSED = "passed"
    WARNING = "warning"
    FAILED = "failed"


class TimelinePhase(StrEnum):
    """Semantic role of an observed event on the causal timeline."""

    CHANGE = "change"
    TRIGGER = "trigger"
    SYMPTOM = "symptom"
    IMPACT = "impact"
    VERIFICATION = "verification"
    CONTEXT = "context"


class InvestigationBudget(BaseModel):
    """Hard resource bounds enforced during the adaptive investigation loop."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    max_steps: int = Field(default=16, ge=1, le=200)
    max_tool_calls: int = Field(default=20, ge=1, le=500)
    max_seconds: float = Field(default=15.0, gt=0.0, le=300.0)
    min_confidence_to_stop: float = Field(default=0.72, ge=0.0, le=1.0)
    min_margin_to_stop: float = Field(default=0.18, ge=0.0, le=1.0)


class ResourceUsage(BaseModel):
    """Actual resource consumption recorded for an investigation run."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    steps_executed: int = Field(ge=0)
    tool_calls_executed: int = Field(ge=0)
    artifacts_inspected: int = Field(ge=0)
    artifacts_available: int = Field(ge=0)
    evidence_recorded: int = Field(ge=0)
    elapsed_ms: float = Field(ge=0.0)


class ObservedFeature(BaseModel):
    """Structured signal extracted from a single redacted, untrusted Evidence item."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    feature_id: str = Field(min_length=1)
    evidence_id: str = Field(min_length=1)
    source_kind: SourceKind
    domain: FailureDomain
    polarity: Literal["supporting", "refuting", "neutral"]
    kind: Literal["change", "anomaly", "healthy", "dependency", "metric", "context"]
    summary: str = Field(min_length=1)
    weight: float = Field(ge=0.0, le=3.0)
    observed_at: UtcDatetime | None = None
    components: tuple[str, ...] = ()
    downstream_components: tuple[str, ...] = ()
    upstream_components: tuple[str, ...] = ()
    trust_level: TrustLevel = TrustLevel.UNTRUSTED


class DetectionResult(BaseModel):
    """Result of evaluating whether supplied evidence indicates an abnormal incident."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    status: DetectionStatus
    severity: SeverityLevel
    primary_domain: FailureDomain = FailureDomain.UNKNOWN
    candidate_domains: tuple[FailureDomain, ...] = ()
    affected_components: tuple[str, ...] = ()
    anomaly_evidence_ids: tuple[str, ...] = ()
    healthy_evidence_ids: tuple[str, ...] = ()
    rationale: str = Field(min_length=1)
    confidence: float = Field(ge=0.0, le=1.0)


class InvestigationAction(BaseModel):
    """Planned read-only investigation action selected by the adaptive planner."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    action_id: str = Field(min_length=1)
    artifact_id: str = Field(min_length=1)
    relative_path: str = Field(min_length=1)
    artifact_kind: str = Field(min_length=1)
    tool_name: str = Field(min_length=1)
    expected_information_gain: float = Field(ge=0.0)
    estimated_cost: float = Field(gt=0.0)
    priority_score: float = Field(ge=0.0)
    target_hypothesis_ids: tuple[str, ...] = ()
    rationale: str = Field(min_length=1)
    read_only: Literal[True] = True


class TimelineEvent(BaseModel):
    """Observed, evidence-backed event placed in temporal order."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    event_id: str = Field(min_length=1)
    evidence_id: str = Field(min_length=1)
    timestamp: UtcDatetime | None = None
    phase: TimelinePhase
    source_kind: SourceKind
    domain: FailureDomain
    summary: str = Field(min_length=1)
    components: tuple[str, ...] = ()
    is_observed_fact: Literal[True] = True


class InferredCausalLink(BaseModel):
    """Explicitly inferred propagation/causal link connecting two observed facts."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    from_evidence_id: str = Field(min_length=1)
    to_evidence_id: str = Field(min_length=1)
    from_component: str | None = None
    to_component: str | None = None
    temporal_delta_seconds: float | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str = Field(min_length=1)
    inferred: Literal[True] = True


class BlastRadiusAssessment(BaseModel):
    """Affected and potentially impacted components separated by evidence strength."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    directly_affected_components: tuple[str, ...] = ()
    observed_downstream_components: tuple[str, ...] = ()
    potentially_affected_components: tuple[str, ...] = ()
    propagation_paths: tuple[tuple[str, ...], ...] = ()
    supporting_evidence_ids: tuple[str, ...] = ()
    confidence: float = Field(ge=0.0, le=1.0)
    summary: str = Field(min_length=1)


class CounterfactualCheck(BaseModel):
    """Structured verification test challenging the leading hypothesis."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    check_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    status: CounterfactualStatus
    hypothesis_id: str = Field(min_length=1)
    question: str = Field(min_length=1)
    finding: str = Field(min_length=1)
    falsification_criterion: str = Field(min_length=1)
    evidence_ids_checked: tuple[str, ...] = ()
    confidence_delta: float = Field(ge=-1.0, le=0.5)


class ReplayedAction(BaseModel):
    """Action reconstructed solely from a recorded InvestigationTrace."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    sequence: int = Field(ge=0)
    step_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    tool_name: str | None = None
    status: str = Field(min_length=1)
    evidence_ids_produced: tuple[str, ...] = ()
    selection_rationale: str = ""


class HypothesisTransition(BaseModel):
    """Recorded hypothesis state change reconstructed from trace events."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    sequence: int = Field(ge=0)
    timestamp: UtcDatetime
    hypothesis_id: str = Field(min_length=1)
    message: str = Field(min_length=1)
    status: str | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)


class ReplayVerification(BaseModel):
    """Result of validating and reconstructing an investigation from its trace."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    valid: bool
    trace_id: str = Field(min_length=1)
    computed_digest: Sha256Hex
    checks_passed: tuple[str, ...] = ()
    discrepancies: tuple[str, ...] = ()
    reconstructed_actions: tuple[ReplayedAction, ...] = ()
    hypothesis_transitions: tuple[HypothesisTransition, ...] = ()
    termination_reason: str | None = None
    resource_usage: dict[str, Any] = Field(default_factory=dict)


class InvestigationOutcome(BaseModel):
    """Complete integrated output of a TRINITY investigation run."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    bundle_id: str = Field(min_length=1)
    report: IncidentReport
    trace: InvestigationTrace
    detection: DetectionResult
    timeline: tuple[TimelineEvent, ...] = ()
    causal_links: tuple[InferredCausalLink, ...] = ()
    blast_radius: BlastRadiusAssessment
    counterfactuals: tuple[CounterfactualCheck, ...] = ()
    termination_reason: TerminationReason
    termination_rationale: str = Field(min_length=1)
    resource_usage: ResourceUsage
    confidence_rationale: str = Field(min_length=1)

    @model_validator(mode="after")
    def _validate_consistency(self) -> Self:
        if self.report.trace_id != self.trace.trace_id:
            raise ValueError("Outcome report.trace_id must match trace.trace_id")
        if self.report.reproducibility_digest != self.trace.compute_digest():
            raise ValueError("Outcome report.reproducibility_digest must match trace digest")
        return self
