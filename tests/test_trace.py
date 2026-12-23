"""Unit tests for structured investigation trace models and TraceRecorder."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from trinity.domain import (
    InvestigationTrace,
    ReproducibilityMetadata,
    StepStatus,
    ToolInvocationRecord,
    TraceEventKind,
    TraceRecorder,
    canonical_sha256,
)


def test_trace_recorder_builds_reproducible_redacted_trace() -> None:
    fixed_time = datetime(2026, 3, 1, 8, 30, 0, tzinfo=UTC)

    def _run() -> InvestigationTrace:
        recorder = TraceRecorder(
            trace_id="trace-det-01",
            signal_id="sig-001",
            reproducibility=ReproducibilityMetadata(
                random_seed=42,
                config_snapshot={"max_steps": 10, "api_key": "fake-secret-value"},
                environment_fingerprint={"python": "3.12"},
            ),
            clock=lambda: fixed_time,
        )
        recorder.start_step(
            step_id="step-0",
            name="Inspect logs",
            objective="Gather read-only log observations",
            tool_name="read_logs",
            connector_name="bundle-reader",
            input_summary={"password": "should-be-masked"},
        )
        recorder.record_tool_invocation(
            step_id="step-0",
            tool_name="read_logs",
            connector_name="bundle-reader",
            parameters={"token": "opaque-secret-token", "limit": 50},
            duration_ms=12.5,
            succeeded=True,
            evidence_ids_emitted=("ev-000001-abcd1234",),
        )
        recorder.finish_step(
            "step-0",
            status=StepStatus.COMPLETED,
            output_summary="Read 50 lines with Authorization: Bearer secret123456789",
            evidence_ids_produced=("ev-000001-abcd1234",),
        )
        recorder.record_event(
            kind=TraceEventKind.INVESTIGATION_COMPLETED,
            message="Trace completed",
            evidence_ids=("ev-000001-abcd1234",),
        )
        return recorder.build()

    t1 = _run()
    t2 = _run()

    assert t1.compute_digest() == t2.compute_digest()
    assert t1.evidence_ids == ("ev-000001-abcd1234",)
    assert "fake-secret-value" not in str(t1.reproducibility.config_snapshot)
    assert "should-be-masked" not in str(t1.steps[0].input_summary)
    assert "opaque-secret-token" not in str(t1.tool_invocations[0].parameters)
    assert "secret123456789" not in t1.steps[0].output_summary
    assert t1.tool_invocations[0].read_only is True


def test_tool_invocation_validates_failure_and_read_only() -> None:
    t0 = datetime(2026, 3, 1, 8, 30, 0, tzinfo=UTC)

    with pytest.raises(ValidationError, match="error_message"):
        ToolInvocationRecord(
            invocation_id="inv-1",
            step_id="step-0",
            tool_name="read_metrics",
            parameters={},
            parameters_sha256=canonical_sha256({}),
            started_at=t0,
            duration_ms=1.0,
            succeeded=False,
        )

    with pytest.raises(ValidationError):
        ToolInvocationRecord(
            invocation_id="inv-2",
            step_id="step-0",
            tool_name="mutate_state",
            read_only=False,
            parameters={},
            parameters_sha256=canonical_sha256({}),
            started_at=t0,
            duration_ms=1.0,
            succeeded=True,
        )


def test_trace_rejects_unknown_step_in_tool_invocation() -> None:
    t0 = datetime(2026, 3, 1, 8, 30, 0, tzinfo=UTC)
    inv = ToolInvocationRecord(
        invocation_id="inv-orphan",
        step_id="step-missing",
        tool_name="read_logs",
        parameters={},
        parameters_sha256=canonical_sha256({}),
        started_at=t0,
        duration_ms=0.5,
        succeeded=True,
    )
    with pytest.raises(ValidationError, match="unknown step"):
        InvestigationTrace(
            trace_id="trace-bad",
            signal_id="sig-1",
            started_at=t0,
            reproducibility=ReproducibilityMetadata(),
            tool_invocations=(inv,),
        )
