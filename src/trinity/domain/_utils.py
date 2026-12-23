"""Shared domain helpers for UTC timestamps and canonical hashing."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, datetime
from typing import Annotated, Any

from pydantic import AfterValidator

_SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}$")


def utc_now() -> datetime:
    """Return the current timezone-aware UTC timestamp."""
    return datetime.now(tz=UTC)


def ensure_utc(value: datetime) -> datetime:
    """Validate that a datetime is timezone-aware and normalize it to UTC."""
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timestamp must be timezone-aware (UTC recommended)")
    return value.astimezone(UTC)


def validate_sha256_hex(value: str) -> str:
    """Validate that a string is a 64-character lowercase SHA-256 hex digest."""
    if not _SHA256_HEX_RE.match(value):
        raise ValueError("Expected a 64-character lowercase hexadecimal SHA-256 digest")
    return value


def canonical_json(data: Any) -> str:
    """Serialize data deterministically to canonical UTF-8 JSON text."""
    return json.dumps(
        data,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    )


def canonical_sha256(data: Any) -> str:
    """Compute a deterministic SHA-256 hex digest over canonical JSON."""
    payload = canonical_json(data)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


UtcDatetime = Annotated[datetime, AfterValidator(ensure_utc)]
Sha256Hex = Annotated[str, AfterValidator(validate_sha256_hex)]
