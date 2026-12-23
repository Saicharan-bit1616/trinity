"""Abstract read-only interface for offline/packaged incident bundles."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Sequence
from enum import StrEnum
from pathlib import PurePosixPath
from typing import Any, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from trinity.connectors.base import (
    ConnectorQuery,
    ConnectorRecord,
    ConnectorValidationError,
    ReadOnlyConnector,
)
from trinity.domain._utils import Sha256Hex, UtcDatetime
from trinity.domain.models import IncidentSignal, TrustLevel


class BundleArtifactKind(StrEnum):
    """Types of read-only artifacts packaged inside an incident bundle."""

    LOGS = "logs"
    METRICS = "metrics"
    METADATA = "metadata"
    CONFIGURATION = "configuration"
    EXECUTION_HISTORY = "execution_history"
    GIT_DIFF = "git_diff"
    GIT_LOG = "git_log"
    SIGNAL = "signal"
    MANIFEST = "manifest"
    OTHER = "other"


class BundleArtifact(BaseModel):
    """Metadata descriptor for a single file or object inside an incident bundle."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    artifact_id: str = Field(min_length=1)
    relative_path: str = Field(min_length=1)
    kind: BundleArtifactKind
    media_type: str = Field(default="text/plain", min_length=1)
    size_bytes: int = Field(ge=0)
    sha256: Sha256Hex | None = None
    description: str = ""
    trust_level: TrustLevel = TrustLevel.UNTRUSTED

    @field_validator("relative_path")
    @classmethod
    def _validate_safe_relative_path(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("relative_path must not be empty or whitespace-only")
        if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in value):
            raise ValueError("relative_path must not contain control characters")
        normalized = value.replace("\\", "/")
        if normalized.startswith("/") or (len(normalized) >= 2 and normalized[1] == ":"):
            raise ValueError("relative_path must be relative, not absolute")
        path = PurePosixPath(normalized)
        if ".." in path.parts:
            raise ValueError("relative_path must not traverse parent directories ('..')")
        canonical = path.as_posix()
        if canonical in {"", "."}:
            raise ValueError("relative_path must refer to an artifact inside the bundle")
        return canonical


class BundleManifest(BaseModel):
    """Declarative manifest describing all read-only artifacts in an incident bundle."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    bundle_id: str = Field(min_length=1)
    schema_version: str = Field(default="1.0.0", min_length=1)
    created_at: UtcDatetime | None = None
    description: str = ""
    artifacts: tuple[BundleArtifact, ...] = ()
    metadata: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _validate_unique_artifacts(self) -> Self:
        ids = [artifact.artifact_id for artifact in self.artifacts]
        if len(ids) != len(set(ids)):
            raise ValueError("BundleManifest contains duplicate artifact_id values")
        paths = [artifact.relative_path for artifact in self.artifacts]
        if len(paths) != len(set(paths)):
            raise ValueError("BundleManifest contains duplicate relative_path values")
        return self

    def get_artifact(self, artifact_id: str) -> BundleArtifact | None:
        """Look up an artifact descriptor by ID without touching storage."""
        for artifact in self.artifacts:
            if artifact.artifact_id == artifact_id:
                return artifact
        return None


class IncidentBundleConnector(ReadOnlyConnector, ABC):
    """Abstract read-only connector for structured incident bundles.

    Concrete adapters (e.g., local directory, archive, or object-store readers)
    belong in `trinity.infrastructure` and must implement these read-only
    methods without mutating bundle contents or executing embedded data.
    """

    @abstractmethod
    def load_manifest(self) -> BundleManifest:
        """Read and validate the bundle manifest."""

    @abstractmethod
    def list_artifacts(
        self,
        kind: BundleArtifactKind | None = None,
    ) -> Sequence[BundleArtifact]:
        """List available artifacts, optionally filtered by artifact kind."""

    @abstractmethod
    def read_artifact(self, artifact_id: str) -> ConnectorRecord:
        """Read a single artifact by ID and return it marked as untrusted data."""

    @abstractmethod
    def read_signal(self) -> IncidentSignal:
        """Read and validate the abnormal IncidentSignal packaged in the bundle."""

    def fetch(self, query: ConnectorQuery) -> Sequence[ConnectorRecord]:
        """Default read-only query over bundle artifacts using `list_artifacts` and `read_artifact`.

        Supports optional `filters["kind"]` matching `BundleArtifactKind` and
        case-insensitive substring matching on `query.query_text`.
        """
        raw_kind = query.filters.get("kind")
        artifact_kind: BundleArtifactKind | None = None
        if raw_kind is not None:
            try:
                artifact_kind = BundleArtifactKind(str(raw_kind))
            except ValueError as exc:
                raise ConnectorValidationError(
                    f"Invalid bundle artifact kind filter: {raw_kind!r}"
                ) from exc

        needle = query.query_text.lower() if query.query_text else None
        results: list[ConnectorRecord] = []
        for artifact in self.list_artifacts(kind=artifact_kind):
            if len(results) >= query.limit:
                break
            record = self.read_artifact(artifact.artifact_id)
            if needle is not None:
                haystack = (
                    record.content
                    if isinstance(record.content, str)
                    else str(record.content)
                ).lower()
                if needle not in haystack and needle not in record.summary.lower():
                    continue
            results.append(record)
        return tuple(results)
