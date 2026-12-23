"""Unit tests for core Pydantic domain models and invariants."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from trinity.domain import (
    DiagnosisStatus,
    Evidence,
    Hypothesis,
    HypothesisStatus,
    IncidentReport,
    IncidentSignal,
    InvestigationStep,
    Provenance,
    RootCauseDiagnosis,
    SeverityLevel,
    SourceKind,
    SourceReference,
    StepStatus,
    TrustLevel,
    UncertaintyAssessment,
    canonical_sha256,
)

T0 = datetime(2026, 1, 1, 12, 0, 0, tzinfo=UTC)
T1 = T0 + timedelta(seconds=30)


def _source(kind: SourceKind = SourceKind.LOGS) -> SourceReference:
    return SourceReference(
        source_kind=kind,
        source_name="unit-test-source",
        location="source://example/item",
    )


def _evidence(evidence_id: str = "ev-000001-test", content: str = "sample payload") -> Evidence:
    return Evidence(
        evidence_id=evidence_id,
        summary="Test observation",
        content=content,
        recorded_at=T0,
        provenance=Provenance(
            connector_name="unit-test-connector",
            source=_source(),
            collected_at=T0,
            read_only=True,
            trust_level=TrustLevel.UNTRUSTED,
        ),
        content_sha256=canonical_sha256(content),
        trust_level=TrustLevel.UNTRUSTED,
    )


def _signal() -> IncidentSignal:
    return IncidentSignal(
        signal_id="sig-test-001",
        title="Anomalous error rate observed",
        summary="Synthetic test signal for model validation.",
        severity=SeverityLevel.MEDIUM,
        detected_at=T0,
        received_at=T1,
        source=_source(SourceKind.ALERT),
    )


def test_incident_signal_defaults_to_unknown_class_and_untrusted() -> None:
    signal = _signal()
    assert signal.incident_class == "unknown"
    assert signal.trust_level == TrustLevel.UNTRUSTED


def test_naive_datetime_rejected() -> None:
    with pytest.raises(ValidationError, match="timezone-aware"):
        IncidentSignal(
            signal_id="sig-naive",
            title="Naive time",
            summary="Should fail validation.",
            detected_at=datetime(2026, 1, 1, 12, 0, 0),
            received_at=T1,
            source=_source(SourceKind.ALERT),
        )


def test_source_reference_validates_line_and_time_ranges() -> None:
    with pytest.raises(ValidationError, match="line_end"):
        SourceReference(
            source_kind=SourceKind.LOGS,
            source_name="logs",
            location="file://app.log",
            line_start=10,
            line_end=5,
        )

    with pytest.raises(ValidationError, match="time_range_end"):
        SourceReference(
            source_kind=SourceKind.METRICS,
            source_name="metrics",
            location="metrics://series",
            time_range_start=T1,
            time_range_end=T0,
        )


def test_evidence_requires_trust_alignment_and_valid_hash() -> None:
    with pytest.raises(ValidationError, match="trust_level"):
        Evidence(
            evidence_id="ev-bad-trust",
            summary="Mismatch",
            content="data",
            recorded_at=T0,
            provenance=Provenance(
                connector_name="conn",
                source=_source(),
                collected_at=T0,
                trust_level=TrustLevel.UNTRUSTED,
            ),
            content_sha256=canonical_sha256("data"),
            trust_level=TrustLevel.SYSTEM_GENERATED,
        )

    with pytest.raises(ValidationError, match="SHA-256"):
        Evidence(
            evidence_id="ev-bad-hash",
            summary="Bad digest",
            content="data",
            recorded_at=T0,
            provenance=Provenance(
                connector_name="conn",
                source=_source(),
                collected_at=T0,
            ),
            content_sha256="not-a-sha256",
        )


def test_hypothesis_supports_competing_explanations_and_enforces_evidence() -> None:
    with pytest.raises(ValidationError, match="supporting evidence"):
        Hypothesis(
            hypothesis_id="h1",
            statement="Unsupported claim",
            status=HypothesisStatus.SUPPORTED,
            confidence=0.8,
            created_at=T0,
            updated_at=T1,
        )

    with pytest.raises(ValidationError, match="refuting evidence"):
        Hypothesis(
            hypothesis_id="h2",
            statement="Unrefuted rejection",
            status=HypothesisStatus.REFUTED,
            confidence=0.1,
            created_at=T0,
            updated_at=T1,
        )

    with pytest.raises(ValidationError, match="both support and refute"):
        Hypothesis(
            hypothesis_id="h3",
            statement="Contradictory citation",
            status=HypothesisStatus.INVESTIGATING,
            confidence=0.5,
            supporting_evidence_ids=("ev-1",),
            refuting_evidence_ids=("ev-1",),
            created_at=T0,
            updated_at=T1,
        )

    h = Hypothesis(
        hypothesis_id="h-competing",
        statement="Alternative cause under review",
        status=HypothesisStatus.INCONCLUSIVE,
        confidence=0.4,
        competing_with=("h-other",),
        created_at=T0,
        updated_at=T1,
    )
    assert h.competing_with == ("h-other",)


def test_investigation_step_is_read_only_and_validates_failure() -> None:
    with pytest.raises(ValidationError):
        InvestigationStep(
            step_id="s-write",
            sequence=0,
            name="Bad step",
            objective="Must not allow write mode",
            status=StepStatus.STARTED,
            started_at=T0,
            read_only=False,
        )

    with pytest.raises(ValidationError, match="error_message"):
        InvestigationStep(
            step_id="s-fail",
            sequence=0,
            name="Failed without reason",
            objective="Test validation",
            status=StepStatus.FAILED,
            started_at=T0,
        )


def test_diagnosis_allows_honest_inconclusive_and_blocks_ungrounded_claims() -> None:
    inconclusive = RootCauseDiagnosis(
        diagnosis_id="diag-inconclusive",
        status=DiagnosisStatus.INCONCLUSIVE,
        summary="Insufficient data to determine a single root cause.",
        uncertainty=UncertaintyAssessment(
            confidence=0.25,
            data_gaps=("Missing execution history",),
            competing_explanations_remain=True,
        ),
        diagnosed_at=T1,
    )
    assert inconclusive.root_cause_statement is None
    assert inconclusive.uncertainty.confidence_band == "low"

    with pytest.raises(ValidationError, match="supporting evidence"):
        RootCauseDiagnosis(
            diagnosis_id="diag-ungrounded",
            status=DiagnosisStatus.PROBABLE,
            summary="Claim without evidence",
            root_cause_statement="Something broke",
            uncertainty=UncertaintyAssessment(confidence=0.7),
            diagnosed_at=T1,
        )


def test_incident_report_validates_referential_integrity() -> None:
    ev1 = _evidence("ev-1", "first")
    ev2 = _evidence("ev-2", "second")
    h1 = Hypothesis(
        hypothesis_id="h-1",
        statement="Primary candidate",
        status=HypothesisStatus.SUPPORTED,
        confidence=0.65,
        supporting_evidence_ids=("ev-1",),
        competing_with=("h-2",),
        created_at=T0,
        updated_at=T1,
    )
    h2 = Hypothesis(
        hypothesis_id="h-2",
        statement="Competing candidate",
        status=HypothesisStatus.INCONCLUSIVE,
        confidence=0.35,
        inconclusive_evidence_ids=("ev-2",),
        competing_with=("h-1",),
        created_at=T0,
        updated_at=T1,
    )
    step = InvestigationStep(
        step_id="step-1",
        sequence=0,
        name="Collect observations",
        objective="Gather read-only records",
        status=StepStatus.COMPLETED,
        started_at=T0,
        completed_at=T1,
        evidence_ids_produced=("ev-1", "ev-2"),
        hypothesis_ids_affected=("h-1", "h-2"),
    )
    diagnosis = RootCauseDiagnosis(
        diagnosis_id="diag-1",
        status=DiagnosisStatus.PROBABLE,
        summary="Primary candidate supported by ev-1; alternative remains.",
        root_cause_statement="Candidate condition observed in ev-1.",
        primary_hypothesis_id="h-1",
        alternative_hypothesis_ids=("h-2",),
        supporting_evidence_ids=("ev-1",),
        uncertainty=UncertaintyAssessment(
            confidence=0.65,
            competing_explanations_remain=True,
        ),
        diagnosed_at=T1,
    )

    report = IncidentReport(
        report_id="rep-1",
        signal=_signal(),
        diagnosis=diagnosis,
        hypotheses=(h1, h2),
        evidence=(ev1, ev2),
        steps=(step,),
        trace_id="trace-1",
        generated_at=T1,
    )
    assert report.schema_version == "1.0.0"

    with pytest.raises(ValidationError, match="unknown evidence IDs"):
        IncidentReport(
            report_id="rep-bad-ev",
            signal=_signal(),
            diagnosis=diagnosis,
            hypotheses=(h1, h2),
            evidence=(ev2,),
            steps=(step,),
            trace_id="trace-1",
            generated_at=T1,
        )

    with pytest.raises(ValidationError, match="unknown hypothesis IDs"):
        IncidentReport(
            report_id="rep-bad-hyp",
            signal=_signal(),
            diagnosis=diagnosis,
            hypotheses=(h1,),
            evidence=(ev1, ev2),
            steps=(step,),
            trace_id="trace-1",
            generated_at=T1,
        )
