"""Core typed Pydantic v2 domain models for TRINITY investigations."""

from __future__ import annotations

from enum import StrEnum
from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from trinity.domain._utils import Sha256Hex, UtcDatetime


class SeverityLevel(StrEnum):
    """Severity classification for an abnormal incident signal."""

    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    INFO = "info"
    UNKNOWN = "unknown"


class SourceKind(StrEnum):
    """Category of read-only investigative data source."""

    LOGS = "logs"
    METRICS = "metrics"
    METADATA = "metadata"
    CONFIGURATION = "configuration"
    EXECUTION_HISTORY = "execution_history"
    GIT = "git"
    BUNDLE = "bundle"
    ALERT = "alert"
    OTHER = "other"


class TrustLevel(StrEnum):
    """Trust boundary marker for data consumed during investigation."""

    UNTRUSTED = "untrusted"
    SYSTEM_GENERATED = "system_generated"


class HypothesisStatus(StrEnum):
    """Lifecycle status supporting competing hypotheses."""

    PROPOSED = "proposed"
    INVESTIGATING = "investigating"
    SUPPORTED = "supported"
    REFUTED = "refuted"
    INCONCLUSIVE = "inconclusive"
    SUPERSEDED = "superseded"


class StepStatus(StrEnum):
    """Execution status of an investigation step."""

    STARTED = "started"
    COMPLETED = "completed"
    FAILED = "failed"
    SKIPPED = "skipped"


class DiagnosisStatus(StrEnum):
    """Honest outcome classification for a root-cause diagnosis."""

    CONFIRMED_LIKELY = "confirmed_likely"
    PROBABLE = "probable"
    INCONCLUSIVE = "inconclusive"
    INSUFFICIENT_EVIDENCE = "insufficient_evidence"


class SourceReference(BaseModel):
    """Pointer identifying where an observation originated."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    source_kind: SourceKind
    source_name: str = Field(min_length=1)
    location: str = Field(min_length=1)
    record_id: str | None = None
    line_start: int | None = Field(default=None, ge=1)
    line_end: int | None = Field(default=None, ge=1)
    time_range_start: UtcDatetime | None = None
    time_range_end: UtcDatetime | None = None
    content_hash: Sha256Hex | None = None

    @model_validator(mode="after")
    def _validate_ranges(self) -> Self:
        if (
            self.line_start is not None
            and self.line_end is not None
            and self.line_end < self.line_start
        ):
            raise ValueError("line_end must be greater than or equal to line_start")
        if (
            self.time_range_start is not None
            and self.time_range_end is not None
            and self.time_range_end < self.time_range_start
        ):
            raise ValueError("time_range_end must be greater than or equal to time_range_start")
        return self


class Provenance(BaseModel):
    """Immutable chain-of-custody record attached to every piece of evidence."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    connector_name: str = Field(min_length=1)
    source: SourceReference
    collected_at: UtcDatetime
    read_only: Literal[True] = True
    trust_level: TrustLevel = TrustLevel.UNTRUSTED
    redacted: bool = False
    redaction_count: int = Field(default=0, ge=0)
    retrieval_query_hash: Sha256Hex | None = None
    raw_sha256: Sha256Hex | None = None


class UncertaintyAssessment(BaseModel):
    """Explicit representation of epistemic uncertainty, gaps, and limitations."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    confidence: float = Field(ge=0.0, le=1.0)
    data_gaps: tuple[str, ...] = ()
    assumptions: tuple[str, ...] = ()
    limitations: tuple[str, ...] = ()
    competing_explanations_remain: bool = False
    notes: str = ""

    @property
    def confidence_band(self) -> str:
        """Human-readable qualitative band corresponding to confidence score."""
        if self.confidence >= 0.8:
            return "high"
        if self.confidence >= 0.5:
            return "medium"
        return "low"


class IncidentSignal(BaseModel):
    """Abnormal signal initiating an incident investigation.

    Supports unknown incident classes generically via `incident_class="unknown"`.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    signal_id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    summary: str = Field(min_length=1)
    severity: SeverityLevel = SeverityLevel.UNKNOWN
    incident_class: str = Field(default="unknown", min_length=1)
    detected_at: UtcDatetime
    received_at: UtcDatetime
    affected_components: tuple[str, ...] = ()
    source: SourceReference
    tags: tuple[str, ...] = ()
    raw_metadata: dict[str, Any] = Field(default_factory=dict)
    trust_level: TrustLevel = TrustLevel.UNTRUSTED


class Evidence(BaseModel):
    """Immutable, redacted, provenance-backed evidence entry."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    evidence_id: str = Field(min_length=1)
    summary: str = Field(min_length=1)
    content: str | dict[str, Any]
    observed_at: UtcDatetime | None = None
    recorded_at: UtcDatetime
    provenance: Provenance
    content_sha256: Sha256Hex
    trust_level: TrustLevel = TrustLevel.UNTRUSTED
    tags: tuple[str, ...] = ()
    redaction_applied: bool = False
    redaction_events: tuple[str, ...] = ()
    metadata: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _validate_trust_alignment(self) -> Self:
        if self.trust_level != self.provenance.trust_level:
            raise ValueError("Evidence trust_level must match provenance.trust_level")
        return self


class Hypothesis(BaseModel):
    """Candidate explanation evaluated against supporting and refuting evidence."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    hypothesis_id: str = Field(min_length=1)
    statement: str = Field(min_length=1)
    category: str = Field(default="unknown", min_length=1)
    status: HypothesisStatus = HypothesisStatus.PROPOSED
    confidence: float = Field(ge=0.0, le=1.0)
    supporting_evidence_ids: tuple[str, ...] = ()
    refuting_evidence_ids: tuple[str, ...] = ()
    inconclusive_evidence_ids: tuple[str, ...] = ()
    competing_with: tuple[str, ...] = ()
    assumptions: tuple[str, ...] = ()
    missing_evidence: tuple[str, ...] = ()
    uncertainty_notes: str = ""
    created_at: UtcDatetime
    updated_at: UtcDatetime

    @model_validator(mode="after")
    def _validate_hypothesis_integrity(self) -> Self:
        if self.updated_at < self.created_at:
            raise ValueError("updated_at must be greater than or equal to created_at")

        overlap = set(self.supporting_evidence_ids).intersection(self.refuting_evidence_ids)
        if overlap:
            raise ValueError(
                "Evidence IDs cannot both support and refute the same hypothesis: "
                f"{sorted(overlap)}"
            )

        if self.hypothesis_id in self.competing_with:
            raise ValueError("Hypothesis cannot list itself in competing_with")

        if self.status == HypothesisStatus.SUPPORTED and not self.supporting_evidence_ids:
            raise ValueError("Supported hypothesis must cite at least one supporting evidence ID")

        if self.status == HypothesisStatus.REFUTED and not self.refuting_evidence_ids:
            raise ValueError("Refuted hypothesis must cite at least one refuting evidence ID")

        return self


class InvestigationStep(BaseModel):
    """Single reproducible, strictly read-only investigation step."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    step_id: str = Field(min_length=1)
    sequence: int = Field(ge=0)
    name: str = Field(min_length=1)
    objective: str = Field(min_length=1)
    status: StepStatus
    started_at: UtcDatetime
    completed_at: UtcDatetime | None = None
    tool_name: str | None = None
    connector_name: str | None = None
    read_only: Literal[True] = True
    input_summary: dict[str, Any] = Field(default_factory=dict)
    input_sha256: Sha256Hex | None = None
    output_summary: str = ""
    output_sha256: Sha256Hex | None = None
    evidence_ids_produced: tuple[str, ...] = ()
    evidence_ids_cited: tuple[str, ...] = ()
    hypothesis_ids_affected: tuple[str, ...] = ()
    error_message: str | None = None

    @model_validator(mode="after")
    def _validate_step(self) -> Self:
        if self.completed_at is not None and self.completed_at < self.started_at:
            raise ValueError("completed_at must be greater than or equal to started_at")
        if self.status == StepStatus.FAILED and not (
            self.error_message and self.error_message.strip()
        ):
            raise ValueError("Failed step must provide a non-empty error_message")
        return self


class RootCauseDiagnosis(BaseModel):
    """Evidence-backed diagnosis with explicit uncertainty and competing alternatives."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    diagnosis_id: str = Field(min_length=1)
    status: DiagnosisStatus
    summary: str = Field(min_length=1)
    root_cause_statement: str | None = None
    primary_hypothesis_id: str | None = None
    alternative_hypothesis_ids: tuple[str, ...] = ()
    supporting_evidence_ids: tuple[str, ...] = ()
    contradicting_evidence_ids: tuple[str, ...] = ()
    causal_chain: tuple[str, ...] = ()
    uncertainty: UncertaintyAssessment
    diagnosed_at: UtcDatetime

    @model_validator(mode="after")
    def _validate_diagnosis(self) -> Self:
        if self.status in {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE}:
            if not (self.root_cause_statement and self.root_cause_statement.strip()):
                raise ValueError(
                    "Confirmed or probable diagnosis requires a non-empty root_cause_statement"
                )
            if not self.supporting_evidence_ids:
                raise ValueError(
                    "Confirmed or probable diagnosis must cite at least one supporting evidence ID"
                )

        if (
            self.primary_hypothesis_id is not None
            and self.primary_hypothesis_id in self.alternative_hypothesis_ids
        ):
            raise ValueError(
                "primary_hypothesis_id cannot also appear in alternative_hypothesis_ids"
            )

        overlap = set(self.supporting_evidence_ids).intersection(self.contradicting_evidence_ids)
        if overlap:
            raise ValueError(
                f"Evidence IDs cannot both support and contradict diagnosis: {sorted(overlap)}"
            )

        return self


class IncidentReport(BaseModel):
    """Complete, referentially integral incident investigation report."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: str = Field(default="1.0.0", min_length=1)
    report_id: str = Field(min_length=1)
    signal: IncidentSignal
    diagnosis: RootCauseDiagnosis
    hypotheses: tuple[Hypothesis, ...] = ()
    evidence: tuple[Evidence, ...] = ()
    steps: tuple[InvestigationStep, ...] = ()
    trace_id: str = Field(min_length=1)
    generated_at: UtcDatetime
    limitations: tuple[str, ...] = ()
    recommended_next_checks: tuple[str, ...] = ()
    reproducibility_digest: Sha256Hex | None = None

    @model_validator(mode="after")
    def _validate_referential_integrity(self) -> Self:
        evidence_ids = [item.evidence_id for item in self.evidence]
        if len(evidence_ids) != len(set(evidence_ids)):
            raise ValueError("Report contains duplicate evidence IDs")
        evidence_set = set(evidence_ids)

        hypothesis_ids = [item.hypothesis_id for item in self.hypotheses]
        if len(hypothesis_ids) != len(set(hypothesis_ids)):
            raise ValueError("Report contains duplicate hypothesis IDs")
        hypothesis_set = set(hypothesis_ids)

        step_ids = [item.step_id for item in self.steps]
        if len(step_ids) != len(set(step_ids)):
            raise ValueError("Report contains duplicate step IDs")

        sequences = [item.sequence for item in self.steps]
        if sequences != sorted(sequences) or len(sequences) != len(set(sequences)):
            raise ValueError("Report investigation steps must have strictly increasing sequences")

        def _require_evidence(ids: tuple[str, ...], context: str) -> None:
            missing = sorted(set(ids) - evidence_set)
            if missing:
                raise ValueError(f"{context} references unknown evidence IDs: {missing}")

        def _require_hypotheses(ids: tuple[str, ...], context: str) -> None:
            missing = sorted(set(ids) - hypothesis_set)
            if missing:
                raise ValueError(f"{context} references unknown hypothesis IDs: {missing}")

        for hypothesis in self.hypotheses:
            _require_evidence(
                hypothesis.supporting_evidence_ids,
                f"Hypothesis '{hypothesis.hypothesis_id}' supporting_evidence_ids",
            )
            _require_evidence(
                hypothesis.refuting_evidence_ids,
                f"Hypothesis '{hypothesis.hypothesis_id}' refuting_evidence_ids",
            )
            _require_evidence(
                hypothesis.inconclusive_evidence_ids,
                f"Hypothesis '{hypothesis.hypothesis_id}' inconclusive_evidence_ids",
            )
            _require_hypotheses(
                hypothesis.competing_with,
                f"Hypothesis '{hypothesis.hypothesis_id}' competing_with",
            )

        for step in self.steps:
            _require_evidence(
                step.evidence_ids_produced,
                f"Step '{step.step_id}' evidence_ids_produced",
            )
            _require_evidence(
                step.evidence_ids_cited,
                f"Step '{step.step_id}' evidence_ids_cited",
            )
            _require_hypotheses(
                step.hypothesis_ids_affected,
                f"Step '{step.step_id}' hypothesis_ids_affected",
            )

        _require_evidence(
            self.diagnosis.supporting_evidence_ids,
            "Diagnosis supporting_evidence_ids",
        )
        _require_evidence(
            self.diagnosis.contradicting_evidence_ids,
            "Diagnosis contradicting_evidence_ids",
        )
        if self.diagnosis.primary_hypothesis_id is not None:
            _require_hypotheses(
                (self.diagnosis.primary_hypothesis_id,),
                "Diagnosis primary_hypothesis_id",
            )
        _require_hypotheses(
            self.diagnosis.alternative_hypothesis_ids,
            "Diagnosis alternative_hypothesis_ids",
        )

        return self
