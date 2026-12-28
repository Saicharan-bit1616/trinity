"""Ed25519 cryptographic signing and independent verification for TRACEFORGE reports.

A plain SHA-256 hash (`reproducibility_digest`) checks consistency only: anyone who
edits both a report and trace can recompute matching hashes. This module binds the
entire semantic investigation outcome—diagnosis, root-cause claim, confidence,
supporting/contradicting evidence IDs, full evidence ledger entries (including
summaries, metadata, and provenance), hypotheses, counterfactual checks, causal
timeline, blast radius, and trace digest—under an Ed25519 signature.

Signature validity proves integrity under the signing key (`key_id`). Trusted signer
identity still requires verifying `public_key_b64` against an out-of-band pinned
public key (`key_trust="caller_pinned"`).
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import os
from collections.abc import Callable, Mapping
from datetime import datetime
from typing import Any, Literal

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from pydantic import BaseModel, ConfigDict, Field

from trinity.domain._utils import (
    Sha256Hex,
    UtcDatetime,
    canonical_json,
    canonical_sha256,
    ensure_utc,
    utc_now,
)
from trinity.domain.analysis import InvestigationOutcome

ATTESTATION_SCHEMA_VERSION = "1.0.0"
ATTESTATION_ALGORITHM: Literal["Ed25519"] = "Ed25519"
ATTESTATION_SCOPE = (
    "Ed25519 signature binds signal, full diagnosis (status, summary, root_cause_statement, "
    "confidence, evidence references), hypotheses, full evidence entries (summary, content, "
    "provenance, metadata, redaction flags), counterfactuals, causal timeline, blast radius, "
    "termination_reason, and trace_digest. Does not authenticate unpinned keys without "
    "out-of-band public-key pinning."
)

KeyTrustMode = Literal[
    "caller_pinned",
    "server_configured",
    "ephemeral_local_key",
    "embedded_untrusted_key",
]


def _raw_public_key_bytes(public_key: Ed25519PublicKey) -> bytes:
    return public_key.public_bytes(encoding=Encoding.Raw, format=PublicFormat.Raw)


def compute_key_id(public_key_raw: bytes) -> str:
    """Return a stable 16-hex-char fingerprint for a raw 32-byte Ed25519 public key."""
    return hashlib.sha256(public_key_raw).hexdigest()[:16]


class AttestationPayload(BaseModel):
    """Canonical digest bindings signed with Ed25519."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: str = Field(default=ATTESTATION_SCHEMA_VERSION, min_length=1)
    algorithm: Literal["Ed25519"] = ATTESTATION_ALGORITHM
    key_id: str = Field(min_length=16, max_length=64)
    report_id: str = Field(min_length=1)
    trace_id: str = Field(min_length=1)
    trace_digest: Sha256Hex
    signal_sha256: Sha256Hex
    diagnosis_sha256: Sha256Hex
    hypotheses_sha256: Sha256Hex
    evidence_entries_sha256: Sha256Hex
    counterfactuals_sha256: Sha256Hex
    timeline_sha256: Sha256Hex
    blast_radius_sha256: Sha256Hex
    termination_reason: str = Field(min_length=1)
    signed_at: UtcDatetime


class ReportAttestation(BaseModel):
    """Signed attestation envelope attached to an `InvestigationOutcome`."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    payload: AttestationPayload
    signature_b64: str = Field(min_length=1)
    public_key_b64: str = Field(min_length=1)
    signer_trust: Literal["server_configured", "ephemeral_local_key"] = "ephemeral_local_key"
    scope: str = ATTESTATION_SCOPE


class AttestationVerificationResult(BaseModel):
    """Independent verification outcome for a signed `ReportAttestation`."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    valid: bool
    signature_valid: bool
    bindings_checked: tuple[str, ...] = ()
    mismatches: tuple[str, ...] = ()
    key_id: str
    key_trust: KeyTrustMode
    scope: str = ATTESTATION_SCOPE


def compute_outcome_digests(outcome: InvestigationOutcome) -> dict[str, str]:
    """Compute canonical SHA-256 digests over every semantic component of an outcome."""
    report = outcome.report
    return {
        "trace_digest": outcome.trace.compute_digest(),
        "signal_sha256": canonical_sha256(report.signal.model_dump(mode="json")),
        "diagnosis_sha256": canonical_sha256(report.diagnosis.model_dump(mode="json")),
        "hypotheses_sha256": canonical_sha256(
            [h.model_dump(mode="json") for h in report.hypotheses]
        ),
        "evidence_entries_sha256": canonical_sha256(
            [ev.model_dump(mode="json") for ev in report.evidence]
        ),
        "counterfactuals_sha256": canonical_sha256(
            [cf.model_dump(mode="json") for cf in outcome.counterfactuals]
        ),
        "timeline_sha256": canonical_sha256(
            [ev.model_dump(mode="json") for ev in outcome.timeline]
        ),
        "blast_radius_sha256": canonical_sha256(outcome.blast_radius.model_dump(mode="json")),
    }


def _decode_b64_exact(value: str, expected_len: int, label: str) -> bytes:
    try:
        decoded = base64.b64decode(value.encode("ascii"), validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError(f"Invalid base64 encoding for {label}") from exc
    if len(decoded) != expected_len:
        raise ValueError(f"Expected {expected_len} bytes for {label}, got {len(decoded)}")
    return decoded


def verify_canonical_json_signature(
    public_key_raw: bytes,
    data: Mapping[str, Any],
    signature_raw: bytes,
) -> bool:
    """Verify a raw 64-byte Ed25519 signature over canonical UTF-8 JSON bytes."""
    message_bytes = canonical_json(data).encode("utf-8")
    try:
        Ed25519PublicKey.from_public_bytes(public_key_raw).verify(signature_raw, message_bytes)
        return True
    except InvalidSignature:
        return False


class Ed25519ReportSigner:
    """Signs full investigation outcomes using an Ed25519 private key."""

    def __init__(
        self,
        private_key: Ed25519PrivateKey | None = None,
        *,
        signer_trust: Literal["server_configured", "ephemeral_local_key"] | None = None,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        if private_key is None:
            self._private_key = Ed25519PrivateKey.generate()
            self._signer_trust: Literal["server_configured", "ephemeral_local_key"] = (
                signer_trust if signer_trust is not None else "ephemeral_local_key"
            )
        else:
            self._private_key = private_key
            self._signer_trust = signer_trust if signer_trust is not None else "server_configured"
        self._public_key_raw = _raw_public_key_bytes(self._private_key.public_key())
        self._public_key_b64 = base64.b64encode(self._public_key_raw).decode("ascii")
        self._key_id = compute_key_id(self._public_key_raw)
        self._clock = clock

    @classmethod
    def from_env(
        cls,
        env_var: str = "TRINITY_SIGNING_PRIVATE_KEY_B64",
        *,
        clock: Callable[[], datetime] = utc_now,
    ) -> Ed25519ReportSigner:
        """Load a 32-byte raw Ed25519 seed from `env_var`, or generate an ephemeral key."""
        raw_b64 = os.environ.get(env_var, "").strip()
        if not raw_b64:
            return cls(private_key=None, signer_trust="ephemeral_local_key", clock=clock)
        seed = _decode_b64_exact(raw_b64, 32, env_var)
        key = Ed25519PrivateKey.from_private_bytes(seed)
        return cls(private_key=key, signer_trust="server_configured", clock=clock)

    @property
    def public_key_b64(self) -> str:
        """Base64-encoded raw 32-byte Ed25519 public key safe to share for verification."""
        return self._public_key_b64

    @property
    def key_id(self) -> str:
        """Short SHA-256 fingerprint identifying this signing key."""
        return self._key_id

    @property
    def signer_trust(self) -> Literal["server_configured", "ephemeral_local_key"]:
        return self._signer_trust

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(key_id={self._key_id!r}, "
            f"signer_trust={self._signer_trust!r})"
        )

    def now(self) -> datetime:
        """Return the signer's normalized UTC timestamp."""
        return ensure_utc(self._clock())

    def sign_canonical_json(self, data: Mapping[str, Any]) -> str:
        """Sign canonical UTF-8 JSON bytes and return base64-encoded 64-byte Ed25519 signature."""
        message_bytes = canonical_json(data).encode("utf-8")
        signature = self._private_key.sign(message_bytes)
        return base64.b64encode(signature).decode("ascii")

    def sign(self, outcome: InvestigationOutcome) -> ReportAttestation:
        """Compute canonical outcome digests and sign them with Ed25519."""
        digests = compute_outcome_digests(outcome)
        payload = AttestationPayload(
            key_id=self._key_id,
            report_id=outcome.report.report_id,
            trace_id=outcome.report.trace_id,
            trace_digest=digests["trace_digest"],
            signal_sha256=digests["signal_sha256"],
            diagnosis_sha256=digests["diagnosis_sha256"],
            hypotheses_sha256=digests["hypotheses_sha256"],
            evidence_entries_sha256=digests["evidence_entries_sha256"],
            counterfactuals_sha256=digests["counterfactuals_sha256"],
            timeline_sha256=digests["timeline_sha256"],
            blast_radius_sha256=digests["blast_radius_sha256"],
            termination_reason=outcome.termination_reason.value,
            signed_at=self.now(),
        )
        signature_b64 = self.sign_canonical_json(payload.model_dump(mode="json"))
        return ReportAttestation(
            payload=payload,
            signature_b64=signature_b64,
            public_key_b64=self._public_key_b64,
            signer_trust=self._signer_trust,
        )


def verify_report_attestation(
    outcome: InvestigationOutcome,
    attestation: ReportAttestation,
    *,
    trusted_public_key_b64: str | None = None,
) -> AttestationVerificationResult:
    """Verify Ed25519 signature and every bound semantic digest against `outcome`."""
    payload = attestation.payload
    mismatches: list[str] = []
    bindings_checked: list[str] = []
    signature_valid = False

    if trusted_public_key_b64 is not None and trusted_public_key_b64.strip():
        key_trust: KeyTrustMode = "caller_pinned"
        verify_key_b64 = trusted_public_key_b64.strip()
    else:
        key_trust = "embedded_untrusted_key"
        verify_key_b64 = attestation.public_key_b64

    try:
        embedded_key_raw = _decode_b64_exact(attestation.public_key_b64, 32, "public_key_b64")
        verify_key_raw = _decode_b64_exact(verify_key_b64, 32, "trusted_public_key_b64")
        signature_raw = _decode_b64_exact(attestation.signature_b64, 64, "signature_b64")
    except ValueError as exc:
        mismatches.append(str(exc))
        return AttestationVerificationResult(
            valid=False,
            signature_valid=False,
            bindings_checked=tuple(bindings_checked),
            mismatches=tuple(mismatches),
            key_id=payload.key_id,
            key_trust=key_trust,
        )

    expected_key_id = compute_key_id(verify_key_raw)
    if key_trust == "caller_pinned" and verify_key_raw != embedded_key_raw:
        mismatches.append("Attestation public_key_b64 does not match caller-pinned public key")
    if payload.key_id != expected_key_id:
        mismatches.append(
            f"Attestation key_id '{payload.key_id}' does not match public key fingerprint "
            f"'{expected_key_id}'"
        )
    else:
        bindings_checked.append("key_id_matches_public_key")

    if verify_canonical_json_signature(
        verify_key_raw,
        payload.model_dump(mode="json"),
        signature_raw,
    ):
        signature_valid = True
        bindings_checked.append("ed25519_signature_valid")
    else:
        mismatches.append("Ed25519 signature verification failed")

    # Verify structural identifiers & every canonical content digest.
    if payload.report_id != outcome.report.report_id:
        mismatches.append("report_id mismatch")
    else:
        bindings_checked.append("report_id_matches")

    if payload.trace_id != outcome.report.trace_id or payload.trace_id != outcome.trace.trace_id:
        mismatches.append("trace_id mismatch between attestation, report, and trace")
    else:
        bindings_checked.append("trace_id_matches")

    if payload.termination_reason != outcome.termination_reason.value:
        mismatches.append("termination_reason mismatch")
    else:
        bindings_checked.append("termination_reason_matches")

    actual_digests = compute_outcome_digests(outcome)
    for field_name, actual_hash in actual_digests.items():
        expected_hash = getattr(payload, field_name)
        if expected_hash != actual_hash:
            mismatches.append(f"{field_name} mismatch")
        else:
            bindings_checked.append(f"{field_name}_matches")

    if outcome.report.reproducibility_digest != actual_digests["trace_digest"]:
        mismatches.append("report.reproducibility_digest does not match recomputed trace_digest")
    else:
        bindings_checked.append("report_reproducibility_digest_matches")

    return AttestationVerificationResult(
        valid=signature_valid and not mismatches,
        signature_valid=signature_valid,
        bindings_checked=tuple(bindings_checked),
        mismatches=tuple(mismatches),
        key_id=payload.key_id,
        key_trust=key_trust,
    )
