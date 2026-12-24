"""In-memory strictly read-only connector for generalized live or custom evidence.

Allows `InvestigationEngine` to investigate newly retrieved evidence from
Prometheus or caller-supplied normalized signals/records without requiring one
of the seven predefined filesystem scenario IDs.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from trinity.connectors.base import (
    ArtifactNotFoundError,
    ConnectorCapability,
    ConnectorMetadata,
    ConnectorRecord,
)
from trinity.connectors.bundle import (
    BundleArtifact,
    BundleArtifactKind,
    BundleManifest,
    IncidentBundleConnector,
)
from trinity.domain._utils import canonical_sha256, ensure_utc, utc_now
from trinity.domain.models import IncidentSignal, SourceKind, TrustLevel


def infer_bundle_artifact_kind(source_kind: SourceKind) -> BundleArtifactKind:
    """Map a normalized `SourceKind` onto the corresponding `BundleArtifactKind`."""
    mapping: dict[SourceKind, BundleArtifactKind] = {
        SourceKind.LOGS: BundleArtifactKind.LOGS,
        SourceKind.METRICS: BundleArtifactKind.METRICS,
        SourceKind.METADATA: BundleArtifactKind.METADATA,
        SourceKind.CONFIGURATION: BundleArtifactKind.CONFIGURATION,
        SourceKind.EXECUTION_HISTORY: BundleArtifactKind.EXECUTION_HISTORY,
        SourceKind.GIT: BundleArtifactKind.GIT_DIFF,
        SourceKind.ALERT: BundleArtifactKind.SIGNAL,
        SourceKind.BUNDLE: BundleArtifactKind.MANIFEST,
        SourceKind.OTHER: BundleArtifactKind.OTHER,
    }
    return mapping.get(source_kind, BundleArtifactKind.OTHER)


def _record_size_bytes(record: ConnectorRecord) -> int:
    if isinstance(record.content, str):
        return len(record.content.encode("utf-8"))
    return len(json.dumps(record.content, sort_keys=True, default=str).encode("utf-8"))


class LiveEvidenceConnector(IncidentBundleConnector):
    """Read-only in-memory connector wrapping an `IncidentSignal` and normalized records."""

    read_only = True

    def __init__(
        self,
        *,
        bundle_id: str,
        signal: IncidentSignal,
        records: Sequence[ConnectorRecord],
        connector_name: str = "live-evidence-connector",
        description: str = "In-memory read-only snapshot of live/custom evidence.",
        source_kind: SourceKind = SourceKind.METRICS,
        metadata: dict[str, Any] | None = None,
        created_at: datetime | None = None,
    ) -> None:
        if not bundle_id.strip():
            raise ValueError("bundle_id must be non-empty")

        self._bundle_id = bundle_id.strip()
        self._signal = signal
        self._connector_name = connector_name
        self._description = description
        self._source_kind = source_kind
        self._created_at = ensure_utc(created_at if created_at is not None else utc_now())
        self._extra_metadata = dict(metadata or {})

        self._records_by_id: dict[str, ConnectorRecord] = {}
        artifacts: list[BundleArtifact] = []
        seen_paths: set[str] = set()

        for idx, rec in enumerate(records, start=1):
            artifact_id = rec.record_id
            if artifact_id in self._records_by_id:
                artifact_id = f"{rec.record_id}-{idx}"
            kind = infer_bundle_artifact_kind(rec.source.source_kind)
            if kind in {BundleArtifactKind.SIGNAL, BundleArtifactKind.MANIFEST}:
                kind = BundleArtifactKind.OTHER
            safe_name = "".join(
                ch if (ch.isalnum() or ch in "-_.") else "_" for ch in artifact_id
            ).strip("_.")
            if not safe_name:
                safe_name = f"record_{idx}"
            rel_path = f"{kind.value}/{safe_name}.json"
            if rel_path in seen_paths:
                rel_path = f"{kind.value}/{safe_name}_{idx}.json"
            seen_paths.add(rel_path)

            content_hash = canonical_sha256(rec.content)
            # Force UNTRUSTED regardless of caller metadata.
            untrusted_rec = rec.model_copy(
                update={
                    "record_id": artifact_id,
                    "trust_level": TrustLevel.UNTRUSTED,
                }
            )
            self._records_by_id[artifact_id] = untrusted_rec
            artifacts.append(
                BundleArtifact(
                    artifact_id=artifact_id,
                    relative_path=rel_path,
                    kind=kind,
                    media_type=(
                        "application/json"
                        if isinstance(rec.content, dict)
                        else "text/plain"
                    ),
                    size_bytes=_record_size_bytes(rec),
                    sha256=content_hash,
                    description=rec.summary[:240],
                    trust_level=TrustLevel.UNTRUSTED,
                )
            )

        self._manifest = BundleManifest(
            bundle_id=self._bundle_id,
            schema_version="1.0.0",
            created_at=self._created_at,
            description=self._description,
            artifacts=tuple(artifacts),
            metadata={
                "live_snapshot": True,
                "synthetic": False,
                **self._extra_metadata,
            },
        )

    @property
    def metadata(self) -> ConnectorMetadata:
        return ConnectorMetadata(
            name=self._connector_name,
            version="0.1.0",
            description=self._description,
            source_kind=self._source_kind,
            capabilities=frozenset(
                {
                    ConnectorCapability.METRICS,
                    ConnectorCapability.LOGS,
                    ConnectorCapability.METADATA,
                    ConnectorCapability.CONFIGURATION,
                    ConnectorCapability.TIME_RANGE_QUERY,
                }
            ),
            read_only=True,
            supports_untrusted_isolation=True,
        )

    def health_check(self) -> bool:
        return True

    def load_manifest(self) -> BundleManifest:
        return self._manifest

    def list_artifacts(
        self,
        kind: BundleArtifactKind | None = None,
    ) -> Sequence[BundleArtifact]:
        if kind is None:
            return self._manifest.artifacts
        return tuple(a for a in self._manifest.artifacts if a.kind == kind)

    def read_artifact(self, artifact_id: str) -> ConnectorRecord:
        record = self._records_by_id.get(artifact_id)
        if record is None:
            raise ArtifactNotFoundError(
                f"Live evidence artifact '{artifact_id}' not found in snapshot '{self._bundle_id}'"
            )
        return record

    def read_signal(self) -> IncidentSignal:
        return self._signal
