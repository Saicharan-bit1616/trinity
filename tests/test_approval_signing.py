"""Comprehensive tests for Level 2 Ed25519 approval package and decision receipt signing."""

from __future__ import annotations

import base64
from datetime import UTC, datetime
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from trinity.domain.remediation import (
    ApprovalAuditEvent,
    ApprovalDecisionRecord,
    ApprovalPackage,
    ApprovalPackageBundle,
    ApprovalStatus,
)
from trinity.engine import InvestigationEngine
from trinity.engine.approval_package_builder import ApprovalPackageBuilder
from trinity.infrastructure import FilesystemIncidentBundleConnector
from trinity.security.approval_signing import (
    DEFAULT_APPROVAL_SIGNING_ENV_VAR,
    ApprovalPackageSignature,
    DecisionReceiptSignature,
    Ed25519ApprovalSigner,
    MissingSigningKeyError,
    verify_approval_bundle_signatures,
    verify_approval_package_signature,
    verify_decision_chain_signatures,
    verify_decision_receipt_signature,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
AUTH_BUNDLE = REPO_ROOT / "demo" / "incident_bundles" / "auth_permission_failure"
API_BUNDLE = REPO_ROOT / "demo" / "incident_bundles" / "api_dependency_rate_limit"


def _build_package(bundle_path: Path = AUTH_BUNDLE) -> ApprovalPackage:
    outcome = InvestigationEngine().investigate(FilesystemIncidentBundleConnector(bundle_path))
    return ApprovalPackageBuilder().build(outcome, target_environment="production")


def _make_decision(
    package: ApprovalPackage,
    *,
    decision_id: str = "dec-001",
    decision: ApprovalStatus = ApprovalStatus.NEEDS_MORE_EVIDENCE,
    reviewer_name: str = "Demo Reviewer",
    reviewer_role: str = "SRE On-Call",
    rationale: str = "Reviewed evidence references and documented manual plan.",
    decided_at: datetime | None = None,
    previous: ApprovalDecisionRecord | None = None,
) -> ApprovalDecisionRecord:
    return ApprovalDecisionRecord(
        decision_id=decision_id,
        package_id=package.package_id,
        package_sha256=package.package_sha256,
        decision=decision,
        reviewer_name=reviewer_name,
        reviewer_role=reviewer_role,
        rationale=rationale,
        acknowledgment_read_only=True,
        decided_at=decided_at or datetime(2026, 12, 28, 10, 0, 0, tzinfo=UTC),
        previous_decision_id=previous.decision_id if previous is not None else None,
        previous_decision_sha256=previous.decision_sha256 if previous is not None else None,
    )


def _fixed_clock() -> datetime:
    return datetime(2026, 12, 28, 10, 5, 0, tzinfo=UTC)


def test_valid_package_signature_pinned_and_embedded() -> None:
    package = _build_package()
    signer = Ed25519ApprovalSigner.create_ephemeral_dev_signer(clock=_fixed_clock)
    sig = signer.sign_package(package)

    assert sig.payload.signature_kind == "approval_package"
    assert sig.payload.algorithm == "Ed25519"
    assert sig.payload.key_id == signer.key_id
    assert sig.payload.package_sha256 == package.package_sha256
    assert sig.payload.execution_enabled is False
    assert sig.signer_trust == "ephemeral_local_key"

    pinned = verify_approval_package_signature(
        package,
        sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert pinned.valid is True
    assert pinned.signature_valid is True
    assert pinned.status == "valid_caller_pinned"
    assert pinned.key_trust == "caller_pinned"
    assert pinned.key_pinned is True
    assert pinned.reviewer_identity_authenticated is False
    assert pinned.single_decision_enforced is False
    assert pinned.mismatches == ()
    assert "package_digest_verified" in pinned.bindings_checked
    assert "package_sha256_matches" in pinned.bindings_checked
    assert "package_canonical_sha256_matches" in pinned.bindings_checked

    embedded = verify_approval_package_signature(package, sig)
    assert embedded.valid is True
    assert embedded.signature_valid is True
    assert embedded.status == "valid_embedded_untrusted_key"
    assert embedded.key_trust == "embedded_untrusted_key"
    assert embedded.key_pinned is False
    assert embedded.reviewer_identity_authenticated is False

    strict_embedded = verify_approval_package_signature(
        package,
        sig,
        require_pinned_key=True,
    )
    assert strict_embedded.valid is False
    assert strict_embedded.status == "unknown_signing_key"


def test_valid_decision_receipt_signature_and_keyring_lookup() -> None:
    package = _build_package()
    decision = _make_decision(
        package,
        decision=ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE,
    )
    signer = Ed25519ApprovalSigner.create_ephemeral_dev_signer(clock=_fixed_clock)
    sig = signer.sign_decision(decision, package, include_public_key=False)

    assert sig.public_key_b64 is None
    assert sig.payload.signature_kind == "approval_decision_receipt"
    assert sig.payload.package_sha256 == package.package_sha256
    assert sig.payload.approver_identity_trust == "self_asserted_demo_actor"
    assert sig.payload.execution_enabled is False
    assert sig.payload.single_decision_enforced is False

    # Key-id-only envelope without caller keyring must report unknown_signing_key.
    no_ring = verify_decision_receipt_signature(decision, package, sig)
    assert no_ring.valid is False
    assert no_ring.status == "unknown_signing_key"

    # With matching caller-pinned keyring entry, verification succeeds.
    ring = verify_decision_receipt_signature(
        decision,
        package,
        sig,
        trusted_public_keys_by_id={signer.key_id: signer.public_key_b64},
    )
    assert ring.valid is True
    assert ring.signature_valid is True
    assert ring.status == "valid_caller_pinned"
    assert ring.key_pinned is True
    assert ring.reviewer_identity_authenticated is False
    assert ring.single_decision_enforced is False


def test_tampered_package_and_digest_mismatch_rejected_before_crypto() -> None:
    package = _build_package()
    signer = Ed25519ApprovalSigner.create_ephemeral_dev_signer(clock=_fixed_clock)
    sig = signer.sign_package(package)

    # 1. Tamper field without updating package_sha256 -> digest mismatch stops first.
    tampered_pkg = package.model_copy(update={"summary": "Forged approval summary"})
    res = verify_approval_package_signature(
        tampered_pkg,
        sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res.valid is False
    assert res.signature_valid is False
    assert res.status == "invalid_signature"
    assert "package_digest_verified" not in res.bindings_checked

    # 2. Tamper field AND recompute package_sha256 -> caught by signed hash bindings.
    rehashed_pkg = tampered_pkg.model_copy(
        update={"package_sha256": tampered_pkg.compute_package_digest()}
    )
    res_rehashed = verify_approval_package_signature(
        rehashed_pkg,
        sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_rehashed.valid is False
    assert res_rehashed.status == "invalid_signature"
    assert "package_sha256 mismatch" in res_rehashed.mismatches
    assert "package_canonical_sha256 mismatch" in res_rehashed.mismatches

    # 3. Tamper execution_enabled via model_copy -> rejected immediately.
    unsafe_pkg = package.model_copy(update={"execution_enabled": True})
    res_unsafe = verify_approval_package_signature(
        unsafe_pkg,
        sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_unsafe.valid is False
    assert res_unsafe.status == "invalid_signature"


def test_tampered_receipt_and_wrong_package_binding_rejected() -> None:
    pkg_a = _build_package(AUTH_BUNDLE)
    pkg_b = _build_package(API_BUNDLE)
    decision_a = _make_decision(pkg_a)
    signer = Ed25519ApprovalSigner.create_ephemeral_dev_signer(clock=_fixed_clock)
    sig_a = signer.sign_decision(decision_a, pkg_a)

    # 1. Tamper decision rationale without updating digest.
    tampered_dec = decision_a.model_copy(update={"rationale": "Forged rationale"})
    res = verify_decision_receipt_signature(
        tampered_dec,
        pkg_a,
        sig_a,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res.valid is False
    assert res.signature_valid is False
    assert res.status == "invalid_signature"

    # 2. Tamper decision outcome AND recompute decision_sha256.
    flipped = decision_a.model_copy(update={"decision": ApprovalStatus.REJECTED})
    flipped = flipped.model_copy(update={"decision_sha256": flipped.compute_decision_digest()})
    res_flipped = verify_decision_receipt_signature(
        flipped,
        pkg_a,
        sig_a,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_flipped.valid is False
    assert "decision mismatch" in res_flipped.mismatches
    assert "decision_sha256 mismatch" in res_flipped.mismatches

    # 3. Verify decision signed for package A against package B -> rejected.
    res_wrong_pkg = verify_decision_receipt_signature(
        decision_a,
        pkg_b,
        sig_a,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_wrong_pkg.valid is False
    assert res_wrong_pkg.status == "invalid_signature"

    # 4. Tamper approver_identity_trust via model_copy -> rejected.
    bad_trust = decision_a.model_copy(
        update={"approver_identity_trust": "authenticated_sso_user"}
    )
    res_bad_trust = verify_decision_receipt_signature(
        bad_trust,
        pkg_a,
        sig_a,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_bad_trust.valid is False
    assert res_bad_trust.status == "invalid_signature"


def test_wrong_public_key_key_id_and_malformed_signatures() -> None:
    package = _build_package()
    signer = Ed25519ApprovalSigner.create_ephemeral_dev_signer(clock=_fixed_clock)
    other = Ed25519ApprovalSigner.create_ephemeral_dev_signer(clock=_fixed_clock)
    sig = signer.sign_package(package)

    # Wrong pinned public key
    wrong_key = verify_approval_package_signature(
        package,
        sig,
        trusted_public_key_b64=other.public_key_b64,
    )
    assert wrong_key.valid is False
    assert wrong_key.signature_valid is False
    assert wrong_key.status == "invalid_signature"
    assert wrong_key.key_trust == "caller_pinned"

    # Unknown key_id in keyring
    unknown_ring = verify_approval_package_signature(
        package,
        sig,
        trusted_public_keys_by_id={other.key_id: other.public_key_b64},
    )
    assert unknown_ring.valid is False
    assert unknown_ring.status == "unknown_signing_key"

    # Mismatched key_id in signed payload
    bad_payload = sig.payload.model_copy(update={"key_id": "0" * 16})
    bad_key_id_sig = sig.model_copy(update={"payload": bad_payload})
    bad_kid = verify_approval_package_signature(
        package,
        bad_key_id_sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert bad_kid.valid is False
    assert bad_kid.status == "invalid_signature"

    # Malformed base64 signature
    bad_b64_sig = sig.model_copy(update={"signature_b64": "not-valid-base64!!!"})
    res_b64 = verify_approval_package_signature(
        package,
        bad_b64_sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_b64.valid is False
    assert res_b64.status == "invalid_signature"

    # Wrong-length base64 signature (32 bytes instead of 64)
    short_b64 = base64.b64encode(b"x" * 32).decode("ascii")
    short_sig = sig.model_copy(update={"signature_b64": short_b64})
    res_short = verify_approval_package_signature(
        package,
        short_sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_short.valid is False
    assert res_short.status == "invalid_signature"

    # Single-bit flip in valid signature
    raw_sig = bytearray(base64.b64decode(sig.signature_b64))
    raw_sig[0] ^= 0x01
    flipped_b64 = base64.b64encode(raw_sig).decode("ascii")
    flipped_sig = sig.model_copy(update={"signature_b64": flipped_b64})
    res_flip = verify_approval_package_signature(
        package,
        flipped_sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert res_flip.valid is False
    assert res_flip.signature_valid is False
    assert res_flip.status == "invalid_signature"

    # Missing signatures
    missing_pkg = verify_approval_package_signature(package, None)
    assert missing_pkg.valid is False
    assert missing_pkg.status == "missing_signature"

    decision = _make_decision(package)
    missing_dec = verify_decision_receipt_signature(decision, package, None)
    assert missing_dec.valid is False
    assert missing_dec.status == "missing_signature"


def test_decision_chain_and_bundle_verification() -> None:
    package = _build_package()
    signer = Ed25519ApprovalSigner.create_ephemeral_dev_signer(clock=_fixed_clock)
    pkg_sig = signer.sign_package(package)

    d1 = _make_decision(
        package,
        decision_id="dec-001",
        decision=ApprovalStatus.NEEDS_MORE_EVIDENCE,
        decided_at=datetime(2026, 12, 28, 10, 0, 0, tzinfo=UTC),
    )
    d2 = _make_decision(
        package,
        decision_id="dec-002",
        decision=ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE,
        decided_at=datetime(2026, 12, 28, 10, 10, 0, tzinfo=UTC),
        previous=d1,
    )
    s1 = signer.sign_decision(d1, package)
    s2 = signer.sign_decision(d2, package)

    ok_chain = verify_decision_chain_signatures(
        package,
        (d1, d2),
        (s1, s2),
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert ok_chain.valid is True
    assert ok_chain.chain_links_valid is True
    assert ok_chain.all_signatures_valid is True
    assert ok_chain.single_decision_enforced is False

    # Broken chain link (d2 alone cannot masquerade as genesis).
    broken_chain = verify_decision_chain_signatures(
        package,
        (d2,),
        (s2,),
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert broken_chain.valid is False
    assert broken_chain.chain_links_valid is False

    # Missing signature in chain.
    missing_in_chain = verify_decision_chain_signatures(
        package,
        (d1, d2),
        (s1, None),
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert missing_in_chain.valid is False
    assert missing_in_chain.all_signatures_valid is False

    # Mismatched decision/signature count.
    count_mismatch = verify_decision_chain_signatures(package, (d1, d2), (s1,))
    assert count_mismatch.valid is False

    # Full bundle verification including audit events.
    ev0 = ApprovalAuditEvent(
        event_id="evt-0",
        sequence=0,
        event_kind="package_created",
        timestamp=package.created_at,
        package_id=package.package_id,
        package_sha256=package.package_sha256,
        actor_label="traceforge-system",
        actor_identity_trust="system_read_only",
        summary="ApprovalPackage created.",
    )
    ev1 = ApprovalAuditEvent(
        event_id="evt-1",
        sequence=1,
        event_kind="decision_recorded",
        timestamp=d2.decided_at,
        package_id=package.package_id,
        package_sha256=package.package_sha256,
        actor_label=d2.reviewer_name,
        actor_identity_trust="self_asserted_demo_actor",
        summary="Human decision recorded.",
        decision_id=d2.decision_id,
        previous_event_sha256=ev0.event_sha256,
    )
    bundle = ApprovalPackageBundle(
        package=package,
        decisions=(d1, d2),
        audit_events=(ev0, ev1),
        effective_status=ApprovalStatus.APPROVED_FOR_MANUAL_CHANGE,
    )
    bundle_res = verify_approval_bundle_signatures(
        bundle,
        pkg_sig,
        (s1, s2),
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert bundle_res.valid is True
    assert bundle_res.audit_events_valid is True
    assert bundle_res.single_decision_enforced is False

    # Tampered audit event detected.
    bad_ev1 = ev1.model_copy(update={"summary": "Altered audit entry"})
    bad_bundle = bundle.model_copy(update={"audit_events": (ev0, bad_ev1)})
    bad_bundle_res = verify_approval_bundle_signatures(
        bad_bundle,
        pkg_sig,
        (s1, s2),
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert bad_bundle_res.valid is False
    assert bad_bundle_res.audit_events_valid is False


def test_canonical_json_roundtrip_and_key_management_safety(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    package = _build_package()
    decision = _make_decision(package)

    # Missing env var fails closed; try_from_env returns None; constructor refuses None.
    monkeypatch.delenv(DEFAULT_APPROVAL_SIGNING_ENV_VAR, raising=False)
    with pytest.raises(MissingSigningKeyError):
        Ed25519ApprovalSigner.from_env()
    with pytest.raises(MissingSigningKeyError):
        Ed25519ApprovalSigner(private_key=None)
    assert Ed25519ApprovalSigner.try_from_env() is None

    # Invalid secret env var does not echo secret material in exception text.
    fake_secret = "SUPER_SECRET_INVALID_SEED_VALUE_12345"
    monkeypatch.setenv(DEFAULT_APPROVAL_SIGNING_ENV_VAR, fake_secret)
    with pytest.raises(ValueError) as exc_info:
        Ed25519ApprovalSigner.from_env()
    assert fake_secret not in str(exc_info.value)

    # Valid env-configured signing key marks signer_trust='server_configured' and hides seed.
    key = Ed25519PrivateKey.generate()
    seed_b64 = base64.b64encode(key.private_bytes_raw()).decode("ascii")
    monkeypatch.setenv(DEFAULT_APPROVAL_SIGNING_ENV_VAR, seed_b64)
    signer = Ed25519ApprovalSigner.from_env(clock=_fixed_clock)
    assert signer.signer_trust == "server_configured"
    assert seed_b64 not in repr(signer)

    pkg_sig = signer.sign_package(package)
    dec_sig = signer.sign_decision(decision, package)
    assert seed_b64 not in pkg_sig.model_dump_json()
    assert seed_b64 not in dec_sig.model_dump_json()

    # Full JSON round-trip preserves signature validity identically.
    pkg_reloaded = ApprovalPackage.model_validate_json(package.model_dump_json())
    pkg_sig_reloaded = ApprovalPackageSignature.model_validate_json(pkg_sig.model_dump_json())
    dec_reloaded = ApprovalDecisionRecord.model_validate_json(decision.model_dump_json())
    dec_sig_reloaded = DecisionReceiptSignature.model_validate_json(dec_sig.model_dump_json())

    assert verify_approval_package_signature(
        pkg_reloaded,
        pkg_sig_reloaded,
        trusted_public_key_b64=signer.public_key_b64,
    ).valid
    assert verify_decision_receipt_signature(
        dec_reloaded,
        pkg_reloaded,
        dec_sig_reloaded,
        trusted_public_key_b64=signer.public_key_b64,
    ).valid

    # Domain separation: package signature payload cannot be replayed as decision receipt.
    replayed_sig = dec_sig.model_copy(
        update={
            "payload": dec_sig.payload.model_copy(
                update={"signature_kind": "approval_package"}
            )
        }
    )
    replay_res = verify_decision_receipt_signature(
        dec_reloaded,
        pkg_reloaded,
        replayed_sig,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert replay_res.valid is False
    assert replay_res.status == "invalid_signature"
