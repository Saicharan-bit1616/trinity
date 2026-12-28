"""Typed Pydantic v2 contracts for TRACEFORGE Level 2 remediation and human approval.

All models in this module are strictly immutable (`frozen=True`), forbid unknown fields
(`extra="forbid"`), enforce bounded lengths/collections, require timezone-aware UTC
timestamps, and bind semantic contents via canonical SHA-256 hashes.

Safety and trust invariants:
1. Read-only guarantee: both `ApprovalPackage` and `ApprovalDecisionRecord` enforce
   `execution_enabled: Literal[False] = False`. Approving a package records an explicit
   human sign-off for an external manual workflow—never automated execution.
2. Evidence grounding: every `RemediationAction` must cite at least one evidence ID,
   and every cited evidence ID across actions, risk factors, and impact analysis must
   exist in `ApprovalPackage.source_evidence_ids`.
3. Reviewer identity honesty: this application has no SSO/OIDC/RBAC backend. Reviewers
   are explicitly typed as `approver_identity_trust="self_asserted_demo_actor"`.
4. Stateless single-decision limitation: signed receipts bind to `package_sha256` and
   support verifiable `previous_decision_id`/`previous_decision_sha256` chain links,
   but a stateless deployment cannot enforce global single-decision uniqueness without
   an external authoritative append-only store (`single_decision_enforced=False`).
5. Source investigation trust: signing a Level 2 package generated from client-supplied
   Level 1 data does NOT authenticate the original investigation. Packages explicitly
   carry `source_investigation_trust` and optional source-attestation references.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator

from trinity.domain._utils import (
    Sha256Hex,
    UtcDatetime,
    canonical_sha256,
    validate_sha256_hex,
)


def _exact_false(value: Any) -> Literal[False]:
    if value is not False:
        raise ValueError("Expected literal boolean False (integers/strings are not accepted)")
    return False


def _exact_true(value: Any) -> Literal[True]:
    if value is not True:
        raise ValueError("Expected literal boolean True (integers/strings are not accepted)")
    return True


ExactFalse = Annotated[Literal[False], BeforeValidator(_exact_false)]
ExactTrue = Annotated[Literal[True], BeforeValidator(_exact_true)]

REMEDIATION_SCHEMA_VERSION = "1.0.0"

MAX_ACTIONS = 25
MAX_RISK_FACTORS = 25
MAX_VALIDATION_CHECKS = 25
MAX_ROLLBACK_STEPS = 25
MAX_PRECONDITIONS = 25
MAX_ABORT_TRIGGERS = 25
MAX_EVIDENCE_REFS = 200
MAX_HYPOTHESIS_REFS = 50
MAX_COMPONENTS = 100
MAX_PROPAGATION_PATHS = 100
MAX_AUDIT_EVENTS = 200
MAX_DECISIONS_IN_BUNDLE = 50

STATELESS_SINGLE_DECISION_LIMITATION = (
    "This deployment is stateless. Signed decision receipts can be chained and verified "
    "individually, but cannot prevent conflicting decisions across separate sessions or "
    "guarantee global single-decision enforcement without an external append-only store."
)

SourceInvestigationTrust = Literal[
    "unverified_client_supplied",
    "replay_verified_unsigned",
    "attestation_embedded_untrusted_key",
    "attestation_caller_pinned",
]

ApproverIdentityTrust = Literal["self_asserted_demo_actor"]
DecisionOutcomeLiteral = Literal[
    "approved_for_manual_change",
    "rejected",
    "needs_more_evidence",
]
AuditEventKind = Literal[
    "package_created",
    "package_exported",
    "decision_recorded",
    "package_expired",
    "verification_checked",
]


class RiskLevel(StrEnum):
    """Operational risk severity classification for a proposed manual change."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class ActionCategory(StrEnum):
    """Classification of a proposed remediation or follow-up check."""

    READ_ONLY_CHECK = "read_only_check"
    CONFIG_CHANGE = "config_change"
    POLICY_CHANGE = "policy_change"
    ROLLBACK_CHANGE = "rollback_change"
    CAPACITY_CHANGE = "capacity_change"
    CODE_FIX = "code_fix"
    UNKNOWN = "unknown"


_ACTIONABLE_MUTATION_CATEGORIES: frozenset[ActionCategory] = frozenset(
    {
        ActionCategory.CONFIG_CHANGE,
        ActionCategory.POLICY_CHANGE,
        ActionCategory.ROLLBACK_CHANGE,
        ActionCategory.CAPACITY_CHANGE,
        ActionCategory.CODE_FIX,
    }
)


class ApprovalStatus(StrEnum):
    """Explicit lifecycle states for the human approval gate."""

    PENDING_HUMAN_REVIEW = "pending_human_review"
    APPROVED_FOR_MANUAL_CHANGE = "approved_for_manual_change"
    REJECTED = "rejected"
    NEEDS_MORE_EVIDENCE = "needs_more_evidence"
    EXPIRED = "expired"


def _require_non_blank(value: str, field_name: str) -> None:
    if not value.strip():
        raise ValueError(f"{field_name} must not be empty or whitespace-only")


def _require_unique_ids(values: tuple[str, ...], label: str) -> None:
    if len(values) != len(set(values)):
        raise ValueError(f"{label} contains duplicate identifiers")


class RemediationAction(BaseModel):
    """Single evidence-backed remediation recommendation or read-only follow-up step."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    action_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=2000)
    category: ActionCategory
    target_component: str = Field(min_length=1, max_length=200)
    hypothesis_id: str | None = Field(default=None, min_length=1, max_length=128)
    supporting_evidence_ids: tuple[str, ...] = Field(min_length=1, max_length=MAX_EVIDENCE_REFS)
    contradicting_evidence_ids: tuple[str, ...] = Field(default=(), max_length=MAX_EVIDENCE_REFS)
    rationale: str = Field(min_length=1, max_length=2000)
    priority: int = Field(default=1, ge=1, le=10)
    read_only_action: bool = Field(default=False, strict=True)
    manual_guidance: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def _validate_action(self) -> Self:
        _require_non_blank(self.action_id, "action_id")
        _require_non_blank(self.title, "title")
        _require_non_blank(self.description, "description")
        _require_non_blank(self.target_component, "target_component")
        _require_non_blank(self.rationale, "rationale")
        _require_unique_ids(self.supporting_evidence_ids, "supporting_evidence_ids")
        _require_unique_ids(self.contradicting_evidence_ids, "contradicting_evidence_ids")
        for eid in self.supporting_evidence_ids:
            _require_non_blank(eid, "supporting_evidence_ids entry")
        overlap = set(self.supporting_evidence_ids).intersection(self.contradicting_evidence_ids)
        if overlap:
            raise ValueError(
                f"Evidence IDs cannot both support and contradict action: {sorted(overlap)}"
            )
        if self.category in _ACTIONABLE_MUTATION_CATEGORIES and self.read_only_action:
            raise ValueError(
                f"Mutating action category '{self.category.value}' cannot set read_only_action=True"
            )
        if self.category == ActionCategory.READ_ONLY_CHECK and not self.read_only_action:
            raise ValueError("Category 'read_only_check' must set read_only_action=True")
        return self


class RiskFactor(BaseModel):
    """Individual factor contributing to the operational risk assessment."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    factor_id: str = Field(min_length=1, max_length=128)
    name: str = Field(min_length=1, max_length=200)
    level: RiskLevel
    description: str = Field(min_length=1, max_length=1000)
    evidence_ids: tuple[str, ...] = Field(default=(), max_length=MAX_EVIDENCE_REFS)

    @model_validator(mode="after")
    def _validate_factor(self) -> Self:
        _require_non_blank(self.factor_id, "factor_id")
        _require_non_blank(self.name, "name")
        _require_non_blank(self.description, "description")
        _require_unique_ids(self.evidence_ids, "risk_factor.evidence_ids")
        return self


class RiskAssessment(BaseModel):
    """Overall operational risk posture derived from diagnosis certainty and blast radius."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    overall_level: RiskLevel
    score: float = Field(ge=0.0, le=1.0)
    summary: str = Field(min_length=1, max_length=2000)
    factors: tuple[RiskFactor, ...] = Field(default=(), max_length=MAX_RISK_FACTORS)
    target_environment: Literal["staging", "production", "unspecified"] = "unspecified"
    uncertainty_note: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def _validate_factors(self) -> Self:
        _require_non_blank(self.summary, "risk_assessment.summary")
        _require_unique_ids(tuple(f.factor_id for f in self.factors), "risk_assessment.factors")
        return self


class ImpactAnalysis(BaseModel):
    """Expected service impact and blast radius for the proposed remediation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    directly_affected_components: tuple[str, ...] = Field(default=(), max_length=MAX_COMPONENTS)
    observed_downstream_components: tuple[str, ...] = Field(default=(), max_length=MAX_COMPONENTS)
    potentially_affected_components: tuple[str, ...] = Field(default=(), max_length=MAX_COMPONENTS)
    propagation_paths: tuple[tuple[str, ...], ...] = Field(
        default=(),
        max_length=MAX_PROPAGATION_PATHS,
    )
    expected_disruption: str = Field(min_length=1, max_length=1500)
    recovery_expectations: str = Field(min_length=1, max_length=1500)
    supporting_evidence_ids: tuple[str, ...] = Field(default=(), max_length=MAX_EVIDENCE_REFS)
    blast_radius_confidence: float = Field(ge=0.0, le=1.0)

    @model_validator(mode="after")
    def _validate_impact(self) -> Self:
        _require_non_blank(self.expected_disruption, "impact_analysis.expected_disruption")
        _require_non_blank(self.recovery_expectations, "impact_analysis.recovery_expectations")
        _require_unique_ids(self.supporting_evidence_ids, "impact_analysis.supporting_evidence_ids")
        return self


class ValidationCheck(BaseModel):
    """Strictly read-only verification check confirming recovery after manual remediation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    check_id: str = Field(min_length=1, max_length=128)
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=1000)
    success_criterion: str = Field(min_length=1, max_length=1000)
    read_only: ExactTrue = True
    target_component: str | None = Field(default=None, min_length=1, max_length=200)

    @model_validator(mode="after")
    def _validate_check(self) -> Self:
        _require_non_blank(self.check_id, "check_id")
        _require_non_blank(self.name, "name")
        _require_non_blank(self.description, "description")
        _require_non_blank(self.success_criterion, "success_criterion")
        return self


class ValidationPlan(BaseModel):
    """Read-only post-change validation strategy and measurable success criteria."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    summary: str = Field(min_length=1, max_length=2000)
    observation_window_minutes: int = Field(default=15, ge=1, le=1440)
    checks: tuple[ValidationCheck, ...] = Field(min_length=1, max_length=MAX_VALIDATION_CHECKS)
    overall_success_criteria: str = Field(min_length=1, max_length=1500)

    @model_validator(mode="after")
    def _validate_plan(self) -> Self:
        _require_non_blank(self.summary, "validation_plan.summary")
        _require_non_blank(
            self.overall_success_criteria,
            "validation_plan.overall_success_criteria",
        )
        _require_unique_ids(tuple(c.check_id for c in self.checks), "validation_plan.checks")
        return self


class RollbackPlan(BaseModel):
    """Explicit preconditions, manual reversal steps, and abort triggers."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    summary: str = Field(min_length=1, max_length=2000)
    preconditions: tuple[str, ...] = Field(default=(), max_length=MAX_PRECONDITIONS)
    reversal_steps: tuple[str, ...] = Field(min_length=1, max_length=MAX_ROLLBACK_STEPS)
    abort_triggers: tuple[str, ...] = Field(min_length=1, max_length=MAX_ABORT_TRIGGERS)
    estimated_rollback_minutes: int = Field(default=15, ge=1, le=1440)
    reversible: bool = Field(default=True, strict=True)

    @model_validator(mode="after")
    def _validate_rollback(self) -> Self:
        _require_non_blank(self.summary, "rollback_plan.summary")
        for step in self.reversal_steps:
            _require_non_blank(step, "rollback_plan.reversal_steps entry")
        for trigger in self.abort_triggers:
            _require_non_blank(trigger, "rollback_plan.abort_triggers entry")
        for pre in self.preconditions:
            _require_non_blank(pre, "rollback_plan.preconditions entry")
        return self


class ApprovalRequirements(BaseModel):
    """Human oversight prerequisites required before any external manual change."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    required_reviewer_roles: tuple[str, ...] = Field(min_length=1, max_length=10)
    minimum_approvers: int = Field(default=1, ge=1, le=5)
    rationale_required: ExactTrue = True
    separation_of_duties_recommended: bool = Field(default=True, strict=True)
    notes: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def _validate_requirements(self) -> Self:
        _require_unique_ids(self.required_reviewer_roles, "required_reviewer_roles")
        for role in self.required_reviewer_roles:
            _require_non_blank(role, "required_reviewer_roles entry")
        return self


class ApprovalAuditEvent(BaseModel):
    """Append-only Level 2 audit event linked to an `ApprovalPackage` hash."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    event_id: str = Field(min_length=1, max_length=128)
    sequence: int = Field(ge=0, le=100_000)
    event_kind: AuditEventKind
    timestamp: UtcDatetime
    package_id: str = Field(min_length=1, max_length=128)
    package_sha256: Sha256Hex
    actor_label: str = Field(min_length=1, max_length=120)
    actor_identity_trust: Literal["system_read_only", "self_asserted_demo_actor"]
    summary: str = Field(min_length=1, max_length=1000)
    decision_id: str | None = Field(default=None, min_length=1, max_length=128)
    previous_event_sha256: Sha256Hex | None = None
    event_sha256: str = ""

    def compute_event_digest(self) -> str:
        """Compute canonical SHA-256 over all fields excluding `event_sha256`."""
        dumped = self.model_dump(mode="json", exclude={"event_sha256"})
        return canonical_sha256(dumped)

    @model_validator(mode="after")
    def _verify_event(self) -> Self:
        _require_non_blank(self.event_id, "event_id")
        _require_non_blank(self.actor_label, "actor_label")
        _require_non_blank(self.summary, "summary")
        expected = self.compute_event_digest()
        if not self.event_sha256:
            object.__setattr__(self, "event_sha256", expected)
            return self
        validate_sha256_hex(self.event_sha256)
        if self.event_sha256 != expected:
            raise ValueError("event_sha256 does not match canonical hash of ApprovalAuditEvent")
        return self


class ApprovalPackage(BaseModel):
    """Immutable Level 2 human-review package bound to a Level 1 investigation outcome."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: str = Field(default=REMEDIATION_SCHEMA_VERSION, min_length=1, max_length=32)
    package_id: str = Field(min_length=1, max_length=128)
    source_report_id: str = Field(min_length=1, max_length=128)
    source_trace_id: str = Field(min_length=1, max_length=128)
    source_trace_digest: Sha256Hex
    source_diagnosis_digest: Sha256Hex
    source_diagnosis_status: str = Field(min_length=1, max_length=64)
    source_evidence_ids: tuple[str, ...] = Field(default=(), max_length=MAX_EVIDENCE_REFS)
    source_hypothesis_ids: tuple[str, ...] = Field(default=(), max_length=MAX_HYPOTHESIS_REFS)
    source_investigation_trust: SourceInvestigationTrust = "unverified_client_supplied"
    source_attestation_key_id: str | None = Field(default=None, min_length=16, max_length=64)
    source_attestation_payload_sha256: Sha256Hex | None = None
    title: str = Field(min_length=1, max_length=240)
    summary: str = Field(min_length=1, max_length=3000)
    approval_eligible: bool = Field(default=False, strict=True)
    eligibility_note: str = Field(default="", max_length=1000)
    preconditions: tuple[str, ...] = Field(default=(), max_length=MAX_PRECONDITIONS)
    actions: tuple[RemediationAction, ...] = Field(min_length=1, max_length=MAX_ACTIONS)
    risk_assessment: RiskAssessment
    impact_analysis: ImpactAnalysis
    validation_plan: ValidationPlan
    rollback_plan: RollbackPlan
    approval_requirements: ApprovalRequirements
    status: ApprovalStatus = ApprovalStatus.PENDING_HUMAN_REVIEW
    execution_enabled: ExactFalse = False
    created_at: UtcDatetime
    expires_at: UtcDatetime
    limitations: tuple[str, ...] = Field(default=(), max_length=20)
    package_sha256: str = ""

    def compute_package_digest(self) -> str:
        """Compute canonical SHA-256 digest over all package fields excluding `package_sha256`."""
        dumped = self.model_dump(mode="json", exclude={"package_sha256"})
        return canonical_sha256(dumped)

    @model_validator(mode="after")
    def _validate_package(self) -> Self:
        _require_non_blank(self.package_id, "package_id")
        _require_non_blank(self.source_report_id, "source_report_id")
        _require_non_blank(self.source_trace_id, "source_trace_id")
        _require_non_blank(self.title, "title")
        _require_non_blank(self.summary, "summary")

        if self.expires_at <= self.created_at:
            raise ValueError("expires_at must be strictly greater than created_at")

        _require_unique_ids(self.source_evidence_ids, "source_evidence_ids")
        _require_unique_ids(self.source_hypothesis_ids, "source_hypothesis_ids")
        _require_unique_ids(tuple(a.action_id for a in self.actions), "actions")

        evidence_set = set(self.source_evidence_ids)
        hypothesis_set = set(self.source_hypothesis_ids)

        def _require_known_evidence(ids: tuple[str, ...], context: str) -> None:
            missing = sorted(set(ids) - evidence_set)
            if missing:
                raise ValueError(f"{context} references unknown evidence IDs: {missing}")

        for action in self.actions:
            _require_known_evidence(
                action.supporting_evidence_ids,
                f"Action '{action.action_id}' supporting_evidence_ids",
            )
            _require_known_evidence(
                action.contradicting_evidence_ids,
                f"Action '{action.action_id}' contradicting_evidence_ids",
            )
            if (
                action.hypothesis_id is not None
                and hypothesis_set
                and action.hypothesis_id not in hypothesis_set
            ):
                raise ValueError(
                    f"Action '{action.action_id}' references unknown hypothesis ID: "
                    f"'{action.hypothesis_id}'"
                )
            if not self.approval_eligible and action.category in _ACTIONABLE_MUTATION_CATEGORIES:
                raise ValueError(
                    "Ineligible package (approval_eligible=False) cannot propose mutating "
                    f"action category '{action.category.value}'"
                )

        for factor in self.risk_assessment.factors:
            _require_known_evidence(
                factor.evidence_ids,
                f"RiskFactor '{factor.factor_id}' evidence_ids",
            )

        _require_known_evidence(
            self.impact_analysis.supporting_evidence_ids,
            "ImpactAnalysis supporting_evidence_ids",
        )

        # Enforce consistency between source_investigation_trust and attestation references.
        if self.source_investigation_trust in {
            "attestation_embedded_untrusted_key",
            "attestation_caller_pinned",
        } and not self.source_attestation_key_id:
            raise ValueError(
                "Attested source_investigation_trust requires source_attestation_key_id"
            )

        expected = self.compute_package_digest()
        if not self.package_sha256:
            object.__setattr__(self, "package_sha256", expected)
            return self
        validate_sha256_hex(self.package_sha256)
        if self.package_sha256 != expected:
            raise ValueError("package_sha256 does not match canonical hash of ApprovalPackage")

        return self


class ApprovalDecisionRequest(BaseModel):
    """Explicit human review request bound to a specific `ApprovalPackage` hash."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package_id: str = Field(min_length=1, max_length=128)
    package_sha256: Sha256Hex
    decision: DecisionOutcomeLiteral
    reviewer_name: str = Field(min_length=1, max_length=120)
    reviewer_role: str = Field(min_length=1, max_length=80)
    rationale: str = Field(min_length=1, max_length=2000)
    acknowledgment_read_only: ExactTrue
    previous_decision_id: str | None = Field(default=None, min_length=1, max_length=128)
    previous_decision_sha256: Sha256Hex | None = None

    @model_validator(mode="after")
    def _validate_request(self) -> Self:
        _require_non_blank(self.package_id, "package_id")
        _require_non_blank(self.reviewer_name, "reviewer_name")
        _require_non_blank(self.reviewer_role, "reviewer_role")
        _require_non_blank(self.rationale, "rationale")
        if (self.previous_decision_id is None) != (self.previous_decision_sha256 is None):
            raise ValueError(
                "previous_decision_id and previous_decision_sha256 must both be set or both omitted"
            )
        return self


class ApprovalDecisionRecord(BaseModel):
    """Immutable decision receipt bound cryptographically to an `ApprovalPackage` hash."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: str = Field(default=REMEDIATION_SCHEMA_VERSION, min_length=1, max_length=32)
    decision_id: str = Field(min_length=1, max_length=128)
    package_id: str = Field(min_length=1, max_length=128)
    package_sha256: Sha256Hex
    decision: ApprovalStatus
    reviewer_name: str = Field(min_length=1, max_length=120)
    reviewer_role: str = Field(min_length=1, max_length=80)
    approver_identity_trust: ApproverIdentityTrust = "self_asserted_demo_actor"
    rationale: str = Field(min_length=1, max_length=2000)
    acknowledgment_read_only: ExactTrue
    decided_at: UtcDatetime
    execution_enabled: ExactFalse = False
    previous_decision_id: str | None = Field(default=None, min_length=1, max_length=128)
    previous_decision_sha256: Sha256Hex | None = None
    single_decision_enforced: ExactFalse = False
    stateless_limitation_note: str = Field(
        default=STATELESS_SINGLE_DECISION_LIMITATION,
        min_length=1,
        max_length=1000,
    )
    decision_sha256: str = ""

    def compute_decision_digest(self) -> str:
        """Compute canonical SHA-256 over all decision fields excluding `decision_sha256`."""
        dumped = self.model_dump(mode="json", exclude={"decision_sha256"})
        return canonical_sha256(dumped)

    @model_validator(mode="after")
    def _validate_decision(self) -> Self:
        _require_non_blank(self.decision_id, "decision_id")
        _require_non_blank(self.package_id, "package_id")
        _require_non_blank(self.reviewer_name, "reviewer_name")
        _require_non_blank(self.reviewer_role, "reviewer_role")
        _require_non_blank(self.rationale, "rationale")
        if self.decision in {
            ApprovalStatus.PENDING_HUMAN_REVIEW,
            ApprovalStatus.EXPIRED,
        }:
            raise ValueError(
                f"Decision record cannot use non-decision status '{self.decision.value}'"
            )
        if (self.previous_decision_id is None) != (self.previous_decision_sha256 is None):
            raise ValueError(
                "previous_decision_id and previous_decision_sha256 must both be set or both omitted"
            )
        expected = self.compute_decision_digest()
        if not self.decision_sha256:
            object.__setattr__(self, "decision_sha256", expected)
            return self
        validate_sha256_hex(self.decision_sha256)
        if self.decision_sha256 != expected:
            raise ValueError(
                "decision_sha256 does not match canonical hash of ApprovalDecisionRecord"
            )
        return self


class ApprovalPackageBundle(BaseModel):
    """Self-contained export bundling an `ApprovalPackage`, chained decisions, and audit log."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package: ApprovalPackage
    decisions: tuple[ApprovalDecisionRecord, ...] = Field(
        default=(),
        max_length=MAX_DECISIONS_IN_BUNDLE,
    )
    audit_events: tuple[ApprovalAuditEvent, ...] = Field(
        default=(),
        max_length=MAX_AUDIT_EVENTS,
    )
    effective_status: ApprovalStatus = ApprovalStatus.PENDING_HUMAN_REVIEW
    global_single_decision_guaranteed: ExactFalse = False
    stateless_limitation_note: str = Field(
        default=STATELESS_SINGLE_DECISION_LIMITATION,
        min_length=1,
        max_length=1000,
    )

    @model_validator(mode="after")
    def _validate_bundle(self) -> Self:
        _require_unique_ids(tuple(d.decision_id for d in self.decisions), "bundle.decisions")
        _require_unique_ids(tuple(e.event_id for e in self.audit_events), "bundle.audit_events")

        for idx, decision in enumerate(self.decisions):
            if decision.package_id != self.package.package_id:
                raise ValueError(
                    f"Decision '{decision.decision_id}' package_id does not match bundle package"
                )
            if decision.package_sha256 != self.package.package_sha256:
                raise ValueError(
                    f"Decision '{decision.decision_id}' package_sha256 does not match package hash"
                )
            if idx == 0:
                if decision.previous_decision_id is not None:
                    raise ValueError(
                        "First decision in bundle must not reference a previous_decision_id"
                    )
            else:
                prev = self.decisions[idx - 1]
                if decision.previous_decision_id != prev.decision_id:
                    raise ValueError(
                        f"Decision '{decision.decision_id}' breaks decision chain ID linkage"
                    )
                if decision.previous_decision_sha256 != prev.decision_sha256:
                    raise ValueError(
                        f"Decision '{decision.decision_id}' breaks decision chain SHA-256 linkage"
                    )

        event_seqs = [e.sequence for e in self.audit_events]
        if event_seqs != sorted(event_seqs) or len(event_seqs) != len(set(event_seqs)):
            raise ValueError("bundle.audit_events must have strictly increasing sequences")

        for idx, event in enumerate(self.audit_events):
            if event.package_id != self.package.package_id:
                raise ValueError(
                    f"Audit event '{event.event_id}' package_id does not match bundle package"
                )
            if event.package_sha256 != self.package.package_sha256:
                raise ValueError(
                    f"Audit event '{event.event_id}' package_sha256 does not match package hash"
                )
            if idx > 0 and event.previous_event_sha256 is not None:
                prev_ev = self.audit_events[idx - 1]
                if event.previous_event_sha256 != prev_ev.event_sha256:
                    raise ValueError(
                        f"Audit event '{event.event_id}' previous_event_sha256 mismatch"
                    )

        if not self.decisions:
            if self.effective_status not in {
                ApprovalStatus.PENDING_HUMAN_REVIEW,
                ApprovalStatus.EXPIRED,
            }:
                raise ValueError(
                    "Bundle without decisions must have effective_status "
                    "'pending_human_review' or 'expired'"
                )
        elif (
            self.effective_status != ApprovalStatus.EXPIRED
            and self.effective_status != self.decisions[-1].decision
        ):
            raise ValueError(
                "Bundle effective_status must match latest decision (or 'expired')"
            )

        return self
