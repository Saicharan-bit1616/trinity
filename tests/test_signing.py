"""Unit tests for Ed25519 full-report attestation signing and tamper verification."""

from __future__ import annotations

import base64
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from trinity.engine import InvestigationEngine
from trinity.infrastructure import FilesystemIncidentBundleConnector
from trinity.security.signing import (
    Ed25519ReportSigner,
    verify_report_attestation,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
BUNDLE = REPO_ROOT / "demo" / "incident_bundles" / "auth_permission_failure"


def _run_auth_outcome():
    connector = FilesystemIncidentBundleConnector(BUNDLE)
    return InvestigationEngine().investigate(connector)


def test_ed25519_sign_and_verify_pinned_and_embedded() -> None:
    outcome = _run_auth_outcome()
    signer = Ed25519ReportSigner()
    attestation = signer.sign(outcome)

    assert attestation.payload.algorithm == "Ed25519"
    assert attestation.signer_trust == "ephemeral_local_key"

    pinned = verify_report_attestation(
        outcome,
        attestation,
        trusted_public_key_b64=signer.public_key_b64,
    )
    assert pinned.valid is True
    assert pinned.signature_valid is True
    assert pinned.key_trust == "caller_pinned"
    assert pinned.mismatches == ()
    assert "diagnosis_sha256_matches" in pinned.bindings_checked
    assert "evidence_entries_sha256_matches" in pinned.bindings_checked
    assert "trace_digest_matches" in pinned.bindings_checked

    embedded = verify_report_attestation(outcome, attestation)
    assert embedded.valid is True
    assert embedded.key_trust == "embedded_untrusted_key"


def test_tampering_diagnosis_confidence_or_evidence_metadata_fails() -> None:
    outcome = _run_auth_outcome()
    signer = Ed25519ReportSigner()
    attestation = signer.sign(outcome)

    # 1. Tamper diagnosis narrative summary
    tampered_diag = outcome.report.diagnosis.model_copy(update={"summary": "Forged root cause"})
    tampered_outcome = outcome.model_copy(
        update={"report": outcome.report.model_copy(update={"diagnosis": tampered_diag})}
    )
    res = verify_report_attestation(
        tampered_outcome, attestation, trusted_public_key_b64=signer.public_key_b64
    )
    assert res.valid is False
    assert "diagnosis_sha256 mismatch" in res.mismatches

    # 2. Tamper confidence score
    bad_unc = outcome.report.diagnosis.uncertainty.model_copy(update={"confidence": 0.12})
    tampered_conf = outcome.report.diagnosis.model_copy(update={"uncertainty": bad_unc})
    tampered_outcome = outcome.model_copy(
        update={"report": outcome.report.model_copy(update={"diagnosis": tampered_conf})}
    )
    res = verify_report_attestation(
        tampered_outcome, attestation, trusted_public_key_b64=signer.public_key_b64
    )
    assert res.valid is False
    assert "diagnosis_sha256 mismatch" in res.mismatches

    # 3. Tamper evidence summary (not caught by content_sha256 alone!)
    first_ev = outcome.report.evidence[0].model_copy(update={"summary": "Tampered summary"})
    tampered_ev = (first_ev, *outcome.report.evidence[1:])
    tampered_outcome = outcome.model_copy(
        update={"report": outcome.report.model_copy(update={"evidence": tampered_ev})}
    )
    res = verify_report_attestation(
        tampered_outcome, attestation, trusted_public_key_b64=signer.public_key_b64
    )
    assert res.valid is False
    assert "evidence_entries_sha256 mismatch" in res.mismatches

    # 4. Tamper blast radius summary
    bad_br = outcome.blast_radius.model_copy(update={"summary": "Hidden downstream outage"})
    tampered_outcome = outcome.model_copy(update={"blast_radius": bad_br})
    res = verify_report_attestation(
        tampered_outcome, attestation, trusted_public_key_b64=signer.public_key_b64
    )
    assert res.valid is False
    assert "blast_radius_sha256 mismatch" in res.mismatches


def test_wrong_pinned_public_key_rejected() -> None:
    outcome = _run_auth_outcome()
    signer = Ed25519ReportSigner()
    other_signer = Ed25519ReportSigner()
    attestation = signer.sign(outcome)

    res = verify_report_attestation(
        outcome, attestation, trusted_public_key_b64=other_signer.public_key_b64
    )
    assert res.valid is False
    assert res.signature_valid is False
    assert res.key_trust == "caller_pinned"


def test_signer_from_env_uses_configured_key(monkeypatch) -> None:
    key = Ed25519PrivateKey.generate()
    seed_b64 = base64.b64encode(key.private_bytes_raw()).decode("ascii")
    monkeypatch.setenv("TRINITY_SIGNING_PRIVATE_KEY_B64", seed_b64)
    signer = Ed25519ReportSigner.from_env()
    assert signer.signer_trust == "server_configured"
    outcome = _run_auth_outcome()
    att = signer.sign(outcome)
    assert att.signer_trust == "server_configured"
    assert verify_report_attestation(
        outcome, att, trusted_public_key_b64=signer.public_key_b64
    ).valid
