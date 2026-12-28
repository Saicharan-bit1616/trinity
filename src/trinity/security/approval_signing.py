"""Ed25519 cryptographic signing and verification for TRACEFORGE Level 2 artifacts.

Reuses the existing Ed25519 signing primitives (`Ed25519ReportSigner`,
`verify_canonical_json_signature`, `compute_key_id`, `_decode_b64_exact`) and
canonical JSON/SHA-256 serialization from `trinity.domain._utils`.

Domain separation:
- Level 1 report attestations use `AttestationPayload` and default env var
  `TRINITY_SIGNING_PRIVATE_KEY_B64`.
- Level 2 approval packages carry `signature_kind="approval_package"`.
- Level 2 decision receipts carry `signature_kind="approval_decision_receipt"`.
- Level 2 signing defaults to separate env var
  `TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64` and NEVER silently generates a
  production signing identity when that key is missing.

Key trust & identity honesty:
- A cryptographically valid Ed25519 signature proves integrity under `key_id` only.
- An embedded public key alone does NOT authenticate signer identity
  (`status="valid_embedded_untrusted_key"`).
- Pinning a public key out-of-band (`status="valid_caller_pinned"`) proves the
  signature came from that pinned key—NOT an authenticated human reviewer identity
  (`reviewer_identity_authenticated=False`, `approver_identity_trust="self_asserted_demo_actor"`).
- In this stateless deployment, chained decision receipts can be verified for
  integrity and linkage, but cannot guarantee global single-decision uniqueness
  (`single_decision_enforced=False`).
"""

from __future__ import annotations

import os
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime
from typing import Literal

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from pydantic import BaseModel, ConfigDict, Field

from trinity.domain._utils import (
    Sha256Hex,
    UtcDatetime,
    canonical_sha256,
    utc_now,
    validate_sha256_hex,
)
from trinity.domain.remediation import (
    REMEDIATION_SCHEMA_VERSION,
    STATELESS_SINGLE_DECISION_LIMITATION,
    ApprovalDecisionRecord,
    ApprovalPackage,
    ApprovalPackageBundle,
    ApprovalStatus,
    ApproverIdentityTrust,
    ExactFalse,
    SourceInvestigationTrust,
)
from trinity.security.signing import (
    ATTESTATION_ALGORITHM,
    Ed25519ReportSigner,
    KeyTrustMode,
    _decode_b64_exact,
    compute_key_id,
    verify_canonical_json_signature,
)

DEFAULT_APPROVAL_SIGNING_ENV_VAR = "TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64"

APPROVAL_PACKAGE_SIGNATURE_SCOPE = (
    "Ed25519 signature binds the canonical ApprovalPackage payload, package_sha256, "
    "source report/trace/diagnosis digests, source_investigation_trust, status, "
    "execution_enabled=false, validity window, and signed_at. Does NOT authenticate "
    "the underlying Level 1 investigation unless separately attested with a pinned key."
)

DECISION_RECEIPT_SIGNATURE_SCOPE = (
    "Ed25519 signature binds the canonical ApprovalDecisionRecord payload, "
    "decision_sha256, package_id, package_sha256, explicit human decision outcome, "
    "decided_at, previous decision chain link, execution_enabled=false, "
    "single_decision_enforced=false, and approver_identity_trust='self_asserted_demo_actor'. "
    "Does NOT authenticate human reviewer identity or enforce global single-decision uniqueness."
)

SignatureVerificationStatus = Literal[
    "valid_caller_pinned",
    "valid_embedded_untrusted_key",
    "invalid_signature",
    "missing_signature",
    "unknown_signing_key",
]


class MissingSigningKeyError(RuntimeError):
    """Raised when Level 2 signing is requested without a configured signing key."""


class ApprovalPackageSignaturePayload(BaseModel):
    """Canonical Level 2 package-signing payload signed with Ed25519."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: str = Field(default=REMEDIATION_SCHEMA_VERSION, min_length=1, max_length=32)
    signature_kind: Literal["approval_package"] = "approval_package"
    algorithm: Literal["Ed25519"] = ATTESTATION_ALGORITHM
    key_id: str = Field(min_length=16, max_length=64)
    package_id: str = Field(min_length=1, max_length=128)
    package_sha256: Sha256Hex
    package_canonical_sha256: Sha256Hex
    source_report_id: str = Field(min_length=1, max_length=128)
    source_trace_id: str = Field(min_length=1, max_length=128)
    source_trace_digest: Sha256Hex
    source_diagnosis_digest: Sha256Hex
    source_investigation_trust: SourceInvestigationTrust
    status: ApprovalStatus
    execution_enabled: ExactFalse = False
    created_at: UtcDatetime
    expires_at: UtcDatetime
    signed_at: UtcDatetime


class ApprovalPackageSignature(BaseModel):
    """Signed Ed25519 envelope for a Level 2 `ApprovalPackage`."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    payload: ApprovalPackageSignaturePayload
    signature_b64: str = Field(min_length=1, max_length=256)
    public_key_b64: str | None = Field(default=None, min_length=1, max_length=128)
    signer_trust: Literal["server_configured", "ephemeral_local_key"]
    scope: str = APPROVAL_PACKAGE_SIGNATURE_SCOPE


class DecisionReceiptSignaturePayload(BaseModel):
    """Canonical Level 2 human decision receipt payload signed with Ed25519."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: str = Field(default=REMEDIATION_SCHEMA_VERSION, min_length=1, max_length=32)
    signature_kind: Literal["approval_decision_receipt"] = "approval_decision_receipt"
    algorithm: Literal["Ed25519"] = ATTESTATION_ALGORITHM
    key_id: str = Field(min_length=16, max_length=64)
    decision_id: str = Field(min_length=1, max_length=128)
    decision_sha256: Sha256Hex
    decision_canonical_sha256: Sha256Hex
    package_id: str = Field(min_length=1, max_length=128)
    package_sha256: Sha256Hex
    decision: ApprovalStatus
    approver_identity_trust: ApproverIdentityTrust = "self_asserted_demo_actor"
    decided_at: UtcDatetime
    execution_enabled: ExactFalse = False
    single_decision_enforced: ExactFalse = False
    previous_decision_id: str | None = Field(default=None, min_length=1, max_length=128)
    previous_decision_sha256: Sha256Hex | None = None
    signed_at: UtcDatetime


class DecisionReceiptSignature(BaseModel):
    """Signed Ed25519 envelope for a Level 2 `ApprovalDecisionRecord`."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    payload: DecisionReceiptSignaturePayload
    signature_b64: str = Field(min_length=1, max_length=256)
    public_key_b64: str | None = Field(default=None, min_length=1, max_length=128)
    signer_trust: Literal["server_configured", "ephemeral_local_key"]
    scope: str = DECISION_RECEIPT_SIGNATURE_SCOPE


class ApprovalSignatureVerificationResult(BaseModel):
    """Independent verification outcome for a Level 2 package or decision signature."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    valid: bool
    signature_valid: bool
    status: SignatureVerificationStatus
    key_id: str | None = None
    key_trust: KeyTrustMode | Literal["none"]
    key_pinned: bool = False
    reviewer_identity_authenticated: ExactFalse = False
    single_decision_enforced: ExactFalse = False
    bindings_checked: tuple[str, ...] = ()
    mismatches: tuple[str, ...] = ()
    scope: str


class DecisionChainVerificationResult(BaseModel):
    """Verification outcome for a sequence of chained decision records and receipts."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    valid: bool
    chain_links_valid: bool
    all_signatures_valid: bool
    decision_results: tuple[ApprovalSignatureVerificationResult, ...] = ()
    mismatches: tuple[str, ...] = ()
    single_decision_enforced: ExactFalse = False
    stateless_limitation_note: str = STATELESS_SINGLE_DECISION_LIMITATION


class BundleVerificationResult(BaseModel):
    """Combined verification outcome for an `ApprovalPackageBundle` and its signatures."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    valid: bool
    package_verification: ApprovalSignatureVerificationResult
    decision_chain_verification: DecisionChainVerificationResult
    audit_events_valid: bool
    mismatches: tuple[str, ...] = ()
    single_decision_enforced: ExactFalse = False
    stateless_limitation_note: str = STATELESS_SINGLE_DECISION_LIMITATION


class Ed25519ApprovalSigner:
    """Signs Level 2 approval packages and decision receipts using `Ed25519ReportSigner`.

    Key management policy:
    - Never hardcodes or logs private keys.
    - Never silently generates an ephemeral signing identity: pass an explicit
      `Ed25519PrivateKey`, load one via `from_env()`, or opt into local development
      only via `create_ephemeral_dev_signer()`.
    """

    def __init__(
        self,
        private_key: Ed25519PrivateKey | None = None,
        *,
        signer_trust: Literal["server_configured", "ephemeral_local_key"] | None = None,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        if private_key is None:
            raise MissingSigningKeyError(
                "No Ed25519 private key supplied. Configure "
                f"{DEFAULT_APPROVAL_SIGNING_ENV_VAR} or call "
                "create_ephemeral_dev_signer() explicitly for local development only."
            )
        self._signer = Ed25519ReportSigner(
            private_key=private_key,
            signer_trust=signer_trust if signer_trust is not None else "server_configured",
            clock=clock,
        )

    @classmethod
    def from_env(
        cls,
        env_var: str = DEFAULT_APPROVAL_SIGNING_ENV_VAR,
        *,
        clock: Callable[[], datetime] = utc_now,
    ) -> Ed25519ApprovalSigner:
        """Load a 32-byte raw Ed25519 seed from `env_var`; fail closed if unset."""
        raw_b64 = os.environ.get(env_var, "").strip()
        if not raw_b64:
            raise MissingSigningKeyError(
                f"Environment variable '{env_var}' is not set; refusing to silently "
                "generate a production signing identity."
            )
        seed = _decode_b64_exact(raw_b64, 32, env_var)
        key = Ed25519PrivateKey.from_private_bytes(seed)
        return cls(private_key=key, signer_trust="server_configured", clock=clock)

    @classmethod
    def try_from_env(
        cls,
        env_var: str = DEFAULT_APPROVAL_SIGNING_ENV_VAR,
        *,
        clock: Callable[[], datetime] = utc_now,
    ) -> Ed25519ApprovalSigner | None:
        """Return a configured signer if `env_var` is set, otherwise `None` (unsigned mode)."""
        raw_b64 = os.environ.get(env_var, "").strip()
        if not raw_b64:
            return None
        seed = _decode_b64_exact(raw_b64, 32, env_var)
        key = Ed25519PrivateKey.from_private_bytes(seed)
        return cls(private_key=key, signer_trust="server_configured", clock=clock)

    @classmethod
    def create_ephemeral_dev_signer(
        cls,
        *,
        clock: Callable[[], datetime] = utc_now,
    ) -> Ed25519ApprovalSigner:
        """Create an ephemeral in-memory signer for LOCAL DEVELOPMENT AND TESTS ONLY."""
        key = Ed25519PrivateKey.generate()
        return cls(private_key=key, signer_trust="ephemeral_local_key", clock=clock)

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(key_id={self.key_id!r}, "
            f"signer_trust={self.signer_trust!r})"
        )

    @property
    def public_key_b64(self) -> str:
        """Base64-encoded raw 32-byte Ed25519 public key safe to share for verification."""
        return self._signer.public_key_b64

    @property
    def key_id(self) -> str:
        """Short SHA-256 fingerprint identifying this signing key."""
        return self._signer.key_id

    @property
    def signer_trust(self) -> Literal["server_configured", "ephemeral_local_key"]:
        return self._signer.signer_trust

    def sign_package(
        self,
        package: ApprovalPackage,
        *,
        include_public_key: bool = True,
    ) -> ApprovalPackageSignature:
        """Sign an exact canonical `ApprovalPackage` after verifying its digest first."""
        _verify_package_invariants_and_digest(package)
        canonical_pkg_hash = canonical_sha256(package.model_dump(mode="json"))
        payload = ApprovalPackageSignaturePayload(
            key_id=self.key_id,
            package_id=package.package_id,
            package_sha256=package.package_sha256,
            package_canonical_sha256=canonical_pkg_hash,
            source_report_id=package.source_report_id,
            source_trace_id=package.source_trace_id,
            source_trace_digest=package.source_trace_digest,
            source_diagnosis_digest=package.source_diagnosis_digest,
            source_investigation_trust=package.source_investigation_trust,
            status=package.status,
            execution_enabled=False,
            created_at=package.created_at,
            expires_at=package.expires_at,
            signed_at=self._signer.now(),
        )
        signature_b64 = self._signer.sign_canonical_json(payload.model_dump(mode="json"))
        return ApprovalPackageSignature(
            payload=payload,
            signature_b64=signature_b64,
            public_key_b64=self.public_key_b64 if include_public_key else None,
            signer_trust=self.signer_trust,
        )

    def sign_decision(
        self,
        decision: ApprovalDecisionRecord,
        package: ApprovalPackage,
        *,
        include_public_key: bool = True,
    ) -> DecisionReceiptSignature:
        """Sign a human decision receipt bound to `package.package_sha256`."""
        _verify_package_invariants_and_digest(package)
        _verify_decision_invariants_and_digest(decision, package)
        canonical_dec_hash = canonical_sha256(decision.model_dump(mode="json"))
        payload = DecisionReceiptSignaturePayload(
            key_id=self.key_id,
            decision_id=decision.decision_id,
            decision_sha256=decision.decision_sha256,
            decision_canonical_sha256=canonical_dec_hash,
            package_id=decision.package_id,
            package_sha256=decision.package_sha256,
            decision=decision.decision,
            approver_identity_trust=decision.approver_identity_trust,
            decided_at=decision.decided_at,
            execution_enabled=False,
            single_decision_enforced=False,
            previous_decision_id=decision.previous_decision_id,
            previous_decision_sha256=decision.previous_decision_sha256,
            signed_at=self._signer.now(),
        )
        signature_b64 = self._signer.sign_canonical_json(payload.model_dump(mode="json"))
        return DecisionReceiptSignature(
            payload=payload,
            signature_b64=signature_b64,
            public_key_b64=self.public_key_b64 if include_public_key else None,
            signer_trust=self.signer_trust,
        )


def _verify_package_invariants_and_digest(package: ApprovalPackage) -> str:
    """Validate read-only invariant and canonical package digest before signing/verifying."""
    if package.execution_enabled is not False:
        raise ValueError("ApprovalPackage execution_enabled must be literally False")
    validate_sha256_hex(package.package_sha256)
    expected = package.compute_package_digest()
    if package.package_sha256 != expected:
        raise ValueError("ApprovalPackage package_sha256 does not match computed digest")
    return expected


def _verify_decision_invariants_and_digest(
    decision: ApprovalDecisionRecord,
    package: ApprovalPackage,
) -> str:
    """Validate decision invariants, digest, and exact binding to `package`."""
    if decision.execution_enabled is not False:
        raise ValueError("ApprovalDecisionRecord execution_enabled must be literally False")
    if decision.single_decision_enforced is not False:
        raise ValueError(
            "ApprovalDecisionRecord single_decision_enforced must be literally False"
        )
    if decision.approver_identity_trust != "self_asserted_demo_actor":
        raise ValueError(
            "ApprovalDecisionRecord approver_identity_trust must remain "
            "'self_asserted_demo_actor'"
        )
    validate_sha256_hex(decision.decision_sha256)
    expected = decision.compute_decision_digest()
    if decision.decision_sha256 != expected:
        raise ValueError("ApprovalDecisionRecord decision_sha256 does not match computed digest")
    if decision.package_id != package.package_id:
        raise ValueError("Decision receipt package_id does not match ApprovalPackage")
    if decision.package_sha256 != package.package_sha256:
        raise ValueError("Decision receipt package_sha256 does not match ApprovalPackage digest")
    return expected


def _resolve_verification_key(
    *,
    key_id: str,
    embedded_public_key_b64: str | None,
    trusted_public_key_b64: str | None,
    trusted_public_keys_by_id: Mapping[str, str] | None,
    require_pinned_key: bool,
) -> tuple[bytes | None, bytes | None, KeyTrustMode | Literal["none"], bool, list[str], str | None]:
    """Resolve verification key bytes and trust status without masking unknown/bad keys."""
    mismatches: list[str] = []
    embedded_raw: bytes | None = None

    if embedded_public_key_b64 is not None and embedded_public_key_b64.strip():
        try:
            embedded_raw = _decode_b64_exact(
                embedded_public_key_b64.strip(),
                32,
                "public_key_b64",
            )
        except ValueError as exc:
            mismatches.append(str(exc))
            return None, None, "none", False, mismatches, "invalid_signature"

    # Case 1: Single caller-pinned public key.
    if trusted_public_key_b64 is not None and trusted_public_key_b64.strip():
        try:
            pinned_raw = _decode_b64_exact(
                trusted_public_key_b64.strip(),
                32,
                "trusted_public_key_b64",
            )
        except ValueError as exc:
            mismatches.append(str(exc))
            return None, embedded_raw, "caller_pinned", True, mismatches, "invalid_signature"
        if embedded_raw is not None and embedded_raw != pinned_raw:
            mismatches.append("Embedded public_key_b64 does not match caller-pinned public key")
        return pinned_raw, embedded_raw, "caller_pinned", True, mismatches, None

    # Case 2: Caller-pinned keyring indexed by key_id.
    if trusted_public_keys_by_id is not None:
        pinned_entry = trusted_public_keys_by_id.get(key_id)
        if pinned_entry is None or not pinned_entry.strip():
            mismatches.append(f"Signing key_id '{key_id}' is not in caller-pinned keyring")
            return None, embedded_raw, "none", False, mismatches, "unknown_signing_key"
        try:
            pinned_raw = _decode_b64_exact(
                pinned_entry.strip(),
                32,
                f"trusted_public_keys_by_id[{key_id}]",
            )
        except ValueError as exc:
            mismatches.append(str(exc))
            return None, embedded_raw, "caller_pinned", True, mismatches, "invalid_signature"
        if embedded_raw is not None and embedded_raw != pinned_raw:
            mismatches.append("Embedded public_key_b64 does not match caller-pinned keyring key")
        return pinned_raw, embedded_raw, "caller_pinned", True, mismatches, None

    # Case 3: No pinned key/keyring provided.
    if embedded_raw is None:
        mismatches.append(
            f"No embedded public_key_b64 and no caller-pinned key supplied for key_id '{key_id}'"
        )
        return None, None, "none", False, mismatches, "unknown_signing_key"

    if require_pinned_key:
        mismatches.append(
            f"Signer key_id '{key_id}' is embedded only and not caller-pinned "
            "(require_pinned_key=True)"
        )
        return (
            None,
            embedded_raw,
            "embedded_untrusted_key",
            False,
            mismatches,
            "unknown_signing_key",
        )

    return embedded_raw, embedded_raw, "embedded_untrusted_key", False, mismatches, None


def verify_approval_package_signature(
    package: ApprovalPackage,
    signature: ApprovalPackageSignature | None,
    *,
    trusted_public_key_b64: str | None = None,
    trusted_public_keys_by_id: Mapping[str, str] | None = None,
    require_pinned_key: bool = False,
) -> ApprovalSignatureVerificationResult:
    """Verify package digest first, then Ed25519 signature and all canonical bindings."""
    if signature is None:
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="missing_signature",
            key_id=None,
            key_trust="none",
            key_pinned=False,
            mismatches=("ApprovalPackage signature is missing",),
            scope=APPROVAL_PACKAGE_SIGNATURE_SCOPE,
        )

    payload = signature.payload
    mismatches: list[str] = []
    bindings_checked: list[str] = []

    # Step 1: Verify package invariants & canonical digest BEFORE signature verification.
    try:
        _verify_package_invariants_and_digest(package)
        bindings_checked.append("package_digest_verified")
    except ValueError as exc:
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="invalid_signature",
            key_id=payload.key_id,
            key_trust="none",
            key_pinned=False,
            bindings_checked=tuple(bindings_checked),
            mismatches=(str(exc),),
            scope=APPROVAL_PACKAGE_SIGNATURE_SCOPE,
        )

    # Step 2: Check domain separation & algorithm invariants.
    if payload.signature_kind != "approval_package":
        mismatches.append(f"Unexpected signature_kind '{payload.signature_kind}'")
    if payload.algorithm != ATTESTATION_ALGORITHM:
        mismatches.append(f"Unsupported signing algorithm '{payload.algorithm}'")
    if payload.execution_enabled is not False:
        mismatches.append("Signed package payload execution_enabled must be False")

    # Step 3: Resolve verification key and check key_id binding.
    verify_key_raw, _, key_trust, key_pinned, key_mismatches, early_status = (
        _resolve_verification_key(
            key_id=payload.key_id,
            embedded_public_key_b64=signature.public_key_b64,
            trusted_public_key_b64=trusted_public_key_b64,
            trusted_public_keys_by_id=trusted_public_keys_by_id,
            require_pinned_key=require_pinned_key,
        )
    )
    mismatches.extend(key_mismatches)
    if early_status is not None or verify_key_raw is None:
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="unknown_signing_key"
            if early_status == "unknown_signing_key"
            else "invalid_signature",
            key_id=payload.key_id,
            key_trust=key_trust,
            key_pinned=key_pinned,
            bindings_checked=tuple(bindings_checked),
            mismatches=tuple(mismatches),
            scope=APPROVAL_PACKAGE_SIGNATURE_SCOPE,
        )

    expected_key_id = compute_key_id(verify_key_raw)
    if payload.key_id != expected_key_id:
        mismatches.append(
            f"Signature key_id '{payload.key_id}' does not match public key fingerprint "
            f"'{expected_key_id}'"
        )
    else:
        bindings_checked.append("key_id_matches_public_key")

    # Step 4: Decode and verify Ed25519 signature.
    try:
        signature_raw = _decode_b64_exact(signature.signature_b64, 64, "signature_b64")
    except ValueError as exc:
        mismatches.append(str(exc))
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="invalid_signature",
            key_id=payload.key_id,
            key_trust=key_trust,
            key_pinned=key_pinned,
            bindings_checked=tuple(bindings_checked),
            mismatches=tuple(mismatches),
            scope=APPROVAL_PACKAGE_SIGNATURE_SCOPE,
        )

    signature_valid = verify_canonical_json_signature(
        verify_key_raw,
        payload.model_dump(mode="json"),
        signature_raw,
    )
    if signature_valid:
        bindings_checked.append("ed25519_signature_valid")
    else:
        mismatches.append("Ed25519 signature verification failed")

    # Step 5: Verify every bound package field & canonical package hash.
    canonical_pkg_hash = canonical_sha256(package.model_dump(mode="json"))
    expected_bindings: list[tuple[str, object, object]] = [
        ("package_id", payload.package_id, package.package_id),
        ("package_sha256", payload.package_sha256, package.package_sha256),
        ("package_canonical_sha256", payload.package_canonical_sha256, canonical_pkg_hash),
        ("source_report_id", payload.source_report_id, package.source_report_id),
        ("source_trace_id", payload.source_trace_id, package.source_trace_id),
        ("source_trace_digest", payload.source_trace_digest, package.source_trace_digest),
        (
            "source_diagnosis_digest",
            payload.source_diagnosis_digest,
            package.source_diagnosis_digest,
        ),
        (
            "source_investigation_trust",
            payload.source_investigation_trust,
            package.source_investigation_trust,
        ),
        ("status", payload.status, package.status),
        ("created_at", payload.created_at, package.created_at),
        ("expires_at", payload.expires_at, package.expires_at),
    ]
    for field_name, signed_value, actual_value in expected_bindings:
        if signed_value != actual_value:
            mismatches.append(f"{field_name} mismatch")
        else:
            bindings_checked.append(f"{field_name}_matches")

    is_valid = signature_valid and not mismatches
    status: SignatureVerificationStatus
    if not is_valid:
        status = "invalid_signature"
    elif key_pinned:
        status = "valid_caller_pinned"
    else:
        status = "valid_embedded_untrusted_key"

    return ApprovalSignatureVerificationResult(
        valid=is_valid,
        signature_valid=signature_valid,
        status=status,
        key_id=payload.key_id,
        key_trust=key_trust,
        key_pinned=key_pinned,
        bindings_checked=tuple(bindings_checked),
        mismatches=tuple(mismatches),
        scope=APPROVAL_PACKAGE_SIGNATURE_SCOPE,
    )


def verify_decision_receipt_signature(
    decision: ApprovalDecisionRecord,
    package: ApprovalPackage,
    signature: DecisionReceiptSignature | None,
    *,
    trusted_public_key_b64: str | None = None,
    trusted_public_keys_by_id: Mapping[str, str] | None = None,
    require_pinned_key: bool = False,
) -> ApprovalSignatureVerificationResult:
    """Verify package digest, decision binding, and Ed25519 receipt signature."""
    if signature is None:
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="missing_signature",
            key_id=None,
            key_trust="none",
            key_pinned=False,
            mismatches=("Decision receipt signature is missing",),
            scope=DECISION_RECEIPT_SIGNATURE_SCOPE,
        )

    payload = signature.payload
    mismatches: list[str] = []
    bindings_checked: list[str] = []

    # Step 1: Verify package and decision digests + package binding BEFORE crypto check.
    try:
        _verify_package_invariants_and_digest(package)
        bindings_checked.append("package_digest_verified")
        _verify_decision_invariants_and_digest(decision, package)
        bindings_checked.append("decision_digest_and_package_binding_verified")
    except ValueError as exc:
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="invalid_signature",
            key_id=payload.key_id,
            key_trust="none",
            key_pinned=False,
            bindings_checked=tuple(bindings_checked),
            mismatches=(str(exc),),
            scope=DECISION_RECEIPT_SIGNATURE_SCOPE,
        )

    # Step 2: Check domain separation & safety invariants.
    if payload.signature_kind != "approval_decision_receipt":
        mismatches.append(f"Unexpected signature_kind '{payload.signature_kind}'")
    if payload.algorithm != ATTESTATION_ALGORITHM:
        mismatches.append(f"Unsupported signing algorithm '{payload.algorithm}'")
    if payload.execution_enabled is not False:
        mismatches.append("Decision receipt payload execution_enabled must be False")
    if payload.single_decision_enforced is not False:
        mismatches.append("Decision receipt payload single_decision_enforced must be False")
    if payload.approver_identity_trust != "self_asserted_demo_actor":
        mismatches.append(
            "Decision receipt payload approver_identity_trust must remain "
            "'self_asserted_demo_actor'"
        )

    # Step 3: Resolve verification key and check key_id binding.
    verify_key_raw, _, key_trust, key_pinned, key_mismatches, early_status = (
        _resolve_verification_key(
            key_id=payload.key_id,
            embedded_public_key_b64=signature.public_key_b64,
            trusted_public_key_b64=trusted_public_key_b64,
            trusted_public_keys_by_id=trusted_public_keys_by_id,
            require_pinned_key=require_pinned_key,
        )
    )
    mismatches.extend(key_mismatches)
    if early_status is not None or verify_key_raw is None:
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="unknown_signing_key"
            if early_status == "unknown_signing_key"
            else "invalid_signature",
            key_id=payload.key_id,
            key_trust=key_trust,
            key_pinned=key_pinned,
            bindings_checked=tuple(bindings_checked),
            mismatches=tuple(mismatches),
            scope=DECISION_RECEIPT_SIGNATURE_SCOPE,
        )

    expected_key_id = compute_key_id(verify_key_raw)
    if payload.key_id != expected_key_id:
        mismatches.append(
            f"Signature key_id '{payload.key_id}' does not match public key fingerprint "
            f"'{expected_key_id}'"
        )
    else:
        bindings_checked.append("key_id_matches_public_key")

    # Step 4: Decode and verify Ed25519 signature.
    try:
        signature_raw = _decode_b64_exact(signature.signature_b64, 64, "signature_b64")
    except ValueError as exc:
        mismatches.append(str(exc))
        return ApprovalSignatureVerificationResult(
            valid=False,
            signature_valid=False,
            status="invalid_signature",
            key_id=payload.key_id,
            key_trust=key_trust,
            key_pinned=key_pinned,
            bindings_checked=tuple(bindings_checked),
            mismatches=tuple(mismatches),
            scope=DECISION_RECEIPT_SIGNATURE_SCOPE,
        )

    signature_valid = verify_canonical_json_signature(
        verify_key_raw,
        payload.model_dump(mode="json"),
        signature_raw,
    )
    if signature_valid:
        bindings_checked.append("ed25519_signature_valid")
    else:
        mismatches.append("Ed25519 signature verification failed")

    # Step 5: Verify every bound receipt field & canonical decision hash.
    canonical_dec_hash = canonical_sha256(decision.model_dump(mode="json"))
    expected_bindings: list[tuple[str, object, object]] = [
        ("decision_id", payload.decision_id, decision.decision_id),
        ("decision_sha256", payload.decision_sha256, decision.decision_sha256),
        ("decision_canonical_sha256", payload.decision_canonical_sha256, canonical_dec_hash),
        ("package_id", payload.package_id, package.package_id),
        ("package_sha256", payload.package_sha256, package.package_sha256),
        ("decision", payload.decision, decision.decision),
        ("approver_identity_trust", payload.approver_identity_trust, "self_asserted_demo_actor"),
        ("decided_at", payload.decided_at, decision.decided_at),
        ("previous_decision_id", payload.previous_decision_id, decision.previous_decision_id),
        (
            "previous_decision_sha256",
            payload.previous_decision_sha256,
            decision.previous_decision_sha256,
        ),
    ]
    for field_name, signed_value, actual_value in expected_bindings:
        if signed_value != actual_value:
            mismatches.append(f"{field_name} mismatch")
        else:
            bindings_checked.append(f"{field_name}_matches")

    is_valid = signature_valid and not mismatches
    status: SignatureVerificationStatus
    if not is_valid:
        status = "invalid_signature"
    elif key_pinned:
        status = "valid_caller_pinned"
    else:
        status = "valid_embedded_untrusted_key"

    return ApprovalSignatureVerificationResult(
        valid=is_valid,
        signature_valid=signature_valid,
        status=status,
        key_id=payload.key_id,
        key_trust=key_trust,
        key_pinned=key_pinned,
        bindings_checked=tuple(bindings_checked),
        mismatches=tuple(mismatches),
        scope=DECISION_RECEIPT_SIGNATURE_SCOPE,
    )


def verify_decision_chain_signatures(
    package: ApprovalPackage,
    decisions: Sequence[ApprovalDecisionRecord],
    signatures: Sequence[DecisionReceiptSignature | None],
    *,
    trusted_public_key_b64: str | None = None,
    trusted_public_keys_by_id: Mapping[str, str] | None = None,
    require_pinned_key: bool = False,
) -> DecisionChainVerificationResult:
    """Verify hash linkage and Ed25519 signatures across a chained list of decisions."""
    mismatches: list[str] = []
    chain_links_valid = True

    if len(decisions) != len(signatures):
        return DecisionChainVerificationResult(
            valid=False,
            chain_links_valid=False,
            all_signatures_valid=False,
            mismatches=(
                f"Decision count ({len(decisions)}) does not match signature count "
                f"({len(signatures)})",
            ),
        )

    try:
        _verify_package_invariants_and_digest(package)
    except ValueError as exc:
        return DecisionChainVerificationResult(
            valid=False,
            chain_links_valid=False,
            all_signatures_valid=False,
            mismatches=(str(exc),),
        )

    seen_ids: set[str] = set()
    results: list[ApprovalSignatureVerificationResult] = []
    all_sigs_valid = True

    for idx, (decision, sig) in enumerate(zip(decisions, signatures, strict=True)):
        if decision.decision_id in seen_ids:
            chain_links_valid = False
            mismatches.append(f"Duplicate decision_id '{decision.decision_id}' in chain")
        seen_ids.add(decision.decision_id)

        if idx == 0:
            if (
                decision.previous_decision_id is not None
                or decision.previous_decision_sha256 is not None
            ):
                chain_links_valid = False
                mismatches.append(
                    "First decision in chain must not reference a previous decision"
                )
        else:
            prev = decisions[idx - 1]
            if decision.previous_decision_id != prev.decision_id:
                chain_links_valid = False
                mismatches.append(
                    f"Decision '{decision.decision_id}' previous_decision_id mismatch"
                )
            if decision.previous_decision_sha256 != prev.decision_sha256:
                chain_links_valid = False
                mismatches.append(
                    f"Decision '{decision.decision_id}' previous_decision_sha256 mismatch"
                )

        res = verify_decision_receipt_signature(
            decision,
            package,
            sig,
            trusted_public_key_b64=trusted_public_key_b64,
            trusted_public_keys_by_id=trusted_public_keys_by_id,
            require_pinned_key=require_pinned_key,
        )
        results.append(res)
        if not res.valid:
            all_sigs_valid = False
            mismatches.append(
                f"Decision '{decision.decision_id}' signature invalid ({res.status})"
            )

    return DecisionChainVerificationResult(
        valid=chain_links_valid and all_sigs_valid and not mismatches,
        chain_links_valid=chain_links_valid,
        all_signatures_valid=all_sigs_valid,
        decision_results=tuple(results),
        mismatches=tuple(mismatches),
    )


def verify_approval_bundle_signatures(
    bundle: ApprovalPackageBundle,
    package_signature: ApprovalPackageSignature | None,
    decision_signatures: Sequence[DecisionReceiptSignature | None],
    *,
    trusted_public_key_b64: str | None = None,
    trusted_public_keys_by_id: Mapping[str, str] | None = None,
    require_pinned_key: bool = False,
) -> BundleVerificationResult:
    """Verify package signature, decision chain signatures, and audit event hashes."""
    pkg_res = verify_approval_package_signature(
        bundle.package,
        package_signature,
        trusted_public_key_b64=trusted_public_key_b64,
        trusted_public_keys_by_id=trusted_public_keys_by_id,
        require_pinned_key=require_pinned_key,
    )
    chain_res = verify_decision_chain_signatures(
        bundle.package,
        bundle.decisions,
        decision_signatures,
        trusted_public_key_b64=trusted_public_key_b64,
        trusted_public_keys_by_id=trusted_public_keys_by_id,
        require_pinned_key=require_pinned_key,
    )

    mismatches: list[str] = []
    audit_valid = True
    seen_event_ids: set[str] = set()
    prev_seq: int | None = None
    for idx, event in enumerate(bundle.audit_events):
        if event.event_id in seen_event_ids:
            audit_valid = False
            mismatches.append(f"Duplicate audit event_id '{event.event_id}'")
        seen_event_ids.add(event.event_id)
        if prev_seq is not None and event.sequence <= prev_seq:
            audit_valid = False
            mismatches.append(f"Audit event '{event.event_id}' sequence is not increasing")
        prev_seq = event.sequence
        if event.package_id != bundle.package.package_id:
            audit_valid = False
            mismatches.append(f"Audit event '{event.event_id}' package_id mismatch")
        if event.package_sha256 != bundle.package.package_sha256:
            audit_valid = False
            mismatches.append(f"Audit event '{event.event_id}' package_sha256 mismatch")
        if event.event_sha256 != event.compute_event_digest():
            audit_valid = False
            mismatches.append(f"Audit event '{event.event_id}' event_sha256 mismatch")
        if (
            idx > 0
            and event.previous_event_sha256 is not None
            and event.previous_event_sha256 != bundle.audit_events[idx - 1].event_sha256
        ):
            audit_valid = False
            mismatches.append(
                f"Audit event '{event.event_id}' previous_event_sha256 mismatch"
            )

    mismatches.extend(pkg_res.mismatches)
    mismatches.extend(chain_res.mismatches)

    return BundleVerificationResult(
        valid=pkg_res.valid and chain_res.valid and audit_valid,
        package_verification=pkg_res,
        decision_chain_verification=chain_res,
        audit_events_valid=audit_valid,
        mismatches=tuple(mismatches),
    )
