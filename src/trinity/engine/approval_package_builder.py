"""Deterministic Level 2 ApprovalPackage builder for TRACEFORGE.

Combines a Level 1 `InvestigationOutcome` with a `RemediationAdvisor` draft into an
immutable, canonically hashed `ApprovalPackage` ready for explicit human review.

Key guarantees:
- Deterministic for identical inputs: timestamps default to `outcome.report.generated_at`
  (never wall-clock `utc_now()`), yielding identical `package_id` and `package_sha256`.
- Preserves explicit `source_investigation_trust` and optional verified Ed25519
  attestation metadata from Level 1—never pretending client-supplied data is trusted.
- Always enforces `execution_enabled=False` and `status=pending_human_review`.
- Redacts free-text limitations via `SecretRedactor`.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from trinity.domain._utils import canonical_sha256, ensure_utc
from trinity.domain.analysis import InvestigationOutcome
from trinity.domain.remediation import (
    ApprovalPackage,
    ApprovalStatus,
    SourceInvestigationTrust,
)
from trinity.engine.remediation_advisor import RemediationAdvisor, TargetEnvironment
from trinity.security.redaction import SecretRedactor
from trinity.security.signing import ReportAttestation, verify_report_attestation

DEFAULT_APPROVAL_TTL_MINUTES = 60


class ApprovalPackageBuilder:
    """Assembles deterministic, strictly read-only `ApprovalPackage` instances."""

    def __init__(
        self,
        *,
        advisor: RemediationAdvisor | None = None,
        redactor: SecretRedactor | None = None,
    ) -> None:
        self._redactor = redactor if redactor is not None else SecretRedactor()
        self._advisor = (
            advisor if advisor is not None else RemediationAdvisor(redactor=self._redactor)
        )

    def build(
        self,
        outcome: InvestigationOutcome,
        *,
        ttl_minutes: int = DEFAULT_APPROVAL_TTL_MINUTES,
        target_environment: TargetEnvironment = "unspecified",
        created_at: datetime | None = None,
        replay_verified: bool = False,
        source_attestation: ReportAttestation | None = None,
        trusted_public_key_b64: str | None = None,
    ) -> ApprovalPackage:
        """Build a complete, canonically hashed `ApprovalPackage` from a Level 1 outcome."""
        if ttl_minutes < 1 or ttl_minutes > 1440:
            raise ValueError("ttl_minutes must be between 1 and 1440")

        report = outcome.report
        trace_digest = outcome.trace.compute_digest()
        if report.reproducibility_digest is not None and (
            report.reproducibility_digest != trace_digest
        ):
            raise ValueError(
                "Level 1 report.reproducibility_digest does not match recomputed trace digest"
            )

        diagnosis_digest = canonical_sha256(report.diagnosis.model_dump(mode="json"))
        effective_created_at = ensure_utc(
            created_at if created_at is not None else report.generated_at
        )
        expires_at = effective_created_at + timedelta(minutes=ttl_minutes)

        # Determine source investigation trust honestly—never over-claim authentication.
        source_trust: SourceInvestigationTrust = "unverified_client_supplied"
        att_key_id: str | None = None
        att_payload_sha256: str | None = None
        extra_limitations: list[str] = []

        if source_attestation is not None:
            ver = verify_report_attestation(
                outcome,
                source_attestation,
                trusted_public_key_b64=trusted_public_key_b64,
            )
            if ver.valid:
                att_key_id = source_attestation.payload.key_id
                att_payload_sha256 = canonical_sha256(
                    source_attestation.payload.model_dump(mode="json")
                )
                if ver.key_trust == "caller_pinned":
                    source_trust = "attestation_caller_pinned"
                else:
                    source_trust = "attestation_embedded_untrusted_key"
                    extra_limitations.append(
                        "Source Level 1 attestation used an embedded unpinned public key; "
                        "pin public_key_b64 out-of-band to verify signer identity."
                    )
            else:
                source_trust = "unverified_client_supplied"
                extra_limitations.append(
                    "Supplied Level 1 attestation failed verification; package treats the "
                    "source investigation as unverified_client_supplied."
                )
        elif replay_verified:
            source_trust = "replay_verified_unsigned"
            extra_limitations.append(
                "Source Level 1 investigation passed unsigned replay consistency checks only "
                "(report_fully_authenticated=false)."
            )
        else:
            extra_limitations.append(
                "Source Level 1 investigation was not attested at package build time "
                "(source_investigation_trust='unverified_client_supplied')."
            )

        draft = self._advisor.advise(outcome, target_environment=target_environment)

        all_limitations = tuple(
            str(self._redactor.redact_text(item, field_path="$.limitations").value)
            for item in (*draft.limitations, *extra_limitations)
        )[:20]

        safe_pkg_id = (
            f"pkg-{outcome.bundle_id}-{trace_digest[:8]}-{diagnosis_digest[:8]}"
        )[:128]

        return ApprovalPackage(
            package_id=safe_pkg_id,
            source_report_id=report.report_id,
            source_trace_id=report.trace_id,
            source_trace_digest=trace_digest,
            source_diagnosis_digest=diagnosis_digest,
            source_diagnosis_status=report.diagnosis.status.value,
            source_evidence_ids=tuple(ev.evidence_id for ev in report.evidence),
            source_hypothesis_ids=tuple(h.hypothesis_id for h in report.hypotheses),
            source_investigation_trust=source_trust,
            source_attestation_key_id=att_key_id,
            source_attestation_payload_sha256=att_payload_sha256,
            title=draft.title,
            summary=str(self._redactor.redact_text(draft.summary, field_path="$.summary").value),
            approval_eligible=draft.approval_eligible,
            eligibility_note=draft.eligibility_note,
            preconditions=draft.preconditions,
            actions=draft.actions,
            risk_assessment=draft.risk_assessment,
            impact_analysis=draft.impact_analysis,
            validation_plan=draft.validation_plan,
            rollback_plan=draft.rollback_plan,
            approval_requirements=draft.approval_requirements,
            status=ApprovalStatus.PENDING_HUMAN_REVIEW,
            execution_enabled=False,
            created_at=effective_created_at,
            expires_at=expires_at,
            limitations=all_limitations,
        )
