"""Read-only filesystem implementation of `IncidentBundleConnector`.

Portable incident bundle directory format::

    <bundle_root>/
    ├── manifest.json          # Required RFC 8259 JSON matching BundleManifest
    ├── signal.json            # Optional IncidentSignal JSON (or declared with kind="signal")
    ├── logs/                  # Arbitrary safe relative subdirectories/files
    ├── metrics/
    ├── metadata/
    ├── config/
    ├── execution_history/
    └── git/

Security & trust policy:
- Strictly read-only: exposes no write, delete, rename, or shell operations.
- Path containment: every relative path is validated against traversal (`..`),
  absolute paths, Windows drive/UNC paths, dot paths, and control characters,
  then resolved against the canonical bundle root (`resolve(strict=True)`).
- Symlink policy: symlinks resolving *outside* the canonical bundle root are
  rejected with `BundlePathEscapeError`. Symlinks resolving to a regular file
  *inside* the canonical bundle root are permitted and verified against the
  declared SHA-256 checksum and size limits.
- Integrity: raw file bytes are read via a bounded `O_RDONLY | O_NOFOLLOW` open
  on the resolved regular file, checked against `size_bytes`, and verified
  against `artifact.sha256` using constant-time digest comparison before any
  content is returned.
- Untrusted data: all returned records and signals are forced to
  `TrustLevel.UNTRUSTED`, sanitized for control/bidi spoofing characters, and
  passed through `SecretRedactor` before returning or recording evidence.
"""

from __future__ import annotations

import errno
import hashlib
import hmac
import json
import os
import stat
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from trinity.connectors.base import (
    ArtifactNotFoundError,
    ConnectorCapability,
    ConnectorMetadata,
    ConnectorReadOnlyError,
    ConnectorRecord,
    ConnectorUnavailableError,
    ConnectorValidationError,
)
from trinity.connectors.bundle import (
    BundleArtifact,
    BundleArtifactKind,
    BundleManifest,
    IncidentBundleConnector,
)
from trinity.domain.models import IncidentSignal, SourceKind, SourceReference, TrustLevel
from trinity.security.redaction import SecretRedactor, sanitize_untrusted_text

DEFAULT_MANIFEST_FILENAME = "manifest.json"
DEFAULT_SIGNAL_FILENAME = "signal.json"
_READ_CHUNK_BYTES = 64 * 1024

_ARTIFACT_KIND_TO_SOURCE_KIND: dict[BundleArtifactKind, SourceKind] = {
    BundleArtifactKind.LOGS: SourceKind.LOGS,
    BundleArtifactKind.METRICS: SourceKind.METRICS,
    BundleArtifactKind.METADATA: SourceKind.METADATA,
    BundleArtifactKind.CONFIGURATION: SourceKind.CONFIGURATION,
    BundleArtifactKind.EXECUTION_HISTORY: SourceKind.EXECUTION_HISTORY,
    BundleArtifactKind.GIT_DIFF: SourceKind.GIT,
    BundleArtifactKind.GIT_LOG: SourceKind.GIT,
    BundleArtifactKind.SIGNAL: SourceKind.ALERT,
    BundleArtifactKind.MANIFEST: SourceKind.BUNDLE,
    BundleArtifactKind.OTHER: SourceKind.OTHER,
}


class BundlePathEscapeError(ConnectorValidationError):
    """Raised when a bundle path or symlink escapes the canonical root or is not a regular file."""


class BundleManifestError(ConnectorValidationError):
    """Raised when a bundle manifest is malformed, invalid, or violates constraints."""


class BundleChecksumError(ConnectorValidationError):
    """Raised when an artifact is missing a required checksum or fails hash/size verification."""


class BundleSizeLimitError(ConnectorValidationError):
    """Raised when a manifest, artifact, or total bundle exceeds configured size limits."""


class BundleReadError(ConnectorUnavailableError):
    """Raised when a bundle root or artifact cannot be opened or decoded safely."""


class BundleLimits(BaseModel):
    """Configurable resource-exhaustion limits for reading incident bundles."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    max_manifest_bytes: int = Field(default=1 * 1024 * 1024, ge=1)
    max_file_bytes: int = Field(default=10 * 1024 * 1024, ge=1)
    max_total_bytes: int = Field(default=100 * 1024 * 1024, ge=1)
    max_artifacts: int = Field(default=1000, ge=1)


def _reject_json_constant(token: str) -> Any:
    raise ValueError(f"Non-standard JSON constant not allowed: {token}")


def _parse_strict_json(
    raw_text: str,
    *,
    context: str,
    error_cls: type[Exception] = BundleManifestError,
) -> Any:
    try:
        return json.loads(raw_text, parse_constant=_reject_json_constant)
    except (json.JSONDecodeError, ValueError) as exc:
        raise error_cls(f"Malformed JSON in {context}: {exc}") from exc


def _validate_relative_path_syntax(relative_path: str) -> str:
    """Validate relative path syntax independently of filesystem resolution."""
    if not relative_path.strip():
        raise BundlePathEscapeError("Artifact path must not be empty or whitespace-only")
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in relative_path):
        raise BundlePathEscapeError("Artifact path must not contain control characters")
    normalized = relative_path.replace("\\", "/")
    if normalized.startswith("/") or (len(normalized) >= 2 and normalized[1] == ":"):
        raise BundlePathEscapeError(f"Absolute or drive-prefixed path rejected: {relative_path!r}")
    parsed = PurePosixPath(normalized)
    if ".." in parsed.parts:
        raise BundlePathEscapeError(f"Path traversal rejected: {relative_path!r}")
    canonical = parsed.as_posix()
    if canonical in {"", "."}:
        raise BundlePathEscapeError(f"Dot path rejected: {relative_path!r}")
    return canonical


class FilesystemIncidentBundleConnector(IncidentBundleConnector):
    """Strictly read-only reader for portable local-directory incident bundles.

    All content inside the bundle (manifest descriptions, logs, diffs, metadata,
    and signals) is treated as untrusted data and redacted prior to return.
    """

    def __init__(
        self,
        bundle_root: str | Path,
        *,
        manifest_filename: str = DEFAULT_MANIFEST_FILENAME,
        limits: BundleLimits | None = None,
        redactor: SecretRedactor | None = None,
        require_checksums: bool = True,
        connector_name: str = "filesystem-incident-bundle",
    ) -> None:
        if not connector_name.strip():
            raise ValueError("connector_name must be non-empty")

        self._connector_name = connector_name
        self._manifest_filename = _validate_relative_path_syntax(manifest_filename)
        self._limits = limits if limits is not None else BundleLimits()
        self._redactor = redactor if redactor is not None else SecretRedactor()
        self._require_checksums = require_checksums

        raw_root = Path(bundle_root)
        try:
            canonical_root = raw_root.resolve(strict=True)
        except FileNotFoundError as exc:
            raise BundleReadError(f"Incident bundle root does not exist: {raw_root}") from exc
        except OSError as exc:
            raise BundleReadError(f"Cannot access incident bundle root: {exc}") from exc

        if not canonical_root.is_dir():
            raise BundleReadError(f"Incident bundle root is not a directory: {raw_root}")

        self._canonical_root: Path = canonical_root
        self._manifest_cache: BundleManifest | None = None
        self._verified_artifact_sizes: dict[str, int] = {}

    @property
    def metadata(self) -> ConnectorMetadata:
        """Return immutable connector descriptor metadata."""
        return ConnectorMetadata(
            name=self._connector_name,
            version="0.2.0",
            description="Read-only local filesystem reader for portable TRINITY incident bundles.",
            source_kind=SourceKind.BUNDLE,
            capabilities=frozenset(
                {
                    ConnectorCapability.INCIDENT_BUNDLE,
                    ConnectorCapability.LOGS,
                    ConnectorCapability.METRICS,
                    ConnectorCapability.METADATA,
                    ConnectorCapability.CONFIGURATION,
                    ConnectorCapability.EXECUTION_HISTORY,
                    ConnectorCapability.GIT_CHANGES,
                    ConnectorCapability.KEYWORD_SEARCH,
                }
            ),
            read_only=True,
            supports_untrusted_isolation=True,
        )

    @property
    def limits(self) -> BundleLimits:
        """Return configured resource-exhaustion limits."""
        return self._limits

    def health_check(self) -> bool:
        """Return True iff the bundle root and manifest are readable and valid."""
        try:
            self._assert_read_only()
            self.load_manifest()
        except Exception:
            return False
        return True

    def load_manifest(self) -> BundleManifest:
        """Read, bound-check, and validate the bundle manifest JSON."""
        self._assert_read_only()
        if self._manifest_cache is not None:
            return self._manifest_cache

        resolved, _ = self._resolve_contained_file(self._manifest_filename, label="manifest")
        raw_bytes, _ = self._read_regular_file_bytes(
            resolved,
            max_bytes=self._limits.max_manifest_bytes,
            label=f"manifest '{self._manifest_filename}'",
        )
        raw_text = self._decode_utf8(raw_bytes, label=f"manifest '{self._manifest_filename}'")
        parsed = _parse_strict_json(raw_text, context=f"manifest '{self._manifest_filename}'")
        if not isinstance(parsed, dict):
            raise BundleManifestError("Manifest root JSON value must be an object")

        try:
            manifest = BundleManifest.model_validate(parsed)
        except ValidationError as exc:
            raise BundleManifestError(f"Invalid bundle manifest: {exc}") from exc

        if not manifest.bundle_id.strip() or any(
            ord(ch) < 0x20 or ord(ch) == 0x7F for ch in manifest.bundle_id
        ):
            raise BundleManifestError("Manifest bundle_id must be non-empty without control chars")

        if len(manifest.artifacts) > self._limits.max_artifacts:
            raise BundleSizeLimitError(
                f"Bundle declares {len(manifest.artifacts)} artifacts, exceeding limit "
                f"{self._limits.max_artifacts}"
            )

        total_declared = 0
        for artifact in manifest.artifacts:
            _validate_relative_path_syntax(artifact.relative_path)
            if self._require_checksums and artifact.sha256 is None:
                raise BundleChecksumError(
                    f"Artifact '{artifact.artifact_id}' is missing required SHA-256 checksum"
                )
            if artifact.size_bytes > self._limits.max_file_bytes:
                raise BundleSizeLimitError(
                    f"Artifact '{artifact.artifact_id}' declared size ({artifact.size_bytes} bytes)"
                    f" exceeds max_file_bytes ({self._limits.max_file_bytes})"
                )
            total_declared += artifact.size_bytes

        if total_declared > self._limits.max_total_bytes:
            raise BundleSizeLimitError(
                f"Bundle total declared size ({total_declared} bytes) exceeds "
                f"max_total_bytes ({self._limits.max_total_bytes})"
            )

        self._manifest_cache = manifest
        return manifest

    def list_artifacts(
        self,
        kind: BundleArtifactKind | None = None,
    ) -> Sequence[BundleArtifact]:
        """List manifest-declared artifacts, optionally filtered by kind."""
        self._assert_read_only()
        manifest = self.load_manifest()
        if kind is None:
            return manifest.artifacts
        return tuple(artifact for artifact in manifest.artifacts if artifact.kind == kind)

    def read_artifact(self, artifact_id: str) -> ConnectorRecord:
        """Verify containment, size, and SHA-256 checksum, then return an untrusted record."""
        self._assert_read_only()
        manifest = self.load_manifest()
        artifact = manifest.get_artifact(artifact_id)
        if artifact is None:
            raise ArtifactNotFoundError(
                f"Artifact '{artifact_id}' not found in bundle '{manifest.bundle_id}'"
            )

        raw_bytes, file_stat, accessed_via_symlink, resolved_rel = self._read_verified_artifact(
            artifact
        )
        raw_text = self._decode_utf8(raw_bytes, label=f"artifact '{artifact.artifact_id}'")
        actual_sha256 = hashlib.sha256(raw_bytes).hexdigest()

        parsed_content = self._parse_artifact_content(artifact, raw_text)
        sanitized_content = self._sanitize_value(parsed_content)
        redaction_res = self._redactor.redact_data(sanitized_content, field_path="$.content")

        observed_at = (
            manifest.created_at
            if manifest.created_at is not None
            else datetime.fromtimestamp(file_stat.st_mtime, tz=UTC)
        )
        source_kind = _ARTIFACT_KIND_TO_SOURCE_KIND[artifact.kind]
        source = SourceReference(
            source_kind=source_kind,
            source_name=f"bundle:{manifest.bundle_id}",
            location=f"bundle://{manifest.bundle_id}/{artifact.relative_path}",
            record_id=artifact.artifact_id,
            content_hash=actual_sha256,
        )

        record_metadata: dict[str, Any] = {
            "bundle_id": manifest.bundle_id,
            "artifact_id": artifact.artifact_id,
            "artifact_kind": artifact.kind.value,
            "relative_path": artifact.relative_path,
            "media_type": artifact.media_type,
            "size_bytes": len(raw_bytes),
            "sha256": actual_sha256,
            "artifact_mtime": datetime.fromtimestamp(file_stat.st_mtime, tz=UTC).isoformat(),
            "accessed_via_symlink": accessed_via_symlink,
            "redacted": redaction_res.redacted,
            "redaction_patterns": redaction_res.pattern_names,
        }
        if manifest.created_at is not None:
            record_metadata["bundle_created_at"] = manifest.created_at.isoformat()
        if accessed_via_symlink:
            record_metadata["resolved_relative_path"] = resolved_rel
        if artifact.description:
            desc_res = self._redactor.redact_text(
                sanitize_untrusted_text(artifact.description),
                field_path="$.metadata.untrusted_description",
            )
            record_metadata["untrusted_description"] = str(desc_res.value)

        safe_summary = (
            f"Bundle artifact '{artifact.artifact_id}' "
            f"({artifact.kind.value}: {artifact.relative_path})"
        )

        return ConnectorRecord(
            record_id=artifact.artifact_id,
            summary=safe_summary,
            source=source,
            content=redaction_res.value,
            observed_at=observed_at,
            trust_level=TrustLevel.UNTRUSTED,
            tags=("bundle", artifact.kind.value),
            metadata=record_metadata,
        )

    def read_signal(self) -> IncidentSignal:
        """Read, verify, redact, and return the bundle's `IncidentSignal` as untrusted data."""
        self._assert_read_only()
        manifest = self.load_manifest()
        signal_artifacts = [a for a in manifest.artifacts if a.kind == BundleArtifactKind.SIGNAL]
        if len(signal_artifacts) > 1:
            raise BundleManifestError(
                f"Bundle '{manifest.bundle_id}' declares multiple signal artifacts"
            )

        if signal_artifacts:
            artifact = signal_artifacts[0]
            raw_bytes, _, _, _ = self._read_verified_artifact(artifact)
            rel_path = artifact.relative_path
        else:
            rel_path = DEFAULT_SIGNAL_FILENAME
            resolved, _ = self._resolve_contained_file(rel_path, label="signal")
            raw_bytes, _ = self._read_regular_file_bytes(
                resolved,
                max_bytes=self._limits.max_file_bytes,
                label=f"signal '{rel_path}'",
            )

        raw_text = self._decode_utf8(raw_bytes, label=f"signal '{rel_path}'")
        parsed = _parse_strict_json(raw_text, context=f"signal '{rel_path}'")
        if not isinstance(parsed, dict):
            raise BundleManifestError(f"Signal '{rel_path}' root JSON value must be an object")

        try:
            signal = IncidentSignal.model_validate(parsed)
        except ValidationError as exc:
            raise BundleManifestError(f"Invalid incident signal '{rel_path}': {exc}") from exc

        sanitized_title = sanitize_untrusted_text(signal.title)
        sanitized_summary = sanitize_untrusted_text(signal.summary)
        redacted_title = str(self._redactor.redact_text(sanitized_title, "$.title").value)
        redacted_summary = str(self._redactor.redact_text(sanitized_summary, "$.summary").value)
        redacted_location = str(
            self._redactor.redact_text(signal.source.location, "$.source.location").value
        )
        redacted_meta = self._redactor.redact_data(
            self._sanitize_value(signal.raw_metadata),
            field_path="$.raw_metadata",
        ).value

        # Force UNTRUSTED regardless of what the bundle JSON claims.
        return signal.model_copy(
            update={
                "title": redacted_title,
                "summary": redacted_summary,
                "source": signal.source.model_copy(update={"location": redacted_location}),
                "raw_metadata": redacted_meta,
                "trust_level": TrustLevel.UNTRUSTED,
            }
        )

    def _assert_read_only(self) -> None:
        if getattr(type(self), "read_only", None) is not True or (
            getattr(self, "read_only", None) is not True
        ):
            raise ConnectorReadOnlyError(
                f"Connector '{type(self).__name__}' must remain strictly read_only=True"
            )

    def _resolve_contained_file(self, relative_path: str, *, label: str) -> tuple[Path, bool]:
        """Resolve a safe relative path and enforce containment within canonical bundle root.

        Returns `(resolved_path, accessed_via_symlink)`.
        """
        safe_rel = _validate_relative_path_syntax(relative_path)
        candidate = self._canonical_root / PurePosixPath(safe_rel)

        # Detect any symlink component along the path inside the bundle root.
        via_symlink = False
        current = self._canonical_root
        for part in PurePosixPath(safe_rel).parts:
            current = current / part
            if current.is_symlink():
                via_symlink = True
                break

        try:
            resolved = candidate.resolve(strict=True)
        except FileNotFoundError as exc:
            # Distinguish a dangling symlink escaping root from a genuinely missing file.
            non_strict = candidate.resolve(strict=False)
            if not non_strict.is_relative_to(self._canonical_root):
                raise BundlePathEscapeError(
                    f"Bundle {label} path escapes canonical root: {safe_rel!r}"
                ) from exc
            raise ArtifactNotFoundError(f"Bundle {label} not found: {safe_rel!r}") from exc
        except OSError as exc:
            if exc.errno == errno.ELOOP:
                raise BundlePathEscapeError(
                    f"Symlink loop detected for bundle {label}: {safe_rel!r}"
                ) from exc
            raise BundleReadError(f"Cannot resolve bundle {label} '{safe_rel}': {exc}") from exc

        if not resolved.is_relative_to(self._canonical_root):
            raise BundlePathEscapeError(
                f"Bundle {label} resolves outside canonical root: {safe_rel!r}"
            )
        if resolved == self._canonical_root:
            raise BundlePathEscapeError(f"Bundle {label} cannot refer to the root directory")
        return resolved, via_symlink

    def _read_regular_file_bytes(
        self,
        resolved_path: Path,
        *,
        max_bytes: int,
        label: str,
    ) -> tuple[bytes, os.stat_result]:
        """Open a canonical regular file read-only without following a final symlink."""
        open_flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0)
        try:
            fd = os.open(resolved_path, open_flags)
        except PermissionError as exc:
            raise BundleReadError(f"Permission denied reading {label}") from exc
        except FileNotFoundError as exc:
            raise ArtifactNotFoundError(f"File disappeared while reading {label}") from exc
        except OSError as exc:
            if exc.errno == errno.ELOOP:
                raise BundlePathEscapeError(
                    f"Refusing to follow final symlink for {label}"
                ) from exc
            raise BundleReadError(f"Unable to open {label}: {exc}") from exc

        try:
            file_stat = os.fstat(fd)
            if not stat.S_ISREG(file_stat.st_mode):
                raise BundlePathEscapeError(f"Bundle {label} must be a regular file")
            if file_stat.st_size > max_bytes:
                raise BundleSizeLimitError(
                    f"Actual size ({file_stat.st_size} bytes) of {label} exceeds limit "
                    f"({max_bytes} bytes)"
                )

            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = os.read(fd, _READ_CHUNK_BYTES)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise BundleSizeLimitError(
                        f"Streamed size of {label} exceeded limit ({max_bytes} bytes)"
                    )
                chunks.append(chunk)
            return b"".join(chunks), file_stat
        except (BundlePathEscapeError, BundleSizeLimitError):
            raise
        except OSError as exc:
            raise BundleReadError(f"Error reading {label}: {exc}") from exc
        finally:
            os.close(fd)

    def _read_verified_artifact(
        self,
        artifact: BundleArtifact,
    ) -> tuple[bytes, os.stat_result, bool, str]:
        """Resolve, bound-read, and verify size and SHA-256 checksum for an artifact."""
        if self._require_checksums and artifact.sha256 is None:
            raise BundleChecksumError(
                f"Artifact '{artifact.artifact_id}' is missing required SHA-256 checksum"
            )

        resolved, via_symlink = self._resolve_contained_file(
            artifact.relative_path,
            label=f"artifact '{artifact.artifact_id}'",
        )
        raw_bytes, file_stat = self._read_regular_file_bytes(
            resolved,
            max_bytes=self._limits.max_file_bytes,
            label=f"artifact '{artifact.artifact_id}'",
        )

        if len(raw_bytes) != artifact.size_bytes:
            raise BundleChecksumError(
                f"Size mismatch for artifact '{artifact.artifact_id}': "
                f"declared {artifact.size_bytes} bytes, actual {len(raw_bytes)} bytes"
            )

        previous_total = sum(
            size
            for aid, size in self._verified_artifact_sizes.items()
            if aid != artifact.artifact_id
        )
        if previous_total + len(raw_bytes) > self._limits.max_total_bytes:
            raise BundleSizeLimitError(
                f"Reading artifact '{artifact.artifact_id}' would exceed max_total_bytes "
                f"({self._limits.max_total_bytes})"
            )

        actual_sha256 = hashlib.sha256(raw_bytes).hexdigest()
        if artifact.sha256 is not None and not hmac.compare_digest(actual_sha256, artifact.sha256):
            raise BundleChecksumError(
                f"SHA-256 checksum mismatch for artifact '{artifact.artifact_id}'"
            )

        self._verified_artifact_sizes[artifact.artifact_id] = len(raw_bytes)
        resolved_rel = resolved.relative_to(self._canonical_root).as_posix()
        return raw_bytes, file_stat, via_symlink, resolved_rel

    @staticmethod
    def _decode_utf8(raw_bytes: bytes, *, label: str) -> str:
        try:
            return raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise BundleReadError(f"Bundle {label} is not valid UTF-8 text") from exc

    @staticmethod
    def _parse_artifact_content(
        artifact: BundleArtifact,
        raw_text: str,
    ) -> str | dict[str, Any]:
        is_json = artifact.media_type.lower().split(";")[0].strip() in {
            "application/json",
            "text/json",
        } or artifact.relative_path.lower().endswith(".json")
        if is_json:
            parsed = _parse_strict_json(
                raw_text,
                context=f"artifact '{artifact.artifact_id}'",
                error_cls=BundleReadError,
            )
            if isinstance(parsed, dict):
                return parsed
        return raw_text

    def _sanitize_value(self, value: Any) -> Any:
        if isinstance(value, str):
            return sanitize_untrusted_text(value)
        if isinstance(value, dict):
            return {
                (sanitize_untrusted_text(k) if isinstance(k, str) else k): self._sanitize_value(v)
                for k, v in value.items()
            }
        if isinstance(value, list):
            return [self._sanitize_value(item) for item in value]
        return value
