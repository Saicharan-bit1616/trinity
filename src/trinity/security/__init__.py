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

__all__ = [
    "DEFAULT_SECRET_PATTERNS",
    "DEFAULT_SENSITIVE_KEY_NAMES",
    "DEFAULT_SENSITIVE_KEY_SUFFIXES",
    "RedactionEvent",
    "RedactionResult",
    "SecretPattern",
    "SecretRedactor",
    "sanitize_untrusted_text",
    "wrap_untrusted_data",
]
