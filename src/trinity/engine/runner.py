"""Integrated end-to-end Evidence-First Incident Investigation Engine."""

from __future__ import annotations

import platform
import time
from collections.abc import Callable
from datetime import datetime
from typing import Any

from trinity.connectors.base import ConnectorError
from trinity.connectors.bundle import BundleArtifact, BundleArtifactKind, IncidentBundleConnector
from trinity.domain._utils import canonical_sha256, ensure_utc, utc_now
from trinity.domain.analysis import (
    CounterfactualCheck,
    CounterfactualStatus,
    DetectionStatus,
    FailureDomain,
    InvestigationBudget,
    InvestigationOutcome,
    ResourceUsage,
    TerminationReason,
)
from trinity.domain.ledger import EvidenceLedger
from trinity.domain.models import (
    DiagnosisStatus,
    Hypothesis,
    HypothesisStatus,
    IncidentReport,
    IncidentSignal,
    RootCauseDiagnosis,
    SourceKind,
    StepStatus,
    TrustLevel,
    UncertaintyAssessment,
)
from trinity.domain.trace import (
    ReproducibilityMetadata,
    TraceEventKind,
    TraceRecorder,
)
from trinity.engine.detector import IncidentDetector
from trinity.engine.hypotheses import HypothesisEngine
from trinity.engine.planner import AdaptivePlanner
from trinity.engine.signals import extract_features
from trinity.engine.timeline import TimelineBuilder
from trinity.engine.verification import CounterfactualVerifier
from trinity.security.redaction import SecretRedactor

_ARTIFACT_KIND_TO_SOURCE_KIND: dict[BundleArtifactKind, SourceKind] = {
    BundleArtifactKind.LOGS: SourceKind.LOGS,
    BundleArtifactKind.METRICS: SourceKind.METRICS,
    BundleArtifactKind.METADATA: SourceKind.METADATA,
    BundleArtifactKind.CONFIGURATION: SourceKind.CONFIGURATION,
    BundleArtifactKind.EXECUTION_HISTORY: SourceKind.EXECUTION_HISTORY,
    BundleArtifactKind.GIT_DIFF: SourceKind.GIT,
    BundleArtifactKind.GIT_LOG: SourceKind.GIT,
    BundleArtifactKind.SIGNAL: SourceKind.ALERT,
    BundleArtifactKind.MANIFEST: SourceKind.BUNDLE,
    BundleArtifactKind.OTHER: SourceKind.OTHER,
}


class InvestigationEngine:
    """Runs the complete read-only, adaptive, evidence-first investigation workflow."""

    def __init__(
        self,
        *,
        budget: InvestigationBudget | None = None,
        redactor: SecretRedactor | None = None,
        clock: Callable[[], datetime] = utc_now,
        random_seed: int = 0,
        framework_version: str = "0.3.0",
    ) -> None:
        self._budget = budget if budget is not None else InvestigationBudget()
        self._redactor = redactor if redactor is not None else SecretRedactor()
        self._clock = clock
        self._random_seed = random_seed
        self._framework_version = framework_version

        self._detector = IncidentDetector()
        self._hypothesis_engine = HypothesisEngine()
        self._planner = AdaptivePlanner(self._budget)
        self._timeline_builder = TimelineBuilder()
        self._verifier = CounterfactualVerifier()

    def investigate(
        self,
        connector: IncidentBundleConnector,
        *,
        trace_id: str | None = None,
    ) -> InvestigationOutcome:
        """Investigate an incident bundle end-to-end using strictly read-only operations."""
        wall_start = time.monotonic()
        manifest = connector.load_manifest()
        signal = connector.read_signal()

        effective_trace_id = (
            trace_id or f"trace-{canonical_sha256([manifest.bundle_id, signal.signal_id])[:12]}"
        )
        ledger = EvidenceLedger(
            ledger_id=f"ledger-{manifest.bundle_id}",
            redactor=self._redactor,
            clock=self._clock,
        )
        repro = ReproducibilityMetadata(
            framework_version=self._framework_version,
            strategy_name="generic-evidence-first",
            strategy_version="0.3.0",
            random_seed=self._random_seed,
            config_snapshot={
                "bundle_id": manifest.bundle_id,
                "budget": self._budget.model_dump(mode="json"),
                "redaction_enabled": True,
            },
            environment_fingerprint={
                "python": platform.python_version(),
                "system": platform.system(),
            },
        )
        recorder = TraceRecorder(
            trace_id=effective_trace_id,
            signal_id=signal.signal_id,
            reproducibility=repro,
            redactor=self._redactor,
            clock=self._clock,
        )
        recorder.record_event(
            kind=TraceEventKind.INVESTIGATION_STARTED,
            message=f"Started generic investigation for bundle '{manifest.bundle_id}'",
            payload={
                "bundle_id": manifest.bundle_id,
                "signal_id": signal.signal_id,
                "artifact_count": len(manifest.artifacts),
            },
        )

        # Ingest initial signal into the ledger as UNTRUSTED evidence.
        tool_calls = 0
        signal_step = recorder.start_step(
            step_id="step-000-signal",
            name="Ingest incident signal",
            objective=(
                "Record the initiating alert signal as untrusted, provenance-backed evidence."
            ),
            tool_name="read_signal",
            connector_name=connector.metadata.name,
            input_summary={"bundle_id": manifest.bundle_id},
        )
        tool_calls += 1
        signal_ev = self._record_signal_evidence(
            ledger=ledger,
            signal=signal,
            connector_name=connector.metadata.name,
            bundle_id=manifest.bundle_id,
        )
        recorder.record_tool_invocation(
            step_id=signal_step.step_id,
            tool_name="read_signal",
            connector_name=connector.metadata.name,
            parameters={"bundle_id": manifest.bundle_id},
            output_sha256=signal_ev.content_sha256,
            duration_ms=(time.monotonic() - wall_start) * 1000.0,
            succeeded=True,
            evidence_ids_emitted=(signal_ev.evidence_id,),
            untrusted_output=True,
        )
        recorder.finish_step(
            signal_step.step_id,
            status=StepStatus.COMPLETED,
            output_summary=(
                f"Recorded signal '{signal.signal_id}' as evidence '{signal_ev.evidence_id}'."
            ),
            evidence_ids_produced=(signal_ev.evidence_id,),
        )
        recorder.record_event(
            kind=TraceEventKind.EVIDENCE_RECORDED,
            message=f"Recorded signal evidence '{signal_ev.evidence_id}'",
            step_id=signal_step.step_id,
            evidence_ids=(signal_ev.evidence_id,),
        )

        # Track available readable artifacts (excluding manifest & signal files already loaded).
        readable_artifacts: list[BundleArtifact] = [
            a
            for a in connector.list_artifacts()
            if a.kind not in {BundleArtifactKind.SIGNAL, BundleArtifactKind.MANIFEST}
        ]
        available_source_kinds = frozenset(
            {_ARTIFACT_KIND_TO_SOURCE_KIND[a.kind] for a in readable_artifacts} | {SourceKind.ALERT}
        )
        inspected_ids: set[str] = set()
        inspected_kinds: set[BundleArtifactKind] = set()
        inspected_source_kinds: set[SourceKind] = {SourceKind.ALERT}

        hypotheses: tuple[Hypothesis, ...] = ()
        prev_created_at: dict[str, datetime] = {}
        prev_hyp_state: dict[str, tuple[str, float]] = {}
        steps_executed = 1
        termination_reason: TerminationReason = TerminationReason.NO_MORE_ACTIONS
        termination_rationale = "Completed all planned investigation steps."

        # Adaptive read-only evidence collection loop.
        while True:
            loop_evidence = ledger.all()
            features = extract_features(loop_evidence)
            detection = self._detector.detect(
                signal,
                features,
                artifacts_inspected=len(inspected_ids),
                evidence_hashes={ev.evidence_id: ev.content_sha256 for ev in loop_evidence},
            )
            remaining = tuple(a for a in readable_artifacts if a.artifact_id not in inspected_ids)
            elapsed_s = time.monotonic() - wall_start

            stop_check = self._planner.check_termination(
                steps_executed=steps_executed,
                tool_calls_executed=tool_calls,
                elapsed_seconds=elapsed_s,
                remaining_artifacts=remaining,
                detection=detection,
                hypotheses=hypotheses,
                inspected_kinds=frozenset(inspected_kinds),
            )
            if stop_check is not None:
                termination_reason, termination_rationale = stop_check
                break

            action = self._planner.select_next_action(
                step_number=steps_executed,
                remaining_artifacts=remaining,
                hypotheses=hypotheses,
                inspected_kinds=frozenset(inspected_kinds),
            )
            if action is None:
                termination_reason = TerminationReason.INFORMATION_SATURATED
                termination_rationale = "No eligible remaining artifacts can reduce uncertainty."
                break

            step_id = f"step-{steps_executed:03d}-{action.artifact_id}"
            recorder.start_step(
                step_id=step_id,
                name=f"Inspect {action.relative_path}",
                objective=action.rationale,
                tool_name=action.tool_name,
                connector_name=connector.metadata.name,
                input_summary={
                    "artifact_id": action.artifact_id,
                    "relative_path": action.relative_path,
                    "artifact_kind": action.artifact_kind,
                    "priority_score": action.priority_score,
                    "selection_rationale": action.rationale,
                },
            )
            steps_executed += 1
            tool_calls += 1
            inspected_ids.add(action.artifact_id)
            art_kind = BundleArtifactKind(action.artifact_kind)
            inspected_kinds.add(art_kind)
            inspected_source_kinds.add(_ARTIFACT_KIND_TO_SOURCE_KIND[art_kind])

            call_start = time.monotonic()
            try:
                record = connector.read_artifact(action.artifact_id)
            except ConnectorError as exc:
                duration_ms = (time.monotonic() - call_start) * 1000.0
                recorder.record_tool_invocation(
                    step_id=step_id,
                    tool_name=action.tool_name,
                    connector_name=connector.metadata.name,
                    parameters={"artifact_id": action.artifact_id},
                    duration_ms=duration_ms,
                    succeeded=False,
                    error_type=type(exc).__name__,
                    error_message=str(exc),
                    untrusted_output=True,
                )
                recorder.finish_step(
                    step_id,
                    status=StepStatus.FAILED,
                    output_summary=f"Failed to read artifact '{action.artifact_id}'.",
                    error_message=str(exc),
                )
                continue

            duration_ms = (time.monotonic() - call_start) * 1000.0
            ev = ledger.record(
                summary=record.summary,
                content=record.content,
                source=record.source,
                connector_name=connector.metadata.name,
                observed_at=record.observed_at,
                trust_level=TrustLevel.UNTRUSTED,
                tags=record.tags,
                metadata=record.metadata,
                retrieval_query_hash=canonical_sha256({"artifact_id": action.artifact_id}),
            )
            recorder.record_tool_invocation(
                step_id=step_id,
                tool_name=action.tool_name,
                connector_name=connector.metadata.name,
                parameters={"artifact_id": action.artifact_id},
                output_sha256=ev.content_sha256,
                duration_ms=duration_ms,
                succeeded=True,
                evidence_ids_emitted=(ev.evidence_id,),
                untrusted_output=True,
            )

            # Re-evaluate competing hypotheses after ingesting new evidence.
            all_evidence = ledger.all()
            features = extract_features(all_evidence)
            now_ts = ensure_utc(self._clock())
            hypotheses = self._hypothesis_engine.evaluate(
                features=features,
                evidence_items=all_evidence,
                available_source_kinds=available_source_kinds,
                inspected_source_kinds=frozenset(inspected_source_kinds),
                timestamp=now_ts,
                previous_created_at=prev_created_at,
            )
            affected_ids: list[str] = []
            for hyp in hypotheses:
                prev_created_at.setdefault(hyp.hypothesis_id, hyp.created_at)
                state = (hyp.status.value, hyp.confidence)
                if prev_hyp_state.get(hyp.hypothesis_id) != state:
                    prev_hyp_state[hyp.hypothesis_id] = state
                    affected_ids.append(hyp.hypothesis_id)
                    recorder.record_event(
                        kind=TraceEventKind.HYPOTHESIS_UPDATED,
                        message=(
                            f"Hypothesis '{hyp.hypothesis_id}' -> "
                            f"{hyp.status.value} (confidence={hyp.confidence:.2f})"
                        ),
                        step_id=step_id,
                        evidence_ids=tuple(
                            dict.fromkeys(
                                (*hyp.supporting_evidence_ids, *hyp.refuting_evidence_ids)
                            )
                        ),
                        hypothesis_ids=(hyp.hypothesis_id,),
                        payload={
                            "status": hyp.status.value,
                            "confidence": hyp.confidence,
                        },
                    )

            recorder.record_event(
                kind=TraceEventKind.EVIDENCE_RECORDED,
                message=f"Recorded evidence '{ev.evidence_id}' from '{action.relative_path}'",
                step_id=step_id,
                evidence_ids=(ev.evidence_id,),
                payload={"source_kind": ev.provenance.source.source_kind.value},
            )
            recorder.finish_step(
                step_id,
                status=StepStatus.COMPLETED,
                output_summary=(
                    f"Collected evidence '{ev.evidence_id}' from '{action.relative_path}' "
                    f"({len(all_evidence)} total evidence items)."
                ),
                evidence_ids_produced=(ev.evidence_id,),
                hypothesis_ids_affected=tuple(affected_ids),
            )

        # Final synthesis: detection, hypotheses, timeline, blast radius, counterfactuals.
        all_evidence = ledger.all()
        final_features = extract_features(all_evidence)
        detection = self._detector.detect(
            signal,
            final_features,
            artifacts_inspected=len(inspected_ids),
            evidence_hashes={ev.evidence_id: ev.content_sha256 for ev in all_evidence},
        )
        now_ts = ensure_utc(self._clock())
        if not hypotheses:
            hypotheses = self._hypothesis_engine.evaluate(
                features=final_features,
                evidence_items=all_evidence,
                available_source_kinds=available_source_kinds,
                inspected_source_kinds=frozenset(inspected_source_kinds),
                timestamp=now_ts,
                previous_created_at=prev_created_at,
            )

        counterfactuals: tuple[CounterfactualCheck, ...]
        if detection.status == DetectionStatus.NO_INCIDENT_DETECTED:
            counterfactuals = ()
            cf_delta = 0.0
        else:
            counterfactuals, cf_delta = self._verifier.verify(
                hypotheses=hypotheses,
                features=final_features,
                evidence_items=all_evidence,
            )
            hypotheses = self._apply_counterfactual_adjustment(
                hypotheses=hypotheses,
                cf_delta=cf_delta,
                counterfactuals=counterfactuals,
                updated_at=now_ts,
            )
            if hypotheses:
                lead = hypotheses[0]
                recorder.record_event(
                    kind=TraceEventKind.HYPOTHESIS_UPDATED,
                    message=(
                        f"Post-verification '{lead.hypothesis_id}' -> "
                        f"{lead.status.value} (confidence={lead.confidence:.2f})"
                    ),
                    hypothesis_ids=(lead.hypothesis_id,),
                    payload={
                        "status": lead.status.value,
                        "confidence": lead.confidence,
                        "counterfactual_delta": cf_delta,
                    },
                )

        primary_domain = (
            FailureDomain(hypotheses[0].category)
            if hypotheses and hypotheses[0].category in {d.value for d in FailureDomain}
            else detection.primary_domain
        )
        timeline, causal_links, blast_radius = self._timeline_builder.build(
            signal=signal,
            evidence_items=all_evidence,
            features=final_features,
            primary_domain=primary_domain,
        )

        diagnosis, confidence_rationale = self._build_diagnosis(
            detection=detection,
            hypotheses=hypotheses,
            counterfactuals=counterfactuals,
            causal_links_count=len(causal_links),
            blast_radius_summary=blast_radius.summary,
            termination_reason=termination_reason,
            diagnosed_at=now_ts,
        )

        ledger.assert_integrity()
        if diagnosis.root_cause_statement is not None:
            if not diagnosis.supporting_evidence_ids:
                raise AssertionError(
                    "Root-cause claim must cite at least one supporting evidence ID."
                )
            ledger_ids = {ev.evidence_id for ev in all_evidence}
            missing_cited = sorted(set(diagnosis.supporting_evidence_ids) - ledger_ids)
            if missing_cited:
                raise AssertionError(
                    f"Root-cause claim references missing ledger evidence IDs: {missing_cited}"
                )
        elapsed_ms = round((time.monotonic() - wall_start) * 1000.0, 2)
        resource_usage = ResourceUsage(
            steps_executed=steps_executed,
            tool_calls_executed=tool_calls,
            artifacts_inspected=len(inspected_ids),
            artifacts_available=len(readable_artifacts),
            evidence_recorded=len(all_evidence),
            elapsed_ms=elapsed_ms,
        )

        recorder.record_event(
            kind=TraceEventKind.DIAGNOSIS_RECORDED,
            message=f"Diagnosis status '{diagnosis.status.value}' recorded.",
            evidence_ids=tuple(
                dict.fromkeys(
                    (*diagnosis.supporting_evidence_ids, *diagnosis.contradicting_evidence_ids)
                )
            ),
            hypothesis_ids=(
                (diagnosis.primary_hypothesis_id,) if diagnosis.primary_hypothesis_id else ()
            ),
            payload={
                "status": diagnosis.status.value,
                "confidence": diagnosis.uncertainty.confidence,
            },
        )
        recorder.record_event(
            kind=TraceEventKind.INVESTIGATION_COMPLETED,
            message=f"Investigation terminated: {termination_reason.value}",
            payload={
                "termination_reason": termination_reason.value,
                "termination_rationale": termination_rationale,
                "resource_usage": resource_usage.model_dump(mode="json"),
            },
        )

        trace = recorder.build(completed=True)
        digest = trace.compute_digest()

        limitations = self._collect_limitations(
            available_source_kinds=available_source_kinds,
            inspected_source_kinds=frozenset(inspected_source_kinds),
            termination_reason=termination_reason,
        )
        next_checks = self._build_recommended_next_checks(
            hypotheses=hypotheses,
            counterfactuals=counterfactuals,
        )

        report = IncidentReport(
            report_id=f"rep-{manifest.bundle_id}-{digest[:8]}",
            signal=signal,
            diagnosis=diagnosis,
            hypotheses=hypotheses,
            evidence=all_evidence,
            steps=trace.steps,
            trace_id=trace.trace_id,
            generated_at=now_ts,
            limitations=limitations,
            recommended_next_checks=next_checks,
            reproducibility_digest=digest,
        )

        return InvestigationOutcome(
            bundle_id=manifest.bundle_id,
            report=report,
            trace=trace,
            detection=detection,
            timeline=timeline,
            causal_links=causal_links,
            blast_radius=blast_radius,
            counterfactuals=counterfactuals,
            termination_reason=termination_reason,
            termination_rationale=termination_rationale,
            resource_usage=resource_usage,
            confidence_rationale=confidence_rationale,
        )

    @staticmethod
    def _record_signal_evidence(
        *,
        ledger: EvidenceLedger,
        signal: IncidentSignal,
        connector_name: str,
        bundle_id: str,
    ) -> Any:
        return ledger.record(
            summary=f"Initiating incident signal '{signal.signal_id}' ({signal.severity.value})",
            content={
                "signal_id": signal.signal_id,
                "title": signal.title,
                "summary": signal.summary,
                "severity": signal.severity.value,
                "incident_class": signal.incident_class,
                "affected_components": list(signal.affected_components),
                "detected_at": signal.detected_at.isoformat(),
                "received_at": signal.received_at.isoformat(),
                "raw_metadata": signal.raw_metadata,
            },
            source=signal.source,
            connector_name=connector_name,
            observed_at=signal.detected_at,
            trust_level=TrustLevel.UNTRUSTED,
            tags=("signal", "bundle", *signal.tags),
            metadata={"bundle_id": bundle_id, "signal_id": signal.signal_id},
        )

    @staticmethod
    def _apply_counterfactual_adjustment(
        *,
        hypotheses: tuple[Hypothesis, ...],
        cf_delta: float,
        counterfactuals: tuple[Any, ...],
        updated_at: datetime,
    ) -> tuple[Hypothesis, ...]:
        if not hypotheses:
            return hypotheses
        lead = hypotheses[0]
        runner_up_conf = hypotheses[1].confidence if len(hypotheses) > 1 else 0.0
        adjusted_conf = max(0.05, min(0.92, round(lead.confidence + cf_delta, 3)))
        failed_any = any(c.status == CounterfactualStatus.FAILED for c in counterfactuals)
        margin = adjusted_conf - runner_up_conf

        new_status = lead.status
        if failed_any and lead.status == HypothesisStatus.SUPPORTED:
            new_status = HypothesisStatus.INCONCLUSIVE
        elif lead.category == FailureDomain.UNKNOWN.value:
            new_status = (
                HypothesisStatus.INCONCLUSIVE
                if lead.supporting_evidence_ids
                else HypothesisStatus.PROPOSED
            )
        elif (
            lead.supporting_evidence_ids
            and adjusted_conf >= 0.55
            and margin >= 0.10
            and not failed_any
        ):
            new_status = HypothesisStatus.SUPPORTED
        elif lead.supporting_evidence_ids and not lead.refuting_evidence_ids:
            new_status = HypothesisStatus.INCONCLUSIVE

        note_suffix = (
            f" Counterfactual verification adjustment: {cf_delta:+.2f} "
            f"(final confidence={adjusted_conf:.2f}, failed_checks={failed_any})."
        )
        updated_lead = lead.model_copy(
            update={
                "confidence": adjusted_conf,
                "status": new_status,
                "uncertainty_notes": (lead.uncertainty_notes + note_suffix).strip(),
                "updated_at": updated_at,
            }
        )
        combined = (updated_lead, *hypotheses[1:])
        return tuple(sorted(combined, key=lambda h: (-h.confidence, h.hypothesis_id)))

    @staticmethod
    def _build_diagnosis(
        *,
        detection: Any,
        hypotheses: tuple[Hypothesis, ...],
        counterfactuals: tuple[Any, ...],
        causal_links_count: int,
        blast_radius_summary: str,
        termination_reason: TerminationReason,
        diagnosed_at: datetime,
    ) -> tuple[RootCauseDiagnosis, str]:
        if detection.status == DetectionStatus.NO_INCIDENT_DETECTED:
            uncertainty = UncertaintyAssessment(
                confidence=detection.confidence,
                data_gaps=("No corroborating failure telemetry observed.",),
                assumptions=("Inspected healthy telemetry reflects the true alert window.",),
                limitations=("Cannot rule out transient events outside captured artifacts.",),
                competing_explanations_remain=False,
                notes="Healthy evidence contradicts an active incident; possible false alarm.",
            )
            return (
                RootCauseDiagnosis(
                    diagnosis_id="diag-no-incident",
                    status=DiagnosisStatus.INSUFFICIENT_EVIDENCE,
                    summary=(
                        "No active incident confirmed; inspected artifacts appear healthy "
                        "(possible false alarm or transient alert)."
                    ),
                    root_cause_statement=None,
                    primary_hypothesis_id=None,
                    alternative_hypothesis_ids=tuple(h.hypothesis_id for h in hypotheses),
                    supporting_evidence_ids=(),
                    contradicting_evidence_ids=detection.healthy_evidence_ids,
                    causal_chain=(),
                    uncertainty=uncertainty,
                    diagnosed_at=diagnosed_at,
                ),
                (
                    "No incident confirmed; healthy telemetry yielded confidence "
                    f"{detection.confidence:.2f}."
                ),
            )

        lead = hypotheses[0] if hypotheses else None
        if lead is None:
            return (
                RootCauseDiagnosis(
                    diagnosis_id="diag-empty",
                    status=DiagnosisStatus.INSUFFICIENT_EVIDENCE,
                    summary="Insufficient evidence to formulate any root-cause hypothesis.",
                    root_cause_statement=None,
                    uncertainty=UncertaintyAssessment(
                        confidence=0.10,
                        data_gaps=("No investigative evidence available.",),
                        competing_explanations_remain=True,
                    ),
                    diagnosed_at=diagnosed_at,
                ),
                "Confidence capped at 0.10 due to absence of hypotheses and evidence.",
            )

        runner_up = hypotheses[1] if len(hypotheses) > 1 else None
        margin = lead.confidence - (runner_up.confidence if runner_up else 0.0)
        failed_checks = [c.name for c in counterfactuals if c.status == CounterfactualStatus.FAILED]
        competing_remain = runner_up is not None and margin < 0.20

        if (
            lead.category == FailureDomain.UNKNOWN.value
            or not lead.supporting_evidence_ids
            or detection.status == DetectionStatus.INSUFFICIENT_EVIDENCE
        ):
            status = DiagnosisStatus.INSUFFICIENT_EVIDENCE
            root_cause: str | None = None
            summary = (
                "Insufficient discriminating evidence to isolate a specific root cause. "
                f"Impact summary: {blast_radius_summary}"
            )
        elif failed_checks or (margin < 0.10 and runner_up is not None):
            status = DiagnosisStatus.INCONCLUSIVE
            root_cause = None
            summary = (
                f"Investigation inconclusive between '{lead.hypothesis_id}' "
                f"({lead.confidence:.2f}) and competing explanations. "
                f"Failed checks: {', '.join(failed_checks) if failed_checks else 'none'}. "
                f"Impact summary: {blast_radius_summary}"
            )
        elif lead.confidence >= 0.72 and margin >= 0.18:
            status = DiagnosisStatus.CONFIRMED_LIKELY
            root_cause = lead.statement
            summary = (
                f"Likely root cause identified as '{lead.category}' "
                f"(confidence={lead.confidence:.2f}, margin={margin:.2f}). "
                f"Impact summary: {blast_radius_summary}"
            )
        elif lead.confidence >= 0.50 and margin >= 0.10:
            status = DiagnosisStatus.PROBABLE
            root_cause = lead.statement
            summary = (
                f"Probable root cause identified as '{lead.category}' "
                f"(confidence={lead.confidence:.2f}, margin={margin:.2f}), "
                f"subject to documented uncertainty. Impact summary: {blast_radius_summary}"
            )
        else:
            status = DiagnosisStatus.INCONCLUSIVE
            root_cause = None
            summary = (
                f"Insufficient confidence ({lead.confidence:.2f}) or margin ({margin:.2f}) "
                f"to conclude '{lead.category}'. Impact summary: {blast_radius_summary}"
            )

        data_gaps = list(lead.missing_evidence)
        if termination_reason.value.startswith("budget_exhausted"):
            data_gaps.append(f"Investigation halted early: {termination_reason.value}")

        causal_chain: tuple[str, ...] = ()
        if root_cause is not None:
            causal_chain = (
                (
                    f"Leading domain: {lead.category} "
                    f"({len(lead.supporting_evidence_ids)} evidence item(s))"
                ),
                f"Inferred causal links evaluated: {causal_links_count}",
                blast_radius_summary,
            )

        rationale = (
            f"Final confidence={lead.confidence:.2f} (margin={margin:.2f} vs "
            f"{runner_up.hypothesis_id if runner_up else 'none'}); "
            f"counterfactual failures={len(failed_checks)}; "
            f"supporting_evidence={len(lead.supporting_evidence_ids)}; "
            f"refuting_evidence={len(lead.refuting_evidence_ids)}."
        )

        uncertainty = UncertaintyAssessment(
            confidence=lead.confidence,
            data_gaps=tuple(data_gaps),
            assumptions=lead.assumptions,
            limitations=(
                "Deterministic read-only analysis; inferred causal links reflect temporal and "
                "structural correlation rather than controlled reproduction.",
            ),
            competing_explanations_remain=competing_remain,
            notes=rationale,
        )

        diagnosis = RootCauseDiagnosis(
            diagnosis_id=f"diag-{lead.category}",
            status=status,
            summary=summary,
            root_cause_statement=root_cause,
            primary_hypothesis_id=lead.hypothesis_id,
            alternative_hypothesis_ids=tuple(h.hypothesis_id for h in hypotheses[1:]),
            supporting_evidence_ids=lead.supporting_evidence_ids,
            contradicting_evidence_ids=lead.refuting_evidence_ids,
            causal_chain=causal_chain,
            uncertainty=uncertainty,
            diagnosed_at=diagnosed_at,
        )
        return diagnosis, rationale

    @staticmethod
    def _collect_limitations(
        *,
        available_source_kinds: frozenset[SourceKind],
        inspected_source_kinds: frozenset[SourceKind],
        termination_reason: TerminationReason,
    ) -> tuple[str, ...]:
        limitations = [
            "All analysis performed strictly read-only on untrusted bundle data without live "
            "probing or remediation.",
            "Secret redaction is pattern/key-based defense-in-depth and does not guarantee "
            "complete PII removal.",
        ]
        uninspected = sorted(k.value for k in (available_source_kinds - inspected_source_kinds))
        if uninspected:
            limitations.append(
                f"Available source types not inspected before stopping: {', '.join(uninspected)}."
            )
        if termination_reason.value.startswith("budget_exhausted"):
            limitations.append(f"Stopped due to budget limit ({termination_reason.value}).")
        return tuple(limitations)

    @staticmethod
    def _build_recommended_next_checks(
        *,
        hypotheses: tuple[Hypothesis, ...],
        counterfactuals: tuple[Any, ...],
    ) -> tuple[str, ...]:
        checks: list[str] = []
        if hypotheses:
            for item in hypotheses[0].missing_evidence:
                checks.append(f"Read-only check: collect/inspect missing evidence ({item}).")
        for cf in counterfactuals:
            if cf.status != CounterfactualStatus.PASSED:
                checks.append(f"Read-only verification ({cf.name}): {cf.falsification_criterion}")
        if not checks:
            checks.append(
                "Read-only verification: independently confirm timeline and affected components "
                "with service owners before any operational change."
            )
        return tuple(checks[:6])
