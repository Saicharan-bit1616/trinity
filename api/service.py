"""Thin stateless adapter invoking the existing TRINITY v0.3.0 engine."""

from __future__ import annotations

import contextlib
import re
from pathlib import Path, PurePosixPath

from api.models import (
    CONFIDENCE_SCORE_NOTE,
    REPLAY_VERIFICATION_SCOPE,
    TRACE_ONLY_REPLAY_LIMITATION,
    InvestigateResponse,
    ManifestArtifactSummary,
    ReplayResponse,
    ScenarioManifestResponse,
    ScenarioSummary,
)
from trinity.connectors.bundle import BundleArtifactKind, BundleManifest
from trinity.domain.analysis import InvestigationBudget
from trinity.domain.models import IncidentReport, TrustLevel
from trinity.domain.trace import InvestigationTrace
from trinity.engine import ForensicReplayer, InvestigationEngine, ReportFormatter
from trinity.infrastructure import (
    BundleReadError,
    FilesystemIncidentBundleConnector,
)
from trinity.security import SecretRedactor, sanitize_untrusted_text

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BUNDLES_ROOT = REPO_ROOT / "demo" / "incident_bundles"

# Explicit allowlist of the seven demo scenario directory IDs.
# Display names contain UI titles only — never precomputed diagnoses or scores.
SCENARIO_DISPLAY_NAMES: dict[str, str] = {
    "ambiguous_insufficient_evidence": "Ambiguous / Insufficient Evidence",
    "api_dependency_rate_limit": "API Dependency Rate Limit",
    "auth_permission_failure": "Auth & Permission Failure",
    "data_pipeline_failure": "Data Pipeline Failure",
    "infra_config_degradation": "Infrastructure & Config Degradation",
    "schema_contract_mismatch": "Schema / Data Contract Mismatch",
    "sql_transformation_defect": "SQL Transformation Defect",
}

ALLOWED_SCENARIO_IDS: frozenset[str] = frozenset(SCENARIO_DISPLAY_NAMES.keys())

_EXCLUDED_CATEGORY_KINDS: frozenset[BundleArtifactKind] = frozenset(
    {BundleArtifactKind.MANIFEST, BundleArtifactKind.SIGNAL}
)

_UNIX_ABS_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9_:/.-])/(?:home|tmp|var|opt|etc|usr|root|srv|mnt|proc|sys)(?:/[^\s'\"`)]*)?"
)
_WINDOWS_ABS_PATH_RE = re.compile(r"\b[A-Za-z]:\\[^\s'\"`)]*")
_MAX_PUBLIC_ERROR_LENGTH = 500


class ScenarioNotFoundError(LookupError):
    """Raised when a requested scenario ID is not in the allowlist."""


class TrinityApiService:
    """Stateless service delegating all logic to the real TRINITY engine."""

    def __init__(
        self,
        *,
        bundles_root: Path | None = None,
        allowlist: frozenset[str] | None = None,
        redactor: SecretRedactor | None = None,
    ) -> None:
        self._bundles_root = bundles_root if bundles_root is not None else DEFAULT_BUNDLES_ROOT
        self._allowlist = allowlist if allowlist is not None else ALLOWED_SCENARIO_IDS
        self._redactor = redactor if redactor is not None else SecretRedactor()
        self._replayer = ForensicReplayer()

    def _safe_description(self, raw: str) -> str:
        cleaned = sanitize_untrusted_text(raw)
        return str(self._redactor.redact_text(cleaned, field_path="$.description").value)

    def _resolve_bundle_dir(self, scenario_id: str) -> Path:
        if scenario_id not in self._allowlist:
            raise ScenarioNotFoundError("Requested scenario was not found.")
        try:
            canonical_root = self._bundles_root.resolve(strict=True)
        except OSError as exc:
            raise BundleReadError("Configured scenario bundle root is unavailable.") from exc

        candidate_raw = canonical_root / scenario_id
        try:
            candidate = candidate_raw.resolve(strict=True)
        except FileNotFoundError as exc:
            raise ScenarioNotFoundError("Requested scenario was not found.") from exc
        except OSError as exc:
            raise BundleReadError("Unable to access requested scenario bundle.") from exc

        if not candidate.is_relative_to(canonical_root) or candidate == canonical_root:
            raise ScenarioNotFoundError("Requested scenario was not found.")
        if not candidate.is_dir():
            raise BundleReadError("Scenario bundle target is not a directory.")
        return candidate

    def _open_connector(self, scenario_id: str) -> FilesystemIncidentBundleConnector:
        bundle_dir = self._resolve_bundle_dir(scenario_id)
        return FilesystemIncidentBundleConnector(
            bundle_dir,
            redactor=self._redactor,
        )

    @staticmethod
    def _extract_categories(manifest: BundleManifest) -> tuple[str, ...]:
        categories = {
            artifact.kind.value
            for artifact in manifest.artifacts
            if artifact.kind not in _EXCLUDED_CATEGORY_KINDS
        }
        return tuple(sorted(categories))

    def list_scenarios(self) -> tuple[ScenarioSummary, ...]:
        """List all allowlisted scenarios by reading their validated manifests."""
        summaries: list[ScenarioSummary] = []
        for scenario_id in sorted(self._allowlist):
            connector = self._open_connector(scenario_id)
            manifest = connector.load_manifest()
            categories = self._extract_categories(manifest)
            readable_count = sum(
                1 for a in manifest.artifacts if a.kind not in _EXCLUDED_CATEGORY_KINDS
            )
            summaries.append(
                ScenarioSummary(
                    scenario_id=scenario_id,
                    bundle_id=manifest.bundle_id,
                    name=SCENARIO_DISPLAY_NAMES.get(
                        scenario_id,
                        scenario_id.replace("_", " ").title(),
                    ),
                    description=self._safe_description(manifest.description),
                    created_at=manifest.created_at,
                    evidence_categories=categories,
                    artifact_count=readable_count,
                    synthetic=bool(manifest.metadata.get("synthetic", False)),
                )
            )
        return tuple(summaries)

    def get_manifest(self, scenario_id: str) -> ScenarioManifestResponse:
        """Return a safe, validated manifest preview with zero host filesystem paths."""
        connector = self._open_connector(scenario_id)
        manifest = connector.load_manifest()
        artifacts = tuple(
            ManifestArtifactSummary(
                artifact_id=a.artifact_id,
                name=PurePosixPath(a.relative_path).name,
                relative_path=a.relative_path,
                kind=a.kind.value,
                media_type=a.media_type,
                size_bytes=a.size_bytes,
                sha256=a.sha256,
                trust_level=TrustLevel.UNTRUSTED,
            )
            for a in manifest.artifacts
        )
        return ScenarioManifestResponse(
            scenario_id=scenario_id,
            bundle_id=manifest.bundle_id,
            schema_version=manifest.schema_version,
            created_at=manifest.created_at,
            description=self._safe_description(manifest.description),
            artifact_count=len(artifacts),
            total_size_bytes=sum(a.size_bytes for a in artifacts),
            evidence_categories=self._extract_categories(manifest),
            artifacts=artifacts,
            synthetic=bool(manifest.metadata.get("synthetic", False)),
        )

    def investigate(
        self,
        *,
        scenario_id: str,
        budget: InvestigationBudget | None = None,
        random_seed: int = 0,
    ) -> InvestigateResponse:
        """Execute a real read-only investigation through InvestigationEngine."""
        connector = self._open_connector(scenario_id)
        engine = InvestigationEngine(
            budget=budget,
            redactor=self._redactor,
            random_seed=random_seed,
        )
        outcome = engine.investigate(connector)
        markdown_report = ReportFormatter.render_markdown(outcome)
        return InvestigateResponse(
            scenario_id=scenario_id,
            bundle_id=outcome.bundle_id,
            confidence_note=CONFIDENCE_SCORE_NOTE,
            outcome=outcome,
            markdown_report=markdown_report,
        )

    def replay(
        self,
        *,
        trace: InvestigationTrace,
        report: IncidentReport | None = None,
    ) -> ReplayResponse:
        """Verify and reconstruct a recorded trace using ForensicReplayer."""
        verification = self._replayer.replay(trace, report=report)
        limitations: list[str] = [
            "Diagnosis narrative, hypotheses, evidence summaries, metadata, and provenance "
            "are not cryptographically authenticated by the current replay verifier."
        ]
        if report is None:
            limitations.append(TRACE_ONLY_REPLAY_LIMITATION)
        return ReplayResponse(
            verification=verification,
            verification_scope=REPLAY_VERIFICATION_SCOPE,
            report_fully_authenticated=False,
            limitations=tuple(limitations),
        )

    def sanitize_error_message(self, message: str) -> str:
        """Strip repository/bundle roots, absolute paths, and secrets from error text."""
        sanitized = message
        root_candidates = {str(self._bundles_root), str(REPO_ROOT)}
        with contextlib.suppress(OSError):
            root_candidates.add(str(self._bundles_root.resolve(strict=False)))
        with contextlib.suppress(OSError):
            root_candidates.add(str(REPO_ROOT.resolve(strict=False)))
        for root_str in sorted(root_candidates, key=len, reverse=True):
            if root_str:
                sanitized = sanitized.replace(root_str, "<path>")

        sanitized = _UNIX_ABS_PATH_RE.sub("<path>", sanitized)
        sanitized = _WINDOWS_ABS_PATH_RE.sub("<path>", sanitized)
        redacted = str(self._redactor.redact_text(sanitized, field_path="$.error").value)
        if len(redacted) > _MAX_PUBLIC_ERROR_LENGTH:
            return redacted[: _MAX_PUBLIC_ERROR_LENGTH - 3] + "..."
        return redacted
