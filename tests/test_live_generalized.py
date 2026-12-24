"""Tests for generalized live evidence investigations without predefined scenario IDs."""

from __future__ import annotations

from datetime import UTC, datetime

from trinity.connectors.base import ConnectorRecord
from trinity.domain.models import (
    DiagnosisStatus,
    IncidentSignal,
    SeverityLevel,
    SourceKind,
    SourceReference,
)
from trinity.engine import InvestigationEngine, extract_features
from trinity.infrastructure import LiveEvidenceConnector


def _make_signal(title: str = "Unseen service degradation") -> IncidentSignal:
    now = datetime(2026, 12, 24, 12, 0, 0, tzinfo=UTC)
    return IncidentSignal(
        signal_id="sig-unseen-001",
        title=title,
        summary="Alert fired for an unseen incident with no predefined scenario ID.",
        severity=SeverityLevel.MEDIUM,
        incident_class="unknown",
        detected_at=now,
        received_at=now,
        affected_components=("billing-worker",),
        source=SourceReference(
            source_kind=SourceKind.ALERT,
            source_name="custom-alert",
            location="live://alerts/sig-unseen-001",
        ),
    )


def test_unknown_metric_returns_insufficient_evidence_with_descriptive_feature() -> None:
    now = datetime(2026, 12, 24, 12, 0, 0, tzinfo=UTC)
    rec = ConnectorRecord(
        record_id="custom-metric-1",
        summary="Unseen widget cache divergence metric spike",
        source=SourceReference(
            source_kind=SourceKind.METRICS,
            source_name="prometheus",
            location="prometheus://custom/widget_divergence",
        ),
        content={
            "service": "billing-worker",
            "metrics": [
                {
                    "name": "widget_cache_divergence_events",
                    "current": 48.0,
                    "baseline": 4.0,
                    "threshold": 10.0,
                    "timestamp": now.isoformat(),
                }
            ],
        },
        observed_at=now,
    )
    conn = LiveEvidenceConnector(
        bundle_id="live-custom-unseen",
        signal=_make_signal(),
        records=(rec,),
    )
    outcome = InvestigationEngine().investigate(conn)

    assert outcome.report.diagnosis.status == DiagnosisStatus.INSUFFICIENT_EVIDENCE
    assert outcome.report.diagnosis.root_cause_statement is None
    assert outcome.report.hypotheses[0].hypothesis_id == "hyp-unknown"

    feats = extract_features(outcome.report.evidence)
    assert any(
        "Unclassified metric anomaly: widget_cache_divergence_events=48.0" in f.summary
        and "billing-worker" in f.summary
        for f in feats
    )


def test_generalized_auth_evidence_cites_supporting_ledger_ids() -> None:
    t_change = datetime(2026, 12, 24, 11, 55, 0, tzinfo=UTC)
    t_sym = datetime(2026, 12, 24, 12, 0, 0, tzinfo=UTC)
    records = (
        ConnectorRecord(
            record_id="live-metrics-1",
            summary="Live HTTP auth error burst",
            source=SourceReference(
                source_kind=SourceKind.METRICS,
                source_name="prometheus",
                location="prometheus://billing-worker/http_auth",
            ),
            content={
                "service": "billing-worker",
                "metrics": [
                    {
                        "name": "http_401_403_auth_errors",
                        "current": 64.0,
                        "baseline": 1.0,
                        "threshold": 5.0,
                        "timestamp": t_sym.isoformat(),
                    },
                    {
                        "name": "http_429_rate_limit_errors",
                        "current": 0.0,
                        "threshold": 3.0,
                        "timestamp": t_sym.isoformat(),
                    },
                ],
            },
            observed_at=t_sym,
        ),
        ConnectorRecord(
            record_id="live-cfg-1",
            summary="Auth configuration update",
            source=SourceReference(
                source_kind=SourceKind.CONFIGURATION,
                source_name="prometheus",
                location="prometheus://billing-worker/config",
            ),
            content={
                "service": "billing-worker",
                "timestamp": t_change.isoformat(),
                "config_changed": True,
                "notes": (
                    "iam_policy updated token_issuer role key rotation mismatch | "
                    "429_count=0 no throttling"
                ),
            },
            observed_at=t_change,
        ),
    )
    conn = LiveEvidenceConnector(
        bundle_id="live-custom-auth",
        signal=_make_signal("Auth 401 spike on billing-worker"),
        records=records,
    )
    outcome = InvestigationEngine().investigate(conn)
    diag = outcome.report.diagnosis
    assert diag.primary_hypothesis_id == "hyp-auth_permission"
    assert diag.root_cause_statement is not None
    assert len(diag.supporting_evidence_ids) >= 1
    ev_ids = {ev.evidence_id for ev in outcome.report.evidence}
    assert set(diag.supporting_evidence_ids).issubset(ev_ids)
