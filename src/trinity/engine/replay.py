"""Forensic replay and integrity verification of recorded investigation traces."""

from __future__ import annotations

from typing import Any

from trinity.domain._utils import canonical_sha256
from trinity.domain.analysis import (
    HypothesisTransition,
    ReplayedAction,
    ReplayVerification,
)
from trinity.domain.models import IncidentReport
from trinity.domain.trace import InvestigationTrace, TraceEventKind


class ForensicReplayer:
    """Reconstructs and audits an investigation solely from recorded trace artifacts."""

    def replay(
        self,
        trace: InvestigationTrace,
        *,
        report: IncidentReport | None = None,
    ) -> ReplayVerification:
        """Verify trace integrity and reconstruct ordered actions, transitions, and outcome."""
        checks_passed: list[str] = []
        discrepancies: list[str] = []

        computed_digest = trace.compute_digest()

        # Verify reproducibility config hash.
        expected_cfg_hash = canonical_sha256(trace.reproducibility.config_snapshot)
        if trace.reproducibility.config_sha256 == expected_cfg_hash:
            checks_passed.append("config_sha256_verified")
        else:
            discrepancies.append("Reproducibility config_sha256 does not match config_snapshot")

        # Verify all steps and tool invocations remained strictly read-only.
        if all(step.read_only is True for step in trace.steps) and all(
            inv.read_only is True for inv in trace.tool_invocations
        ):
            checks_passed.append("all_steps_and_tools_read_only")
        else:
            discrepancies.append("Detected non-read-only step or tool invocation in trace")

        # Reconstruct ordered actions from steps.
        actions: list[ReplayedAction] = []
        for step in trace.steps:
            rationale = str(step.input_summary.get("selection_rationale", "")) or step.objective
            actions.append(
                ReplayedAction(
                    sequence=step.sequence,
                    step_id=step.step_id,
                    name=step.name,
                    tool_name=step.tool_name,
                    status=step.status.value,
                    evidence_ids_produced=step.evidence_ids_produced,
                    selection_rationale=rationale,
                )
            )
        checks_passed.append("actions_reconstructed")

        # Reconstruct hypothesis transitions and completion metadata from events.
        transitions: list[HypothesisTransition] = []
        termination_reason: str | None = None
        resource_usage: dict[str, Any] = {}

        for event in trace.events:
            if event.kind == TraceEventKind.HYPOTHESIS_UPDATED:
                hid = event.hypothesis_ids[0] if event.hypothesis_ids else "unknown"
                raw_status = event.payload.get("status")
                raw_conf = event.payload.get("confidence")
                transitions.append(
                    HypothesisTransition(
                        sequence=event.sequence,
                        timestamp=event.timestamp,
                        hypothesis_id=hid,
                        message=event.message,
                        status=str(raw_status) if raw_status is not None else None,
                        confidence=(
                            float(raw_conf)
                            if isinstance(raw_conf, int | float) and not isinstance(raw_conf, bool)
                            else None
                        ),
                    )
                )
            elif event.kind == TraceEventKind.INVESTIGATION_COMPLETED:
                raw_reason = event.payload.get("termination_reason")
                if raw_reason is not None:
                    termination_reason = str(raw_reason)
                raw_usage = event.payload.get("resource_usage")
                if isinstance(raw_usage, dict):
                    resource_usage = dict(raw_usage)

        if termination_reason is not None:
            checks_passed.append("termination_reason_present")
        else:
            discrepancies.append("Trace is missing INVESTIGATION_COMPLETED termination_reason")

        # Verify tool invocation output hashes & linkage against report if supplied.
        if report is not None:
            if report.trace_id != trace.trace_id:
                discrepancies.append(
                    f"Report trace_id '{report.trace_id}' != trace.trace_id '{trace.trace_id}'"
                )
            else:
                checks_passed.append("report_trace_id_matches")

            if report.reproducibility_digest != computed_digest:
                discrepancies.append(
                    "Report reproducibility_digest does not match recomputed trace digest"
                )
            else:
                checks_passed.append("report_digest_matches_trace")

            evidence_by_id = {ev.evidence_id: ev for ev in report.evidence}
            missing_ev = sorted(set(trace.evidence_ids) - set(evidence_by_id.keys()))
            if missing_ev:
                discrepancies.append(
                    f"Trace references evidence IDs absent from report: {missing_ev}"
                )
            else:
                checks_passed.append("trace_evidence_ids_present_in_report")

            tampered_ev = [
                ev.evidence_id
                for ev in report.evidence
                if canonical_sha256(ev.content) != ev.content_sha256
            ]
            if tampered_ev:
                discrepancies.append(
                    f"Report evidence content hash mismatch for: {sorted(tampered_ev)}"
                )
            else:
                checks_passed.append("report_evidence_hashes_valid")

        return ReplayVerification(
            valid=not discrepancies,
            trace_id=trace.trace_id,
            computed_digest=computed_digest,
            checks_passed=tuple(checks_passed),
            discrepancies=tuple(discrepancies),
            reconstructed_actions=tuple(actions),
            hypothesis_transitions=tuple(transitions),
            termination_reason=termination_reason,
            resource_usage=resource_usage,
        )
