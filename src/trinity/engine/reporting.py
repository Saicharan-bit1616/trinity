"""Machine-readable JSON and human-readable Markdown report formatters."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING

from trinity.domain.analysis import InvestigationOutcome

if TYPE_CHECKING:
    from trinity.security.signing import ReportAttestation


class ReportFormatter:
    """Formats an `InvestigationOutcome` into JSON or Markdown."""

    @staticmethod
    def render_json(outcome: InvestigationOutcome) -> str:
        """Render the complete outcome as formatted deterministic JSON."""
        return json.dumps(outcome.model_dump(mode="json"), indent=2, sort_keys=False)

    @staticmethod
    def render_markdown(
        outcome: InvestigationOutcome,
        *,
        attestation: ReportAttestation | None = None,
    ) -> str:
        """Render a clear, evidence-backed Markdown investigation report."""
        report = outcome.report
        diag = report.diagnosis
        det = outcome.detection
        br = outcome.blast_radius

        sup_ids = ", ".join(f"`{e}`" for e in diag.supporting_evidence_ids) or "None"
        con_ids = ", ".join(f"`{e}`" for e in diag.contradicting_evidence_ids) or "None"
        direct_str = ", ".join(br.directly_affected_components) or "None identified"
        obs_down_str = ", ".join(br.observed_downstream_components) or "None observed"
        pot_down_str = ", ".join(br.potentially_affected_components) or "None identified"

        lines: list[str] = [
            f"# TRINITY Investigation Report: `{outcome.bundle_id}`",
            "",
            f"- **Report ID:** `{report.report_id}`",
            f"- **Trace ID:** `{report.trace_id}`",
            f"- **Reproducibility Digest:** `{report.reproducibility_digest}`",
            f"- **Signal:** `{report.signal.signal_id}` — {report.signal.title}",
            (
                f"- **Detection Status:** `{det.status.value}` "
                f"(severity: `{det.severity.value}`, primary domain: `{det.primary_domain.value}`)"
            ),
            f"- **Diagnosis Status:** `{diag.status.value}`",
            (
                f"- **Confidence:** `{diag.uncertainty.confidence:.2f}` "
                f"(`{diag.uncertainty.confidence_band}`)"
            ),
            f"- **Termination Reason:** `{outcome.termination_reason.value}`",
            "",
            "## Summary",
            "",
            diag.summary,
            "",
            f"**Confidence rationale:** {outcome.confidence_rationale}",
            "",
        ]

        if diag.root_cause_statement:
            lines.extend(
                [
                    "## Root Cause Statement",
                    "",
                    diag.root_cause_statement,
                    "",
                ]
            )

        lines.extend(
            [
                "## Evidence Citation",
                "",
                f"- **Supporting Evidence IDs:** {sup_ids}",
                f"- **Contradicting Evidence IDs:** {con_ids}",
                "",
                "## Competing Hypotheses",
                "",
                "| Hypothesis | Category | Status | Confidence | Supporting | Refuting |",
                "| --- | --- | --- | --- | --- | --- |",
            ]
        )
        for hyp in report.hypotheses:
            sup = ", ".join(f"`{e}`" for e in hyp.supporting_evidence_ids) or "—"
            ref = ", ".join(f"`{e}`" for e in hyp.refuting_evidence_ids) or "—"
            lines.append(
                f"| `{hyp.hypothesis_id}` | `{hyp.category}` | `{hyp.status.value}` "
                f"| `{hyp.confidence:.2f}` | {sup} | {ref} |"
            )

        lines.extend(["", "## Causal Timeline (Observed Facts)", ""])
        for event in outcome.timeline:
            ts = event.timestamp.isoformat() if event.timestamp else "unknown-time"
            lines.append(
                f"- `{ts}` **[{event.phase.value}]** (`{event.evidence_id}`, "
                f"`{event.source_kind.value}`): {event.summary}"
            )

        if outcome.causal_links:
            lines.extend(["", "### Inferred Causal Links (Not Proven Facts)", ""])
            for link in outcome.causal_links:
                lines.append(
                    f"- `{link.from_evidence_id}` → `{link.to_evidence_id}` "
                    f"(confidence `{link.confidence:.2f}`): {link.rationale}"
                )

        lines.extend(
            [
                "",
                "## Blast Radius",
                "",
                f"- **Directly affected:** {direct_str}",
                f"- **Observed downstream:** {obs_down_str}",
                f"- **Potentially exposed (inferred):** {pot_down_str}",
                f"- **Summary:** {br.summary}",
                "",
                "## Counterfactual Verification",
                "",
            ]
        )
        for check in outcome.counterfactuals:
            lines.append(
                f"- **{check.name}** (`{check.status.value}`, "
                f"delta `{check.confidence_delta:+.2f}`): {check.finding}"
            )
            lines.append(f"  - *Falsification criterion:* {check.falsification_criterion}")

        lines.extend(["", "## Uncertainty, Gaps, and Limitations", ""])
        if diag.uncertainty.data_gaps:
            lines.append("### Data Gaps")
            for gap in diag.uncertainty.data_gaps:
                lines.append(f"- {gap}")
            lines.append("")
        if report.limitations:
            lines.append("### Limitations")
            for lim in report.limitations:
                lines.append(f"- {lim}")
            lines.append("")

        lines.extend(["## Recommended Read-Only Next Checks", ""])
        for item in report.recommended_next_checks:
            lines.append(f"- {item}")

        usage = outcome.resource_usage
        lines.extend(
            [
                "",
                "## Resource Usage & Termination",
                "",
                (
                    f"- **Termination:** `{outcome.termination_reason.value}` — "
                    f"{outcome.termination_rationale}"
                ),
                f"- **Steps executed:** {usage.steps_executed}",
                f"- **Tool calls executed:** {usage.tool_calls_executed}",
                (
                    f"- **Artifacts inspected:** "
                    f"{usage.artifacts_inspected}/{usage.artifacts_available}"
                ),
                f"- **Evidence recorded:** {usage.evidence_recorded}",
                f"- **Elapsed:** {usage.elapsed_ms:.2f} ms",
                "",
            ]
        )
        if attestation is not None:
            lines.extend(
                [
                    "## Cryptographic Attestation (Ed25519)",
                    "",
                    f"- **Algorithm:** `{attestation.payload.algorithm}`",
                    f"- **Key ID:** `{attestation.payload.key_id}`",
                    f"- **Signer Trust:** `{attestation.signer_trust}`",
                    f"- **Signed At:** `{attestation.payload.signed_at.isoformat()}`",
                    f"- **Diagnosis SHA-256:** `{attestation.payload.diagnosis_sha256}`",
                    (
                        "- **Evidence Entries SHA-256:** "
                        f"`{attestation.payload.evidence_entries_sha256}`"
                    ),
                    f"- **Trace Digest:** `{attestation.payload.trace_digest}`",
                    (
                        "- **Note:** Signature validity proves integrity under `key_id`. "
                        "Trusted signer identity requires pinning `public_key_b64` out-of-band."
                    ),
                    "",
                ]
            )
        return "\n".join(lines)
