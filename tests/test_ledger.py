"""Unit tests for the append-only EvidenceLedger."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from trinity.domain import (
    DuplicateEvidenceError,
    EvidenceIntegrityError,
    EvidenceLedger,
    MissingEvidenceError,
    SourceKind,
    SourceReference,
    TrustLevel,
)


def _make_clock(start: datetime) -> tuple[list[int], object]:
    ticks = [0]

    def _clock() -> datetime:
        ts = start + timedelta(seconds=ticks[0])
        ticks[0] += 1
        return ts

    return ticks, _clock


def _source(
    kind: SourceKind = SourceKind.LOGS,
    location: str = "logs://service/a",
) -> SourceReference:
    return SourceReference(
        source_kind=kind,
        source_name="test-source",
        location=location,
    )


def test_ledger_assigns_unique_ids_provenance_and_redacts_secrets() -> None:
    t0 = datetime(2026, 2, 1, 0, 0, 0, tzinfo=UTC)
    _, clock = _make_clock(t0)
    ledger = EvidenceLedger(ledger_id="ledger-1", clock=clock)  # type: ignore[arg-type]

    ev1 = ledger.record(
        summary="Log line with credential",
        content="Authorization: Bearer supersecretvalue123456",
        source=_source(location="https://alice:hunter2@example.internal/logs"),
        connector_name="bundle-reader",
        tags=("auth", "logs"),
    )
    ev2 = ledger.record(
        summary="Second observation",
        content={"status": "degraded", "api_key": "fake-unit-test-key-value"},
        source=_source(SourceKind.CONFIGURATION, location="config://app.yaml"),
        connector_name="bundle-reader",
        tags=("config",),
    )

    assert ev1.evidence_id != ev2.evidence_id
    assert ev1.trust_level == TrustLevel.UNTRUSTED
    assert ev1.provenance.read_only is True
    assert ev1.redaction_applied is True
    assert "supersecretvalue123456" not in str(ev1.content)
    assert "hunter2" not in ev1.provenance.source.location
    assert ev2.redaction_applied is True
    assert "fake-unit-test-key-value" not in str(ev2.content)
    assert ledger.verify_integrity() is True
    assert len(ledger) == 2


def test_ledger_rejects_duplicate_and_missing_evidence_ids() -> None:
    t0 = datetime(2026, 2, 1, 0, 0, 0, tzinfo=UTC)
    ledger = EvidenceLedger(clock=lambda: t0)

    ledger.record(
        evidence_id="ev-fixed",
        summary="First entry",
        content="ok",
        source=_source(),
        connector_name="test-conn",
    )

    with pytest.raises(DuplicateEvidenceError):
        ledger.record(
            evidence_id="ev-fixed",
            summary="Duplicate entry",
            content="ok",
            source=_source(),
            connector_name="test-conn",
        )

    with pytest.raises(MissingEvidenceError):
        ledger.require("ev-nonexistent")

    with pytest.raises(MissingEvidenceError):
        ledger.require_all(("ev-fixed", "ev-missing"))


def test_ledger_detects_hash_mismatch_on_append_existing() -> None:
    t0 = datetime(2026, 2, 1, 0, 0, 0, tzinfo=UTC)
    ledger = EvidenceLedger(clock=lambda: t0)
    ev = ledger.record(
        summary="Original",
        content="untampered",
        source=_source(),
        connector_name="test-conn",
    )
    tampered = ev.model_copy(update={"evidence_id": "ev-tampered", "content": "tampered"})

    with pytest.raises(EvidenceIntegrityError):
        ledger.append_existing(tampered)


def test_ledger_filters_and_produces_deterministic_digest() -> None:
    t0 = datetime(2026, 2, 1, 0, 0, 0, tzinfo=UTC)

    def _build() -> EvidenceLedger:
        ledger = EvidenceLedger(ledger_id="det-ledger", clock=lambda: t0)
        ledger.record(
            summary="Log entry",
            content="event-a",
            source=_source(SourceKind.LOGS),
            connector_name="logs-conn",
            tags=("logs",),
        )
        ledger.record(
            summary="Git diff entry",
            content="diff --git a/x b/x",
            source=_source(SourceKind.GIT),
            connector_name="git-conn",
            tags=("git",),
        )
        return ledger

    a = _build()
    b = _build()
    assert a.digest() == b.digest()
    assert len(a.filter(source_kind=SourceKind.GIT)) == 1
    assert len(a.filter(connector_name="logs-conn")) == 1
    assert len(a.filter(tag="git")) == 1
