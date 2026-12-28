"""Comprehensive API tests for TRACEFORGE Level 2 remediation and approval endpoints."""

from __future__ import annotations

import base64
import json
from datetime import UTC, datetime, timedelta

import pytest
from api.index import create_app
from api.vercel_app import create_single_origin_app
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

from trinity.domain.remediation import ApprovalPackage
from trinity.security.approval_signing import (
    DEFAULT_APPROVAL_SIGNING_ENV_VAR,
    Ed25519ApprovalSigner,
)


def _dev_signer() -> Ed25519ApprovalSigner:
    return Ed25519ApprovalSigner.create_ephemeral_dev_signer()


def _decision_payload(
    package: dict[str, object],
    *,
    decision: str = "approved_for_manual_change",
    reviewer_name: str = "Alice Demo",
    reviewer_role: str = "SRE On-Call",
    rationale: str = "Reviewed evidence references and rollback preconditions.",
    acknowledgment_read_only: bool = True,
    previous_decision_id: str | None = None,
    previous_decision_sha256: str | None = None,
    package_id_override: str | None = None,
    package_sha256_override: str | None = None,
) -> dict[str, object]:
    req: dict[str, object] = {
        "package_id": package_id_override or package["package_id"],
        "package_sha256": package_sha256_override or package["package_sha256"],
        "decision": decision,
        "reviewer_name": reviewer_name,
        "reviewer_role": reviewer_role,
        "rationale": rationale,
        "acknowledgment_read_only": acknowledgment_read_only,
    }
    if previous_decision_id is not None:
        req["previous_decision_id"] = previous_decision_id
    if previous_decision_sha256 is not None:
        req["previous_decision_sha256"] = previous_decision_sha256
    return req


def test_status_unconfigured_and_configured_without_secret_leakage(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(DEFAULT_APPROVAL_SIGNING_ENV_VAR, raising=False)
    unconfigured = TestClient(create_app())
    r = unconfigured.get("/api/remediation/status")
    assert r.status_code == 200
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert body["signing_configured"] is False
    assert body["signing_key_id"] is None
    assert body["signing_public_key_b64"] is None
    assert body["execution_enabled"] is False
    assert body["read_only"] is True
    assert body["stateless_mode"] is True
    assert body["single_decision_enforced"] is False

    key = Ed25519PrivateKey.generate()
    seed_b64 = base64.b64encode(key.private_bytes_raw()).decode("ascii")
    monkeypatch.setenv(DEFAULT_APPROVAL_SIGNING_ENV_VAR, seed_b64)
    configured = TestClient(create_app())
    rc = configured.get("/api/remediation/status")
    assert rc.status_code == 200
    cbody = rc.json()
    assert cbody["signing_configured"] is True
    assert cbody["signer_trust"] == "server_configured"
    assert cbody["signing_key_id"]
    assert cbody["signing_public_key_b64"]
    assert seed_b64 not in rc.text


def test_generate_retrieve_markdown_and_evidence_integrity(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(DEFAULT_APPROVAL_SIGNING_ENV_VAR, raising=False)
    client = TestClient(create_app())

    gen = client.post(
        "/api/remediation/packages",
        json={
            "scenario_id": "auth_permission_failure",
            "target_environment": "production",
            "ttl_minutes": 90,
        },
    )
    assert gen.status_code == 200
    data = gen.json()
    assert data["execution_enabled"] is False
    assert data["read_only"] is True
    assert data["single_decision_enforced"] is False
    assert data["approval_status"] == "pending_human_review"
    assert data["signature_status"] == "missing_signature"
    assert data["signature"] is None
    assert data["investigation_trust"] == "replay_verified_unsigned"

    pkg = data["package"]
    assert pkg["execution_enabled"] is False
    assert pkg["approval_eligible"] is True
    assert pkg["risk_assessment"]["target_environment"] == "production"
    assert pkg["validation_plan"]["checks"]
    assert all(c["read_only"] is True for c in pkg["validation_plan"]["checks"])
    assert pkg["rollback_plan"]["reversal_steps"]

    # Every cited evidence ID must exist in source_evidence_ids.
    known_ev = set(pkg["source_evidence_ids"])
    assert known_ev
    for action in pkg["actions"]:
        assert set(action["supporting_evidence_ids"]).issubset(known_ev)
        assert set(action["contradicting_evidence_ids"]).issubset(known_ev)

    # GET retrieval endpoint.
    get_res = client.get(
        "/api/remediation/packages/auth_permission_failure",
        params={"target_environment": "staging", "ttl_minutes": 30},
    )
    assert get_res.status_code == 200
    assert get_res.json()["package"]["risk_assessment"]["target_environment"] == "staging"
    assert get_res.json()["execution_enabled"] is False

    # GET Markdown export endpoint.
    md_res = client.get("/api/remediation/packages/auth_permission_failure/markdown")
    assert md_res.status_code == 200
    assert "text/markdown" in md_res.headers["content-type"]
    assert "execution_enabled: false" in md_res.text
    assert "## Proposed Actions" in md_res.text
    assert "## Rollback Plan" in md_res.text
    assert "## Validation Plan" in md_res.text


def test_insufficient_evidence_missing_scenario_and_invalid_payloads() -> None:
    client = TestClient(create_app(approval_signer=_dev_signer()))

    # Insufficient evidence produces read-only package & blocks approved_for_manual_change.
    gen = client.post(
        "/api/remediation/packages",
        json={"scenario_id": "ambiguous_insufficient_evidence"},
    )
    assert gen.status_code == 200
    pkg = gen.json()["package"]
    assert pkg["approval_eligible"] is False
    assert all(a["read_only_action"] is True for a in pkg["actions"])

    bad_approve = client.post(
        "/api/remediation/decisions",
        json={
            "package": pkg,
            "decision_request": _decision_payload(pkg, decision="approved_for_manual_change"),
        },
    )
    assert bad_approve.status_code == 409
    assert bad_approve.json()["error"]["code"] == "approval_ineligible"

    ok_more = client.post(
        "/api/remediation/decisions",
        json={
            "package": pkg,
            "decision_request": _decision_payload(pkg, decision="needs_more_evidence"),
        },
    )
    assert ok_more.status_code == 200
    assert ok_more.json()["approval_status"] == "needs_more_evidence"

    # Missing scenario & path traversal rejected with 404.
    assert (
        client.post("/api/remediation/packages", json={"scenario_id": "does_not_exist"}).status_code
        == 404
    )
    assert (
        client.get("/api/remediation/packages/..%2Fsecret").status_code == 404
    )
    assert (
        client.get("/api/remediation/packages/nonexistent/markdown").status_code == 404
    )

    # Unknown fields and invalid ttl rejected with 422.
    assert (
        client.post(
            "/api/remediation/packages",
            json={"scenario_id": "auth_permission_failure", "execute_now": True},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/remediation/packages",
            json={"scenario_id": "auth_permission_failure", "ttl_minutes": 0},
        ).status_code
        == 422
    )


def test_missing_signing_key_fails_closed_on_sign_endpoints(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(DEFAULT_APPROVAL_SIGNING_ENV_VAR, raising=False)
    client = TestClient(create_app())

    # sign=True on generate -> 503 signing_key_unavailable.
    r_gen_sign = client.post(
        "/api/remediation/packages",
        json={"scenario_id": "auth_permission_failure", "sign": True},
    )
    assert r_gen_sign.status_code == 503
    assert r_gen_sign.json()["error"]["code"] == "signing_key_unavailable"

    # Unsigned generate still succeeds cleanly.
    unsigned = client.post(
        "/api/remediation/packages",
        json={"scenario_id": "auth_permission_failure", "sign": False},
    )
    assert unsigned.status_code == 200
    pkg = unsigned.json()["package"]

    # Explicit /packages/sign -> 503 signing_key_unavailable.
    r_sign = client.post("/api/remediation/packages/sign", json={"package": pkg})
    assert r_sign.status_code == 503
    assert r_sign.json()["error"]["code"] == "signing_key_unavailable"

    # /decisions with require_signature=True -> 503 signing_key_unavailable.
    r_dec_req = client.post(
        "/api/remediation/decisions",
        json={
            "package": pkg,
            "decision_request": _decision_payload(pkg),
            "require_signature": True,
        },
    )
    assert r_dec_req.status_code == 503
    assert r_dec_req.json()["error"]["code"] == "signing_key_unavailable"

    # /decisions with require_signature=False -> explicitly unsigned receipt.
    r_dec_unsigned = client.post(
        "/api/remediation/decisions",
        json={
            "package": pkg,
            "decision_request": _decision_payload(pkg),
            "require_signature": False,
        },
    )
    assert r_dec_unsigned.status_code == 200
    dec_body = r_dec_unsigned.json()
    assert dec_body["signed"] is False
    assert dec_body["signature"] is None
    assert dec_body["signature_status"] == "missing_signature"
    assert dec_body["execution_enabled"] is False
    assert dec_body["single_decision_enforced"] is False


def test_package_signing_verification_and_tampering_detection() -> None:
    signer = _dev_signer()
    other = _dev_signer()
    client = TestClient(create_app(approval_signer=signer))

    gen = client.post(
        "/api/remediation/packages",
        json={"scenario_id": "api_dependency_rate_limit", "sign": False},
    )
    assert gen.status_code == 200
    pkg = gen.json()["package"]

    signed = client.post("/api/remediation/packages/sign", json={"package": pkg})
    assert signed.status_code == 200
    sig = signed.json()["signature"]
    # Server signing never falsely claims caller_pinned before caller verifies.
    assert signed.json()["signature_status"] == "valid_embedded_untrusted_key"

    # Verify with caller-pinned key -> valid_caller_pinned.
    v_pin = client.post(
        "/api/remediation/packages/verify",
        json={
            "package": pkg,
            "signature": sig,
            "trusted_public_key_b64": signer.public_key_b64,
        },
    )
    assert v_pin.status_code == 200
    assert v_pin.json()["valid"] is True
    assert v_pin.json()["status"] == "valid_caller_pinned"
    assert v_pin.json()["key_pinned"] is True
    assert v_pin.json()["reviewer_identity_authenticated"] is False

    # Verify with wrong pinned key -> invalid_signature.
    v_wrong = client.post(
        "/api/remediation/packages/verify",
        json={
            "package": pkg,
            "signature": sig,
            "trusted_public_key_b64": other.public_key_b64,
        },
    )
    assert v_wrong.status_code == 200
    assert v_wrong.json()["valid"] is False
    assert v_wrong.json()["status"] == "invalid_signature"

    # Verify tampered package without rehash -> 422 validation_error.
    tampered_raw = json.loads(json.dumps(pkg))
    tampered_raw["summary"] = "Tampered summary"
    v_bad_hash = client.post(
        "/api/remediation/packages/verify",
        json={"package": tampered_raw, "signature": sig},
    )
    assert v_bad_hash.status_code == 422

    # Verify tampered package WITH recomputed hash -> 200 invalid_signature.
    model = ApprovalPackage.model_validate(pkg)
    rehashed = model.model_copy(update={"summary": "Tampered and rehashed summary"})
    rehashed = rehashed.model_copy(update={"package_sha256": rehashed.compute_package_digest()})
    v_rehash = client.post(
        "/api/remediation/packages/verify",
        json={
            "package": rehashed.model_dump(mode="json"),
            "signature": sig,
            "trusted_public_key_b64": signer.public_key_b64,
        },
    )
    assert v_rehash.status_code == 200
    assert v_rehash.json()["valid"] is False
    assert v_rehash.json()["status"] == "invalid_signature"

    # Missing signature -> missing_signature.
    v_missing = client.post("/api/remediation/packages/verify", json={"package": pkg})
    assert v_missing.status_code == 200
    assert v_missing.json()["valid"] is False
    assert v_missing.json()["status"] == "missing_signature"


def test_decisions_expiry_binding_chain_and_bundle_verification() -> None:
    signer = _dev_signer()
    now = datetime(2026, 12, 28, 12, 0, 0, tzinfo=UTC)
    client = TestClient(create_app(approval_signer=signer, clock=lambda: now))

    pkg_a = client.post(
        "/api/remediation/packages",
        json={"scenario_id": "auth_permission_failure", "sign": True},
    ).json()
    pkg_b = client.post(
        "/api/remediation/packages",
        json={"scenario_id": "schema_contract_mismatch", "sign": False},
    ).json()

    # Decision 1 (needs_more_evidence) on fresh package A.
    p_a = pkg_a["package"]
    p_a_obj = ApprovalPackage.model_validate(p_a)
    fresh_now = p_a_obj.created_at + timedelta(minutes=5)
    fresh_client = TestClient(create_app(approval_signer=signer, clock=lambda: fresh_now))

    d1_res = fresh_client.post(
        "/api/remediation/decisions",
        json={
            "package": p_a,
            "decision_request": _decision_payload(p_a, decision="needs_more_evidence"),
        },
    )
    assert d1_res.status_code == 200
    d1 = d1_res.json()
    assert d1["signed"] is True
    assert d1["execution_enabled"] is False
    assert d1["approver_identity_trust"] == "self_asserted_demo_actor"
    assert d1["single_decision_enforced"] is False

    # Decision 2 chained to Decision 1.
    d2_res = fresh_client.post(
        "/api/remediation/decisions",
        json={
            "package": p_a,
            "decision_request": _decision_payload(
                p_a,
                decision="approved_for_manual_change",
                previous_decision_id=d1["decision"]["decision_id"],
                previous_decision_sha256=d1["decision"]["decision_sha256"],
            ),
        },
    )
    assert d2_res.status_code == 200
    d2 = d2_res.json()

    # Verify single receipt against matching package A (valid) and package B (invalid).
    v_ok = fresh_client.post(
        "/api/remediation/decisions/verify",
        json={
            "package": p_a,
            "decision": d2["decision"],
            "signature": d2["signature"],
            "trusted_public_key_b64": signer.public_key_b64,
        },
    )
    assert v_ok.status_code == 200
    assert v_ok.json()["valid"] is True
    assert v_ok.json()["status"] == "valid_caller_pinned"

    v_wrong_pkg = fresh_client.post(
        "/api/remediation/decisions/verify",
        json={
            "package": pkg_b["package"],
            "decision": d2["decision"],
            "signature": d2["signature"],
            "trusted_public_key_b64": signer.public_key_b64,
        },
    )
    assert v_wrong_pkg.status_code == 200
    assert v_wrong_pkg.json()["valid"] is False
    assert v_wrong_pkg.json()["status"] == "invalid_signature"

    # Verify full bundle with chained decisions and audit events.
    ev0 = d1["audit_event"]
    ev1 = dict(d2["audit_event"])
    ev1["previous_event_sha256"] = ev0["event_sha256"]
    ev1.pop("event_sha256", None)
    bundle_verify = fresh_client.post(
        "/api/remediation/bundles/verify",
        json={
            "bundle": {
                "package": p_a,
                "decisions": [d1["decision"], d2["decision"]],
                "audit_events": [ev0, ev1],
                "effective_status": "approved_for_manual_change",
            },
            "package_signature": pkg_a["signature"],
            "decision_signatures": [d1["signature"], d2["signature"]],
            "trusted_public_key_b64": signer.public_key_b64,
        },
    )
    assert bundle_verify.status_code == 200
    bv = bundle_verify.json()
    assert bv["verification"]["valid"] is True
    assert bv["verification"]["audit_events_valid"] is True
    assert bv["single_decision_enforced"] is False

    # Wrong package_sha256 in decision_request -> 409 package_hash_mismatch.
    mismatch = fresh_client.post(
        "/api/remediation/decisions",
        json={
            "package": p_a,
            "decision_request": _decision_payload(
                p_a,
                package_sha256_override=pkg_b["package_sha256"],
            ),
        },
    )
    assert mismatch.status_code == 409
    assert mismatch.json()["error"]["code"] == "package_hash_mismatch"

    # Expired package -> 409 package_expired.
    expired_time = p_a_obj.expires_at + timedelta(seconds=1)
    expired_client = TestClient(create_app(approval_signer=signer, clock=lambda: expired_time))
    exp = expired_client.post(
        "/api/remediation/decisions",
        json={
            "package": p_a,
            "decision_request": _decision_payload(p_a, decision="rejected"),
        },
    )
    assert exp.status_code == 409
    assert exp.json()["error"]["code"] == "package_expired"

    # execution_enabled=True rejected at validation layer.
    unsafe_pkg = dict(p_a)
    unsafe_pkg["execution_enabled"] = True
    assert (
        fresh_client.post(
            "/api/remediation/decisions",
            json={"package": unsafe_pkg, "decision_request": _decision_payload(p_a)},
        ).status_code
        == 422
    )

    # acknowledgment_read_only=False rejected at validation layer.
    assert (
        fresh_client.post(
            "/api/remediation/decisions",
            json={
                "package": p_a,
                "decision_request": _decision_payload(p_a, acknowledgment_read_only=False),
            },
        ).status_code
        == 422
    )


def test_client_supplied_outcome_is_always_unverified_and_vercel_app_compatible() -> None:
    signer = _dev_signer()
    client = TestClient(create_app(approval_signer=signer))

    inv = client.post("/api/investigate", json={"scenario_id": "auth_permission_failure"})
    assert inv.status_code == 200
    outcome = inv.json()["outcome"]

    res = client.post(
        "/api/remediation/packages/from-outcome",
        json={"outcome": outcome, "target_environment": "staging", "sign": True},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["investigation_trust"] == "unverified_client_supplied"
    assert body["package"]["source_investigation_trust"] == "unverified_client_supplied"
    assert body["execution_enabled"] is False
    assert any("Client-supplied" in lim for lim in body["limitations"])

    # Verify single-origin Vercel app exposes remediation routes and guards unknown /api paths.
    vercel_client = TestClient(create_single_origin_app())
    assert vercel_client.get("/api/remediation/status").status_code == 200
    unknown = vercel_client.get(
        "/api/remediation/nonexistent",
        headers={"Accept": "text/html"},
    )
    assert unknown.status_code == 404
    assert "application/json" in unknown.headers["content-type"]
