"""Unit tests for abstract read-only connector and incident-bundle contracts."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from trinity.connectors import (
    BundleArtifact,
    BundleArtifactKind,
    BundleManifest,
    ConnectorCapability,
    ConnectorMetadata,
    ConnectorQuery,
    ConnectorReadOnlyError,
    ConnectorRecord,
    IncidentBundleConnector,
    ReadOnlyConnector,
)
from trinity.domain import (
    EvidenceLedger,
    IncidentSignal,
    SeverityLevel,
    SourceKind,
    SourceReference,
    TrustLevel,
)

T0 = datetime(2026, 4, 1, 10, 0, 0, tzinfo=UTC)


class _InMemoryTestBundleConnector(IncidentBundleConnector):
    """Minimal in-memory test double to verify the abstract contract only."""

    def __init__(self) -> None:
        self._manifest = BundleManifest(
            bundle_id="test-bundle-01",
            artifacts=(
                BundleArtifact(
                    artifact_id="art-logs",
                    relative_path="logs/app.log",
                    kind=BundleArtifactKind.LOGS,
                    size_bytes=40,
                ),
                BundleArtifact(
                    artifact_id="art-git",
                    relative_path="git/changes.diff",
                    kind=BundleArtifactKind.GIT_DIFF,
                    size_bytes=20,
                ),
            ),
        )
        self._records = {
            "art-logs": ConnectorRecord(
                record_id="art-logs",
                summary="Test log artifact",
                source=SourceReference(
                    source_kind=SourceKind.LOGS,
                    source_name="test-bundle",
                    location="bundle://test-bundle-01/logs/app.log",
                ),
                content="error timeout token=secret-value-12345",
                observed_at=T0,
            ),
            "art-git": ConnectorRecord(
                record_id="art-git",
                summary="Test git diff artifact",
                source=SourceReference(
                    source_kind=SourceKind.GIT,
                    source_name="test-bundle",
                    location="bundle://test-bundle-01/git/changes.diff",
                ),
                content="diff --git a/cfg.yaml b/cfg.yaml",
                observed_at=T0,
            ),
        }

    @property
    def metadata(self) -> ConnectorMetadata:
        return ConnectorMetadata(
            name="in-memory-test-bundle",
            source_kind=SourceKind.BUNDLE,
            capabilities=frozenset(
                {
                    ConnectorCapability.INCIDENT_BUNDLE,
                    ConnectorCapability.LOGS,
                    ConnectorCapability.GIT_CHANGES,
                }
            ),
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
        return self._records[artifact_id]

    def read_signal(self) -> IncidentSignal:
        return IncidentSignal(
            signal_id="sig-bundle-01",
            title="Test bundle signal",
            summary="Synthetic signal for connector contract verification.",
            severity=SeverityLevel.LOW,
            detected_at=T0,
            received_at=T0,
            source=SourceReference(
                source_kind=SourceKind.ALERT,
                source_name="test-bundle",
                location="bundle://test-bundle-01/signal.json",
            ),
        )


def test_abstract_connectors_cannot_be_instantiated() -> None:
    with pytest.raises(TypeError):
        ReadOnlyConnector()  # type: ignore[abstract]
    with pytest.raises(TypeError):
        IncidentBundleConnector()  # type: ignore[abstract]


def test_non_read_only_subclass_is_rejected_at_definition_time() -> None:
    with pytest.raises(ConnectorReadOnlyError):

        class _UnsafeConnector(ReadOnlyConnector):
            read_only = False

            @property
            def metadata(self) -> ConnectorMetadata:
                raise NotImplementedError

            def health_check(self) -> bool:
                return False

            def fetch(self, query: ConnectorQuery) -> Sequence[ConnectorRecord]:
                return ()


def test_bundle_artifact_rejects_path_traversal_and_absolute_paths() -> None:
    for bad_path in ("../secret.txt", "logs/../../etc/passwd", "/etc/passwd", "logs/a\x00.log"):
        with pytest.raises(ValidationError):
            BundleArtifact(
                artifact_id="bad",
                relative_path=bad_path,
                kind=BundleArtifactKind.OTHER,
                size_bytes=1,
            )


def test_bundle_connector_fetch_and_collect_evidence_pipeline() -> None:
    connector = _InMemoryTestBundleConnector()
    assert connector.health_check() is True
    assert len(connector.list_artifacts(kind=BundleArtifactKind.LOGS)) == 1
    assert connector.read_signal().incident_class == "unknown"

    ledger = EvidenceLedger(clock=lambda: T0)
    collected = connector.collect_evidence(
        ConnectorQuery(query_text="timeout", filters={"kind": "logs"}),
        ledger,
        extra_tags=("collected",),
    )

    assert len(collected) == 1
    ev = collected[0]
    assert ev.trust_level == TrustLevel.UNTRUSTED
    assert ev.provenance.read_only is True
    assert ev.provenance.retrieval_query_hash is not None
    assert "secret-value-12345" not in str(ev.content)
    assert "collected" in ev.tags
