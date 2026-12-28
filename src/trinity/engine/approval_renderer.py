"""Pure Markdown renderer for TRACEFORGE Level 2 approval packages.

Produces a clear, human-readable approval document derived solely from
validated `ApprovalPackage` fields (and optional signature/verification
metadata). Never includes secrets, raw untrusted log bodies, or claims of
automated execution, proven fixes, or authenticated reviewer identity.
"""

from __future__ import annotations

from collections.abc import Sequence

from trinity.domain.remediation import ApprovalDecisionRecord, ApprovalPackage
from trinity.security.approval_signing import (
    ApprovalPackageSignature,
    ApprovalSignatureVerificationResult,
)


def render_approval_package_markdown(
    package: ApprovalPackage,
    *,
    signature: ApprovalPackageSignature | None = None,
    verification: ApprovalSignatureVerificationResult | None = None,
    decisions: Sequence[ApprovalDecisionRecord] = (),
) -> str:
    """Render an immutable `ApprovalPackage` as safe, structured Markdown."""
    lines: list[str] = [
        f"# {package.title}",
        "",
        "> **READ-ONLY APPROVAL PACKAGE — `execution_enabled: false`**  ",
        "> TRACEFORGE cannot execute remediation, run shell commands, or modify "
        "investigated systems. Approval records explicit human sign-off for an "
        "external manual change-management workflow only.",
        "",
        "## Package Metadata",
        "",
        "| Field | Value |",
        "| --- | --- |",
        f"| Package ID | `{package.package_id}` |",
        f"| Schema Version | `{package.schema_version}` |",
        f"| Package SHA-256 | `{package.package_sha256}` |",
        f"| Status | `{package.status.value}` |",
        f"| Approval Eligible | `{package.approval_eligible}` |",
        f"| Execution Enabled | `{package.execution_enabled}` |",
        f"| Created At (UTC) | `{package.created_at.isoformat()}` |",
        f"| Expires At (UTC) | `{package.expires_at.isoformat()}` |",
        f"| Source Report ID | `{package.source_report_id}` |",
        f"| Source Trace ID | `{package.source_trace_id}` |",
        f"| Source Trace Digest | `{package.source_trace_digest}` |",
        f"| Source Diagnosis Digest | `{package.source_diagnosis_digest}` |",
        f"| Source Diagnosis Status | `{package.source_diagnosis_status}` |",
        f"| Source Investigation Trust | `{package.source_investigation_trust}` |",
    ]
    if package.source_attestation_key_id:
        lines.append(
            f"| Source Attestation Key ID | `{package.source_attestation_key_id}` |"
        )
    if signature is not None:
        lines.extend(
            [
                f"| Package Signature Algorithm | `{signature.payload.algorithm}` |",
                f"| Package Signing Key ID | `{signature.payload.key_id}` |",
                f"| Package Signer Trust | `{signature.signer_trust}` |",
            ]
        )
    else:
        lines.append("| Package Signature Status | `unsigned (missing_signature)` |")

    if verification is not None:
        lines.append(
            f"| Signature Verification | `{verification.status}` (valid=`{verification.valid}`) |"
        )

    lines.extend(["", "## Summary", "", package.summary])
    if package.eligibility_note:
        lines.extend(["", f"**Eligibility:** {package.eligibility_note}"])

    if package.preconditions:
        lines.extend(["", "## Preconditions", ""])
        for item in package.preconditions:
            lines.append(f"- {item}")

    lines.extend(["", "## Proposed Actions", ""])
    for idx, action in enumerate(package.actions, start=1):
        mode = "read-only check" if action.read_only_action else "manual external change"
        support = ", ".join(f"`{e}`" for e in action.supporting_evidence_ids)
        lines.extend(
            [
                f"### {idx}. {action.title}",
                "",
                f"- **Action ID:** `{action.action_id}`",
                f"- **Category:** `{action.category.value}` ({mode})",
                f"- **Target Component:** `{action.target_component}`",
                f"- **Priority:** `{action.priority}`",
                f"- **Supporting Evidence:** {support}",
            ]
        )
        if action.contradicting_evidence_ids:
            contra = ", ".join(f"`{e}`" for e in action.contradicting_evidence_ids)
            lines.append(f"- **Contradicting Evidence:** {contra}")
        if action.hypothesis_id:
            lines.append(f"- **Related Hypothesis:** `{action.hypothesis_id}`")
        lines.extend(
            [
                f"- **Description:** {action.description}",
                f"- **Rationale:** {action.rationale}",
            ]
        )
        if action.manual_guidance:
            lines.append(f"- **Manual Guidance:** {action.manual_guidance}")
        lines.append("")

    risk = package.risk_assessment
    lines.extend(
        [
            "## Risk Assessment",
            "",
            f"- **Overall Risk Level:** `{risk.overall_level.value}`",
            f"- **Heuristic Risk Score:** `{risk.score:.2f}` (bounded heuristic, not calibrated)",
            f"- **Target Environment:** `{risk.target_environment}`",
            f"- **Summary:** {risk.summary}",
        ]
    )
    if risk.uncertainty_note:
        lines.append(f"- **Uncertainty Note:** {risk.uncertainty_note}")
    if risk.factors:
        lines.extend(
            [
                "",
                "| Factor | Level | Description | Evidence |",
                "| --- | --- | --- | --- |",
            ]
        )
        for factor in risk.factors:
            ev_text = ", ".join(f"`{e}`" for e in factor.evidence_ids) or "—"
            lines.append(
                f"| {factor.name} | `{factor.level.value}` | {factor.description} | {ev_text} |"
            )

    impact = package.impact_analysis
    lines.extend(
        [
            "",
            "## Impact Analysis",
            "",
            f"- **Expected Disruption:** {impact.expected_disruption}",
            f"- **Recovery Expectations:** {impact.recovery_expectations}",
            f"- **Blast Radius Confidence:** `{impact.blast_radius_confidence:.2f}`",
            "- **Directly Affected:** "
            + (", ".join(f"`{c}`" for c in impact.directly_affected_components) or "None"),
            "- **Observed Downstream:** "
            + (", ".join(f"`{c}`" for c in impact.observed_downstream_components) or "None"),
            "- **Potentially Affected:** "
            + (", ".join(f"`{c}`" for c in impact.potentially_affected_components) or "None"),
        ]
    )

    val = package.validation_plan
    lines.extend(
        [
            "",
            "## Validation Plan (Read-Only)",
            "",
            val.summary,
            "",
            f"- **Observation Window:** `{val.observation_window_minutes}` minute(s)",
            f"- **Overall Success Criteria:** {val.overall_success_criteria}",
            "",
        ]
    )
    for check in val.checks:
        lines.append(
            f"- **`{check.check_id}` — {check.name}** (`read_only={check.read_only}`): "
            f"{check.description} **Success:** {check.success_criterion}"
        )

    rb = package.rollback_plan
    lines.extend(
        [
            "",
            "## Rollback Plan (Manual — Not Executable by TRACEFORGE)",
            "",
            rb.summary,
            "",
            f"- **Reversible:** `{rb.reversible}`",
            f"- **Estimated Rollback Window:** `{rb.estimated_rollback_minutes}` minute(s)",
        ]
    )
    if rb.preconditions:
        lines.extend(["", "**Preconditions:**", ""])
        for pre in rb.preconditions:
            lines.append(f"- {pre}")
    lines.extend(["", "**Manual Reversal Steps:**", ""])
    for step in rb.reversal_steps:
        lines.append(f"- {step}")
    lines.extend(["", "**Abort Triggers:**", ""])
    for trigger in rb.abort_triggers:
        lines.append(f"- {trigger}")

    req = package.approval_requirements
    lines.extend(
        [
            "",
            "## Approval Requirements",
            "",
            "- **Required Reviewer Roles:** "
            + ", ".join(f"`{role}`" for role in req.required_reviewer_roles),
            f"- **Minimum Approvers:** `{req.minimum_approvers}`",
            f"- **Rationale Required:** `{req.rationale_required}`",
            f"- **Separation of Duties Recommended:** `{req.separation_of_duties_recommended}`",
        ]
    )
    if req.notes:
        lines.append(f"- **Notes:** {req.notes}")

    if decisions:
        lines.extend(["", "## Recorded Human Decisions (Self-Asserted Demo Actors)", ""])
        for dec in decisions:
            lines.append(
                f"- `{dec.decision_id}` — **`{dec.decision.value}`** by "
                f"`{dec.reviewer_name}` ({dec.reviewer_role}, "
                f"`approver_identity_trust={dec.approver_identity_trust}`) at "
                f"`{dec.decided_at.isoformat()}` — {dec.rationale}"
            )

    if package.limitations:
        lines.extend(["", "## Limitations and Trust Disclosures", ""])
        for lim in package.limitations:
            lines.append(f"- {lim}")

    lines.append("")
    return "\n".join(lines)
