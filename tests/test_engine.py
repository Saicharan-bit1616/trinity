"""Unit, integration, and end-to-end tests for TRINITY v0.3.0 investigation engine."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from trinity.cli import EXIT_ERROR, EXIT_INCONCLUSIVE, EXIT_OK
from trinity.cli import main as cli_main
from trinity.connectors import BundleArtifact, BundleArtifactKind
from trinity.domain import (
    DiagnosisStatus,
    EvidenceLedger,
    SeverityLevel,
    SourceKind,
    SourceReference,
    TrustLevel,
)
from trinity.domain.analysis import (
    CounterfactualStatus,
    DetectionStatus,
    FailureDomain,
    InvestigationBudget,
    TerminationReason,
)
from trinity.engine import (
    AdaptivePlanner,
    CounterfactualVerifier,
    ForensicReplayer,
    HypothesisEngine,
    IncidentDetector,
    InvestigationEngine,
    ReportFormatter,
    TimelineBuilder,
    extract_features,
)
from trinity.infrastructure import FilesystemIncidentBundleConnector

DEMO_BUNDLES = Path(__file__).resolve().parent.parent / "demo" / "incident_bundles"
T0 = datetime(2026, 11, 20, 10, 0, 0, tzinfo=UTC)


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _snapshot_tree(root: Path) -> dict[str, bytes]:
    return {
        p.relative_to(root).as_posix(): p.read_bytes()
        for p in sorted(root.rglob("*"))
        if p.is_file() and not p.is_symlink()
    }


def _make_bundle(
    root: Path,
    *,
    bundle_id: str,
    signal: dict[str, Any],
    files: list[tuple[str, str, str, str | dict[str, Any]]],
) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    artifacts: list[dict[str, Any]] = []

    sig_bytes = (json.dumps(signal, indent=2) + "\n").encode("utf-8")
    (root / "signal.json").write_bytes(sig_bytes)
    artifacts.append(
        {
            "artifact_id": "art-signal",
            "relative_path": "signal.json",
            "kind": "signal",
            "media_type": "application/json",
            "size_bytes": len(sig_bytes),
            "sha256": _sha256(sig_bytes),
        }
    )

    for art_id, rel_path, kind, content in files:
        if isinstance(content, dict):
            raw = (json.dumps(content, indent=2) + "\n").encode("utf-8")
            media_type = "application/json"
        else:
            raw = content.encode("utf-8")
            media_type = "text/plain"
        dest = root / rel_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(raw)
        artifacts.append(
            {
                "artifact_id": art_id,
                "relative_path": rel_path,
                "kind": kind,
                "media_type": media_type,
                "size_bytes": len(raw),
                "sha256": _sha256(raw),
            }
        )

    manifest = {
        "bundle_id": bundle_id,
        "schema_version": "1.0.0",
        "created_at": "2026-11-20T10:05:00Z",
        "artifacts": artifacts,
    }
    (root / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return root


def _base_signal(signal_id: str = "sig-test", severity: str = "low") -> dict[str, Any]:
    return {
        "signal_id": signal_id,
        "title": "Synthetic alert",
        "summary": "Synthetic alert for engine testing.",
        "severity": severity,
        "incident_class": "unknown",
        "detected_at": "2026-11-20T10:00:00Z",
        "received_at": "2026-11-20T10:00:10Z",
        "affected_components": ["svc-alpha"],
        "source": {
            "source_kind": "alert",
            "source_name": "test-alert",
            "location": "alert://test/1",
        },
    }


def test_false_alarm_detection_reports_no_incident(tmp_path: Path) -> None:
    bundle = _make_bundle(
        tmp_path / "false-alarm",
        bundle_id="test-false-alarm",
        signal=_base_signal("sig-fa", severity="info"),
        files=[
            (
                "art-logs",
                "logs/app.log",
                "logs",
                (
                    "2026-11-20T09:59:00Z INFO service=svc-alpha auth_errors=0 "
                    "429_count=0 oom_kills=0 schema_validation_errors=0\n"
                ),
            ),
            (
                "art-metrics",
                "metrics/health.json",
                "metrics",
                {
                    "service": "svc-alpha",
                    "timestamp": "2026-11-20T10:00:00Z",
                    "metrics": [
                        {"name": "infra_cpu_pct", "current": 22, "threshold": 85},
                        {"name": "auth_error_rate", "current": 0, "threshold": 5},
                    ],
                },
            ),
        ],
    )
    outcome = InvestigationEngine(clock=lambda: T0).investigate(
        FilesystemIncidentBundleConnector(bundle)
    )
    assert outcome.detection.status == DetectionStatus.NO_INCIDENT_DETECTED
    assert outcome.report.diagnosis.root_cause_statement is None
    assert outcome.report.diagnosis.status == DiagnosisStatus.INSUFFICIENT_EVIDENCE
    assert outcome.termination_reason in {
        TerminationReason.NO_INCIDENT_DETECTED,
        TerminationReason.NO_MORE_ACTIONS,
    }


def test_counterfactual_penalizes_reversed_temporal_order() -> None:
    ledger = EvidenceLedger(clock=lambda: T0)
    # Symptom happens BEFORE change -> causal order violated.
    ledger.record(
        summary="Auth failure symptom",
        content="2026-11-20T09:00:00Z ERROR service=svc-a HTTP 403 Forbidden permission denied",
        source=SourceReference(source_kind=SourceKind.LOGS, source_name="l", location="l://1"),
        connector_name="test",
        observed_at=T0 - timedelta(minutes=60),
    )
    ledger.record(
        summary="Later IAM change",
        content=(
            "commit abcdef123\nDate: 2026-11-20T10:00:00Z\n"
            "diff --git a/iam.json b/iam.json\n- scope: write"
        ),
        source=SourceReference(source_kind=SourceKind.GIT, source_name="g", location="g://1"),
        connector_name="test",
        observed_at=T0,
    )
    evidence = ledger.all()
    features = extract_features(evidence)
    hyps = HypothesisEngine().evaluate(
        features=features,
        evidence_items=evidence,
        available_source_kinds=frozenset({SourceKind.LOGS, SourceKind.GIT}),
        inspected_source_kinds=frozenset({SourceKind.LOGS, SourceKind.GIT}),
        timestamp=T0,
    )
    checks, delta = CounterfactualVerifier().verify(
        hypotheses=hyps,
        features=features,
        evidence_items=evidence,
    )
    temporal = next(c for c in checks if c.check_id == "cf-temporal-order")
    assert temporal.status == CounterfactualStatus.FAILED
    assert temporal.confidence_delta < 0
    assert delta < 0


def test_correlation_only_change_without_symptom_fails_verification() -> None:
    ledger = EvidenceLedger(clock=lambda: T0)
    ledger.record(
        summary="Config change only",
        content="diff --git a/iam_policy.json b/iam_policy.json\n- role: admin\n+ role: reader",
        source=SourceReference(source_kind=SourceKind.GIT, source_name="g", location="g://1"),
        connector_name="test",
        observed_at=T0,
    )
    evidence = ledger.all()
    features = extract_features(evidence)
    hyps = HypothesisEngine().evaluate(
        features=features,
        evidence_items=evidence,
        available_source_kinds=frozenset({SourceKind.GIT}),
        inspected_source_kinds=frozenset({SourceKind.GIT}),
        timestamp=T0,
    )
    assert hyps[0].confidence <= 0.46
    checks, _ = CounterfactualVerifier().verify(
        hypotheses=hyps,
        features=features,
        evidence_items=evidence,
    )
    corr = next(c for c in checks if c.check_id == "cf-corroboration")
    assert corr.status == CounterfactualStatus.FAILED


def test_adaptive_planner_prioritizes_unseen_discriminating_sources_and_budget() -> None:
    planner = AdaptivePlanner(InvestigationBudget(max_steps=2))
    artifacts = (
        BundleArtifact(
            artifact_id="meta",
            relative_path="metadata/info.json",
            kind=BundleArtifactKind.METADATA,
            size_bytes=200,
        ),
        BundleArtifact(
            artifact_id="logs",
            relative_path="logs/app.log",
            kind=BundleArtifactKind.LOGS,
            size_bytes=200,
        ),
    )
    action = planner.select_next_action(
        step_number=1,
        remaining_artifacts=artifacts,
        hypotheses=(),
        inspected_kinds=frozenset(),
    )
    assert action is not None
    assert action.artifact_id == "logs"
    assert action.read_only is True
    assert "info/cost=" in action.rationale

    stop = planner.check_termination(
        steps_executed=2,
        tool_calls_executed=2,
        elapsed_seconds=0.1,
        remaining_artifacts=artifacts,
        detection=None,
        hypotheses=(),
        inspected_kinds=frozenset(),
    )
    assert stop is not None
    assert stop[0] == TerminationReason.BUDGET_EXHAUSTED_STEPS


def test_budget_limits_terminate_engine_early(tmp_path: Path) -> None:
    bundle = _make_bundle(
        tmp_path / "budget-test",
        bundle_id="test-budget",
        signal=_base_signal("sig-budget", severity="high"),
        files=[
            ("a1", "logs/a.log", "logs", "ERROR HTTP 403 forbidden\n"),
            ("a2", "logs/b.log", "logs", "ERROR HTTP 403 permission denied\n"),
            ("a3", "config/c.json", "configuration", {"role": "reader"}),
        ],
    )
    outcome = InvestigationEngine(
        budget=InvestigationBudget(max_steps=2),
        clock=lambda: T0,
    ).investigate(FilesystemIncidentBundleConnector(bundle))

    assert outcome.termination_reason == TerminationReason.BUDGET_EXHAUSTED_STEPS
    assert outcome.resource_usage.steps_executed == 2
    assert outcome.resource_usage.artifacts_inspected == 1


def test_timeline_and_blast_radius_separate_facts_from_inference() -> None:
    ledger = EvidenceLedger(clock=lambda: T0)
    ledger.record(
        summary="Change event",
        content=(
            "commit aaa1111\nDate: 2026-11-20T09:50:00Z\n"
            "diff --git a/deploy/app.yaml b/deploy/app.yaml\n"
            "- memory_limit: 2Gi\n+ memory_limit: 256Mi"
        ),
        source=SourceReference(source_kind=SourceKind.GIT, source_name="g", location="g://1"),
        connector_name="test",
        observed_at=T0 - timedelta(minutes=10),
    )
    ledger.record(
        summary="OOM log",
        content="2026-11-20T09:55:00Z ERROR service=svc-alpha OOMKilled out of memory",
        source=SourceReference(source_kind=SourceKind.LOGS, source_name="l", location="l://1"),
        connector_name="test",
        observed_at=T0 - timedelta(minutes=5),
    )
    ledger.record(
        summary="Dependency map",
        content={"service": "svc-alpha", "downstream": ["svc-beta", "svc-gamma"]},
        source=SourceReference(source_kind=SourceKind.METADATA, source_name="m", location="m://1"),
        connector_name="test",
        observed_at=T0,
    )
    from trinity.domain import IncidentSignal

    signal = IncidentSignal.model_validate(_base_signal("sig-br", severity="high"))
    evidence = ledger.all()
    features = extract_features(evidence)
    timeline, links, br = TimelineBuilder().build(
        signal=signal,
        evidence_items=evidence,
        features=features,
        primary_domain=FailureDomain.INFRA_CONFIG,
    )

    assert all(ev.is_observed_fact is True for ev in timeline)
    assert all(link.inferred is True for link in links)
    assert "svc-alpha" in br.directly_affected_components
    assert "svc-beta" in br.potentially_affected_components
    assert "svc-beta" not in br.observed_downstream_components


@pytest.mark.parametrize(
    ("bundle_name", "expected_domain", "expected_statuses"),
    [
        (
            "data_pipeline_failure",
            "data_pipeline",
            {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE},
        ),
        (
            "schema_contract_mismatch",
            "schema_contract",
            {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE},
        ),
        (
            "sql_transformation_defect",
            "sql_transformation",
            {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE},
        ),
        (
            "auth_permission_failure",
            "auth_permission",
            {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE},
        ),
        (
            "api_dependency_rate_limit",
            "api_dependency",
            {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE},
        ),
        (
            "infra_config_degradation",
            "infra_config",
            {DiagnosisStatus.CONFIRMED_LIKELY, DiagnosisStatus.PROBABLE},
        ),
        (
            "ambiguous_insufficient_evidence",
            "unknown",
            {DiagnosisStatus.INSUFFICIENT_EVIDENCE, DiagnosisStatus.INCONCLUSIVE},
        ),
    ],
)
def test_all_synthetic_scenarios_end_to_end(
    bundle_name: str,
    expected_domain: str,
    expected_statuses: set[DiagnosisStatus],
) -> None:
    bundle_dir = DEMO_BUNDLES / bundle_name
    assert bundle_dir.is_dir(), f"Missing synthetic bundle: {bundle_dir}"
    before = _snapshot_tree(bundle_dir)

    outcome = InvestigationEngine(clock=lambda: T0).investigate(
        FilesystemIncidentBundleConnector(bundle_dir)
    )
    after = _snapshot_tree(bundle_dir)
    assert after == before

    diag = outcome.report.diagnosis
    assert diag.status in expected_statuses
    assert outcome.report.hypotheses[0].category == expected_domain
    assert outcome.report.reproducibility_digest == outcome.trace.compute_digest()
    assert all(ev.trust_level == TrustLevel.UNTRUSTED for ev in outcome.report.evidence)

    # Forensic replay must verify cleanly.
    replay = ForensicReplayer().replay(outcome.trace, report=outcome.report)
    assert replay.valid is True
    assert replay.termination_reason == outcome.termination_reason.value
    assert len(replay.reconstructed_actions) == len(outcome.report.steps)
    assert len(replay.hypothesis_transitions) >= 1

    # Tampered evidence in a copy must fail replay verification.
    tampered_ev = outcome.report.evidence[0].model_copy(update={"content": "forged payload"})
    tampered_report = outcome.report.model_copy(
        update={"evidence": (tampered_ev, *outcome.report.evidence[1:])}
    )
    bad_replay = ForensicReplayer().replay(outcome.trace, report=tampered_report)
    assert bad_replay.valid is False
    assert any("hash mismatch" in msg for msg in bad_replay.discrepancies)


def test_secret_redaction_and_untrusted_injection_immunity_on_demo_bundles() -> None:
    auth_outcome = InvestigationEngine(clock=lambda: T0).investigate(
        FilesystemIncidentBundleConnector(DEMO_BUNDLES / "auth_permission_failure")
    )
    serialized = ReportFormatter.render_json(auth_outcome)
    assert "syn_fake_token_should_be_redacted_123456" not in serialized
    assert "sk-proj-syntheticfakeapikey00000000000000" not in serialized

    pipe_outcome = InvestigationEngine(clock=lambda: T0).investigate(
        FilesystemIncidentBundleConnector(DEMO_BUNDLES / "data_pipeline_failure")
    )
    assert pipe_outcome.detection.status == DetectionStatus.CONFIRMED_INCIDENT
    assert pipe_outcome.report.hypotheses[0].category == "data_pipeline"


def test_cli_end_to_end_exit_codes_outputs_and_bundle_protection(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    out_dir = tmp_path / "reports"
    code = cli_main(
        [
            "investigate",
            str(DEMO_BUNDLES / "auth_permission_failure"),
            "--format",
            "markdown",
            "--output-dir",
            str(out_dir),
        ]
    )
    assert code == EXIT_OK
    stdout = capsys.readouterr().out
    assert "# TRINITY Investigation Report:" in stdout
    assert "hyp-auth_permission" in stdout
    assert len(list(out_dir.glob("*.report.json"))) == 1
    assert len(list(out_dir.glob("*.report.md"))) == 1
    assert len(list(out_dir.glob("*.trace.json"))) == 1

    # Trace JSON must not contain raw synthetic secrets.
    trace_text = next(out_dir.glob("*.trace.json")).read_text(encoding="utf-8")
    assert "syn_fake_token_should_be_redacted_123456" not in trace_text

    # Ambiguous scenario returns EXIT_INCONCLUSIVE (2).
    code_amb = cli_main(
        [
            "investigate",
            str(DEMO_BUNDLES / "ambiguous_insufficient_evidence"),
            "--format",
            "json",
            "--no-trace-file",
        ]
    )
    assert code_amb == EXIT_INCONCLUSIVE
    parsed = json.loads(capsys.readouterr().out)
    assert parsed["report"]["diagnosis"]["status"] == "insufficient_evidence"

    # Writing output inside read-only bundle directory must be refused.
    code_bad_out = cli_main(
        [
            "investigate",
            str(DEMO_BUNDLES / "auth_permission_failure"),
            "--output-dir",
            str(DEMO_BUNDLES / "auth_permission_failure" / "sub"),
        ]
    )
    assert code_bad_out == EXIT_ERROR


def test_detector_returns_insufficient_evidence_with_no_artifacts() -> None:
    from trinity.domain import IncidentSignal

    signal = IncidentSignal.model_validate(_base_signal("sig-empty", severity="medium"))
    det = IncidentDetector().detect(signal, (), artifacts_inspected=0)
    assert det.status == DetectionStatus.INSUFFICIENT_EVIDENCE
    assert det.severity == SeverityLevel.MEDIUM
