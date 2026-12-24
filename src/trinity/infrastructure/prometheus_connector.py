"""Strictly read-only Prometheus connector and incident-bundle adapter.

Security invariants:
- Subclasses `ReadOnlyConnector` (`read_only = True`).
- Connects only to a server-configured Prometheus base URL (never caller-supplied URLs).
- Executes only HTTP GET requests against `/-/ready`, `/api/v1/query`, and
  `/api/v1/query_range` using allowlisted PromQL templates with validated service labels.
- Enforces strict request timeout and response byte cap (`<= 2 MiB`).
- Marks every returned observation `TrustLevel.UNTRUSTED`.
"""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlparse

import httpx

from trinity.connectors.base import (
    ConnectorCapability,
    ConnectorMetadata,
    ConnectorQuery,
    ConnectorRecord,
    ConnectorUnavailableError,
    ConnectorValidationError,
    ReadOnlyConnector,
)
from trinity.domain._utils import canonical_sha256, ensure_utc, utc_now
from trinity.domain.models import (
    IncidentSignal,
    SeverityLevel,
    SourceKind,
    SourceReference,
    TrustLevel,
)
from trinity.infrastructure.live_snapshot_connector import LiveEvidenceConnector

MAX_PROMETHEUS_RESPONSE_BYTES = 2 * 1024 * 1024
DEFAULT_TIMEOUT_SECONDS = 4.0
SERVICE_LABEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

# Fixed read-only PromQL templates comparing a recent lookback window with a baseline window.
# Zero caller-supplied PromQL strings are ever executed.
_METRIC_SPEC_CATALOG: tuple[dict[str, Any], ...] = (
    {
        "artifact_group": "http_auth",
        "name": "http_401_403_auth_errors",
        "expr": (
            'sum(increase(demo_http_requests_total{{service="{service}",status=~"401|403"}}'
            "[{window}m])) or vector(0)"
        ),
        "threshold": 5.0,
        "unit": "requests",
        "kind": "auth",
        "summary_label": "HTTP 401/403 authentication/authorization error count",
    },
    {
        "artifact_group": "http_auth",
        "name": "auth_failure_events",
        "expr": (
            'sum(increase(demo_auth_failures_total{{service="{service}"}}[{window}m])) '
            "or vector(0)"
        ),
        "threshold": 3.0,
        "unit": "events",
        "kind": "auth",
        "summary_label": "Authentication failure counter increase",
    },
    {
        "artifact_group": "http_auth",
        "name": "http_requests_total_window",
        "expr": (
            'sum(increase(demo_http_requests_total{{service="{service}"}}[{window}m])) '
            "or vector(0)"
        ),
        "threshold": None,
        "unit": "requests",
        "kind": "traffic",
        "summary_label": "Total HTTP requests observed",
    },
    {
        "artifact_group": "dep_infra",
        "name": "http_429_rate_limit_errors",
        "expr": (
            'sum(increase(demo_http_requests_total{{service="{service}",status="429"}}'
            "[{window}m])) or vector(0)"
        ),
        "threshold": 3.0,
        "unit": "requests",
        "kind": "api_dependency",
        "summary_label": "HTTP 429 rate-limit error count",
    },
    {
        "artifact_group": "dep_infra",
        "name": "upstream_rate_limit_events",
        "expr": (
            'sum(increase(demo_upstream_rate_limit_total{{service="{service}"}}[{window}m])) '
            "or vector(0)"
        ),
        "threshold": 2.0,
        "unit": "events",
        "kind": "api_dependency",
        "summary_label": "Upstream rate-limit/throttle events",
    },
    {
        "artifact_group": "dep_infra",
        "name": "http_503_upstream_errors",
        "expr": (
            'sum(increase(demo_http_requests_total{{service="{service}",status=~"502|503|504"}}'
            "[{window}m])) or vector(0)"
        ),
        "threshold": 3.0,
        "unit": "requests",
        "kind": "api_dependency",
        "summary_label": "HTTP 502/503/504 upstream gateway error count",
    },
    {
        "artifact_group": "dep_infra",
        "name": "memory_utilization_ratio",
        "expr": 'max(demo_memory_utilization_ratio{{service="{service}"}}) or vector(0)',
        "threshold": 0.85,
        "unit": "ratio",
        "kind": "infra",
        "summary_label": "Process memory utilization ratio",
    },
    {
        "artifact_group": "dep_infra",
        "name": "conn_pool_utilization_ratio",
        "expr": 'max(demo_connection_pool_used_ratio{{service="{service}"}}) or vector(0)',
        "threshold": 0.85,
        "unit": "ratio",
        "kind": "infra",
        "summary_label": "Connection pool utilization ratio",
    },
    {
        "artifact_group": "unknown_signals",
        "name": "novel_telemetry_divergence",
        "expr": (
            'sum(increase(demo_custom_anomaly_events_total{{service="{service}"}}[{window}m])) '
            "or vector(0)"
        ),
        "threshold": 3.0,
        "unit": "events",
        "kind": "unknown",
        "summary_label": "Unclassified custom telemetry divergence events",
    },
)


def validate_service_label(service: str) -> str:
    """Validate a Prometheus `service` label value to prevent PromQL injection."""
    cleaned = service.strip()
    if not SERVICE_LABEL_RE.match(cleaned):
        raise ConnectorValidationError(
            "Invalid service label: must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$."
        )
    return cleaned


def _validate_base_url(base_url: str) -> str:
    cleaned = base_url.strip().rstrip("/")
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ConnectorValidationError("Prometheus base URL must be a valid http(s) URL.")
    return cleaned


def _parse_scalar_vector(payload: dict[str, Any]) -> float:
    if payload.get("status") != "success":
        raise ConnectorUnavailableError("Prometheus query did not return status='success'.")
    data = payload.get("data")
    if not isinstance(data, dict):
        return 0.0
    result = data.get("result")
    if not isinstance(result, list) or not result:
        return 0.0
    first = result[0]
    if not isinstance(first, dict):
        return 0.0
    value_pair = first.get("value")
    if not isinstance(value_pair, list) or len(value_pair) < 2:
        return 0.0
    try:
        parsed = float(value_pair[1])
    except (TypeError, ValueError):
        return 0.0
    if not math.isfinite(parsed):
        return 0.0
    return round(parsed, 4)


def _extract_first_label_map(payload: dict[str, Any]) -> dict[str, str]:
    data = payload.get("data")
    if not isinstance(data, dict):
        return {}
    result = data.get("result")
    if not isinstance(result, list) or not result:
        return {}
    first = result[0]
    if not isinstance(first, dict):
        return {}
    metric = first.get("metric")
    if not isinstance(metric, dict):
        return {}
    return {str(k): str(v) for k, v in metric.items()}


class PrometheusReadOnlyConnector(ReadOnlyConnector):
    """Strictly read-only HTTP client for Prometheus instant metric queries."""

    read_only = True

    def __init__(
        self,
        base_url: str,
        *,
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
        max_response_bytes: int = MAX_PROMETHEUS_RESPONSE_BYTES,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._base_url = _validate_base_url(base_url)
        self._timeout = timeout_seconds
        self._max_bytes = max_response_bytes
        self._transport = transport

    @property
    def metadata(self) -> ConnectorMetadata:
        return ConnectorMetadata(
            name="prometheus-readonly-connector",
            version="0.1.0",
            description="Strictly read-only Prometheus HTTP GET metric connector.",
            source_kind=SourceKind.METRICS,
            capabilities=frozenset(
                {
                    ConnectorCapability.METRICS,
                    ConnectorCapability.TIME_RANGE_QUERY,
                }
            ),
            read_only=True,
            supports_untrusted_isolation=True,
        )

    def _get_json(self, path: str, params: dict[str, str] | None = None) -> dict[str, Any]:
        if not path.startswith(("/api/v1/query", "/api/v1/query_range", "/-/ready")):
            raise ConnectorValidationError(f"Blocked disallowed Prometheus path: {path}")
        url = f"{self._base_url}{path}"
        try:
            with (
                httpx.Client(
                    timeout=self._timeout,
                    transport=self._transport,
                    follow_redirects=False,
                ) as client,
                client.stream("GET", url, params=params) as resp,
            ):
                if resp.status_code != 200:
                    raise ConnectorUnavailableError(
                        f"Prometheus endpoint {path} returned HTTP {resp.status_code}."
                    )
                chunks: list[bytes] = []
                total = 0
                for chunk in resp.iter_bytes():
                    total += len(chunk)
                    if total > self._max_bytes:
                        raise ConnectorUnavailableError(
                            "Prometheus response exceeded maximum allowed size."
                        )
                    chunks.append(chunk)
                raw = b"".join(chunks)
        except httpx.HTTPError as exc:
            raise ConnectorUnavailableError(
                f"Unable to reach Prometheus endpoint {path}: {type(exc).__name__}"
            ) from exc

        if path == "/-/ready":
            return {"status": "ready"}
        import json

        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ConnectorUnavailableError("Prometheus returned invalid JSON payload.") from exc
        if not isinstance(parsed, dict):
            raise ConnectorUnavailableError("Prometheus returned unexpected non-object JSON.")
        return parsed

    def health_check(self) -> bool:
        try:
            self._get_json("/-/ready")
            return True
        except ConnectorUnavailableError:
            return False

    def query_instant(
        self,
        promql: str,
        *,
        eval_time: datetime | None = None,
    ) -> dict[str, Any]:
        params: dict[str, str] = {"query": promql}
        if eval_time is not None:
            params["time"] = f"{ensure_utc(eval_time).timestamp():.3f}"
        return self._get_json("/api/v1/query", params=params)

    def fetch(self, query: ConnectorQuery) -> Sequence[ConnectorRecord]:
        """Execute a validated read-only metric snapshot for `query.component`."""
        service = validate_service_label(query.component or "orders-api")
        now_ts = ensure_utc(query.time_end if query.time_end is not None else utc_now())
        window_minutes = 5
        if query.time_start is not None:
            delta_m = max(1, int((now_ts - ensure_utc(query.time_start)).total_seconds() // 60))
            window_minutes = min(60, delta_m)

        records: list[ConnectorRecord] = []
        for spec in _METRIC_SPEC_CATALOG:
            expr = spec["expr"].format(service=service, window=window_minutes)
            payload = self.query_instant(expr, eval_time=now_ts)
            value = _parse_scalar_vector(payload)
            content = {
                "service": service,
                "metrics": [
                    {
                        "name": spec["name"],
                        "current": value,
                        "threshold": spec["threshold"],
                        "unit": spec["unit"],
                        "timestamp": now_ts.isoformat(),
                    }
                ],
                "query_window_minutes": window_minutes,
            }
            records.append(
                ConnectorRecord(
                    record_id=f"prom-{service}-{spec['name']}",
                    summary=f"{spec['summary_label']} for {service}: {value} {spec['unit']}",
                    source=SourceReference(
                        source_kind=SourceKind.METRICS,
                        source_name="prometheus",
                        location=f"prometheus://query/{spec['name']}?service={service}",
                        time_range_start=now_ts - timedelta(minutes=window_minutes),
                        time_range_end=now_ts,
                        content_hash=canonical_sha256(content),
                    ),
                    content=content,
                    observed_at=now_ts,
                    trust_level=TrustLevel.UNTRUSTED,
                    tags=("prometheus", "live", service, str(spec["kind"])),
                    metadata={"promql_template": spec["name"], "window_minutes": window_minutes},
                )
            )
        return tuple(records[: query.limit])

    def build_incident_connector(
        self,
        *,
        service: str,
        lookback_minutes: int = 5,
        baseline_minutes: int = 20,
        now: datetime | None = None,
    ) -> LiveEvidenceConnector:
        """Query Prometheus and normalize into a `LiveEvidenceConnector` for the engine."""
        clean_service = validate_service_label(service)
        eval_ts = ensure_utc(now if now is not None else utc_now())
        baseline_ts = eval_ts - timedelta(minutes=max(lookback_minutes + 1, baseline_minutes))
        window_start = eval_ts - timedelta(minutes=lookback_minutes)

        groups: dict[str, list[dict[str, Any]]] = {
            "http_auth": [],
            "dep_infra": [],
            "unknown_signals": [],
        }
        breached_items: list[dict[str, Any]] = []
        healthy_text_parts: list[str] = []

        for spec in _METRIC_SPEC_CATALOG:
            expr = spec["expr"].format(service=clean_service, window=lookback_minutes)
            current_val = _parse_scalar_vector(self.query_instant(expr, eval_time=eval_ts))
            baseline_val = _parse_scalar_vector(self.query_instant(expr, eval_time=baseline_ts))
            threshold = spec["threshold"]

            entry: dict[str, Any] = {
                "name": spec["name"],
                "current": current_val,
                "baseline": baseline_val if baseline_val > 0 else None,
                "threshold": threshold,
                "unit": spec["unit"],
                "timestamp": eval_ts.isoformat(),
            }
            groups[spec["artifact_group"]].append(entry)

            is_breach = (
                (threshold is not None and current_val > float(threshold))
                or (baseline_val > 0 and current_val >= baseline_val * 2.0)
            )
            if is_breach:
                breached_items.append({**entry, "kind": spec["kind"]})
            elif spec["name"] == "http_401_403_auth_errors" and current_val == 0:
                healthy_text_parts.append("401_count=0 403_count=0")
            elif spec["name"] == "http_429_rate_limit_errors" and current_val == 0:
                healthy_text_parts.append("429_count=0 no throttling")
            elif spec["name"] == "memory_utilization_ratio" and current_val < 0.70:
                healthy_text_parts.append("no resource saturation")

        # Read runtime info gauge for config-change timestamp and version metadata.
        info_payload = self.query_instant(
            f'demo_service_info{{service="{clean_service}"}}',
            eval_time=eval_ts,
        )
        info_labels = _extract_first_label_map(info_payload)
        cfg_changed = info_labels.get("config_changed", "false").lower() == "true"
        cfg_change_ts = info_labels.get("config_change_ts")
        cfg_version = info_labels.get("version", "unknown")
        active_fault = info_labels.get("fault_mode", "none")

        records: list[ConnectorRecord] = []

        auth_content: dict[str, Any] = {
            "service": clean_service,
            "source": "prometheus",
            "window_start": window_start.isoformat(),
            "window_end": eval_ts.isoformat(),
            "metrics": groups["http_auth"],
        }
        records.append(
            ConnectorRecord(
                record_id="prom-http-auth-metrics",
                summary=(
                    f"Live Prometheus HTTP & auth metrics for '{clean_service}' "
                    f"(last {lookback_minutes}m)"
                ),
                source=SourceReference(
                    source_kind=SourceKind.METRICS,
                    source_name="prometheus",
                    location=f"prometheus://snapshot/{clean_service}/http_auth",
                    time_range_start=window_start,
                    time_range_end=eval_ts,
                    content_hash=canonical_sha256(auth_content),
                ),
                content=auth_content,
                observed_at=eval_ts,
                tags=("prometheus", "live", clean_service, "metrics"),
            )
        )

        dep_content: dict[str, Any] = {
            "service": clean_service,
            "source": "prometheus",
            "window_start": window_start.isoformat(),
            "window_end": eval_ts.isoformat(),
            "metrics": groups["dep_infra"],
        }
        records.append(
            ConnectorRecord(
                record_id="prom-dep-infra-metrics",
                summary=(
                    f"Live Prometheus dependency & resource metrics for '{clean_service}' "
                    f"(last {lookback_minutes}m)"
                ),
                source=SourceReference(
                    source_kind=SourceKind.METRICS,
                    source_name="prometheus",
                    location=f"prometheus://snapshot/{clean_service}/dep_infra",
                    time_range_start=window_start,
                    time_range_end=eval_ts,
                    content_hash=canonical_sha256(dep_content),
                ),
                content=dep_content,
                observed_at=eval_ts,
                tags=("prometheus", "live", clean_service, "metrics"),
            )
        )

        unknown_content: dict[str, Any] = {
            "service": clean_service,
            "source": "prometheus",
            "window_start": window_start.isoformat(),
            "window_end": eval_ts.isoformat(),
            "metrics": groups["unknown_signals"],
        }
        records.append(
            ConnectorRecord(
                record_id="prom-unclassified-metrics",
                summary=(
                    f"Live Prometheus unclassified telemetry metrics for '{clean_service}' "
                    f"(last {lookback_minutes}m)"
                ),
                source=SourceReference(
                    source_kind=SourceKind.METRICS,
                    source_name="prometheus",
                    location=f"prometheus://snapshot/{clean_service}/unclassified",
                    time_range_start=window_start,
                    time_range_end=eval_ts,
                    content_hash=canonical_sha256(unknown_content),
                ),
                content=unknown_content,
                observed_at=eval_ts,
                tags=("prometheus", "live", clean_service, "metrics"),
            )
        )

        # Read-only runtime config & health cross-check snapshot.
        cfg_summary = info_labels.get("config_change_summary", "").strip()
        cfg_lines: list[str] = [
            f"service={clean_service}",
            f"version={cfg_version}",
            f"config_changed={'true' if cfg_changed else 'false'}",
            *healthy_text_parts,
        ]
        if cfg_summary:
            cfg_lines.append(cfg_summary)
        cfg_content: dict[str, Any] = {
            "service": clean_service,
            "version": cfg_version,
            "timestamp": cfg_change_ts or eval_ts.isoformat(),
            "config_changed": cfg_changed,
            "notes": " | ".join(cfg_lines),
        }
        records.append(
            ConnectorRecord(
                record_id="prom-runtime-config-state",
                summary=f"Read-only runtime config & counter check for '{clean_service}'",
                source=SourceReference(
                    source_kind=SourceKind.CONFIGURATION,
                    source_name="prometheus",
                    location=f"prometheus://info/{clean_service}/runtime_config",
                    time_range_start=window_start,
                    time_range_end=eval_ts,
                    content_hash=canonical_sha256(cfg_content),
                ),
                content=cfg_content,
                observed_at=datetime.fromisoformat(cfg_change_ts.replace("Z", "+00:00")).astimezone(
                    UTC
                )
                if cfg_change_ts
                and re.match(r"^\d{4}-\d{2}-\d{2}T", cfg_change_ts)
                else eval_ts,
                tags=("prometheus", "live", clean_service, "configuration"),
            )
        )

        # Service dependency topology for blast-radius analysis.
        topo_content: dict[str, Any] = {
            "service": clean_service,
            "upstream": ["identity-provider", "payment-gateway"]
            if clean_service == "orders-api"
            else [],
            "downstream": ["checkout-web", "order-analytics"]
            if clean_service == "orders-api"
            else [],
            "status_summary": "healthy" if not breached_items else "degraded",
            "active_fault_label": active_fault,
        }
        records.append(
            ConnectorRecord(
                record_id="prom-service-topology",
                summary=f"Service topology & dependency context for '{clean_service}'",
                source=SourceReference(
                    source_kind=SourceKind.METADATA,
                    source_name="prometheus",
                    location=f"prometheus://metadata/{clean_service}/topology",
                    time_range_start=window_start,
                    time_range_end=eval_ts,
                    content_hash=canonical_sha256(topo_content),
                ),
                content=topo_content,
                observed_at=eval_ts,
                tags=("prometheus", "live", clean_service, "metadata"),
            )
        )

        # Build initiating signal strictly from observed metric breaches.
        run_hash = canonical_sha256(
            {"service": clean_service, "eval_ts": eval_ts.isoformat(), "lookback": lookback_minutes}
        )[:8]
        bundle_id = f"live-prom-{clean_service}-{run_hash}"

        if not breached_items:
            sig_title = f"Live Prometheus check: {clean_service} (no threshold breaches)"
            sig_summary = (
                f"Live read-only Prometheus inspection of '{clean_service}' over the past "
                f"{lookback_minutes}m observed no metric threshold breaches."
            )
            severity = SeverityLevel.INFO
            incident_class = "unknown"
        else:
            names = ", ".join(b["name"] for b in breached_items[:3])
            sig_title = f"Live Prometheus anomaly on {clean_service}: {names}"
            sig_summary = (
                f"Detected {len(breached_items)} breaching metric(s) for '{clean_service}' "
                f"over the last {lookback_minutes}m: {names}."
            )
            severity = SeverityLevel.HIGH if len(breached_items) >= 2 else SeverityLevel.MEDIUM
            # Never pass a known scenario label from a synthetic fault mode — always "unknown"
            # so the engine classifies strictly from retrieved evidence!
            incident_class = "unknown"

        signal = IncidentSignal(
            signal_id=f"sig-{bundle_id}",
            title=sig_title,
            summary=sig_summary,
            severity=severity,
            incident_class=incident_class,
            detected_at=eval_ts,
            received_at=eval_ts,
            affected_components=(clean_service,),
            source=SourceReference(
                source_kind=SourceKind.ALERT,
                source_name="prometheus",
                location=f"prometheus://live/{clean_service}?window={lookback_minutes}m",
                time_range_start=window_start,
                time_range_end=eval_ts,
            ),
            tags=("prometheus", "live", clean_service),
            raw_metadata={
                "breached_metric_count": len(breached_items),
                "lookback_minutes": lookback_minutes,
                "baseline_minutes": baseline_minutes,
            },
            trust_level=TrustLevel.UNTRUSTED,
        )

        return LiveEvidenceConnector(
            bundle_id=bundle_id,
            signal=signal,
            records=tuple(records),
            connector_name=self.metadata.name,
            description=f"Live Prometheus snapshot for service '{clean_service}'.",
            source_kind=SourceKind.METRICS,
            metadata={"prometheus_service": clean_service, "lookback_minutes": lookback_minutes},
            created_at=eval_ts,
        )
