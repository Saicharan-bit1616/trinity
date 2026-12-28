"""Strict Pydantic v2 request and response schemas for Level 2 remediation API routes."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from trinity.domain.analysis import InvestigationBudget, InvestigationOutcome
from trinity.domain.remediation import (
    MAX_DECISIONS_IN_BUNDLE,
    STATELESS_SINGLE_DECISION_LIMITATION,
    ApprovalAuditEvent,
    ApprovalDecisionRecord,
    ApprovalDecisionRequest,
    ApprovalPackage,
    ApprovalPackageBundle,
    ApprovalStatus,
    ExactFalse,
    ExactTrue,
)
from trinity.engine.remediation_advisor import TargetEnvironment
from trinity.security.approval_signing import (
    ApprovalPackageSignature,
    BundleVerificationResult,
    DecisionReceiptSignature,
    SignatureVerificationStatus,
)


class RemediationStatusResponse(BaseModel):
    """Safe Level 2 capability and signing readiness summary (zero secrets exposed)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    execution_enabled: ExactFalse = False
    read_only: ExactTrue = True
    stateless_mode: ExactTrue = True
    single_decision_enforced: ExactFalse = False
    signing_configured: bool
    signing_key_id: str | None = None
    signing_public_key_b64: str | None = None
    signer_trust: Literal["server_configured", "ephemeral_local_key"] | None = None
    message: str = Field(min_length=1)


class GenerateApprovalPackageRequest(BaseModel):
    """Generate a deterministic Level 2 approval package from an allowlisted scenario."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    scenario_id: str = Field(min_length=1, max_length=128)
    target_environment: TargetEnvironment = "unspecified"
    ttl_minutes: int = Field(default=60, ge=1, le=1440)
    budget: InvestigationBudget | None = None
    random_seed: int = Field(default=0, ge=0, le=2_147_483_647)
    sign: bool = False


class GenerateFromOutcomeRequest(BaseModel):
    """Build an approval package from a client-supplied outcome (always untrusted)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    outcome: InvestigationOutcome
    target_environment: TargetEnvironment = "unspecified"
    ttl_minutes: int = Field(default=60, ge=1, le=1440)
    sign: bool = False


class ApprovalPackageResponse(BaseModel):
    """Complete Level 2 approval package response with explicit trust and read-only status."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package_id: str = Field(min_length=1)
    package_sha256: str = Field(min_length=64, max_length=64)
    approval_status: ApprovalStatus
    signature_status: SignatureVerificationStatus
    investigation_trust: str = Field(min_length=1)
    execution_enabled: ExactFalse = False
    read_only: ExactTrue = True
    single_decision_enforced: ExactFalse = False
    package: ApprovalPackage
    signature: ApprovalPackageSignature | None = None
    markdown: str = Field(min_length=1)
    limitations: tuple[str, ...] = ()


class SignApprovalPackageRequest(BaseModel):
    """Request to sign a valid `ApprovalPackage` with the server-configured approval key."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package: ApprovalPackage
    include_public_key: bool = True


class SignApprovalPackageResponse(BaseModel):
    """Signed Ed25519 envelope paired with the package identifiers and verification status."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package_id: str = Field(min_length=1)
    package_sha256: str = Field(min_length=64, max_length=64)
    signature_status: SignatureVerificationStatus
    execution_enabled: ExactFalse = False
    signature: ApprovalPackageSignature
    markdown: str = Field(min_length=1)


class VerifyApprovalPackageRequest(BaseModel):
    """Verify an `ApprovalPackage` and optional signature against optional pinned keys."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package: ApprovalPackage
    signature: ApprovalPackageSignature | None = None
    trusted_public_key_b64: str | None = Field(default=None, min_length=1, max_length=128)
    trusted_public_keys_by_id: dict[str, str] | None = None
    require_pinned_key: bool = False


class SubmitApprovalDecisionRequest(BaseModel):
    """Submit an explicit human review decision bound to an exact `ApprovalPackage` hash."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package: ApprovalPackage
    decision_request: ApprovalDecisionRequest
    require_signature: bool = False
    include_public_key: bool = True


class ApprovalDecisionResponse(BaseModel):
    """Recorded human decision receipt with optional Ed25519 signature and audit event."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package_id: str = Field(min_length=1)
    package_sha256: str = Field(min_length=64, max_length=64)
    decision_id: str = Field(min_length=1)
    approval_status: ApprovalStatus
    approver_identity_trust: Literal["self_asserted_demo_actor"] = "self_asserted_demo_actor"
    signature_status: SignatureVerificationStatus
    signed: bool
    execution_enabled: ExactFalse = False
    read_only: ExactTrue = True
    single_decision_enforced: ExactFalse = False
    stateless_limitation_note: str = STATELESS_SINGLE_DECISION_LIMITATION
    decision: ApprovalDecisionRecord
    signature: DecisionReceiptSignature | None = None
    audit_event: ApprovalAuditEvent
    limitations: tuple[str, ...] = ()


class VerifyDecisionReceiptRequest(BaseModel):
    """Verify a decision receipt against its bound package and optional signature/keys."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package: ApprovalPackage
    decision: ApprovalDecisionRecord
    signature: DecisionReceiptSignature | None = None
    trusted_public_key_b64: str | None = Field(default=None, min_length=1, max_length=128)
    trusted_public_keys_by_id: dict[str, str] | None = None
    require_pinned_key: bool = False


class VerifyApprovalBundleRequest(BaseModel):
    """Verify a self-contained bundle, optional package signature, and chained receipts."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    bundle: ApprovalPackageBundle
    package_signature: ApprovalPackageSignature | None = None
    decision_signatures: tuple[DecisionReceiptSignature | None, ...] = Field(
        default=(),
        max_length=MAX_DECISIONS_IN_BUNDLE,
    )
    trusted_public_key_b64: str | None = Field(default=None, min_length=1, max_length=128)
    trusted_public_keys_by_id: dict[str, str] | None = None
    require_pinned_key: bool = False


class VerifyApprovalBundleResponse(BaseModel):
    """Bundle verification response exposing package, chain, and audit integrity."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    package_id: str = Field(min_length=1)
    package_sha256: str = Field(min_length=64, max_length=64)
    execution_enabled: ExactFalse = False
    single_decision_enforced: ExactFalse = False
    verification: BundleVerificationResult
