"""Security utilities for secret redaction and untrusted data handling."""

from trinity.security.redaction import (
    DEFAULT_SECRET_PATTERNS,
    DEFAULT_SENSITIVE_KEY_NAMES,
    DEFAULT_SENSITIVE_KEY_SUFFIXES,
    RedactionEvent,
    RedactionResult,
    SecretPattern,
    SecretRedactor,
    sanitize_untrusted_text,
    wrap_untrusted_data,
)
from trinity.security.signing import (
    ATTESTATION_ALGORITHM,
    ATTESTATION_SCHEMA_VERSION,
    ATTESTATION_SCOPE,
    AttestationPayload,
    AttestationVerificationResult,
    Ed25519ReportSigner,
    KeyTrustMode,
    ReportAttestation,
    compute_key_id,
    compute_outcome_digests,
    verify_report_attestation,
)

__all__ = [
    "ATTESTATION_ALGORITHM",
    "ATTESTATION_SCHEMA_VERSION",
    "ATTESTATION_SCOPE",
    "DEFAULT_SECRET_PATTERNS",
    "DEFAULT_SENSITIVE_KEY_NAMES",
    "DEFAULT_SENSITIVE_KEY_SUFFIXES",
    "AttestationPayload",
    "AttestationVerificationResult",
    "Ed25519ReportSigner",
    "KeyTrustMode",
    "RedactionEvent",
    "RedactionResult",
    "ReportAttestation",
    "SecretPattern",
    "SecretRedactor",
    "compute_key_id",
    "compute_outcome_digests",
    "sanitize_untrusted_text",
    "verify_report_attestation",
    "wrap_untrusted_data",
]
