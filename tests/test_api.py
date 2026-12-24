"""Comprehensive tests for the TRINITY FastAPI backend (Phase 1)."""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

import pytest
from api import API_VERSION
from api.index import MAX_REQUEST_BODY_BYTES, app, create_app
from api.service import ALLOWED_SCENARIO_IDS, DEFAULT_BUNDLES_ROOT
from fastapi.testclient import TestClient

from trinity import __version__ as ENGINE_VERSION


def _snapshot_tree(root: Path) -> dict[str, str]:
    return {
        p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(root.rglob("*"))
        if p.is_file()
    }


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


def test_health_endpoint_is_safe_and_accurate(client: TestClient) -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["cache-control"] == "no-store"
    assert res.headers["referrer-policy"] == "no-referrer"

    body = res.json()
    assert body == {
        "status": "ok",
        "engine_version": ENGINE_VERSION,
        "api_version": API_VERSION,
    }
    raw = res.text
    assert str(DEFAULT_BUNDLES_ROOT) not in raw
    assert "/home/" not in raw


def test_list_scenarios_returns_all_seven_without_diagnoses(client: TestClient) -> None:
    res = client.get("/api/scenarios")
    assert res.status_code == 200
    scenarios = res.json()["scenarios"]
    assert len(scenarios) == 7
    ids = {s["scenario_id"] for s in scenarios}
    assert ids == ALLOWED_SCENARIO_IDS

    for scenario in scenarios:
        assert scenario["bundle_id"]
        assert scenario["name"]
        assert scenario["evidence_categories"]
        assert scenario["artifact_count"] >= 1
        assert "diagnosis" not in scenario
        assert "confidence" not in scenario
        assert "root_cause_statement" not in scenario
        assert str(DEFAULT_BUNDLES_ROOT) not in json.dumps(scenario)


@pytest.mark.parametrize(
    "bad_id",
    [
        "nonexistent_scenario",
        "../secret",
        "..%2F..%2Fetc%2Fpasswd",
        "auth_permission_failure;rm -rf /",
    ],
)
def test_unknown_and_traversal_scenario_ids_rejected(client: TestClient, bad_id: str) -> None:
    manifest_res = client.get(f"/api/scenarios/{bad_id}/manifest")
    assert manifest_res.status_code == 404
    assert manifest_res.json()["error"]["code"] in {"scenario_not_found", "http_error"}

    investigate_res = client.post("/api/investigate", json={"scenario_id": bad_id})
    assert investigate_res.status_code == 404
    assert investigate_res.json()["error"]["code"] == "scenario_not_found"


def test_manifest_endpoint_returns_validated_safe_metadata(client: TestClient) -> None:
    res = client.get("/api/scenarios/auth_permission_failure/manifest")
    assert res.status_code == 200
    data = res.json()
    assert data["scenario_id"] == "auth_permission_failure"
    assert data["bundle_id"] == "syn-auth-permission-failure"
    assert data["artifact_count"] == 5
    assert data["total_size_bytes"] > 0
    assert "logs" in data["evidence_categories"]
    assert "git_diff" in data["evidence_categories"]
    assert "metrics" in data["evidence_categories"]
    assert "configuration" in data["evidence_categories"]

    for art in data["artifacts"]:
        assert art["artifact_id"]
        assert art["name"]
        assert art["relative_path"]
        assert not art["relative_path"].startswith("/")
        assert len(art["sha256"]) == 64
        assert art["trust_level"] == "untrusted"

    raw = res.text
    assert str(DEFAULT_BUNDLES_ROOT) not in raw
    assert "/home/" not in raw


@pytest.mark.parametrize(
    ("scenario_id", "expected_diagnosis", "expected_hyp"),
    [
        ("data_pipeline_failure", "confirmed_likely", "hyp-data_pipeline"),
        ("schema_contract_mismatch", "confirmed_likely", "hyp-schema_contract"),
        ("sql_transformation_defect", "confirmed_likely", "hyp-sql_transformation"),
        ("auth_permission_failure", "confirmed_likely", "hyp-auth_permission"),
        ("api_dependency_rate_limit", "confirmed_likely", "hyp-api_dependency"),
        ("infra_config_degradation", "confirmed_likely", "hyp-infra_config"),
        ("ambiguous_insufficient_evidence", "insufficient_evidence", "hyp-unknown"),
    ],
)
def test_investigate_all_seven_real_bundles(
    client: TestClient,
    scenario_id: str,
    expected_diagnosis: str,
    expected_hyp: str,
) -> None:
    res = client.post("/api/investigate", json={"scenario_id": scenario_id})
    assert res.status_code == 200
    body = res.json()
    assert body["scenario_id"] == scenario_id
    assert "not a calibrated probability" in body["confidence_note"].lower()
    assert "# TRINITY Investigation Report:" in body["markdown_report"]

    outcome = body["outcome"]
    diag = outcome["report"]["diagnosis"]
    assert diag["status"] == expected_diagnosis
    assert diag["primary_hypothesis_id"] == expected_hyp
    assert 0.05 <= diag["uncertainty"]["confidence"] <= 0.92
    assert outcome["report"]["evidence"]
    assert outcome["trace"]["events"]
    assert outcome["termination_reason"]
    assert outcome["resource_usage"]["evidence_recorded"] == len(outcome["report"]["evidence"])

    # Ensure zero host path or synthetic secret leakage.
    raw = res.text
    assert str(DEFAULT_BUNDLES_ROOT) not in raw
    if scenario_id == "auth_permission_failure":
        assert "syn_fake_token_should_be_redacted_123456" not in raw
        assert "sk-proj-syntheticfakeapikey00000000000000" not in raw


def test_investigate_budget_enforcement_and_validation(client: TestClient) -> None:
    tight = client.post(
        "/api/investigate",
        json={
            "scenario_id": "auth_permission_failure",
            "budget": {"max_steps": 10, "max_tool_calls": 2, "max_seconds": 5.0},
        },
    )
    assert tight.status_code == 200
    outcome = tight.json()["outcome"]
    assert outcome["termination_reason"] == "budget_exhausted_tool_calls"
    assert outcome["resource_usage"]["tool_calls_executed"] == 2
    assert outcome["resource_usage"]["artifacts_inspected"] == 1

    # Invalid budget values must fail validation cleanly.
    bad_budget = client.post(
        "/api/investigate",
        json={
            "scenario_id": "auth_permission_failure",
            "budget": {"max_steps": 0, "max_tool_calls": -1, "max_seconds": 0},
        },
    )
    assert bad_budget.status_code == 422
    assert bad_budget.json()["error"]["code"] == "validation_error"


def test_malformed_requests_and_oversized_payload_rejected(client: TestClient) -> None:
    missing = client.post("/api/investigate", json={})
    assert missing.status_code == 422
    assert missing.json()["error"]["code"] == "validation_error"

    extra = client.post(
        "/api/investigate",
        json={"scenario_id": "auth_permission_failure", "unexpected_field": True},
    )
    assert extra.status_code == 422
    assert extra.json()["error"]["code"] == "validation_error"

    invalid_json = client.post(
        "/api/investigate",
        content=b"{not valid json",
        headers={"Content-Type": "application/json"},
    )
    assert invalid_json.status_code == 422

    oversized = client.post(
        "/api/replay",
        content=b" " * (MAX_REQUEST_BODY_BYTES + 10),
        headers={"Content-Type": "application/json"},
    )
    assert oversized.status_code == 413
    assert oversized.json()["error"]["code"] == "payload_too_large"


def test_missing_and_corrupted_bundle_handling(tmp_path: Path) -> None:
    bundles_root = tmp_path / "bundles"
    bundles_root.mkdir()

    # Copy valid auth bundle into temp root and flip one byte preserving size (triggers SHA-256).
    corrupt_checksum = bundles_root / "auth_permission_failure"
    shutil.copytree(DEFAULT_BUNDLES_ROOT / "auth_permission_failure", corrupt_checksum)
    log_file = corrupt_checksum / "logs/writer.log"
    orig_bytes = log_file.read_bytes()
    flipped = bytes([orig_bytes[0] ^ 0x01]) + orig_bytes[1:]
    log_file.write_bytes(flipped)

    # Copy valid data pipeline bundle and write malformed manifest.json.
    corrupt_manifest = bundles_root / "data_pipeline_failure"
    shutil.copytree(DEFAULT_BUNDLES_ROOT / "data_pipeline_failure", corrupt_manifest)
    (corrupt_manifest / "manifest.json").write_text("{broken json", encoding="utf-8")

    # Copy valid schema bundle and remove a declared artifact file.
    missing_art = bundles_root / "schema_contract_mismatch"
    shutil.copytree(DEFAULT_BUNDLES_ROOT / "schema_contract_mismatch", missing_art)
    (missing_art / "logs/consumer.log").unlink()

    temp_client = TestClient(create_app(bundles_root=bundles_root))

    # Malformed manifest -> 422 without leaking temp root path or traceback.
    r_manifest = temp_client.get("/api/scenarios/data_pipeline_failure/manifest")
    assert r_manifest.status_code == 422
    assert r_manifest.json()["error"]["code"] == "bundle_error"
    assert str(bundles_root) not in r_manifest.text
    assert "Traceback" not in r_manifest.text

    # Tampered artifact checksum -> engine records failed step honestly; never leaks secret/path.
    r_tampered = temp_client.post(
        "/api/investigate", json={"scenario_id": "auth_permission_failure"}
    )
    assert r_tampered.status_code == 200
    tampered_steps = r_tampered.json()["outcome"]["report"]["steps"]
    assert any(
        s["status"] == "failed" and "SHA-256" in (s["error_message"] or "")
        for s in tampered_steps
    )
    assert str(bundles_root) not in r_tampered.text

    # Missing artifact file -> engine records failed step honestly; never crashes.
    r_missing_art = temp_client.post(
        "/api/investigate", json={"scenario_id": "schema_contract_mismatch"}
    )
    assert r_missing_art.status_code == 200
    missing_steps = r_missing_art.json()["outcome"]["report"]["steps"]
    assert any(s["status"] == "failed" for s in missing_steps)
    assert str(bundles_root) not in r_missing_art.text

    # Completely missing bundle directory for allowlisted ID -> 404.
    r_missing_dir = temp_client.get("/api/scenarios/sql_transformation_defect/manifest")
    assert r_missing_dir.status_code == 404
    assert r_missing_dir.json()["error"]["code"] == "scenario_not_found"
    assert str(bundles_root) not in r_missing_dir.text


def test_replay_genuine_and_tampered_traces(client: TestClient) -> None:
    inv = client.post("/api/investigate", json={"scenario_id": "sql_transformation_defect"})
    assert inv.status_code == 200
    outcome = inv.json()["outcome"]
    trace = outcome["trace"]
    report = outcome["report"]

    # Genuine trace + report passes all 8 replay checks.
    ok_res = client.post("/api/replay", json={"trace": trace, "report": report})
    assert ok_res.status_code == 200
    verification = ok_res.json()["verification"]
    assert verification["valid"] is True
    assert len(verification["checks_passed"]) == 8
    assert verification["discrepancies"] == []
    assert verification["termination_reason"] == outcome["termination_reason"]

    # Trace-only replay succeeds too.
    trace_only = client.post("/api/replay", json={"trace": trace})
    assert trace_only.status_code == 200
    assert trace_only.json()["verification"]["valid"] is True

    # Altered trace event message fails replay digest check.
    altered_trace = json.loads(json.dumps(trace))
    altered_trace["events"][0]["message"] = "forged event message"
    bad_event = client.post("/api/replay", json={"trace": altered_trace, "report": report})
    assert bad_event.status_code == 200
    assert bad_event.json()["verification"]["valid"] is False
    assert any("digest" in d for d in bad_event.json()["verification"]["discrepancies"])

    # Altered report evidence content fails replay content hash check.
    altered_report = json.loads(json.dumps(report))
    altered_report["evidence"][0]["content"] = "forged content"
    bad_ev = client.post("/api/replay", json={"trace": trace, "report": altered_report})
    assert bad_ev.status_code == 200
    assert bad_ev.json()["verification"]["valid"] is False
    assert any("hash mismatch" in d for d in bad_ev.json()["verification"]["discrepancies"])

    # Altered config_snapshot without matching config_sha256 fails Pydantic validation (422).
    altered_cfg = json.loads(json.dumps(trace))
    altered_cfg["reproducibility"]["config_snapshot"]["tampered"] = True
    bad_cfg = client.post("/api/replay", json={"trace": altered_cfg})
    assert bad_cfg.status_code == 422


def test_source_bundles_remain_immutable_after_api_calls(client: TestClient) -> None:
    before = _snapshot_tree(DEFAULT_BUNDLES_ROOT)
    assert client.get("/api/scenarios").status_code == 200
    for sid in sorted(ALLOWED_SCENARIO_IDS):
        assert client.get(f"/api/scenarios/{sid}/manifest").status_code == 200
        assert client.post("/api/investigate", json={"scenario_id": sid}).status_code == 200
    after = _snapshot_tree(DEFAULT_BUNDLES_ROOT)
    assert after == before


def test_valid_and_oversized_chunked_post_requests(client: TestClient) -> None:
    def _valid_chunks() -> object:
        yield b'{"scenario_id":'
        yield b' "auth_permission_failure"}'

    ok_res = client.post(
        "/api/investigate",
        content=_valid_chunks(),
        headers={"Content-Type": "application/json"},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["scenario_id"] == "auth_permission_failure"
    assert ok_res.headers.get("x-request-id")

    def _huge_chunks() -> object:
        for _ in range(300):
            yield b" " * 10_000

    big_res = client.post(
        "/api/investigate",
        content=_huge_chunks(),
        headers={"Content-Type": "application/json"},
    )
    assert big_res.status_code == 413
    assert big_res.json()["error"]["code"] == "payload_too_large"


def test_ambiguous_content_length_and_transfer_encoding_rejected(client: TestClient) -> None:
    res = client.post(
        "/api/investigate",
        content=b'{"scenario_id":"auth_permission_failure"}',
        headers={
            "Content-Type": "application/json",
            "Content-Length": "41",
            "Transfer-Encoding": "chunked",
        },
    )
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "ambiguous_framing"


def test_json_nesting_depth_boundary_and_dos_rejection(client: TestClient) -> None:
    from api.index import check_json_nesting_depth
    from api.models import MAX_JSON_NESTING_DEPTH

    at_limit = b"[" * MAX_JSON_NESTING_DEPTH + b"1" + b"]" * MAX_JSON_NESTING_DEPTH
    over_limit = b"[" * (MAX_JSON_NESTING_DEPTH + 1) + b"1" + b"]" * (MAX_JSON_NESTING_DEPTH + 1)
    brackets_in_string = json.dumps({"text": "[" * 100 + "]" * 100}).encode("utf-8")

    assert check_json_nesting_depth(at_limit) is True
    assert check_json_nesting_depth(over_limit) is False
    assert check_json_nesting_depth(brackets_in_string) is True

    # Over boundary via HTTP -> 422 json_depth_exceeded (never 500).
    deep_500 = (
        b'{"trace": {"payload": ' + (b'{"a":' * 500) + b"1" + (b"}" * 500) + b"}}"
    )
    res_500 = client.post(
        "/api/replay",
        content=deep_500,
        headers={"Content-Type": "application/json"},
    )
    assert res_500.status_code == 422
    assert res_500.json()["error"]["code"] == "json_depth_exceeded"

    deep_1200 = b'{"x": ' + (b"[" * 1200) + b"1" + (b"]" * 1200) + b"}"
    res_1200 = client.post(
        "/api/replay",
        content=deep_1200,
        headers={"Content-Type": "application/json"},
    )
    assert res_1200.status_code == 422
    assert res_1200.json()["error"]["code"] == "json_depth_exceeded"


def test_excessive_replay_collections_rejected(client: TestClient) -> None:
    from api.models import MAX_REPLAY_EVENTS

    inv = client.post("/api/investigate", json={"scenario_id": "sql_transformation_defect"})
    assert inv.status_code == 200
    trace = json.loads(json.dumps(inv.json()["outcome"]["trace"]))
    base_event = trace["events"][0]
    trace["events"] = [
        dict(base_event, event_id=f"evt-{i}", sequence=i)
        for i in range(MAX_REPLAY_EVENTS + 1)
    ]
    res = client.post("/api/replay", json={"trace": trace})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "validation_error"
    assert "trace.events" in res.json()["error"]["message"]


def test_replay_discloses_scope_and_trace_only_limitations(client: TestClient) -> None:
    inv = client.post("/api/investigate", json={"scenario_id": "auth_permission_failure"})
    assert inv.status_code == 200
    outcome = inv.json()["outcome"]
    trace = outcome["trace"]
    report = outcome["report"]

    # Forged diagnosis narrative does NOT receive an unsupported authentication guarantee.
    forged_report = json.loads(json.dumps(report))
    forged_report["diagnosis"]["summary"] = "FORGED: no incident occurred"
    forged_res = client.post("/api/replay", json={"trace": trace, "report": forged_report})
    assert forged_res.status_code == 200
    body = forged_res.json()
    assert body["report_fully_authenticated"] is False
    assert "does not cryptographically authenticate" in body["verification_scope"].lower()
    assert any("not cryptographically authenticated" in msg.lower() for msg in body["limitations"])

    # Trace-only replay explicitly discloses its limitation.
    trace_only = client.post("/api/replay", json={"trace": trace})
    assert trace_only.status_code == 200
    t_body = trace_only.json()
    assert t_body["report_fully_authenticated"] is False
    assert any("trace-only replay" in msg.lower() for msg in t_body["limitations"])


def test_long_scenario_id_not_reflected_and_paths_scrubbed(client: TestClient) -> None:
    from api.service import REPO_ROOT, TrinityApiService

    huge_id = "A" * 5000
    res = client.get(f"/api/scenarios/{huge_id}/manifest")
    assert res.status_code == 404
    msg = res.json()["error"]["message"]
    assert "A" * 50 not in msg
    assert len(msg) < 100

    inv_res = client.post("/api/investigate", json={"scenario_id": "B" * 100})
    assert inv_res.status_code == 404
    assert "B" * 20 not in inv_res.json()["error"]["message"]

    svc = TrinityApiService()
    scrubbed = svc.sanitize_error_message(
        f"Failed opening {REPO_ROOT}/secret.txt and /etc/shadow and C:\\Windows\\System32\\x"
    )
    assert str(REPO_ROOT) not in scrubbed
    assert "/etc/shadow" not in scrubbed
    assert "C:\\Windows" not in scrubbed


def test_api_imports_in_simulated_serverless_layout() -> None:
    import subprocess
    import sys

    repo_root = Path(__file__).resolve().parent.parent
    api_dir = repo_root / "api"
    code = (
        "import sys; "
        f"sys.path = [{str(api_dir)!r}] + "
        f"[p for p in sys.path if p != {str(repo_root)!r} and p != '']; "
        "import index; "
        "assert hasattr(index, 'app'); "
        "print('OK')"
    )
    proc = subprocess.run(
        [sys.executable, "-c", code],
        cwd=api_dir,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"stderr: {proc.stderr}"
    assert "OK" in proc.stdout


def test_unexpected_error_logs_safely_with_request_id(caplog: pytest.LogCaptureFixture) -> None:
    import logging

    from fastapi import APIRouter

    test_app = create_app()
    boom_router = APIRouter()

    @boom_router.get("/api/boom")
    def _boom() -> None:
        raise RuntimeError("sensitive internal detail /home/secret/key")

    test_app.include_router(boom_router)
    err_client = TestClient(test_app, raise_server_exceptions=False)

    with caplog.at_level(logging.ERROR, logger="trinity.api"):
        res = err_client.get("/api/boom")

    assert res.status_code == 500
    req_id = res.headers.get("x-request-id")
    assert req_id
    body = res.json()["error"]
    assert body["code"] == "internal_error"
    assert req_id in body["message"]
    assert "sensitive internal detail" not in res.text
    assert "/home/secret/key" not in res.text
    assert any(req_id in rec.message and "RuntimeError" in rec.message for rec in caplog.records)
    assert all("sensitive internal detail" not in rec.message for rec in caplog.records)

