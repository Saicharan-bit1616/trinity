"""Tests for the strictly read-only Prometheus connector using httpx.MockTransport."""

from __future__ import annotations

import json
from datetime import UTC, datetime

import httpx
import pytest

from trinity.connectors.base import (
    ConnectorUnavailableError,
    ConnectorValidationError,
)
from trinity.domain.models import DiagnosisStatus
from trinity.engine import InvestigationEngine
from trinity.infrastructure.prometheus_connector import (
    PrometheusReadOnlyConnector,
    validate_service_label,
)


def _mock_prometheus(values: dict[str, float], info_labels: dict[str, str] | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/-/ready":
            return httpx.Response(200, text="Prometheus Server is Ready.")
        if request.url.path == "/api/v1/query":
            q = request.url.params.get("query", "")
            if "demo_service_info" in q:
                labels = info_labels or {
                    "service": "orders-api",
                    "version": "1.2.0",
                    "config_changed": "false",
                }
                return httpx.Response(
                    200,
                    json={
                        "status": "success",
                        "data": {
                            "resultType": "vector",
                            "result": [{"metric": labels, "value": [1700000000, "1"]}],
                        },
                    },
                )
            matched = 0.0
            for key, val in values.items():
                if key in q:
                    matched = val
                    break
            return httpx.Response(
                200,
                json={
                    "status": "success",
                    "data": {
                        "resultType": "vector",
                        "result": [{"metric": {}, "value": [1700000000, str(matched)]}],
                    },
                },
            )
        return httpx.Response(404)

    return httpx.MockTransport(handler)


def test_validate_service_label_rejects_promql_injection() -> None:
    assert validate_service_label("orders-api") == "orders-api"
    with pytest.raises(ConnectorValidationError):
        validate_service_label('orders-api"} or vector(1) #')


def test_prometheus_connector_blocks_disallowed_paths_and_is_read_only() -> None:
    conn = PrometheusReadOnlyConnector("http://127.0.0.1:9090")
    assert conn.read_only is True
    assert conn.metadata.read_only is True
    with pytest.raises(ConnectorValidationError):
        conn._get_json("/api/v1/admin/tsdb/delete_series")


def test_prometheus_auth_spike_produces_real_evidence_and_diagnosis() -> None:
    transport = _mock_prometheus(
        values={
            'status=~"401|403"': 42.0,
            "demo_auth_failures_total": 35.0,
            'status="429"': 0.0,
            "demo_memory_utilization_ratio": 0.42,
        },
        info_labels={
            "service": "orders-api",
            "version": "1.3.0",
            "config_changed": "true",
            "config_change_ts": "2026-12-24T11:55:00Z",
            "config_change_summary": "iam_policy updated token_issuer role key rotation mismatch",
        },
    )
    conn = PrometheusReadOnlyConnector("http://127.0.0.1:9090", transport=transport)
    assert conn.health_check() is True

    live_bundle = conn.build_incident_connector(
        service="orders-api",
        lookback_minutes=5,
        baseline_minutes=20,
        now=datetime(2026, 12, 24, 12, 0, 0, tzinfo=UTC),
    )
    outcome = InvestigationEngine().investigate(live_bundle)
    assert outcome.report.diagnosis.primary_hypothesis_id == "hyp-auth_permission"
    assert outcome.report.diagnosis.root_cause_statement is not None
    assert len(outcome.report.diagnosis.supporting_evidence_ids) >= 1


def test_prometheus_unknown_anomaly_returns_insufficient_evidence() -> None:
    transport = _mock_prometheus(
        values={"demo_custom_anomaly_events_total": 25.0},
    )
    conn = PrometheusReadOnlyConnector("http://127.0.0.1:9090", transport=transport)
    live_bundle = conn.build_incident_connector(
        service="orders-api",
        now=datetime(2026, 12, 24, 12, 0, 0, tzinfo=UTC),
    )
    outcome = InvestigationEngine().investigate(live_bundle)
    assert outcome.report.diagnosis.status == DiagnosisStatus.INSUFFICIENT_EVIDENCE
    assert outcome.report.diagnosis.root_cause_statement is None


def test_prometheus_offline_raises_unavailable_error() -> None:
    def fail(_request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    conn = PrometheusReadOnlyConnector(
        "http://127.0.0.1:9090",
        transport=httpx.MockTransport(fail),
    )
    assert conn.health_check() is False
    with pytest.raises(ConnectorUnavailableError):
        conn.build_incident_connector(service="orders-api")


def test_prometheus_oversize_response_rejected() -> None:
    big = json.dumps({"status": "success", "padding": "x" * 2048}).encode()

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=big)

    conn = PrometheusReadOnlyConnector(
        "http://127.0.0.1:9090",
        max_response_bytes=512,
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ConnectorUnavailableError):
        conn.query_instant("up")
