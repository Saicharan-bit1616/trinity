"""Adaptive next-action planner enforcing read-only, high-info-gain investigation steps."""

from __future__ import annotations

from trinity.connectors.bundle import BundleArtifact, BundleArtifactKind
from trinity.domain.analysis import (
    DetectionResult,
    DetectionStatus,
    FailureDomain,
    InvestigationAction,
    InvestigationBudget,
    TerminationReason,
)
from trinity.domain.models import Hypothesis

# Base information gain and estimated read cost per artifact kind (generic, non-scenario).
_KIND_BASE_GAIN: dict[BundleArtifactKind, float] = {
    BundleArtifactKind.LOGS: 1.00,
    BundleArtifactKind.EXECUTION_HISTORY: 0.90,
    BundleArtifactKind.METRICS: 0.85,
    BundleArtifactKind.CONFIGURATION: 0.80,
    BundleArtifactKind.GIT_DIFF: 0.88,
    BundleArtifactKind.GIT_LOG: 0.65,
    BundleArtifactKind.METADATA: 0.50,
    BundleArtifactKind.OTHER: 0.35,
    BundleArtifactKind.SIGNAL: 0.0,
    BundleArtifactKind.MANIFEST: 0.0,
}

_DOMAIN_PREFERRED_KINDS: dict[FailureDomain, frozenset[BundleArtifactKind]] = {
    FailureDomain.DATA_PIPELINE: frozenset(
        {BundleArtifactKind.EXECUTION_HISTORY, BundleArtifactKind.LOGS, BundleArtifactKind.METRICS}
    ),
    FailureDomain.SCHEMA_CONTRACT: frozenset(
        {BundleArtifactKind.LOGS, BundleArtifactKind.GIT_DIFF, BundleArtifactKind.CONFIGURATION}
    ),
    FailureDomain.SQL_TRANSFORMATION: frozenset(
        {BundleArtifactKind.GIT_DIFF, BundleArtifactKind.METRICS, BundleArtifactKind.LOGS}
    ),
    FailureDomain.AUTH_PERMISSION: frozenset(
        {BundleArtifactKind.LOGS, BundleArtifactKind.CONFIGURATION, BundleArtifactKind.GIT_DIFF}
    ),
    FailureDomain.API_DEPENDENCY: frozenset(
        {BundleArtifactKind.LOGS, BundleArtifactKind.METRICS, BundleArtifactKind.CONFIGURATION}
    ),
    FailureDomain.INFRA_CONFIG: frozenset(
        {BundleArtifactKind.METRICS, BundleArtifactKind.CONFIGURATION, BundleArtifactKind.GIT_DIFF}
    ),
    FailureDomain.UNKNOWN: frozenset(
        {BundleArtifactKind.LOGS, BundleArtifactKind.METRICS, BundleArtifactKind.EXECUTION_HISTORY}
    ),
}

_TOOL_NAME_BY_KIND: dict[BundleArtifactKind, str] = {
    BundleArtifactKind.LOGS: "read_logs",
    BundleArtifactKind.METRICS: "read_metrics",
    BundleArtifactKind.METADATA: "read_metadata",
    BundleArtifactKind.CONFIGURATION: "read_configuration",
    BundleArtifactKind.EXECUTION_HISTORY: "read_execution_history",
    BundleArtifactKind.GIT_DIFF: "read_git_diff",
    BundleArtifactKind.GIT_LOG: "read_git_log",
    BundleArtifactKind.OTHER: "read_artifact",
    BundleArtifactKind.SIGNAL: "read_signal",
    BundleArtifactKind.MANIFEST: "read_manifest",
}


class AdaptivePlanner:
    """Selects the next highest-value, low-cost read-only artifact inspection."""

    def __init__(self, budget: InvestigationBudget | None = None) -> None:
        self._budget = budget if budget is not None else InvestigationBudget()

    @property
    def budget(self) -> InvestigationBudget:
        return self._budget

    def check_termination(
        self,
        *,
        steps_executed: int,
        tool_calls_executed: int,
        elapsed_seconds: float,
        remaining_artifacts: tuple[BundleArtifact, ...],
        detection: DetectionResult | None,
        hypotheses: tuple[Hypothesis, ...],
        inspected_kinds: frozenset[BundleArtifactKind],
    ) -> tuple[TerminationReason, str] | None:
        """Return `(reason, rationale)` if the investigation should stop, else `None`."""
        if steps_executed >= self._budget.max_steps:
            return (
                TerminationReason.BUDGET_EXHAUSTED_STEPS,
                f"Reached step budget limit ({self._budget.max_steps} steps).",
            )
        if tool_calls_executed >= self._budget.max_tool_calls:
            return (
                TerminationReason.BUDGET_EXHAUSTED_TOOL_CALLS,
                f"Reached tool-call budget limit ({self._budget.max_tool_calls} calls).",
            )
        if elapsed_seconds >= self._budget.max_seconds:
            return (
                TerminationReason.BUDGET_EXHAUSTED_TIME,
                f"Reached time budget limit ({self._budget.max_seconds:.2f}s).",
            )

        if not remaining_artifacts:
            return (
                TerminationReason.NO_MORE_ACTIONS,
                "All available readable artifacts in the incident bundle have been inspected.",
            )

        # Allow early exit on clear false alarm after checking logs + metrics/history if present.
        if (
            detection is not None
            and detection.status == DetectionStatus.NO_INCIDENT_DETECTED
            and steps_executed >= 2
            and not any(
                a.kind in {BundleArtifactKind.LOGS, BundleArtifactKind.METRICS}
                for a in remaining_artifacts
            )
        ):
            return (
                TerminationReason.NO_INCIDENT_DETECTED,
                "Core telemetry inspected with no anomaly; stopping early on healthy evidence.",
            )

        # Stop early if leading hypothesis is well-corroborated and clearly separated.
        if hypotheses and len(inspected_kinds) >= 3:
            lead = hypotheses[0]
            runner_up_conf = hypotheses[1].confidence if len(hypotheses) > 1 else 0.0
            margin = lead.confidence - runner_up_conf
            remaining_discriminating = any(
                a.kind
                in {
                    BundleArtifactKind.LOGS,
                    BundleArtifactKind.METRICS,
                    BundleArtifactKind.CONFIGURATION,
                    BundleArtifactKind.GIT_DIFF,
                    BundleArtifactKind.EXECUTION_HISTORY,
                }
                and a.kind not in inspected_kinds
                for a in remaining_artifacts
            )
            if (
                lead.confidence >= self._budget.min_confidence_to_stop
                and margin >= self._budget.min_margin_to_stop
                and not lead.refuting_evidence_ids
                and not remaining_discriminating
            ):
                return (
                    TerminationReason.SUFFICIENT_EVIDENCE,
                    (
                        f"Leading hypothesis '{lead.hypothesis_id}' reached confidence "
                        f"{lead.confidence:.2f} (margin {margin:.2f}) with discriminating "
                        "source types inspected."
                    ),
                )

        return None

    def select_next_action(
        self,
        *,
        step_number: int,
        remaining_artifacts: tuple[BundleArtifact, ...],
        hypotheses: tuple[Hypothesis, ...],
        inspected_kinds: frozenset[BundleArtifactKind],
    ) -> InvestigationAction | None:
        """Pick the highest priority-per-cost read-only artifact action."""
        eligible = [
            a
            for a in remaining_artifacts
            if a.kind not in {BundleArtifactKind.SIGNAL, BundleArtifactKind.MANIFEST}
        ]
        if not eligible:
            return None

        target_kinds: set[BundleArtifactKind] = set()
        target_hyp_ids: list[str] = []
        for hyp in hypotheses[:2]:
            if hyp.category != FailureDomain.UNKNOWN.value:
                target_hyp_ids.append(hyp.hypothesis_id)
                try:
                    dom = FailureDomain(hyp.category)
                    target_kinds.update(_DOMAIN_PREFERRED_KINDS[dom])
                except ValueError:
                    pass

        scored: list[tuple[float, str, InvestigationAction]] = []
        for artifact in eligible:
            base_gain = _KIND_BASE_GAIN.get(artifact.kind, 0.3)
            novelty_bonus = 0.35 if artifact.kind not in inspected_kinds else 0.0
            alignment_bonus = 0.30 if artifact.kind in target_kinds else 0.0
            # Small cost penalty for larger files (keeps planner cost-aware).
            cost = round(1.0 + min(1.5, artifact.size_bytes / (64 * 1024)), 3)
            info_gain = round(base_gain + novelty_bonus + alignment_bonus, 3)
            priority = round(info_gain / cost, 4)

            reasons: list[str] = [f"artifact kind '{artifact.kind.value}'"]
            if novelty_bonus > 0:
                reasons.append("unseen source category")
            if alignment_bonus > 0 and target_hyp_ids:
                reasons.append(f"discriminates {', '.join(target_hyp_ids)}")
            reasons.append(f"info/cost={priority:.2f}")

            action = InvestigationAction(
                action_id=f"act-{step_number:03d}-{artifact.artifact_id}",
                artifact_id=artifact.artifact_id,
                relative_path=artifact.relative_path,
                artifact_kind=artifact.kind.value,
                tool_name=_TOOL_NAME_BY_KIND[artifact.kind],
                expected_information_gain=info_gain,
                estimated_cost=cost,
                priority_score=priority,
                target_hypothesis_ids=tuple(target_hyp_ids),
                rationale=f"Selected '{artifact.relative_path}': " + ", ".join(reasons) + ".",
                read_only=True,
            )
            scored.append((priority, artifact.artifact_id, action))

        scored.sort(key=lambda item: (-item[0], item[1]))
        return scored[0][2]
