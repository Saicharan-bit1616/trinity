"""Stateless FastAPI service adapter for TRACEFORGE Level 2 remediation & approval."""

from __future__ import annotations

import uuid
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime

from api.remediation_models import (
    ApprovalDecisionResponse,
    ApprovalPackageResponse,
    RemediationStatusResponse,
    SignApprovalPackageResponse,
    VerifyApprovalBundleResponse,
)
from api.service import TrinityApiService
from trinity.domain._utils import ensure_utc, utc_now
from trinity.domain.analysis import InvestigationBudget, InvestigationOutcome
from trinity.domain.remediation import (
    STATELESS_SINGLE_DECISION_LIMITATION,
    ApprovalAuditEvent,
    ApprovalDecisionRecord,
    ApprovalDecisionRequest,
    ApprovalPackage,
    ApprovalPackageBundle,
    ApprovalStatus,
)
from trinity.engine import ForensicReplayer, InvestigationEngine
from trinity.engine.approval_package_builder import ApprovalPackageBuilder
from trinity.engine.approval_renderer import render_approval_package_markdown
from trinity.engine.remediation_advisor import TargetEnvironment
from trinity.security.approval_signing import (
    DEFAULT_APPROVAL_SIGNING_ENV_VAR,
    ApprovalPackageSignature,
    ApprovalSignatureVerificationResult,
    DecisionReceiptSignature,
    Ed25519ApprovalSigner,
    SignatureVerificationStatus,
    verify_approval_bundle_signatures,
    verify_approval_package_signature,
    verify_decision_receipt_signature,
)


class SigningKeyUnavailableError(RuntimeError):
    """Raised when signing is requested without a configured approval signing key."""


class ApprovalConflictError(ValueError):
    """Raised when an approval operation violates expiry, eligibility, or hash binding."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class RemediationApiService:
    """Stateless adapter orchestrating Level 2 approval packages, signing, and decisions."""

    def __init__(
        self,
        core_service: TrinityApiService,
        *,
        approval_signer: Ed25519ApprovalSigner | None = None,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self._core = core_service
        self._clock = clock
        self._replayer = ForensicReplayer()
        self._builder = ApprovalPackageBuilder()
        self._approval_signer = (
            approval_signer
            if approval_signer is not None
            else Ed25519ApprovalSigner.try_from_env()
        )

    def _require_signer(self) -> Ed25519ApprovalSigner:
        if self._approval_signer is None:
            raise SigningKeyUnavailableError(
                "Approval signing key is not configured on this server "
                f"(set {DEFAULT_APPROVAL_SIGNING_ENV_VAR}). "
                "Refusing to silently generate a production signing identity."
            )
        return self._approval_signer

    def _now_utc(self) -> datetime:
        return ensure_utc(self._clock())

    def get_status(self) -> RemediationStatusResponse:
        """Expose safe Level 2 capability and public-key metadata without any secrets."""
        signer = self._approval_signer
        if signer is None:
            return RemediationStatusResponse(
                signing_configured=False,
                message=(
                    "Read-only Level 2 approval API ready. No approval signing key is "
                    "configured; unsigned packages remain available, and signing endpoints "
                    "fail closed with HTTP 503."
                ),
            )
        return RemediationStatusResponse(
            signing_configured=True,
            signing_key_id=signer.key_id,
            signing_public_key_b64=signer.public_key_b64,
            signer_trust=signer.signer_trust,
            message=(
                "Read-only Level 2 approval API ready with Ed25519 approval signing "
                f"configured (signer_trust='{signer.signer_trust}')."
            ),
        )

    def _run_scenario_outcome(
        self,
        *,
        scenario_id: str,
        budget: InvestigationBudget | None = None,
        random_seed: int = 0,
    ) -> InvestigationOutcome:
        connector = self._core._open_connector(scenario_id)
        engine = InvestigationEngine(
            budget=budget,
            redactor=self._core._redactor,
            random_seed=random_seed,
        )
        return engine.investigate(connector)

    def generate_package_for_scenario(
        self,
        *,
        scenario_id: str,
        target_environment: TargetEnvironment = "unspecified",
        ttl_minutes: int = 60,
        budget: InvestigationBudget | None = None,
        random_seed: int = 0,
        sign: bool = False,
    ) -> ApprovalPackageResponse:
        """Derive a deterministic `ApprovalPackage` from an allowlisted server-side scenario."""
        outcome = self._run_scenario_outcome(
            scenario_id=scenario_id,
            budget=budget,
            random_seed=random_seed,
        )
        replay_res = self._replayer.replay(outcome.trace, report=outcome.report)
        package = self._builder.build(
            outcome,
            ttl_minutes=ttl_minutes,
            target_environment=target_environment,
            replay_verified=replay_res.valid,
        )

        signature: ApprovalPackageSignature | None = None
        sig_status: SignatureVerificationStatus = "missing_signature"
        limitations = list(package.limitations)
        if sign:
            signer = self._require_signer()
            signature = signer.sign_package(package)
            sig_status = "valid_embedded_untrusted_key"
        else:
            limitations.append(
                "Approval package is explicitly unsigned (signature_status='missing_signature')."
            )

        markdown = render_approval_package_markdown(package, signature=signature)
        return ApprovalPackageResponse(
            package_id=package.package_id,
            package_sha256=package.package_sha256,
            approval_status=package.status,
            signature_status=sig_status,
            investigation_trust=package.source_investigation_trust,
            package=package,
            signature=signature,
            markdown=markdown,
            limitations=tuple(limitations),
        )

    def generate_package_from_client_outcome(
        self,
        *,
        outcome: InvestigationOutcome,
        target_environment: TargetEnvironment = "unspecified",
        ttl_minutes: int = 60,
        sign: bool = False,
    ) -> ApprovalPackageResponse:
        """Build a package from a client-supplied outcome; ALWAYS unverified_client_supplied."""
        try:
            package = self._builder.build(
                outcome,
                ttl_minutes=ttl_minutes,
                target_environment=target_environment,
                replay_verified=False,
                source_attestation=None,
            )
        except ValueError as exc:
            raise ApprovalConflictError(
                "invalid_source_outcome",
                self._core.sanitize_error_message(str(exc)),
            ) from exc

        signature: ApprovalPackageSignature | None = None
        sig_status: SignatureVerificationStatus = "missing_signature"
        limitations = [
            *package.limitations,
            "Client-supplied investigation outcome is never treated as server-authenticated "
            "(source_investigation_trust='unverified_client_supplied').",
        ]
        if sign:
            signer = self._require_signer()
            signature = signer.sign_package(package)
            sig_status = "valid_embedded_untrusted_key"
            limitations.append(
                "Signing this package attests only to the package wrapper—NOT the authenticity "
                "of the client-supplied Level 1 outcome."
            )
        else:
            limitations.append(
                "Approval package is explicitly unsigned (signature_status='missing_signature')."
            )

        markdown = render_approval_package_markdown(package, signature=signature)
        return ApprovalPackageResponse(
            package_id=package.package_id,
            package_sha256=package.package_sha256,
            approval_status=package.status,
            signature_status=sig_status,
            investigation_trust=package.source_investigation_trust,
            package=package,
            signature=signature,
            markdown=markdown,
            limitations=tuple(limitations),
        )

    def sign_package(
        self,
        *,
        package: ApprovalPackage,
        include_public_key: bool = True,
    ) -> SignApprovalPackageResponse:
        """Sign an `ApprovalPackage` using the server-configured approval signing key."""
        signer = self._require_signer()
        if package.package_sha256 != package.compute_package_digest():
            raise ApprovalConflictError(
                "package_digest_mismatch",
                "ApprovalPackage package_sha256 does not match its computed canonical digest.",
            )
        signature = signer.sign_package(package, include_public_key=include_public_key)
        sig_status: SignatureVerificationStatus = (
            "valid_embedded_untrusted_key" if include_public_key else "unknown_signing_key"
        )
        markdown = render_approval_package_markdown(package, signature=signature)
        return SignApprovalPackageResponse(
            package_id=package.package_id,
            package_sha256=package.package_sha256,
            signature_status=sig_status,
            signature=signature,
            markdown=markdown,
        )

    def verify_package(
        self,
        *,
        package: ApprovalPackage,
        signature: ApprovalPackageSignature | None,
        trusted_public_key_b64: str | None = None,
        trusted_public_keys_by_id: Mapping[str, str] | None = None,
        require_pinned_key: bool = False,
    ) -> ApprovalSignatureVerificationResult:
        """Verify an `ApprovalPackage` and optional Ed25519 signature."""
        return verify_approval_package_signature(
            package,
            signature,
            trusted_public_key_b64=trusted_public_key_b64,
            trusted_public_keys_by_id=trusted_public_keys_by_id,
            require_pinned_key=require_pinned_key,
        )

    def submit_decision(
        self,
        *,
        package: ApprovalPackage,
        decision_request: ApprovalDecisionRequest,
        require_signature: bool = False,
        include_public_key: bool = True,
    ) -> ApprovalDecisionResponse:
        """Validate and record an explicit human decision bound to `package.package_sha256`."""
        now = self._now_utc()

        if package.package_sha256 != package.compute_package_digest():
            raise ApprovalConflictError(
                "package_digest_mismatch",
                "ApprovalPackage package_sha256 does not match its computed canonical digest.",
            )
        if decision_request.package_id != package.package_id:
            raise ApprovalConflictError(
                "package_hash_mismatch",
                "Decision request package_id does not match the supplied ApprovalPackage.",
            )
        if decision_request.package_sha256 != package.package_sha256:
            raise ApprovalConflictError(
                "package_hash_mismatch",
                "Decision request package_sha256 does not match the supplied ApprovalPackage.",
            )
        if now >= package.expires_at:
            raise ApprovalConflictError(
                "package_expired",
                "ApprovalPackage has expired and cannot accept new human decisions.",
            )

        decision_status = ApprovalStatus(decision_request.decision)
        if (
            decision_status == ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE
            and not package.approval_eligible
        ):
            raise ApprovalConflictError(
                "approval_ineligible",
                "Package is not eligible for 'approved_for_manual_change'; submit "
                "'needs_more_evidence' or 'rejected' instead.",
            )

        signer = self._approval_signer
        if require_signature and signer is None:
            self._require_signer()

        decision_id = f"dec-{package.package_sha256[:8]}-{uuid.uuid4().hex[:12]}"
        safe_reviewer = str(
            self._core._redactor.redact_text(
                decision_request.reviewer_name.strip(),
                field_path="$.decision.reviewer_name",
            ).value
        )
        safe_role = str(
            self._core._redactor.redact_text(
                decision_request.reviewer_role.strip(),
                field_path="$.decision.reviewer_role",
            ).value
        )
        safe_rationale = str(
            self._core._redactor.redact_text(
                decision_request.rationale.strip(),
                field_path="$.decision.rationale",
            ).value
        )
        decision = ApprovalDecisionRecord(
            decision_id=decision_id,
            package_id=package.package_id,
            package_sha256=package.package_sha256,
            decision=decision_status,
            reviewer_name=safe_reviewer,
            reviewer_role=safe_role,
            rationale=safe_rationale,
            acknowledgment_read_only=True,
            decided_at=now,
            execution_enabled=False,
            previous_decision_id=decision_request.previous_decision_id,
            previous_decision_sha256=decision_request.previous_decision_sha256,
            single_decision_enforced=False,
            stateless_limitation_note=STATELESS_SINGLE_DECISION_LIMITATION,
        )

        signature: DecisionReceiptSignature | None = None
        sig_status: SignatureVerificationStatus = "missing_signature"
        limitations: list[str] = [
            "Decision receipt records a self-asserted demo actor "
            "(approver_identity_trust='self_asserted_demo_actor'); "
            "it does NOT authenticate human reviewer identity.",
            STATELESS_SINGLE_DECISION_LIMITATION,
        ]
        if signer is not None:
            signature = signer.sign_decision(
                decision,
                package,
                include_public_key=include_public_key,
            )
            sig_status = (
                "valid_embedded_untrusted_key" if include_public_key else "unknown_signing_key"
            )
        else:
            limitations.append(
                "Decision receipt is explicitly unsigned because no approval signing key "
                "is configured on this server."
            )

        audit_event = ApprovalAuditEvent(
            event_id=f"evt-{uuid.uuid4().hex[:12]}",
            sequence=1 if decision.previous_decision_id is not None else 0,
            event_kind="decision_recorded",
            timestamp=now,
            package_id=package.package_id,
            package_sha256=package.package_sha256,
            actor_label=safe_reviewer,
            actor_identity_trust="self_asserted_demo_actor",
            summary=(
                f"Explicit human decision '{decision_status.value}' recorded "
                "(read-only; execution_enabled=false)."
            ),
            decision_id=decision.decision_id,
        )

        return ApprovalDecisionResponse(
            package_id=package.package_id,
            package_sha256=package.package_sha256,
            decision_id=decision.decision_id,
            approval_status=decision.decision,
            signature_status=sig_status,
            signed=signature is not None,
            decision=decision,
            signature=signature,
            audit_event=audit_event,
            limitations=tuple(limitations),
        )

    def verify_decision(
        self,
        *,
        package: ApprovalPackage,
        decision: ApprovalDecisionRecord,
        signature: DecisionReceiptSignature | None,
        trusted_public_key_b64: str | None = None,
        trusted_public_keys_by_id: Mapping[str, str] | None = None,
        require_pinned_key: bool = False,
    ) -> ApprovalSignatureVerificationResult:
        """Verify a decision receipt and its Ed25519 signature against `package`."""
        return verify_decision_receipt_signature(
            decision,
            package,
            signature,
            trusted_public_key_b64=trusted_public_key_b64,
            trusted_public_keys_by_id=trusted_public_keys_by_id,
            require_pinned_key=require_pinned_key,
        )

    def verify_bundle(
        self,
        *,
        bundle: ApprovalPackageBundle,
        package_signature: ApprovalPackageSignature | None,
        decision_signatures: Sequence[DecisionReceiptSignature | None],
        trusted_public_key_b64: str | None = None,
        trusted_public_keys_by_id: Mapping[str, str] | None = None,
        require_pinned_key: bool = False,
    ) -> VerifyApprovalBundleResponse:
        """Verify an `ApprovalPackageBundle`, signatures, chain links, and audit events."""
        result = verify_approval_bundle_signatures(
            bundle,
            package_signature,
            decision_signatures,
            trusted_public_key_b64=trusted_public_key_b64,
            trusted_public_keys_by_id=trusted_public_keys_by_id,
            require_pinned_key=require_pinned_key,
        )
        return VerifyApprovalBundleResponse(
            package_id=bundle.package.package_id,
            package_sha256=bundle.package.package_sha256,
            verification=result,
        )
