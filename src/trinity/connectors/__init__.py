"""Abstract read-only connector contracts and incident-bundle interfaces."""

from trinity.connectors.base import (
    ArtifactNotFoundError,
    ConnectorCapability,
    ConnectorError,
    ConnectorMetadata,
    ConnectorQuery,
    ConnectorReadOnlyError,
    ConnectorRecord,
    ConnectorUnavailableError,
    ConnectorValidationError,
    ReadOnlyConnector,
)
from trinity.connectors.bundle import (
    BundleArtifact,
    BundleArtifactKind,
    BundleManifest,
    IncidentBundleConnector,
)

__all__ = [
    "ArtifactNotFoundError",
    "BundleArtifact",
    "BundleArtifactKind",
    "BundleManifest",
    "ConnectorCapability",
    "ConnectorError",
    "ConnectorMetadata",
    "ConnectorQuery",
    "ConnectorReadOnlyError",
    "ConnectorRecord",
    "ConnectorUnavailableError",
    "ConnectorValidationError",
    "IncidentBundleConnector",
    "ReadOnlyConnector",
]
