"""API tests for additive live Prometheus, generalized evidence, and Ed25519 attestation routes."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import httpx
from api.index import create_app
from fastapi.testclient import TestClient

from trinity.infrastructure.prometheus_connector import PrometheusReadOnlyConnector
from trinity.security.signing import Ed25519ReportSigner


def _mock_prom_transport(values: dict[str, float], info_labels: dict[str, str] | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/-/ready":
            return httpx.Response(200, text="ok")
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


def test_live_status_unconfigured_returns_honest_fallback() -> None:
    app = create_app(prometheus_url="")
    client = TestClient(app)
    r = client.get("/api/live/status")
    assert r.status_code == 200
    body = r.json()
    assert body["configured"] is False
    assert body["reachable"] is False
    assert body["fallback"] == "offline_bundles"

    inv = client.post("/api/investigate/live", json={"service": "orders-api"})
    assert inv.status_code == 503
    assert inv.json()["error"]["code"] == "connector_unavailable"


def test_live_investigate_rejects_arbitrary_url_and_raw_promql() -> None:
    app = create_app(prometheus_url="")
    client = TestClient(app)
    r1 = client.post(
        "/api/investigate/live",
        json={"service": "orders-api", "prometheus_url": "http://169.254.169.254"},
    )
    assert r1.status_code == 422
    r2 = client.post(
        "/api/investigate/live",
        json={"service": 'orders-api"} or vector(1)#'},
    )
    assert r2.status_code == 422


def test_live_investigate_and_attestation_verify_and_tamper_detection() -> None:
    signer = Ed25519ReportSigner()
    five_min_ago = (datetime.now(tz=UTC) - timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
    prom = PrometheusReadOnlyConnector(
        "http://127.0.0.1:9090",
        transport=_mock_prom_transport(
            values={
                'status=~"401|403"': 48.0,
                "demo_auth_failures_total": 30.0,
                'status="429"': 0.0,
                "demo_memory_utilization_ratio": 0.40,
            },
            info_labels={
                "service": "orders-api",
                "version": "1.3.0",
                "config_changed": "true",
                "config_change_ts": five_min_ago,
                "config_change_summary": (
                    "iam_policy updated token_issuer role key rotation mismatch"
                ),
            },
        ),
    )
    app = create_app(prometheus_connector=prom, signer=signer)
    client = TestClient(app)

    status = client.get("/api/live/status")
    assert status.status_code == 200
    assert status.json()["reachable"] is True

    inv = client.post("/api/investigate/live", json={"service": "orders-api"})
    assert inv.status_code == 200
    data = inv.json()
    assert data["source_mode"] == "live_prometheus"
    assert data["outcome"]["report"]["diagnosis"]["primary_hypothesis_id"] == "hyp-auth_permission"
    assert data["attestation"]["payload"]["algorithm"] == "Ed25519"
    assert "## Cryptographic Attestation (Ed25519)" in data["markdown_report"]

    # Valid pinned verification
    v_ok = client.post(
        "/api/verify-attestation",
        json={
            "outcome": data["outcome"],
            "attestation": data["attestation"],
            "trusted_public_key_b64": signer.public_key_b64,
        },
    )
    assert v_ok.status_code == 200
    assert v_ok.json()["valid"] is True
    assert v_ok.json()["key_trust"] == "caller_pinned"

    # Tampered confidence must fail
    tampered = json.loads(json.dumps(data["outcome"]))
    tampered["report"]["diagnosis"]["uncertainty"]["confidence"] = 0.09
    v_bad = client.post(
        "/api/verify-attestation",
        json={
            "outcome": tampered,
            "attestation": data["attestation"],
            "trusted_public_key_b64": signer.public_key_b64,
        },
    )
    assert v_bad.status_code == 200
    assert v_bad.json()["valid"] is False
    assert "diagnosis_sha256 mismatch" in v_bad.json()["mismatches"]


def test_custom_evidence_endpoint_supports_unknown_incident() -> None:
    app = create_app(prometheus_url="")
    client = TestClient(app)
    now = datetime(2026, 12, 24, 12, 0, 0, tzinfo=UTC).isoformat()
    payload = {
        "signal": {
            "signal_id": "sig-custom-42",
            "title": "Unknown cache anomaly",
            "summary": "Custom signal without scenario ID.",
            "severity": "medium",
            "incident_class": "unknown",
            "detected_at": now,
            "received_at": now,
            "affected_components": ["search-index"],
            "source": {
                "source_kind": "alert",
                "source_name": "custom",
                "location": "live://alert/42",
            },
        },
        "evidence_records": [
            {
                "record_id": "rec-1",
                "summary": "Unclassified shard skew spike",
                "source": {
                    "source_kind": "metrics",
                    "source_name": "custom-metrics",
                    "location": "live://metrics/shard_skew",
                },
                "content": {
                    "service": "search-index",
                    "metrics": [
                        {
                            "name": "shard_rebalance_divergence",
                            "current": 91.0,
                            "baseline": 5.0,
                            "threshold": 15.0,
                            "timestamp": now,
                        }
                    ],
                },
                "observed_at": now,
            }
        ],
    }
    r = client.post("/api/investigate/evidence", json=payload)
    assert r.status_code == 200
    data = r.json()
    assert data["source_mode"] == "custom_evidence"
    assert data["outcome"]["report"]["diagnosis"]["status"] == "insufficient_evidence"
    assert data["outcome"]["report"]["diagnosis"]["root_cause_statement"] is None
    assert data["attestation"]["payload"]["algorithm"] == "Ed25519"
