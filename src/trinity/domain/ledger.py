"""Append-only evidence ledger with provenance, redaction, and integrity checks."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from datetime import datetime
from typing import Any

from trinity.domain._utils import canonical_sha256, ensure_utc, utc_now
from trinity.domain.models import (
    Evidence,
    Provenance,
    SourceKind,
    SourceReference,
    TrustLevel,
)
from trinity.security.redaction import SecretRedactor


class LedgerError(Exception):
    """Base error for evidence ledger operations."""


class DuplicateEvidenceError(LedgerError):
    """Raised when attempting to insert an evidence ID that already exists."""


class MissingEvidenceError(LedgerError):
    """Raised when one or more cited evidence IDs do not exist in the ledger."""


class EvidenceIntegrityError(LedgerError):
    """Raised when stored evidence fails canonical content hash verification."""


class EvidenceLedger:
    """Immutable-append ledger guaranteeing unique IDs, provenance, and redaction.

    Retrieved external content is always redacted prior to storage and defaults
    to `TrustLevel.UNTRUSTED` so downstream reasoning never treats logs or
    source artifacts as instructions.
    """

    def __init__(
        self,
        *,
        ledger_id: str = "ledger-default",
        id_prefix: str = "ev",
        redactor: SecretRedactor | None = None,
        clock: Callable[[], datetime] = utc_now,
        record_raw_hash: bool = False,
    ) -> None:
        if not ledger_id.strip():
            raise ValueError("ledger_id must be non-empty")
        if not id_prefix.strip():
            raise ValueError("id_prefix must be non-empty")

        self._ledger_id = ledger_id
        self._id_prefix = id_prefix
        self._redactor = redactor if redactor is not None else SecretRedactor()
        self._clock = clock
        self._record_raw_hash = record_raw_hash
        self._entries: dict[str, Evidence] = {}
        self._entry_seals: dict[str, str] = {}
        self._order: list[str] = []

    @property
    def ledger_id(self) -> str:
        """Identifier for this ledger instance."""
        return self._ledger_id

    def __len__(self) -> int:
        return len(self._order)

    def __contains__(self, evidence_id: object) -> bool:
        return isinstance(evidence_id, str) and evidence_id in self._entries

    def record(
        self,
        *,
        summary: str,
        content: str | dict[str, Any],
        source: SourceReference,
        connector_name: str,
        observed_at: datetime | None = None,
        trust_level: TrustLevel = TrustLevel.UNTRUSTED,
        tags: Iterable[str] = (),
        metadata: dict[str, Any] | None = None,
        retrieval_query_hash: str | None = None,
        evidence_id: str | None = None,
    ) -> Evidence:
        """Redact, hash, assign provenance, and append a new evidence record."""
        recorded_at = ensure_utc(self._clock())
        raw_sha256 = canonical_sha256(content) if self._record_raw_hash else None

        summary_res = self._redactor.redact_text(summary, field_path="$.summary")
        content_res = self._redactor.redact_data(content, field_path="$.content")
        location_res = self._redactor.redact_text(source.location, field_path="$.source.location")
        metadata_res = self._redactor.redact_data(metadata or {}, field_path="$.metadata")

        all_events = (
            *summary_res.events,
            *content_res.events,
            *location_res.events,
            *metadata_res.events,
        )
        redaction_applied = bool(all_events)
        redaction_count = sum(event.count for event in all_events)
        redaction_pattern_names = tuple(dict.fromkeys(event.pattern_name for event in all_events))

        sanitized_source = source.model_copy(update={"location": str(location_res.value)})
        redacted_content: str | dict[str, Any] = content_res.value
        content_sha256 = canonical_sha256(redacted_content)

        next_seq = len(self._order) + 1
        if evidence_id is not None:
            if not evidence_id.strip():
                raise ValueError("evidence_id must not be empty or whitespace-only")
            if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in evidence_id):
                raise ValueError("evidence_id must not contain control characters")
            assigned_id = evidence_id
        else:
            assigned_id = f"{self._id_prefix}-{next_seq:06d}-{content_sha256[:8]}"
        if assigned_id in self._entries:
            raise DuplicateEvidenceError(f"Evidence ID already exists: {assigned_id}")

        provenance = Provenance(
            connector_name=connector_name,
            source=sanitized_source,
            collected_at=recorded_at,
            read_only=True,
            trust_level=trust_level,
            redacted=redaction_applied,
            redaction_count=redaction_count,
            retrieval_query_hash=retrieval_query_hash,
            raw_sha256=raw_sha256,
        )

        entry = Evidence(
            evidence_id=assigned_id,
            summary=str(summary_res.value),
            content=redacted_content,
            observed_at=ensure_utc(observed_at) if observed_at is not None else None,
            recorded_at=recorded_at,
            provenance=provenance,
            content_sha256=content_sha256,
            trust_level=trust_level,
            tags=tuple(dict.fromkeys(tags)),
            redaction_applied=redaction_applied,
            redaction_events=redaction_pattern_names,
            metadata=metadata_res.value,
        )

        stored = entry.model_copy(deep=True)
        self._entries[stored.evidence_id] = stored
        self._entry_seals[stored.evidence_id] = self._compute_entry_seal(stored)
        self._order.append(stored.evidence_id)
        return stored.model_copy(deep=True)

    def append_existing(self, evidence: Evidence) -> Evidence:
        """Append a pre-built validated Evidence record if its hash and ID are valid."""
        if not evidence.evidence_id.strip():
            raise ValueError("evidence_id must not be empty or whitespace-only")
        if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in evidence.evidence_id):
            raise ValueError("evidence_id must not contain control characters")
        if evidence.evidence_id in self._entries:
            raise DuplicateEvidenceError(f"Evidence ID already exists: {evidence.evidence_id}")
        computed = canonical_sha256(evidence.content)
        if computed != evidence.content_sha256:
            raise EvidenceIntegrityError(
                f"Content hash mismatch for evidence '{evidence.evidence_id}'"
            )
        stored = evidence.model_copy(deep=True)
        self._entries[stored.evidence_id] = stored
        self._entry_seals[stored.evidence_id] = self._compute_entry_seal(stored)
        self._order.append(stored.evidence_id)
        return stored.model_copy(deep=True)

    @staticmethod
    def _compute_entry_seal(evidence: Evidence) -> str:
        return canonical_sha256(evidence.model_dump(mode="json"))

    def get(self, evidence_id: str) -> Evidence | None:
        """Retrieve a defensive copy of an evidence record by ID, or None if absent."""
        entry = self._entries.get(evidence_id)
        return entry.model_copy(deep=True) if entry is not None else None

    def require(self, evidence_id: str) -> Evidence:
        """Retrieve a defensive copy of an evidence record by ID or raise MissingEvidenceError."""
        entry = self._entries.get(evidence_id)
        if entry is None:
            raise MissingEvidenceError(f"Evidence ID not found in ledger: {evidence_id}")
        return entry.model_copy(deep=True)

    def require_all(self, evidence_ids: Iterable[str]) -> tuple[Evidence, ...]:
        """Validate that all cited IDs exist and return defensive copies in requested order."""
        requested = tuple(evidence_ids)
        missing = sorted({eid for eid in requested if eid not in self._entries})
        if missing:
            raise MissingEvidenceError(f"Evidence IDs not found in ledger: {missing}")
        return tuple(self._entries[eid].model_copy(deep=True) for eid in requested)

    def exists(self, evidence_id: str) -> bool:
        """Return True if an evidence record exists in the ledger."""
        return evidence_id in self._entries

    def all(self) -> tuple[Evidence, ...]:
        """Return defensive copies of all evidence entries in append order."""
        return tuple(self._entries[eid].model_copy(deep=True) for eid in self._order)

    def filter(
        self,
        *,
        source_kind: SourceKind | None = None,
        connector_name: str | None = None,
        tag: str | None = None,
        time_start: datetime | None = None,
        time_end: datetime | None = None,
    ) -> tuple[Evidence, ...]:
        """Return defensive copies of evidence entries matching all supplied read-only filters."""
        start_utc = ensure_utc(time_start) if time_start is not None else None
        end_utc = ensure_utc(time_end) if time_end is not None else None

        matches: list[Evidence] = []
        for eid in self._order:
            item = self._entries[eid]
            if source_kind is not None and item.provenance.source.source_kind != source_kind:
                continue
            if connector_name is not None and item.provenance.connector_name != connector_name:
                continue
            if tag is not None and tag not in item.tags:
                continue
            if start_utc is not None or end_utc is not None:
                ref_time = item.observed_at or item.recorded_at
                if start_utc is not None and ref_time < start_utc:
                    continue
                if end_utc is not None and ref_time > end_utc:
                    continue
            matches.append(item.model_copy(deep=True))
        return tuple(matches)

    def verify_integrity(self) -> bool:
        """Return True iff every stored entry matches both content hash and full entry seal."""
        try:
            self.assert_integrity()
        except EvidenceIntegrityError:
            return False
        return True

    def assert_integrity(self) -> None:
        """Raise EvidenceIntegrityError if any stored entry fails hash or seal verification."""
        for eid in self._order:
            item = self._entries.get(eid)
            if item is None:
                raise EvidenceIntegrityError(f"Integrity verification failed: missing '{eid}'")
            if canonical_sha256(item.content) != item.content_sha256:
                raise EvidenceIntegrityError(
                    f"Content hash verification failed for evidence '{eid}'"
                )
            expected_seal = self._entry_seals.get(eid)
            if expected_seal is None or self._compute_entry_seal(item) != expected_seal:
                raise EvidenceIntegrityError(
                    f"Entry seal verification failed for evidence '{eid}'"
                )

    def export_snapshot(self) -> tuple[Evidence, ...]:
        """Return an immutable snapshot tuple of all stored evidence entries."""
        return self.all()

    def digest(self) -> str:
        """Compute a deterministic SHA-256 digest over the entire ledger state."""
        payload = {
            "ledger_id": self._ledger_id,
            "entries": [entry.model_dump(mode="json") for entry in self.all()],
        }
        return canonical_sha256(payload)
