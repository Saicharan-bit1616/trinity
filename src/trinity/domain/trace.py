"""Structured, reproducible investigation trace models and recorder."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from enum import StrEnum
from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from trinity.domain._utils import Sha256Hex, UtcDatetime, canonical_sha256, ensure_utc, utc_now
from trinity.domain.models import InvestigationStep, StepStatus
from trinity.security.redaction import SecretRedactor


class TraceEventKind(StrEnum):
    """Enumerated lifecycle event kinds recorded in an investigation trace."""

    INVESTIGATION_STARTED = "investigation_started"
    STEP_STARTED = "step_started"
    STEP_COMPLETED = "step_completed"
    STEP_FAILED = "step_failed"
    TOOL_INVOKED = "tool_invoked"
    EVIDENCE_RECORDED = "evidence_recorded"
    HYPOTHESIS_UPDATED = "hypothesis_updated"
    DIAGNOSIS_RECORDED = "diagnosis_recorded"
    REDACTION_APPLIED = "redaction_applied"
    INVESTIGATION_COMPLETED = "investigation_completed"
    INVESTIGATION_ABORTED = "investigation_aborted"


class ReproducibilityMetadata(BaseModel):
    """Metadata capturing everything required to audit and replay an investigation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: str = Field(default="1.0.0", min_length=1)
    framework_version: str = Field(default="0.1.0", min_length=1)
    strategy_name: str = Field(default="generic", min_length=1)
    strategy_version: str = Field(default="0.1.0", min_length=1)
    random_seed: int | None = None
    config_snapshot: dict[str, Any] = Field(default_factory=dict)
    config_sha256: Sha256Hex = ""
    environment_fingerprint: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="before")
    @classmethod
    def _populate_config_hash(cls, data: Any) -> Any:
        if isinstance(data, dict) and not data.get("config_sha256"):
            enriched = dict(data)
            enriched["config_sha256"] = canonical_sha256(enriched.get("config_snapshot", {}))
            return enriched
        return data

    @model_validator(mode="after")
    def _verify_config_hash(self) -> Self:
        expected = canonical_sha256(self.config_snapshot)
        if self.config_sha256 != expected:
            raise ValueError("config_sha256 does not match canonical hash of config_snapshot")
        return self


class ToolInvocationRecord(BaseModel):
    """Audit record of a single strictly read-only tool invocation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    invocation_id: str = Field(min_length=1)
    step_id: str = Field(min_length=1)
    tool_name: str = Field(min_length=1)
    connector_name: str | None = None
    read_only: Literal[True] = True
    untrusted_output: bool = True
    parameters: dict[str, Any] = Field(default_factory=dict)
    parameters_sha256: Sha256Hex
    output_sha256: Sha256Hex | None = None
    started_at: UtcDatetime
    duration_ms: float = Field(ge=0.0)
    succeeded: bool
    error_type: str | None = None
    error_message: str | None = None
    evidence_ids_emitted: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _validate_invocation_outcome(self) -> Self:
        if not self.succeeded and not (self.error_message and self.error_message.strip()):
            raise ValueError("Failed tool invocation must record a non-empty error_message")
        return self


class TraceEvent(BaseModel):
    """Ordered, immutable event emitted during an investigation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    event_id: str = Field(min_length=1)
    sequence: int = Field(ge=0)
    kind: TraceEventKind
    timestamp: UtcDatetime
    step_id: str | None = None
    message: str = Field(min_length=1)
    payload: dict[str, Any] = Field(default_factory=dict)
    evidence_ids: tuple[str, ...] = ()
    hypothesis_ids: tuple[str, ...] = ()


class InvestigationTrace(BaseModel):
    """Complete reproducible trace of an investigation run."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    trace_id: str = Field(min_length=1)
    signal_id: str = Field(min_length=1)
    started_at: UtcDatetime
    completed_at: UtcDatetime | None = None
    reproducibility: ReproducibilityMetadata
    steps: tuple[InvestigationStep, ...] = ()
    tool_invocations: tuple[ToolInvocationRecord, ...] = ()
    events: tuple[TraceEvent, ...] = ()
    evidence_ids: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _validate_trace_consistency(self) -> Self:
        if self.completed_at is not None and self.completed_at < self.started_at:
            raise ValueError("completed_at must be greater than or equal to started_at")

        step_ids = [step.step_id for step in self.steps]
        if len(step_ids) != len(set(step_ids)):
            raise ValueError("Trace contains duplicate step IDs")
        step_set = set(step_ids)

        step_sequences = [step.sequence for step in self.steps]
        if step_sequences != sorted(step_sequences) or len(step_sequences) != len(
            set(step_sequences)
        ):
            raise ValueError("Trace steps must have strictly increasing sequences")

        event_sequences = [event.sequence for event in self.events]
        if event_sequences != sorted(event_sequences) or len(event_sequences) != len(
            set(event_sequences)
        ):
            raise ValueError("Trace events must have strictly increasing sequences")

        event_ids = [event.event_id for event in self.events]
        if len(event_ids) != len(set(event_ids)):
            raise ValueError("Trace contains duplicate event IDs")

        inv_ids = [inv.invocation_id for inv in self.tool_invocations]
        if len(inv_ids) != len(set(inv_ids)):
            raise ValueError("Trace contains duplicate tool invocation IDs")

        for inv in self.tool_invocations:
            if inv.step_id not in step_set:
                raise ValueError(
                    f"Tool invocation '{inv.invocation_id}' references unknown step '{inv.step_id}'"
                )

        return self

    def compute_digest(self) -> str:
        """Compute a deterministic SHA-256 digest over the canonical trace."""
        return canonical_sha256(self.model_dump(mode="json"))


class TraceRecorder:
    """Append-only recorder that redacts sensitive payloads and builds an InvestigationTrace."""

    def __init__(
        self,
        *,
        trace_id: str,
        signal_id: str,
        reproducibility: ReproducibilityMetadata | None = None,
        redactor: SecretRedactor | None = None,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self._trace_id = trace_id
        self._signal_id = signal_id
        self._redactor = redactor if redactor is not None else SecretRedactor()
        self._clock = clock
        self._started_at = ensure_utc(clock())

        raw_repro = reproducibility or ReproducibilityMetadata()
        redacted_cfg = self._redactor.redact_data(raw_repro.config_snapshot, field_path="$.config")
        self._reproducibility = raw_repro.model_copy(
            update={
                "config_snapshot": redacted_cfg.value,
                "config_sha256": canonical_sha256(redacted_cfg.value),
            }
        )

        self._steps: list[InvestigationStep] = []
        self._step_index: dict[str, int] = {}
        self._tool_invocations: list[ToolInvocationRecord] = []
        self._events: list[TraceEvent] = []
        self._evidence_ids: list[str] = []

    @property
    def trace_id(self) -> str:
        return self._trace_id

    def add_step(self, step: InvestigationStep) -> InvestigationStep:
        """Record a redacted investigation step."""
        if step.step_id in self._step_index:
            raise ValueError(f"Step ID already recorded: {step.step_id}")
        redacted_input = self._redactor.redact_data(step.input_summary, field_path="$.input")
        redacted_output = self._redactor.redact_text(step.output_summary, field_path="$.output")
        redacted_error = (
            self._redactor.redact_text(step.error_message, field_path="$.error").value
            if step.error_message is not None
            else None
        )
        sanitized = step.model_copy(
            update={
                "input_summary": redacted_input.value,
                "output_summary": str(redacted_output.value),
                "error_message": str(redacted_error) if redacted_error is not None else None,
            }
        )
        self._step_index[sanitized.step_id] = len(self._steps)
        self._steps.append(sanitized)
        return sanitized

    def start_step(
        self,
        *,
        step_id: str,
        name: str,
        objective: str,
        tool_name: str | None = None,
        connector_name: str | None = None,
        input_summary: dict[str, Any] | None = None,
    ) -> InvestigationStep:
        """Start and record a new read-only investigation step."""
        redacted_input = self._redactor.redact_data(input_summary or {}, field_path="$.input")
        step = InvestigationStep(
            step_id=step_id,
            sequence=len(self._steps),
            name=name,
            objective=objective,
            status=StepStatus.STARTED,
            started_at=ensure_utc(self._clock()),
            tool_name=tool_name,
            connector_name=connector_name,
            read_only=True,
            input_summary=redacted_input.value,
            input_sha256=canonical_sha256(redacted_input.value),
        )
        stored = self.add_step(step)
        self.record_event(
            kind=TraceEventKind.STEP_STARTED,
            message=f"Started step '{stored.name}'",
            step_id=stored.step_id,
        )
        return stored

    def finish_step(
        self,
        step_id: str,
        *,
        status: StepStatus = StepStatus.COMPLETED,
        output_summary: str = "",
        evidence_ids_produced: tuple[str, ...] = (),
        evidence_ids_cited: tuple[str, ...] = (),
        hypothesis_ids_affected: tuple[str, ...] = (),
        error_message: str | None = None,
    ) -> InvestigationStep:
        """Transition a started step to COMPLETED, FAILED, or SKIPPED."""
        if step_id not in self._step_index:
            raise KeyError(f"Unknown step ID: {step_id}")
        idx = self._step_index[step_id]
        existing = self._steps[idx]
        redacted_output = self._redactor.redact_text(output_summary, field_path="$.output").value
        redacted_error = (
            self._redactor.redact_text(error_message, field_path="$.error").value
            if error_message is not None
            else None
        )
        updated = existing.model_copy(
            update={
                "status": status,
                "completed_at": ensure_utc(self._clock()),
                "output_summary": str(redacted_output),
                "output_sha256": canonical_sha256(redacted_output),
                "evidence_ids_produced": evidence_ids_produced,
                "evidence_ids_cited": evidence_ids_cited,
                "hypothesis_ids_affected": hypothesis_ids_affected,
                "error_message": str(redacted_error) if redacted_error is not None else None,
            }
        )
        # Re-validate updated model to enforce step invariants (e.g. failed requires error_message).
        validated = InvestigationStep.model_validate(updated.model_dump())
        self._steps[idx] = validated
        for eid in evidence_ids_produced:
            if eid not in self._evidence_ids:
                self._evidence_ids.append(eid)
        self.record_event(
            kind=(
                TraceEventKind.STEP_FAILED
                if status == StepStatus.FAILED
                else TraceEventKind.STEP_COMPLETED
            ),
            message=f"Finished step '{validated.name}' with status '{status.value}'",
            step_id=validated.step_id,
            evidence_ids=tuple(dict.fromkeys((*evidence_ids_produced, *evidence_ids_cited))),
            hypothesis_ids=hypothesis_ids_affected,
        )
        return validated

    def record_tool_invocation(
        self,
        *,
        step_id: str,
        tool_name: str,
        connector_name: str | None = None,
        parameters: dict[str, Any] | None = None,
        output_sha256: str | None = None,
        started_at: datetime | None = None,
        duration_ms: float = 0.0,
        succeeded: bool = True,
        error_type: str | None = None,
        error_message: str | None = None,
        evidence_ids_emitted: tuple[str, ...] = (),
        untrusted_output: bool = True,
    ) -> ToolInvocationRecord:
        """Record a single strictly read-only tool invocation with redacted parameters."""
        if step_id not in self._step_index:
            raise KeyError(f"Unknown step ID: {step_id}")
        redacted_params = self._redactor.redact_data(parameters or {}, field_path="$.parameters")
        redacted_error = (
            self._redactor.redact_text(error_message, field_path="$.error").value
            if error_message is not None
            else None
        )
        inv = ToolInvocationRecord(
            invocation_id=f"{self._trace_id}-inv-{len(self._tool_invocations) + 1:06d}",
            step_id=step_id,
            tool_name=tool_name,
            connector_name=connector_name,
            read_only=True,
            untrusted_output=untrusted_output,
            parameters=redacted_params.value,
            parameters_sha256=canonical_sha256(redacted_params.value),
            output_sha256=output_sha256,
            started_at=ensure_utc(started_at if started_at is not None else self._clock()),
            duration_ms=duration_ms,
            succeeded=succeeded,
            error_type=error_type,
            error_message=str(redacted_error) if redacted_error is not None else None,
            evidence_ids_emitted=evidence_ids_emitted,
        )
        self._tool_invocations.append(inv)
        for eid in evidence_ids_emitted:
            if eid not in self._evidence_ids:
                self._evidence_ids.append(eid)
        self.record_event(
            kind=TraceEventKind.TOOL_INVOKED,
            message=f"Invoked read-only tool '{tool_name}'",
            step_id=step_id,
            evidence_ids=evidence_ids_emitted,
            payload={"invocation_id": inv.invocation_id, "succeeded": succeeded},
        )
        return inv

    def record_event(
        self,
        *,
        kind: TraceEventKind,
        message: str,
        step_id: str | None = None,
        payload: dict[str, Any] | None = None,
        evidence_ids: tuple[str, ...] = (),
        hypothesis_ids: tuple[str, ...] = (),
    ) -> TraceEvent:
        """Append a redacted trace event with a strictly increasing sequence number."""
        redacted_msg = self._redactor.redact_text(message, field_path="$.message")
        redacted_payload = self._redactor.redact_data(payload or {}, field_path="$.payload")
        event = TraceEvent(
            event_id=f"{self._trace_id}-evt-{len(self._events) + 1:06d}",
            sequence=len(self._events),
            kind=kind,
            timestamp=ensure_utc(self._clock()),
            step_id=step_id,
            message=str(redacted_msg.value),
            payload=redacted_payload.value,
            evidence_ids=evidence_ids,
            hypothesis_ids=hypothesis_ids,
        )
        self._events.append(event)
        return event

    def build(self, *, completed: bool = True) -> InvestigationTrace:
        """Finalize and validate an immutable InvestigationTrace snapshot."""
        completed_at = ensure_utc(self._clock()) if completed else None
        return InvestigationTrace(
            trace_id=self._trace_id,
            signal_id=self._signal_id,
            started_at=self._started_at,
            completed_at=completed_at,
            reproducibility=self._reproducibility,
            steps=tuple(self._steps),
            tool_invocations=tuple(self._tool_invocations),
            events=tuple(self._events),
            evidence_ids=tuple(self._evidence_ids),
        )
