"""Abstract strictly read-only connector interface for TRINITY data sources."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Sequence
from enum import StrEnum
from typing import Any, ClassVar, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from trinity.domain._utils import UtcDatetime, canonical_sha256
from trinity.domain.ledger import EvidenceLedger
from trinity.domain.models import Evidence, SourceKind, SourceReference, TrustLevel


class ConnectorError(Exception):
    """Base error raised by read-only connectors."""


class ConnectorReadOnlyError(ConnectorError):
    """Raised when code attempts to define or execute a non-read-only connector."""


class ConnectorUnavailableError(ConnectorError):
    """Raised when a read-only source cannot be reached or opened."""


class ConnectorValidationError(ConnectorError):
    """Raised when connector input or retrieved metadata fails validation."""


class ArtifactNotFoundError(ConnectorError):
    """Raised when a requested bundle artifact or record does not exist."""


class ConnectorCapability(StrEnum):
    """Declared read-only capabilities of a data-source connector."""

    LOGS = "logs"
    METRICS = "metrics"
    METADATA = "metadata"
    CONFIGURATION = "configuration"
    EXECUTION_HISTORY = "execution_history"
    GIT_CHANGES = "git_changes"
    INCIDENT_BUNDLE = "incident_bundle"
    TIME_RANGE_QUERY = "time_range_query"
    KEYWORD_SEARCH = "keyword_search"


class ConnectorMetadata(BaseModel):
    """Descriptor advertising a connector's read-only identity and capabilities."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1)
    version: str = Field(default="0.1.0", min_length=1)
    description: str = ""
    source_kind: SourceKind
    capabilities: frozenset[ConnectorCapability] = frozenset()
    read_only: Literal[True] = True
    supports_untrusted_isolation: bool = True


class ConnectorQuery(BaseModel):
    """Validated, strictly read-only query parameters for retrieving observations."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    query_text: str | None = None
    time_start: UtcDatetime | None = None
    time_end: UtcDatetime | None = None
    component: str | None = None
    limit: int = Field(default=100, ge=1, le=10000)
    filters: dict[str, str | int | float | bool] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _validate_time_window(self) -> Self:
        if (
            self.time_start is not None
            and self.time_end is not None
            and self.time_end < self.time_start
        ):
            raise ValueError("time_end must be greater than or equal to time_start")
        return self


class ConnectorRecord(BaseModel):
    """Raw observation returned by a read-only connector prior to ledger ingestion."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    record_id: str = Field(min_length=1)
    summary: str = Field(min_length=1)
    source: SourceReference
    content: str | dict[str, Any]
    observed_at: UtcDatetime | None = None
    trust_level: TrustLevel = TrustLevel.UNTRUSTED
    tags: tuple[str, ...] = ()
    metadata: dict[str, Any] = Field(default_factory=dict)


class ReadOnlyConnector(ABC):
    """Abstract base class enforcing read-only access to investigative data sources.

    This interface intentionally exposes zero mutating, shell-execution, or
    remediation methods. Subclasses attempting to override `read_only = False`
    are rejected at class-definition time.
    """

    read_only: ClassVar[bool] = True

    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        if getattr(cls, "read_only", None) is not True:
            raise ConnectorReadOnlyError(
                f"Connector '{cls.__name__}' must remain strictly read_only=True"
            )

    @property
    @abstractmethod
    def metadata(self) -> ConnectorMetadata:
        """Return immutable connector descriptor metadata."""

    @abstractmethod
    def health_check(self) -> bool:
        """Perform a read-only readiness check against the backing source."""

    @abstractmethod
    def fetch(self, query: ConnectorQuery) -> Sequence[ConnectorRecord]:
        """Execute a strictly read-only query and return untrusted records."""

    def collect_evidence(
        self,
        query: ConnectorQuery,
        ledger: EvidenceLedger,
        *,
        extra_tags: tuple[str, ...] = (),
    ) -> tuple[Evidence, ...]:
        """Fetch records via read-only `fetch` and append them to the EvidenceLedger.

        The ledger handles secret redaction, canonical hashing, provenance
        attachment, and unique evidence ID assignment.
        """
        if getattr(type(self), "read_only", None) is not True or (
            getattr(self, "read_only", None) is not True
        ):
            raise ConnectorReadOnlyError(
                f"Connector '{type(self).__name__}' must remain strictly read_only=True"
            )
        meta = self.metadata
        if meta.read_only is not True:
            raise ConnectorReadOnlyError(f"Connector '{meta.name}' is not read-only")

        query_hash = canonical_sha256(query.model_dump(mode="json"))
        records = self.fetch(query)
        collected: list[Evidence] = []
        for record in records:
            combined_tags = (*record.tags, *extra_tags)
            evidence = ledger.record(
                summary=record.summary,
                content=record.content,
                source=record.source,
                connector_name=meta.name,
                observed_at=record.observed_at,
                trust_level=record.trust_level,
                tags=combined_tags,
                metadata=record.metadata,
                retrieval_query_hash=query_hash,
            )
            collected.append(evidence)
        return tuple(collected)
