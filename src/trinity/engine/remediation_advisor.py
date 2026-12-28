"""Deterministic, read-only Level 2 remediation advisor for TRACEFORGE.

Consumes a completed Level 1 `InvestigationOutcome` and produces conservative,
evidence-backed remediation recommendations, risk assessment, impact analysis,
read-only validation checks, rollback considerations, and approval requirements.

Safety guarantees:
- Zero LLM calls, zero shell execution, zero writes to investigated systems.
- Never copies raw log bodies or untrusted evidence text into recommendations,
  preventing indirect prompt injection embedded in logs from steering proposals.
- Never invents evidence IDs: every cited ID is verified against `report.evidence`.
- Refuses actionable mutating proposals for `insufficient_evidence`, `inconclusive`,
  `unknown`-domain, or counterfactual-failed diagnoses (emits read-only checks only).
- Discloses heuristic confidence honestly (bounded ranking, not calibrated probability)
  and never claims a recommendation is proven effective.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

from trinity.domain.analysis import (
    CounterfactualStatus,
    DetectionStatus,
    FailureDomain,
    InvestigationOutcome,
)
from trinity.domain.models import DiagnosisStatus, Hypothesis
from trinity.domain.remediation import (
    ActionCategory,
    ApprovalRequirements,
    ImpactAnalysis,
    RemediationAction,
    RiskAssessment,
    RiskFactor,
    RiskLevel,
    RollbackPlan,
    ValidationCheck,
    ValidationPlan,
)
from trinity.security.redaction import SecretRedactor, sanitize_untrusted_text

TargetEnvironment = Literal["staging", "production", "unspecified"]

_SAFE_COMPONENT_RE = re.compile(r"[^A-Za-z0-9._:/-]")

_UNCERTAINTY_DISCLOSURE = (
    "Heuristic confidence scores are bounded relative rankings ([0.05, 0.92]), not calibrated "
    "probabilities. Proposed actions are unverified recommendations—not proven fixes."
)


@dataclass(frozen=True, slots=True)
class RemediationPlanDraft:
    """Intermediate immutable draft consumed by `ApprovalPackageBuilder`."""

    title: str
    summary: str
    approval_eligible: bool
    eligibility_note: str
    preconditions: tuple[str, ...]
    actions: tuple[RemediationAction, ...]
    risk_assessment: RiskAssessment
    impact_analysis: ImpactAnalysis
    validation_plan: ValidationPlan
    rollback_plan: RollbackPlan
    approval_requirements: ApprovalRequirements
    limitations: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class _DomainTemplate:
    label: str
    primary_category: ActionCategory
    primary_title: str
    primary_description: str
    primary_rationale: str
    manual_guidance: str
    preconditions: tuple[str, ...]
    disruption: str
    recovery: str
    checks: tuple[tuple[str, str, str, str], ...]
    rollback_summary: str
    rollback_preconditions: tuple[str, ...]
    reversal_steps: tuple[str, ...]
    abort_triggers: tuple[str, ...]
    reviewer_roles: tuple[str, ...]
    base_risk: float


_DOMAIN_TEMPLATES: dict[FailureDomain, _DomainTemplate] = {
    FailureDomain.AUTH_PERMISSION: _DomainTemplate(
        label="authentication / permission",
        primary_category=ActionCategory.POLICY_CHANGE,
        primary_title="Review and restore least-privilege identity/access binding",
        primary_description=(
            "Compare the current identity/access policy or token-issuer configuration on "
            "'{component}' against the last known working revision, and prepare a scoped, "
            "least-privilege manual correction rather than broadening wildcard permissions."
        ),
        primary_rationale=(
            "Addresses diagnosed authentication or authorization denials by targeting the "
            "scoped identity, role, or credential boundary implicated by the evidence."
        ),
        manual_guidance=(
            "Execute exclusively through your reviewed change-management workflow (e.g., "
            "peer-reviewed IaC/GitOps PR). Confirm secret rotation policies and avoid adding "
            "broad admin roles."
        ),
        preconditions=(
            "Capture a read-only export/revision reference of the current policy before change.",
            "Confirm whether the policy or credential update was an intentional security change.",
            "Verify least-privilege scope excludes unrelated tenants or production resources.",
        ),
        disruption=(
            "Brief authorization propagation window on '{component}' may occur while updated "
            "policies or token metadata propagate."
        ),
        recovery=(
            "Expected recovery is indicated by authorization errors (HTTP 401/403) returning to "
            "normal baseline levels across '{component}' and its observed downstream consumers."
        ),
        checks=(
            (
                "val-auth-errors",
                "Monitor authentication/authorization denial counts",
                (
                    "Read-only query comparing HTTP 401/403 and auth-failure counters on "
                    "'{component}' against baseline. Failure condition: denials persist or spike."
                ),
                (
                    "Auth denial counters return to baseline throughout the observation window "
                    "with fresh read-only telemetry attached as recovery evidence."
                ),
            ),
            (
                "val-auth-functional",
                "Confirm legitimate workflow requests succeed",
                (
                    "Read-only inspection of application logs/metrics for successful requests "
                    "from affected callers. Failure condition: healthy callers start failing."
                ),
                (
                    "Authorized traffic succeeds consistently with zero newly introduced "
                    "permission errors."
                ),
            ),
        ),
        rollback_summary=(
            "Manual rollback only (TRACEFORGE cannot execute rollback): revert the access-policy "
            "or credential configuration to the previously recorded working revision."
        ),
        rollback_preconditions=(
            "Prior policy revision identifier and owner contact recorded before manual change.",
        ),
        reversal_steps=(
            "Submit and approve a revert change restoring the prior policy revision manually.",
            "Confirm policy propagation and re-run read-only auth-denial and audit checks.",
        ),
        abort_triggers=(
            "Unexpected privilege-escalation warning or cross-tenant access anomaly.",
            "Sustained increase in HTTP 401/403 or 5xx errors after propagation window.",
        ),
        reviewer_roles=("Platform Engineer", "Service Owner", "Security Reviewer"),
        base_risk=0.45,
    ),
    FailureDomain.API_DEPENDENCY: _DomainTemplate(
        label="API dependency / rate limit",
        primary_category=ActionCategory.CONFIG_CHANGE,
        primary_title="Adjust client pacing, retry backoff, or upstream quota configuration",
        primary_description=(
            "Review request-rate limits, concurrency caps, retry/backoff settings, and upstream "
            "quota allocations for '{component}'. Prepare a manual throttling or quota adjustment "
            "to reduce pressure on the rate-limited dependency without disabling safeguards."
        ),
        primary_rationale=(
            "Directly targets the upstream throttling/rate-limiting or dependency degradation "
            "evidenced in logs and metrics."
        ),
        manual_guidance=(
            "Apply changes manually via configuration review. Do not remove circuit breakers or "
            "enable unbounded retries, which can amplify cascading outages."
        ),
        preconditions=(
            "Confirm current upstream quota limits and retry/backoff settings read-only.",
            "Coordinate with the upstream dependency owner if requesting a quota increase.",
        ),
        disruption=(
            "Temporary queue buildup or slightly higher latency on '{component}' may occur while "
            "conservative pacing or backoff settings take effect."
        ),
        recovery=(
            "Expected recovery is indicated by HTTP 429/502/503/504 errors declining and request "
            "success rates stabilizing across '{component}'."
        ),
        checks=(
            (
                "val-dep-errors",
                "Monitor HTTP 429 and upstream 5xx counts",
                (
                    "Read-only check of rate-limit and upstream gateway error counters on "
                    "'{component}'. Failure condition: throttling continues or worsens."
                ),
                "429 and upstream 5xx rates return to baseline with no retry-storm signature.",
            ),
            (
                "val-dep-latency",
                "Check caller throughput and backlog stability",
                (
                    "Read-only review of request latency and queue depth metrics. Failure "
                    "condition: unbounded queue growth or timeout spike."
                ),
                "Latency and backlog remain stable without cascading upstream saturation.",
            ),
        ),
        rollback_summary=(
            "Manual rollback only (TRACEFORGE cannot execute rollback): restore previous client "
            "concurrency, timeout, and retry settings if stability degrades."
        ),
        rollback_preconditions=(
            "Snapshot of prior rate-limit, timeout, and concurrency configuration saved.",
        ),
        reversal_steps=(
            "Manually revert pacing/concurrency/retry configuration to the saved baseline.",
            "Re-run read-only 429/5xx and queue-depth checks to confirm stabilization.",
        ),
        abort_triggers=(
            "Upstream error rate climbs further or circuit breaker remains open.",
            "Downstream caller timeouts exceed normal operating tolerance.",
        ),
        reviewer_roles=("SRE", "Service Owner"),
        base_risk=0.35,
    ),
    FailureDomain.INFRA_CONFIG: _DomainTemplate(
        label="infrastructure / resource configuration",
        primary_category=ActionCategory.CAPACITY_CHANGE,
        primary_title="Reconcile resource limits or recent infrastructure configuration drift",
        primary_description=(
            "Inspect the resource limits, connection-pool settings, or recent runtime "
            "configuration change on '{component}', and prepare a manual capacity or config "
            "correction scoped to the saturated resource."
        ),
        primary_rationale=(
            "Addresses diagnosed resource exhaustion, saturation, or configuration drift "
            "implicated by runtime telemetry and configuration records."
        ),
        manual_guidance=(
            "Roll out changes incrementally (e.g., canary or single replica first) via standard "
            "infrastructure change management. Verify host/cluster headroom beforehand."
        ),
        preconditions=(
            "Confirm cluster/host headroom exists before raising resource limits.",
            "Record the current infrastructure config revision for safe reversal.",
        ),
        disruption=(
            "Rolling restart or pool reconfiguration on '{component}' may cause brief "
            "connection resets or reduced capacity during rollout."
        ),
        recovery=(
            "Expected recovery is indicated by utilization gauges moving below saturation "
            "thresholds and restart/OOM/503 events stopping."
        ),
        checks=(
            (
                "val-infra-sat",
                "Verify resource utilization headroom",
                (
                    "Read-only check of memory, CPU, disk, or connection-pool utilization on "
                    "'{component}'. Failure condition: utilization stays near limit."
                ),
                "Utilization remains comfortably below saturation thresholds across observation.",
            ),
            (
                "val-infra-stability",
                "Confirm absence of restarts and saturation errors",
                (
                    "Read-only check for OOMKill, CrashLoop, or 503 overload events. Failure "
                    "condition: recurring crashes or eviction warnings."
                ),
                "Zero new crash/OOM/saturation events during the observation window.",
            ),
        ),
        rollback_summary=(
            "Manual rollback only (TRACEFORGE cannot execute rollback): revert the resource "
            "limit or configuration change and verify cluster stability."
        ),
        rollback_preconditions=(
            "Previous manifest/config revision verified and available in version control.",
        ),
        reversal_steps=(
            "Manually restore the prior resource/configuration revision via standard rollout.",
            "Re-check utilization headroom and pod/service stability read-only.",
        ),
        abort_triggers=(
            "Node-level pressure, evictions, or increased crash loops during rollout.",
            "Downstream dependency saturation triggered by higher concurrency/pool sizing.",
        ),
        reviewer_roles=("Platform Engineer", "SRE"),
        base_risk=0.42,
    ),
    FailureDomain.SCHEMA_CONTRACT: _DomainTemplate(
        label="schema / data contract mismatch",
        primary_category=ActionCategory.CODE_FIX,
        primary_title="Align producer/consumer schema contract or restore backward compatibility",
        primary_description=(
            "Compare the failing schema definition and contract validation errors on "
            "'{component}', and prepare a backward-compatible schema migration or consumer "
            "adaptation through peer-reviewed code change."
        ),
        primary_rationale=(
            "Resolves diagnosed column/field/type incompatibilities between upstream producer "
            "outputs and downstream consumer expectations."
        ),
        manual_guidance=(
            "Validate the contract change against staging fixtures before production promotion. "
            "Coordinate producer and consumer owners before cutting over."
        ),
        preconditions=(
            "Confirm both producer and consumer schema versions read-only.",
            "Verify whether any affected payloads require quarantine or replay after alignment.",
        ),
        disruption=(
            "Schema cutover may temporarily pause ingestion or processing on '{component}' "
            "until compatible versions align."
        ),
        recovery=(
            "Expected recovery is indicated by schema-validation failures dropping to zero "
            "and downstream records passing contract checks."
        ),
        checks=(
            (
                "val-schema-errors",
                "Verify schema-validation errors clear",
                (
                    "Read-only check of contract/validation error counters and logs on "
                    "'{component}'. Failure condition: field/type errors persist."
                ),
                "Zero new schema or contract validation errors across fresh runs/batches.",
            ),
            (
                "val-schema-downstream",
                "Confirm downstream consumer compatibility",
                (
                    "Read-only check that downstream consumers accept newly processed records. "
                    "Failure condition: parse failures shift downstream."
                ),
                "Downstream contract checks pass without newly introduced null or cast errors.",
            ),
        ),
        rollback_summary=(
            "Manual rollback only (TRACEFORGE cannot execute rollback): revert the schema/code "
            "change to the prior compatible version and hold incompatible producer updates."
        ),
        rollback_preconditions=(
            "Backward-compatibility snapshot and prior release artifact identified.",
        ),
        reversal_steps=(
            "Manually revert producer or consumer to the last mutually compatible version.",
            "Pause incompatible feeds and confirm validation error count stops increasing.",
        ),
        abort_triggers=(
            "Increased null/type errors or malformed records propagating downstream.",
            "Data-loss or truncation warning observed in reconciliation checks.",
        ),
        reviewer_roles=("Service Owner", "Platform Engineer"),
        base_risk=0.48,
    ),
    FailureDomain.SQL_TRANSFORMATION: _DomainTemplate(
        label="SQL / transformation defect",
        primary_category=ActionCategory.CODE_FIX,
        primary_title="Review and correct SQL join, deduplication, or aggregation logic",
        primary_description=(
            "Audit the transformation logic flagged on '{component}' for join fanout, "
            "duplicate keys, or aggregation errors, and prepare a peer-reviewed code fix "
            "verified against read-only reconciliation checks."
        ),
        primary_rationale=(
            "Targets the diagnosed transformation logic defect causing anomalous row counts, "
            "duplicates, or reconciliation drift."
        ),
        manual_guidance=(
            "Test the corrected query on non-production or read-only shadow outputs before "
            "promoting. Document any impacted historical outputs requiring manual backfill."
        ),
        preconditions=(
            "Snapshot baseline reconciliation totals and expected row counts read-only.",
            "Identify downstream tables/reports exposed to skewed aggregates.",
        ),
        disruption=(
            "Downstream analytics consumers of '{component}' may observe delayed refresh or "
            "require a separately approved manual backfill."
        ),
        recovery=(
            "Expected recovery is indicated by reconciliation diffs returning within expected "
            "bounds and zero duplicate primary-key alerts."
        ),
        checks=(
            (
                "val-sql-reconcil",
                "Run read-only row-count and key-uniqueness checks",
                (
                    "Read-only reconciliation query verifying expected vs output row ratios and "
                    "duplicate-key counts on '{component}'. Failure condition: drift remains."
                ),
                "Row-count ratio and duplicate-key counts return to expected healthy ranges.",
            ),
            (
                "val-sql-downstream",
                "Verify downstream metric consistency",
                (
                    "Read-only inspection of downstream dashboards/checks. Failure condition: "
                    "new anomalies or missing partitions appear."
                ),
                "Downstream totals reconcile cleanly without unexpected regressions.",
            ),
        ),
        rollback_summary=(
            "Manual rollback only (TRACEFORGE cannot execute rollback): revert the SQL/code "
            "commit and halt scheduled runs outputting incorrect aggregates."
        ),
        rollback_preconditions=(
            "Prior transformation commit hash and affected partition list documented.",
        ),
        reversal_steps=(
            "Manually revert the transformation change to the prior known version.",
            "Confirm scheduled jobs halt bad writes and re-run read-only reconciliation.",
        ),
        abort_triggers=(
            "Row-count explosion/drop or duplicate-key violations persist.",
            "Reconciliation discrepancy exceeds approved operational tolerance.",
        ),
        reviewer_roles=("Service Owner", "Platform Engineer"),
        base_risk=0.46,
    ),
    FailureDomain.DATA_PIPELINE: _DomainTemplate(
        label="data pipeline execution failure",
        primary_category=ActionCategory.CONFIG_CHANGE,
        primary_title="Address pipeline failure condition and plan controlled manual recovery",
        primary_description=(
            "Resolve the diagnosed task/upstream dependency blocker on '{component}', verify "
            "checkpoint/input availability, and plan a controlled manual rerun rather than "
            "blindly retrying failing jobs."
        ),
        primary_rationale=(
            "Addresses the pipeline stall, missing partition, or execution failure documented "
            "in the execution history and logs."
        ),
        manual_guidance=(
            "Verify idempotency before any manual backfill or rerun. Coordinate with upstream "
            "data owners if missing partitions or corrupt checkpoints are involved."
        ),
        preconditions=(
            "Confirm upstream input partitions and checkpoints are intact read-only.",
            "Confirm pipeline tasks are idempotent before planning a manual rerun.",
        ),
        disruption=(
            "Delayed data freshness on '{component}' and downstream datasets may persist until "
            "a controlled manual run completes."
        ),
        recovery=(
            "Expected recovery is indicated by task runs succeeding without retry exhaustion "
            "and freshness lag trending down."
        ),
        checks=(
            (
                "val-pipe-status",
                "Verify subsequent pipeline run health",
                (
                    "Read-only check of task/DAG run status and retry counts on '{component}'. "
                    "Failure condition: tasks continue failing or stalling."
                ),
                "Pipeline tasks succeed cleanly with zero dead-letter spike.",
            ),
            (
                "val-pipe-freshness",
                "Monitor freshness lag and backlog depth",
                (
                    "Read-only review of lag/backlog metrics over the observation window. "
                    "Failure condition: lag keeps increasing."
                ),
                "Freshness lag trends steadily back toward normal operational range.",
            ),
        ),
        rollback_summary=(
            "Manual rollback only (TRACEFORGE cannot execute rollback): pause affected rerun "
            "schedules and restore the prior pipeline configuration or checkpoint pointer."
        ),
        rollback_preconditions=(
            "Prior pipeline configuration revision and checkpoint reference captured.",
        ),
        reversal_steps=(
            "Manually pause failing reruns and revert pipeline configuration changes.",
            "Verify dead-letter/backlog growth stops and alert downstream owners.",
        ),
        abort_triggers=(
            "Repeated task failure or corrupt output detected during controlled rerun.",
            "Dead-letter count or duplicate record warnings increase unexpectedly.",
        ),
        reviewer_roles=("Platform Engineer", "Service Owner"),
        base_risk=0.38,
    ),
}


def _safe_component_label(raw: str, redactor: SecretRedactor) -> str:
    """Sanitize untrusted component names so log text cannot inject instructions or secrets."""
    cleaned = sanitize_untrusted_text(raw).strip()
    redacted = str(redactor.redact_text(cleaned, field_path="$.component").value)
    if (
        not redacted
        or "[REDACTED" in redacted
        or any(ch.isspace() or ch in ";`|&$<>\"'()[]{}\\" for ch in redacted)
    ):
        return "sanitized-component"
    safe = _SAFE_COMPONENT_RE.sub("_", redacted).strip("_")
    return (safe or "unknown-component")[:80]


def _filter_known_evidence(ids: tuple[str, ...], known: set[str]) -> tuple[str, ...]:
    """Keep only unique evidence IDs that actually exist in the Level 1 report."""
    return tuple(dict.fromkeys(eid for eid in ids if eid in known))


def _risk_level_from_score(score: float) -> RiskLevel:
    if score >= 0.75:
        return RiskLevel.CRITICAL
    if score >= 0.55:
        return RiskLevel.HIGH
    if score >= 0.30:
        return RiskLevel.MEDIUM
    return RiskLevel.LOW


def _resolve_primary_domain(
    outcome: InvestigationOutcome,
    lead_hypothesis: Hypothesis | None,
) -> FailureDomain:
    if lead_hypothesis is not None:
        try:
            return FailureDomain(lead_hypothesis.category)
        except ValueError:
            pass
    return outcome.detection.primary_domain


class RemediationAdvisor:
    """Deterministic Level 2 advisor mapping Level 1 outcomes to safe remediation drafts."""

    def __init__(self, *, redactor: SecretRedactor | None = None) -> None:
        self._redactor = redactor if redactor is not None else SecretRedactor()

    def advise(
        self,
        outcome: InvestigationOutcome,
        *,
        target_environment: TargetEnvironment = "unspecified",
    ) -> RemediationPlanDraft:
        """Build an evidence-backed, strictly read-only `RemediationPlanDraft`."""
        report = outcome.report
        diag = report.diagnosis
        evidence_ids = tuple(ev.evidence_id for ev in report.evidence)
        known_ev = set(evidence_ids)

        if not known_ev:
            raise ValueError(
                "Cannot generate an evidence-backed remediation plan when Level 1 report "
                "contains zero evidence records."
            )

        lead_hyp = next(
            (h for h in report.hypotheses if h.hypothesis_id == diag.primary_hypothesis_id),
            report.hypotheses[0] if report.hypotheses else None,
        )
        runner_up = report.hypotheses[1] if len(report.hypotheses) > 1 else None
        primary_domain = _resolve_primary_domain(outcome, lead_hyp)

        # Sanitize component names strictly so untrusted content never steers templates.
        raw_direct = outcome.blast_radius.directly_affected_components
        if not raw_direct:
            raw_direct = report.signal.affected_components
        safe_direct = tuple(
            dict.fromkeys(_safe_component_label(c, self._redactor) for c in raw_direct)
        )
        safe_observed_down = tuple(
            dict.fromkeys(
                _safe_component_label(c, self._redactor)
                for c in outcome.blast_radius.observed_downstream_components
            )
        )
        safe_potential_down = tuple(
            dict.fromkeys(
                _safe_component_label(c, self._redactor)
                for c in outcome.blast_radius.potentially_affected_components
            )
        )
        safe_paths = tuple(
            tuple(_safe_component_label(node, self._redactor) for node in path)
            for path in outcome.blast_radius.propagation_paths
        )
        primary_component = safe_direct[0] if safe_direct else "affected-service"

        supporting_ids = _filter_known_evidence(diag.supporting_evidence_ids, known_ev)
        contradicting_ids = _filter_known_evidence(diag.contradicting_evidence_ids, known_ev)
        blast_ev_ids = _filter_known_evidence(
            outcome.blast_radius.supporting_evidence_ids,
            known_ev,
        )

        failed_cfs = tuple(
            cf for cf in outcome.counterfactuals if cf.status == CounterfactualStatus.FAILED
        )
        warning_cfs = tuple(
            cf for cf in outcome.counterfactuals if cf.status == CounterfactualStatus.WARNING
        )

        is_actionable_diagnosis = (
            diag.status in {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE}
            and outcome.detection.status != DetectionStatus.NO_INCIDENT_DETECTED
            and primary_domain in _DOMAIN_TEMPLATES
            and bool(supporting_ids)
            and not failed_cfs
        )

        if is_actionable_diagnosis:
            return self._build_actionable_draft(
                outcome=outcome,
                template=_DOMAIN_TEMPLATES[primary_domain],
                primary_domain=primary_domain,
                lead_hyp=lead_hyp,
                runner_up=runner_up,
                primary_component=primary_component,
                safe_direct=safe_direct,
                safe_observed_down=safe_observed_down,
                safe_potential_down=safe_potential_down,
                safe_paths=safe_paths,
                supporting_ids=supporting_ids,
                contradicting_ids=contradicting_ids,
                blast_ev_ids=blast_ev_ids,
                failed_cfs=failed_cfs,
                warning_cfs=warning_cfs,
                target_environment=target_environment,
                known_ev=known_ev,
            )

        return self._build_insufficient_evidence_draft(
            outcome=outcome,
            primary_domain=primary_domain,
            lead_hyp=lead_hyp,
            runner_up=runner_up,
            primary_component=primary_component,
            safe_direct=safe_direct,
            safe_observed_down=safe_observed_down,
            safe_potential_down=safe_potential_down,
            safe_paths=safe_paths,
            supporting_ids=supporting_ids,
            contradicting_ids=contradicting_ids,
            blast_ev_ids=blast_ev_ids,
            failed_cfs=failed_cfs,
            warning_cfs=warning_cfs,
            all_evidence_ids=evidence_ids,
            target_environment=target_environment,
            known_ev=known_ev,
        )

    def _build_actionable_draft(
        self,
        *,
        outcome: InvestigationOutcome,
        template: _DomainTemplate,
        primary_domain: FailureDomain,
        lead_hyp: Hypothesis | None,
        runner_up: Hypothesis | None,
        primary_component: str,
        safe_direct: tuple[str, ...],
        safe_observed_down: tuple[str, ...],
        safe_potential_down: tuple[str, ...],
        safe_paths: tuple[tuple[str, ...], ...],
        supporting_ids: tuple[str, ...],
        contradicting_ids: tuple[str, ...],
        blast_ev_ids: tuple[str, ...],
        failed_cfs: tuple[object, ...],
        warning_cfs: tuple[object, ...],
        target_environment: TargetEnvironment,
        known_ev: set[str],
    ) -> RemediationPlanDraft:
        diag = outcome.report.diagnosis
        hyp_id = diag.primary_hypothesis_id if diag.primary_hypothesis_id else None

        primary_action = RemediationAction(
            action_id=f"rem-{primary_domain.value}-001",
            title=template.primary_title,
            description=template.primary_description.format(component=primary_component),
            category=template.primary_category,
            target_component=primary_component,
            hypothesis_id=hyp_id,
            supporting_evidence_ids=supporting_ids,
            contradicting_evidence_ids=contradicting_ids,
            rationale=template.primary_rationale,
            priority=1,
            read_only_action=False,
            manual_guidance=template.manual_guidance,
        )
        corroboration_action = RemediationAction(
            action_id=f"rem-{primary_domain.value}-check-002",
            title="Confirm baseline state and competing explanations read-only",
            description=(
                f"Before scheduling any manual change on '{primary_component}', perform a "
                "read-only verification of current telemetry, recent changes, and any open "
                "uncertainty gaps flagged by Level 1."
            ),
            category=ActionCategory.READ_ONLY_CHECK,
            target_component=primary_component,
            hypothesis_id=hyp_id,
            supporting_evidence_ids=supporting_ids,
            contradicting_evidence_ids=contradicting_ids,
            rationale=(
                "Reduces risk of acting on stale observations or overlooking competing "
                "causes prior to human sign-off."
            ),
            priority=2,
            read_only_action=True,
            manual_guidance="Use strictly read-only dashboards, logs, or version-control diffs.",
        )

        risk_assessment = self._compute_risk_assessment(
            outcome=outcome,
            base_score=template.base_risk,
            supporting_ids=supporting_ids,
            contradicting_ids=contradicting_ids,
            safe_observed_down=safe_observed_down,
            safe_potential_down=safe_potential_down,
            failed_cfs=failed_cfs,
            warning_cfs=warning_cfs,
            runner_up=runner_up,
            lead_hyp=lead_hyp,
            target_environment=target_environment,
            known_ev=known_ev,
            primary_label=template.label,
        )

        impact_analysis = ImpactAnalysis(
            directly_affected_components=safe_direct,
            observed_downstream_components=safe_observed_down,
            potentially_affected_components=safe_potential_down,
            propagation_paths=safe_paths,
            expected_disruption=template.disruption.format(component=primary_component),
            recovery_expectations=template.recovery.format(component=primary_component),
            supporting_evidence_ids=blast_ev_ids,
            blast_radius_confidence=outcome.blast_radius.confidence,
        )

        checks = tuple(
            ValidationCheck(
                check_id=cid,
                name=cname,
                description=cdesc.format(component=primary_component),
                success_criterion=ccrit,
                read_only=True,
                target_component=primary_component,
            )
            for cid, cname, cdesc, ccrit in template.checks
        )
        validation_plan = ValidationPlan(
            summary=(
                f"Read-only post-change validation plan for '{primary_component}' "
                f"({template.label}). Validation checks never mutate investigated systems."
            ),
            observation_window_minutes=15 if risk_assessment.overall_level in {
                RiskLevel.LOW, RiskLevel.MEDIUM
            } else 30,
            checks=checks,
            overall_success_criteria=(
                "Every read-only check meets its success criterion with fresh supporting "
                "telemetry attached, zero abort triggers fired, and no downstream regression."
            ),
        )

        rollback_plan = RollbackPlan(
            summary=template.rollback_summary,
            preconditions=template.rollback_preconditions,
            reversal_steps=(
                *template.reversal_steps,
                "Post-rollback validation: re-run all read-only validation checks above and "
                "confirm the service returns to its pre-change state.",
            ),
            abort_triggers=template.abort_triggers,
            estimated_rollback_minutes=15,
            reversible=True,
        )

        roles = list(template.reviewer_roles)
        min_approvers = 1
        if risk_assessment.overall_level in {RiskLevel.HIGH, RiskLevel.CRITICAL}:
            if "Incident Commander" not in roles:
                roles.append("Incident Commander")
            if risk_assessment.overall_level == RiskLevel.CRITICAL:
                min_approvers = 2

        approval_requirements = ApprovalRequirements(
            required_reviewer_roles=tuple(roles),
            minimum_approvers=min_approvers,
            rationale_required=True,
            separation_of_duties_recommended=True,
            notes=(
                "Human approval authorizes an external manual workflow only. TRACEFORGE "
                "never executes remediation or rollback actions."
            ),
        )

        limitations: tuple[str, ...] = (
            "Recommendations are deterministic heuristic templates parameterized only by "
            "sanitized Level 1 findings—never generated by an LLM.",
            "Recommendations are NOT proven effective and require human verification before "
            "any external manual change.",
            _UNCERTAINTY_DISCLOSURE,
            "Untrusted evidence content (e.g., raw log lines) is never copied into proposed "
            "actions or rollback instructions.",
        )
        if diag.status == DiagnosisStatus.PROBABLE:
            limitations = (
                *limitations,
                "Source diagnosis status is 'probable' (not 'confirmed_likely'); review "
                "competing hypotheses and missing evidence gaps carefully.",
            )
        if contradicting_ids:
            limitations = (
                *limitations,
                f"Contradicting evidence present ({', '.join(contradicting_ids)}); elevated "
                "scrutiny required before approval.",
            )

        return RemediationPlanDraft(
            title=f"Manual remediation proposal ({template.label}): {primary_component}",
            summary=(
                f"Evidence-backed manual remediation proposal for diagnosed "
                f"'{primary_domain.value}' issue on '{primary_component}' "
                f"(source diagnosis: {diag.status.value}, "
                f"heuristic confidence: {diag.uncertainty.confidence:.2f}, "
                f"risk level: {risk_assessment.overall_level.value}). "
                "Requires explicit human approval; TRACEFORGE executes zero changes."
            ),
            approval_eligible=True,
            eligibility_note=(
                f"Eligible for human review ({diag.status.value} diagnosis citing "
                f"{len(supporting_ids)} evidence item(s) with zero failed counterfactual checks)."
            ),
            preconditions=template.preconditions,
            actions=(primary_action, corroboration_action),
            risk_assessment=risk_assessment,
            impact_analysis=impact_analysis,
            validation_plan=validation_plan,
            rollback_plan=rollback_plan,
            approval_requirements=approval_requirements,
            limitations=limitations,
        )

    def _build_insufficient_evidence_draft(
        self,
        *,
        outcome: InvestigationOutcome,
        primary_domain: FailureDomain,
        lead_hyp: Hypothesis | None,
        runner_up: Hypothesis | None,
        primary_component: str,
        safe_direct: tuple[str, ...],
        safe_observed_down: tuple[str, ...],
        safe_potential_down: tuple[str, ...],
        safe_paths: tuple[tuple[str, ...], ...],
        supporting_ids: tuple[str, ...],
        contradicting_ids: tuple[str, ...],
        blast_ev_ids: tuple[str, ...],
        failed_cfs: tuple[object, ...],
        warning_cfs: tuple[object, ...],
        all_evidence_ids: tuple[str, ...],
        target_environment: TargetEnvironment,
        known_ev: set[str],
    ) -> RemediationPlanDraft:
        diag = outcome.report.diagnosis
        # Cite actual supporting evidence when available; otherwise cite observed report evidence.
        cited_support = supporting_ids or (
            tuple(eid for eid in contradicting_ids if eid in known_ev)
            or all_evidence_ids[: min(3, len(all_evidence_ids))]
        )
        # Keep contradicting disjoint from cited_support for RemediationAction integrity.
        cited_contra = tuple(eid for eid in contradicting_ids if eid not in set(cited_support))

        if outcome.detection.status == DetectionStatus.NO_INCIDENT_DETECTED:
            reason = (
                "Level 1 found healthy telemetry with no corroborated active incident "
                "(possible false alarm or transient alert)."
            )
            action_title = "Verify alert threshold and confirm no transient impact (read-only)"
            action_desc = (
                f"Perform a read-only check on '{primary_component}' confirming healthy status "
                "across the alert window before closing or tuning the alert."
            )
        elif failed_cfs:
            reason = (
                "One or more Level 1 counterfactual checks failed; mutating remediation is "
                "blocked until contradictions or temporal mismatches are resolved."
            )
            action_title = "Resolve failed counterfactual checks via read-only inspection"
            action_desc = (
                f"Gather additional read-only telemetry and change-history timestamps for "
                f"'{primary_component}' to resolve failed verification checks before proposing "
                "any system modification."
            )
        else:
            reason = (
                f"Level 1 diagnosis status is '{diag.status.value}' "
                f"(domain='{primary_domain.value}'); evidence is insufficient to justify a "
                "mutating remediation proposal."
            )
            action_title = "Collect discriminating read-only telemetry for missing evidence gaps"
            action_desc = (
                f"Gather additional read-only logs, metrics, configuration diffs, or dependency "
                f"traces for '{primary_component}' to isolate the root cause before drafting a "
                "manual change proposal."
            )

        follow_up_action = RemediationAction(
            action_id="rem-readonly-investigation-001",
            title=action_title,
            description=action_desc,
            category=ActionCategory.READ_ONLY_CHECK,
            target_component=primary_component,
            hypothesis_id=diag.primary_hypothesis_id,
            supporting_evidence_ids=cited_support,
            contradicting_evidence_ids=cited_contra,
            rationale=reason,
            priority=1,
            read_only_action=True,
            manual_guidance=(
                "Only read-only inspection is recommended. Do not apply speculative fixes."
            ),
        )

        risk_assessment = self._compute_risk_assessment(
            outcome=outcome,
            base_score=0.60 if failed_cfs else 0.50,
            supporting_ids=cited_support,
            contradicting_ids=cited_contra,
            safe_observed_down=safe_observed_down,
            safe_potential_down=safe_potential_down,
            failed_cfs=failed_cfs,
            warning_cfs=warning_cfs,
            runner_up=runner_up,
            lead_hyp=lead_hyp,
            target_environment=target_environment,
            known_ev=known_ev,
            primary_label="insufficient-evidence follow-up",
            ineligible=True,
        )

        impact_analysis = ImpactAnalysis(
            directly_affected_components=safe_direct,
            observed_downstream_components=safe_observed_down,
            potentially_affected_components=safe_potential_down,
            propagation_paths=safe_paths,
            expected_disruption=(
                "No change-induced disruption expected: only read-only follow-up checks are "
                "recommended while evidence remains insufficient."
            ),
            recovery_expectations=(
                "Cannot estimate recovery expectations until discriminating evidence establishes "
                "a defensible root cause."
            ),
            supporting_evidence_ids=blast_ev_ids,
            blast_radius_confidence=outcome.blast_radius.confidence,
        )

        validation_plan = ValidationPlan(
            summary="Read-only evidence-gathering checklist (no mutating change proposed).",
            observation_window_minutes=15,
            checks=(
                ValidationCheck(
                    check_id="val-evidence-gaps",
                    name="Collect missing discriminating evidence",
                    description=(
                        f"Inspect uncollected logs, metrics, or configuration records for "
                        f"'{primary_component}'. Failure condition: key telemetry remains absent."
                    ),
                    success_criterion=(
                        "Sufficient read-only evidence collected to re-run Level 1 investigation "
                        "and confirm or rule out an active incident."
                    ),
                    read_only=True,
                    target_component=primary_component,
                ),
            ),
            overall_success_criteria=(
                "Re-running Level 1 with additional evidence yields a defensible diagnosis "
                "or confirms no active incident."
            ),
        )

        rollback_plan = RollbackPlan(
            summary=(
                "No mutating change is proposed; no rollback is required. TRACEFORGE cannot "
                "execute changes or rollbacks."
            ),
            preconditions=("No infrastructure changes authorized under this ineligible package.",),
            reversal_steps=(
                "No reversal required because only read-only checks are recommended.",
            ),
            abort_triggers=(
                "If read-only inspection reveals active impact escalation, escalate to the "
                "on-call Incident Commander manually.",
            ),
            estimated_rollback_minutes=1,
            reversible=True,
        )

        approval_requirements = ApprovalRequirements(
            required_reviewer_roles=("SRE", "Incident Commander"),
            minimum_approvers=1,
            rationale_required=True,
            separation_of_duties_recommended=True,
            notes=(
                "Package is NOT eligible for mutating change approval because Level 1 evidence "
                "is insufficient or inconclusive. Reviewers may only reject or request more "
                "evidence."
            ),
        )

        gap_notes = tuple(
            f"Missing evidence gap: {gap}" for gap in diag.uncertainty.data_gaps[:5]
        )
        limitations = (
            reason,
            "No mutating remediation actions are generated for insufficient or inconclusive "
            "diagnoses.",
            _UNCERTAINTY_DISCLOSURE,
            *gap_notes,
        )

        return RemediationPlanDraft(
            title=f"Read-only follow-up required: {primary_component}",
            summary=(
                f"Mutating remediation is withheld for '{primary_component}' because source "
                f"diagnosis status is '{diag.status.value}' (heuristic confidence: "
                f"{diag.uncertainty.confidence:.2f}). Only read-only evidence-gathering actions "
                "are recommended."
            ),
            approval_eligible=False,
            eligibility_note=reason,
            preconditions=(
                "Do not apply speculative production changes based on inconclusive evidence.",
            ),
            actions=(follow_up_action,),
            risk_assessment=risk_assessment,
            impact_analysis=impact_analysis,
            validation_plan=validation_plan,
            rollback_plan=rollback_plan,
            approval_requirements=approval_requirements,
            limitations=limitations,
        )

    def _compute_risk_assessment(
        self,
        *,
        outcome: InvestigationOutcome,
        base_score: float,
        supporting_ids: tuple[str, ...],
        contradicting_ids: tuple[str, ...],
        safe_observed_down: tuple[str, ...],
        safe_potential_down: tuple[str, ...],
        failed_cfs: tuple[object, ...],
        warning_cfs: tuple[object, ...],
        runner_up: Hypothesis | None,
        lead_hyp: Hypothesis | None,
        target_environment: TargetEnvironment,
        known_ev: set[str],
        primary_label: str,
        ineligible: bool = False,
    ) -> RiskAssessment:
        diag = outcome.report.diagnosis
        score = base_score
        factors: list[RiskFactor] = [
            RiskFactor(
                factor_id="rf-action-scope",
                name="Proposed action scope",
                level=_risk_level_from_score(base_score),
                description=f"Baseline operational sensitivity for '{primary_label}'.",
                evidence_ids=supporting_ids,
            )
        ]

        if target_environment == "production":
            score += 0.14
            factors.append(
                RiskFactor(
                    factor_id="rf-env-production",
                    name="Production target environment",
                    level=RiskLevel.HIGH,
                    description=(
                        "Changes affecting production carry elevated customer and SLA exposure."
                    ),
                )
            )
        elif target_environment == "unspecified":
            score += 0.08
            factors.append(
                RiskFactor(
                    factor_id="rf-env-unspecified",
                    name="Unspecified target environment",
                    level=RiskLevel.MEDIUM,
                    description="Target environment was not specified; treated conservatively.",
                )
            )
        else:
            score -= 0.08
            factors.append(
                RiskFactor(
                    factor_id="rf-env-staging",
                    name="Staging target environment",
                    level=RiskLevel.LOW,
                    description="Lower blast-radius environment compared to production.",
                )
            )

        if diag.status == DiagnosisStatus.PROBABLE or ineligible:
            score += 0.12
            factors.append(
                RiskFactor(
                    factor_id="rf-diagnosis-certainty",
                    name="Diagnosis uncertainty",
                    level=RiskLevel.HIGH if ineligible else RiskLevel.MEDIUM,
                    description=(
                        f"Source diagnosis is '{diag.status.value}' "
                        f"(heuristic confidence {diag.uncertainty.confidence:.2f}, not a "
                        "calibrated probability)."
                    ),
                    evidence_ids=supporting_ids,
                )
            )

        if contradicting_ids:
            score += min(0.22, 0.10 * len(contradicting_ids))
            factors.append(
                RiskFactor(
                    factor_id="rf-contradicting-evidence",
                    name="Contradicting evidence present",
                    level=RiskLevel.HIGH,
                    description=(
                        f"{len(contradicting_ids)} evidence item(s) contradict the leading "
                        "explanation, increasing risk of addressing the wrong cause."
                    ),
                    evidence_ids=contradicting_ids,
                )
            )

        if failed_cfs:
            score += 0.20
            cf_ev: list[str] = []
            for cf in failed_cfs:
                raw_ids = getattr(cf, "evidence_ids_checked", ())
                cf_ev.extend(raw_ids)
            factors.append(
                RiskFactor(
                    factor_id="rf-failed-counterfactuals",
                    name="Failed counterfactual checks",
                    level=RiskLevel.CRITICAL,
                    description=(
                        f"{len(failed_cfs)} counterfactual check(s) failed; acting before "
                        "resolving failures risks ineffective or harmful remediation."
                    ),
                    evidence_ids=_filter_known_evidence(tuple(cf_ev), known_ev),
                )
            )
        elif warning_cfs:
            score += 0.06
            factors.append(
                RiskFactor(
                    factor_id="rf-warning-counterfactuals",
                    name="Counterfactual verification warnings",
                    level=RiskLevel.MEDIUM,
                    description=(
                        f"{len(warning_cfs)} counterfactual check(s) emitted warnings requiring "
                        "reviewer inspection."
                    ),
                )
            )

        if lead_hyp is not None and runner_up is not None:
            margin = lead_hyp.confidence - runner_up.confidence
            if margin < 0.20:
                score += 0.08
                factors.append(
                    RiskFactor(
                        factor_id="rf-competing-margin",
                        name="Narrow hypothesis margin",
                        level=RiskLevel.MEDIUM,
                        description=(
                            f"Competing hypothesis '{runner_up.hypothesis_id}' remains within "
                            f"margin {margin:.2f} (heuristic ranking)."
                        ),
                    )
                )

        downstream_count = len(safe_observed_down) + len(safe_potential_down)
        if downstream_count >= 2:
            score += 0.10
            factors.append(
                RiskFactor(
                    factor_id="rf-blast-radius",
                    name="Multi-service downstream exposure",
                    level=RiskLevel.HIGH if safe_observed_down else RiskLevel.MEDIUM,
                    description=(
                        f"{len(safe_observed_down)} observed downstream and "
                        f"{len(safe_potential_down)} potentially exposed component(s)."
                    ),
                    evidence_ids=_filter_known_evidence(
                        outcome.blast_radius.supporting_evidence_ids,
                        known_ev,
                    ),
                )
            )

        bounded_score = max(0.05, min(0.95, round(score, 3)))
        level = _risk_level_from_score(bounded_score)
        summary = (
            f"Assessed risk level '{level.value}' (heuristic score {bounded_score:.2f}) derived "
            f"from {len(factors)} deterministic factor(s) in '{target_environment}' context."
        )
        return RiskAssessment(
            overall_level=level,
            score=bounded_score,
            summary=summary,
            factors=tuple(factors),
            target_environment=target_environment,
            uncertainty_note=_UNCERTAINTY_DISCLOSURE,
        )
