"""Focused unit tests for TRACEFORGE Level 2 remediation & approval Pydantic contracts."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import ValidationError

from trinity.domain.remediation import (
    STATELESS_SINGLE_DECISION_LIMITATION,
    ActionCategory,
    ApprovalAuditEvent,
    ApprovalDecisionRecord,
    ApprovalDecisionRequest,
    ApprovalPackage,
    ApprovalPackageBundle,
    ApprovalRequirements,
    ApprovalStatus,
    ImpactAnalysis,
    RemediationAction,
    RiskAssessment,
    RiskFactor,
    RiskLevel,
    RollbackPlan,
    ValidationCheck,
    ValidationPlan,
)

HASH_A = "a" * 64
HASH_B = "b" * 64
HASH_C = "c" * 64
T0 = datetime(2026, 12, 28, 10, 0, 0, tzinfo=UTC)
T1 = T0 + timedelta(hours=1)
T2 = T0 + timedelta(minutes=10)


def _make_action(**overrides: Any) -> RemediationAction:
    base: dict[str, Any] = {
        "action_id": "act-001",
        "title": "Restore archive writer IAM scope",
        "description": "Propose restoring the missing storage.objects.create IAM binding manually.",
        "category": ActionCategory.POLICY_CHANGE,
        "target_component": "archive-writer",
        "hypothesis_id": "hyp-auth_permission",
        "supporting_evidence_ids": ("ev-001", "ev-002"),
        "contradicting_evidence_ids": (),
        "rationale": "IAM diff preceded 403 denials across archive-writer logs.",
        "priority": 1,
        "read_only_action": False,
        "manual_guidance": "Apply reviewed Terraform IAM change via standard PR workflow.",
    }
    base.update(overrides)
    return RemediationAction(**base)


def _make_package(**overrides: Any) -> ApprovalPackage:
    base: dict[str, Any] = {
        "package_id": "pkg-001",
        "source_report_id": "rep-auth-001",
        "source_trace_id": "trace-auth-001",
        "source_trace_digest": HASH_A,
        "source_diagnosis_digest": HASH_B,
        "source_diagnosis_status": "confirmed_likely",
        "source_evidence_ids": ("ev-001", "ev-002", "ev-003"),
        "source_hypothesis_ids": ("hyp-auth_permission", "hyp-unknown"),
        "source_investigation_trust": "attestation_caller_pinned",
        "source_attestation_key_id": "0123456789abcdef",
        "source_attestation_payload_sha256": HASH_C,
        "title": "Manual IAM restoration approval package",
        "summary": "Evidence-backed proposal pending human sign-off.",
        "approval_eligible": True,
        "eligibility_note": "Confirmed likely diagnosis with multi-source corroboration.",
        "preconditions": ("Verify current IAM policy backup exists",),
        "actions": (_make_action(),),
        "risk_assessment": RiskAssessment(
            overall_level=RiskLevel.MEDIUM,
            score=0.45,
            summary="Scoped single-service IAM change with clear rollback.",
            factors=(
                RiskFactor(
                    factor_id="rf-1",
                    name="Policy modification",
                    level=RiskLevel.MEDIUM,
                    description="IAM updates can broaden access if mis-scoped.",
                    evidence_ids=("ev-001",),
                ),
            ),
            target_environment="production",
        ),
        "impact_analysis": ImpactAnalysis(
            directly_affected_components=("archive-writer",),
            observed_downstream_components=("audit-sink",),
            potentially_affected_components=("daily-summary",),
            propagation_paths=(("archive-writer", "audit-sink"),),
            expected_disruption="Brief permission propagation delay (~1-2 min).",
            recovery_expectations="403 responses should return to 0 after IAM propagation.",
            supporting_evidence_ids=("ev-002",),
            blast_radius_confidence=0.72,
        ),
        "validation_plan": ValidationPlan(
            summary="Read-only post-change checks.",
            observation_window_minutes=15,
            checks=(
                ValidationCheck(
                    check_id="val-1",
                    name="Check HTTP 403 rate",
                    description="Confirm HTTP 403 count drops to zero.",
                    success_criterion="403 rate == 0 for 15 minutes",
                    target_component="archive-writer",
                ),
            ),
            overall_success_criteria="All read-only checks pass with zero regressions.",
        ),
        "rollback_plan": RollbackPlan(
            summary="Revert IAM policy commit via GitOps PR.",
            preconditions=("Prior IAM policy revision recorded",),
            reversal_steps=("Revert IAM PR and re-apply prior policy revision",),
            abort_triggers=("Unexpected 5xx spike or cross-tenant access warning",),
            estimated_rollback_minutes=10,
            reversible=True,
        ),
        "approval_requirements": ApprovalRequirements(
            required_reviewer_roles=("Platform Engineer", "Service Owner"),
            minimum_approvers=1,
        ),
        "created_at": T0,
        "expires_at": T1,
    }
    base.update(overrides)
    return ApprovalPackage(**base)


def test_valid_package_roundtrip_and_canonical_hash() -> None:
    pkg = _make_package()
    assert pkg.execution_enabled is False
    assert pkg.status == ApprovalStatus.PENDING_HUMAN_REVIEW
    assert len(pkg.package_sha256) == 64
    assert pkg.package_sha256 == pkg.compute_package_digest()

    # Deterministic re-serialization preserves exact hash and equality
    dumped_json = pkg.model_dump_json()
    reloaded = ApprovalPackage.model_validate_json(dumped_json)
    assert reloaded == pkg
    assert reloaded.package_sha256 == pkg.package_sha256

    # Re-building without passing package_sha256 yields identical digest
    pkg2 = _make_package()
    assert pkg2.package_sha256 == pkg.package_sha256


def test_frozen_and_extra_forbid_enforced() -> None:
    pkg = _make_package()
    with pytest.raises(ValidationError):
        pkg.title = "Mutated"  # type: ignore[misc]
    with pytest.raises(ValidationError):
        _make_package(unexpected_field="boom")


@pytest.mark.parametrize("bad_exec", [True, 1, 0, "false", None])
def test_execution_enabled_strictly_rejects_non_false_values(bad_exec: Any) -> None:
    with pytest.raises(ValidationError):
        _make_package(execution_enabled=bad_exec)

    pkg = _make_package()
    with pytest.raises(ValidationError):
        ApprovalDecisionRecord(
            decision_id="dec-bad",
            package_id=pkg.package_id,
            package_sha256=pkg.package_sha256,
            decision=ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE,
            reviewer_name="Alice",
            reviewer_role="Platform Engineer",
            rationale="Reviewed evidence.",
            acknowledgment_read_only=True,
            decided_at=T2,
            execution_enabled=bad_exec,
        )


def test_dangling_and_invalid_evidence_ids_rejected() -> None:
    with pytest.raises(ValidationError, match="supporting_evidence_ids"):
        _make_action(supporting_evidence_ids=())

    with pytest.raises(ValidationError, match="unknown evidence IDs"):
        _make_package(actions=(_make_action(supporting_evidence_ids=("ev-999",)),))

    with pytest.raises(ValidationError, match="both support and contradict"):
        _make_action(
            supporting_evidence_ids=("ev-001",),
            contradicting_evidence_ids=("ev-001",),
        )

    with pytest.raises(ValidationError, match="unknown evidence IDs"):
        _make_package(
            impact_analysis=ImpactAnalysis(
                expected_disruption="None",
                recovery_expectations="Immediate",
                supporting_evidence_ids=("ev-missing",),
                blast_radius_confidence=0.5,
            )
        )


def test_ineligible_package_blocks_mutating_actions() -> None:
    with pytest.raises(ValidationError, match="Ineligible package"):
        _make_package(approval_eligible=False, actions=(_make_action(),))

    read_only_action = _make_action(
        category=ActionCategory.READ_ONLY_CHECK,
        read_only_action=True,
    )
    pkg = _make_package(approval_eligible=False, actions=(read_only_action,))
    assert pkg.approval_eligible is False


def test_action_category_read_only_consistency() -> None:
    with pytest.raises(ValidationError, match="cannot set read_only_action=True"):
        _make_action(category=ActionCategory.CONFIG_CHANGE, read_only_action=True)
    with pytest.raises(ValidationError, match="must set read_only_action=True"):
        _make_action(category=ActionCategory.READ_ONLY_CHECK, read_only_action=False)


def test_invalid_timestamps_and_hashes_rejected() -> None:
    naive_dt = datetime(2026, 12, 28, 10, 0, 0)
    with pytest.raises(ValidationError):
        _make_package(created_at=naive_dt)

    with pytest.raises(ValidationError, match="expires_at must be strictly greater"):
        _make_package(expires_at=T0)

    with pytest.raises(ValidationError):
        _make_package(source_trace_digest="not-a-sha256")

    with pytest.raises(ValidationError):
        _make_package(package_sha256="A" * 64)

    with pytest.raises(ValidationError, match="package_sha256 does not match"):
        _make_package(package_sha256="f" * 64)


def test_source_attestation_trust_requires_key_id() -> None:
    with pytest.raises(ValidationError, match="source_attestation_key_id"):
        _make_package(
            source_investigation_trust="attestation_caller_pinned",
            source_attestation_key_id=None,
        )

    pkg = _make_package(
        source_investigation_trust="unverified_client_supplied",
        source_attestation_key_id=None,
        source_attestation_payload_sha256=None,
    )
    assert pkg.source_investigation_trust == "unverified_client_supplied"


def test_decision_request_validation_and_mandatory_fields() -> None:
    pkg = _make_package()
    with pytest.raises(ValidationError):
        ApprovalDecisionRequest(
            package_id=pkg.package_id,
            package_sha256=pkg.package_sha256,
            decision="approved_for_manual_change",
            reviewer_name="   ",
            reviewer_role="SRE",
            rationale="Looks fine",
            acknowledgment_read_only=True,
        )

    with pytest.raises(ValidationError):
        ApprovalDecisionRequest(
            package_id=pkg.package_id,
            package_sha256=pkg.package_sha256,
            decision="approved_for_manual_change",
            reviewer_name="Bob",
            reviewer_role="SRE",
            rationale="Looks fine",
            acknowledgment_read_only=False,
        )

    with pytest.raises(ValidationError, match="both be set or both omitted"):
        ApprovalDecisionRequest(
            package_id=pkg.package_id,
            package_sha256=pkg.package_sha256,
            decision="rejected",
            reviewer_name="Bob",
            reviewer_role="SRE",
            rationale="Needs work",
            acknowledgment_read_only=True,
            previous_decision_id="dec-0",
        )


def test_bundle_decision_chain_and_audit_integrity() -> None:
    pkg = _make_package()
    dec1 = ApprovalDecisionRecord(
        decision_id="dec-001",
        package_id=pkg.package_id,
        package_sha256=pkg.package_sha256,
        decision=ApprovalStatus.NEEDS_MORE_EVIDENCE,
        reviewer_name="Alice",
        reviewer_role="SRE",
        rationale="Need upstream logs before manual change.",
        acknowledgment_read_only=True,
        decided_at=T2,
    )
    assert dec1.approver_identity_trust == "self_asserted_demo_actor"
    assert dec1.single_decision_enforced is False
    assert dec1.stateless_limitation_note == STATELESS_SINGLE_DECISION_LIMITATION
    assert dec1.execution_enabled is False

    dec2 = ApprovalDecisionRecord(
        decision_id="dec-002",
        package_id=pkg.package_id,
        package_sha256=pkg.package_sha256,
        decision=ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE,
        reviewer_name="Bob",
        reviewer_role="Service Owner",
        rationale="Follow-up evidence confirmed IAM scope loss.",
        acknowledgment_read_only=True,
        decided_at=T2 + timedelta(minutes=5),
        previous_decision_id=dec1.decision_id,
        previous_decision_sha256=dec1.decision_sha256,
    )

    ev1 = ApprovalAuditEvent(
        event_id="evt-001",
        sequence=0,
        event_kind="package_created",
        timestamp=T0,
        package_id=pkg.package_id,
        package_sha256=pkg.package_sha256,
        actor_label="traceforge-level2",
        actor_identity_trust="system_read_only",
        summary="Approval package drafted from Level 1 diagnosis.",
    )
    ev2 = ApprovalAuditEvent(
        event_id="evt-002",
        sequence=1,
        event_kind="decision_recorded",
        timestamp=T2,
        package_id=pkg.package_id,
        package_sha256=pkg.package_sha256,
        actor_label="Alice",
        actor_identity_trust="self_asserted_demo_actor",
        summary="Requested additional evidence.",
        decision_id=dec1.decision_id,
        previous_event_sha256=ev1.event_sha256,
    )

    bundle = ApprovalPackageBundle(
        package=pkg,
        decisions=(dec1, dec2),
        audit_events=(ev1, ev2),
        effective_status=ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE,
    )
    assert bundle.global_single_decision_guaranteed is False
    assert ApprovalPackageBundle.model_validate_json(bundle.model_dump_json()) == bundle

    # Broken chain link rejected
    with pytest.raises(ValidationError, match="decision chain SHA-256 linkage"):
        ApprovalPackageBundle(
            package=pkg,
            decisions=(
                dec1,
                dec2.model_copy(
                    update={
                        "previous_decision_sha256": "0" * 64,
                        "decision_sha256": "",
                    }
                ),
            ),
            effective_status=ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE,
        )

    # Mismatched package hash rejected
    with pytest.raises(ValidationError, match="package_sha256 does not match"):
        ApprovalPackageBundle(
            package=pkg,
            decisions=(
                ApprovalDecisionRecord(
                    decision_id="dec-wrong",
                    package_id=pkg.package_id,
                    package_sha256="9" * 64,
                    decision=ApprovalStatus.REJECTED,
                    reviewer_name="Bob",
                    reviewer_role="SRE",
                    rationale="Wrong package.",
                    acknowledgment_read_only=True,
                    decided_at=T2,
                ),
            ),
            effective_status=ApprovalStatus.REJECTED,
        )
