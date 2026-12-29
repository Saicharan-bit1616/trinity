import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  ClipboardCheck,
  FileSearch,
  GitBranch,
  History,
  Lock,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wrench,
} from "lucide-react";

import { Badge, buttonClassName, Card } from "../components/ui";
import { deriveConfidenceBand, formatIdentifierLabel } from "../lib";
import { useInvestigation } from "../state";

const LEVEL2_WORKFLOW = [
  {
    step: "01",
    title: "Root Cause Diagnosis",
    status: "Available (Level 1)",
    implemented: true,
    description:
      "Evidence-linked diagnosis, uncertainty, competing hypotheses, and counterfactual checks produced by the read-only Python engine.",
    icon: FileSearch,
  },
  {
    step: "02",
    title: "Remediation Recommendation",
    status: "Available (Level 2)",
    implemented: true,
    description:
      "Deterministic manual actions and read-only checks derived from verified root-cause findings and explicit evidence IDs.",
    icon: Wrench,
  },
  {
    step: "03",
    title: "Impact & Risk Analysis",
    status: "Available (Level 2)",
    implemented: true,
    description:
      "Heuristic risk assessment (not calibrated probability), risk factors, blast-radius scope, and supporting or contradicting evidence.",
    icon: AlertTriangle,
  },
  {
    step: "04",
    title: "Validation Plan",
    status: "Available (Level 2)",
    implemented: true,
    description:
      "Read-only post-change checks, expected outcomes, success criteria, and abort conditions to verify recovery safely.",
    icon: CheckSquare,
  },
  {
    step: "05",
    title: "Rollback Strategy",
    status: "Available (Level 2)",
    implemented: true,
    description:
      "Explicit manual reversal procedures, trigger conditions, preconditions, and post-rollback checks. TRACEFORGE never executes rollback.",
    icon: RotateCcw,
  },
  {
    step: "06",
    title: "Approval Package Generation",
    status: "Available (Level 2)",
    implemented: true,
    description:
      "Canonical SHA-256-hashed approval packages with optional Ed25519 signatures, expiry windows, and JSON/Markdown exports.",
    icon: PackageCheck,
  },
  {
    step: "07",
    title: "Human Review & Approval Gate",
    status: "Available (Level 2)",
    implemented: true,
    description:
      "Explicit approve, reject, or needs-more-evidence decisions with verifiable receipts. Automated execution is strictly disabled.",
    icon: UserCheck,
  },
] as const;

const APPROVAL_PACKAGE_FIELDS = [
  {
    title: "Proposed remediation",
    description:
      "Targeted manual changes and read-only checks scoped to the diagnosed component with supporting evidence IDs.",
  },
  {
    title: "Expected impact",
    description:
      "Affected services, downstream blast radius, temporary disruptions, and explicit uncertainty disclosures.",
  },
  {
    title: "Risk assessment",
    description:
      "Heuristic operational risk level, individual risk factors, and confidence limits carried forward from Level 1.",
  },
  {
    title: "Preconditions",
    description:
      "State checks, backups, permissions, and operational constraints that must hold before any manual change.",
  },
  {
    title: "Validation steps",
    description:
      "Targeted read-only queries, health checks, success criteria, and failure triggers confirming recovery.",
  },
  {
    title: "Rollback strategy",
    description:
      "Step-by-step manual revert path, trigger conditions, and post-rollback verification requirements.",
  },
  {
    title: "Evidence supporting the recommendation",
    description:
      "Immutable links back to Level 1 Evidence Ledger IDs, contradictions, trace digest, and diagnosis digest.",
  },
  {
    title: "Human approval & cryptographic verification",
    description:
      "Reviewer decision, rationale, expiry window, audit record, and Ed25519 package/receipt verification.",
  },
] as const;

export function RemediationPage() {
  const { state } = useInvestigation();

  // Read genuine completed Level 1 diagnosis context from the active session.
  // Never synthesize remediation proposals, risk levels, or approval packages here.
  const contextRun = useMemo(() => {
    const preferredId = state.selectedScenarioId;
    if (preferredId) {
      const preferred = state.investigationsById[preferredId];
      if (preferred?.status === "completed") {
        return { scenarioId: preferredId, data: preferred.data };
      }
    }
    const entries = Object.entries(state.investigationsById);
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i];
      if (!entry) {
        continue;
      }
      const [id, run] = entry;
      if (run.status === "completed") {
        return { scenarioId: id, data: run.data };
      }
    }
    return null;
  }, [state.selectedScenarioId, state.investigationsById]);

  const contextConfidence =
    contextRun?.data.outcome.report.diagnosis.uncertainty.confidence;
  const hasValidContextConfidence =
    typeof contextConfidence === "number" && Number.isFinite(contextConfidence);

  const activeRemediationPath = contextRun
    ? `/investigate/${encodeURIComponent(contextRun.scenarioId)}/remediation`
    : "/scenarios";

  return (
    <div className="flex flex-col gap-8 pb-6">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-border-subtle pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="verified" mono>
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              Level 2 · Implemented
            </Badge>
            <Badge tone="neutral" mono>
              <Lock className="h-3 w-3" aria-hidden="true" />
              Read-Only · Non-Executing
            </Badge>
          </div>
          <h1 className="font-editorial mt-3 text-3xl font-normal tracking-[-0.015em] text-text-primary sm:text-[2.25rem]">
            Remediation &amp; Human Approval Workflow
          </h1>
          <p className="mt-2 text-sm leading-6 text-text-secondary sm:text-base">
            TRACEFORGE Level 2 turns verified Level 1 investigations into evidence-backed approval
            packages with risk analysis, validation checks, manual rollback steps, explicit human
            decisions, and Ed25519 signature verification. TRACEFORGE never executes changes or
            rollbacks automatically.
          </p>
        </div>

        <Link to={activeRemediationPath} className={buttonClassName("primary", "sm", "shrink-0")}>
          {contextRun ? "Open Remediation Workspace" : "Choose Scenario to Investigate"}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </header>

      {/* Honest safety & trust boundary disclosure */}
      <div
        role="note"
        aria-label="Level 2 safety and trust boundaries"
        className="rounded-[var(--radius-card-lg)] border border-warning/40 bg-warning/10 p-4 text-sm"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-text-primary">
              Strictly non-executing — key trust &amp; stateless boundaries apply
            </h2>
            <p className="mt-1 leading-6 text-text-secondary">
              Approval packages and decision receipts always enforce{" "}
              <code className="font-technical text-text-primary">execution_enabled: false</code>.
              Reviewer identity is self-asserted (not authenticated via SSO), risk and confidence
              scores are heuristic (not calibrated probabilities), and stateless operation does not
              enforce global single-decision uniqueness. Ed25519 signing requires{" "}
              <code className="break-all font-technical text-text-primary">
                TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64
              </code>
              ; otherwise TRACEFORGE operates transparently in unsigned mode.
            </p>
          </div>
        </div>
      </div>

      {/* Real session Level 1 context (if available) */}
      <section aria-labelledby="session-context-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="session-context-heading"
            className="text-lg font-semibold tracking-tight text-text-primary"
          >
            Level 1 Diagnosis Context (Current Session)
          </h2>
          <Badge tone={contextRun ? "verified" : "neutral"} mono>
            {contextRun ? "Real engine output available" : "No investigation run yet"}
          </Badge>
        </div>

        {contextRun ? (
          <Card className="flex flex-col gap-4 border-brand/25">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-technical text-xs text-text-muted">
                  scenario_id: {contextRun.scenarioId}
                </p>
                <h3 className="mt-1 text-base font-semibold text-text-primary">
                  {(state.scenarios.status === "loaded"
                    ? state.scenarios.scenarios.find(
                        (item) => item.scenario_id === contextRun.scenarioId,
                      )?.name
                    : undefined) ?? formatIdentifierLabel(contextRun.scenarioId)}
                </h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge
                  tone={
                    contextRun.data.outcome.report.diagnosis.status === "confirmed_likely" ||
                    contextRun.data.outcome.report.diagnosis.status === "probable"
                      ? "verified"
                      : "warning"
                  }
                  mono
                >
                  {contextRun.data.outcome.report.diagnosis.status}
                </Badge>
                {hasValidContextConfidence ? (
                  <Badge tone="brand" mono>
                    heuristic: {contextConfidence.toFixed(2)} (
                    {deriveConfidenceBand(contextConfidence)})
                  </Badge>
                ) : null}
              </div>
            </div>

            <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/50 p-3.5 text-sm">
              <p className="font-technical text-[11px] uppercase tracking-[0.06em] text-text-muted">
                Level 1 Root-Cause Statement (Stage 01 Input)
              </p>
              <p className="mt-1.5 leading-6 text-text-primary">
                {contextRun.data.outcome.report.diagnosis.root_cause_statement}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3 text-xs">
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-technical text-text-muted">
                <span>
                  supporting_evidence:{" "}
                  {contextRun.data.outcome.report.diagnosis.supporting_evidence_ids.length}
                </span>
                <span>
                  contradicting_evidence:{" "}
                  {contextRun.data.outcome.report.diagnosis.contradicting_evidence_ids.length}
                </span>
                <span>trace_id: {contextRun.data.outcome.trace.trace_id}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link
                  to={`/investigate/${encodeURIComponent(contextRun.scenarioId)}/remediation`}
                  className={buttonClassName("primary", "sm")}
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  Generate Approval Package
                </Link>
                <Link
                  to={`/investigate/${encodeURIComponent(contextRun.scenarioId)}/diagnosis`}
                  className={buttonClassName("secondary", "sm")}
                >
                  <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                  View Diagnosis
                </Link>
                <Link
                  to={`/investigate/${encodeURIComponent(contextRun.scenarioId)}/replay`}
                  className={buttonClassName("ghost", "sm")}
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  View Replay
                </Link>
              </div>
            </div>

            <p className="text-xs text-text-muted">
              Heuristic confidence score, not a calibrated probability. Open the Remediation tab on
              this investigation to generate a deterministic approval package, record a human
              decision, verify Ed25519 signatures, or export JSON and Markdown.
            </p>
          </Card>
        ) : (
          <Card className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-text-primary">
                  Run a Level 1 investigation to open its Remediation workspace
                </h3>
                <p className="mt-1 text-xs leading-5 text-text-secondary">
                  Select any allowlisted scenario, complete its read-only investigation, and move
                  straight into the Remediation tab to generate an evidence-backed approval package.
                </p>
              </div>
            </div>
            <Link to="/scenarios" className={buttonClassName("primary", "sm", "shrink-0")}>
              Open Scenarios
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Card>
        )}
      </section>

      {/* 7-stage implemented Level 2 workflow */}
      <section aria-labelledby="level2-workflow-heading" className="flex flex-col gap-4">
        <div className="max-w-2xl">
          <p className="font-technical text-xs uppercase tracking-[0.1em] text-brand">
            Level 2 Workflow
          </p>
          <h2
            id="level2-workflow-heading"
            className="mt-1 text-xl font-semibold tracking-tight text-text-primary sm:text-2xl"
          >
            Seven-stage gated remediation workflow
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            All seven stages are implemented in the read-only backend and Remediation workspace.
            Human approval remains the final boundary — TRACEFORGE never executes changes.
          </p>
        </div>

        <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {LEVEL2_WORKFLOW.map(({ step, title, status, implemented, description, icon: Icon }) => (
            <li key={step} className="flex">
              <Card
                padding="sm"
                className={`flex w-full flex-col gap-3 ${
                  implemented ? "border-verified/35" : "border-border-subtle bg-surface-1/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border ${
                      implemented
                        ? "border-verified/40 bg-verified/10 text-verified"
                        : "border-border-subtle bg-surface-2 text-text-muted"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="font-technical text-xs font-medium text-text-muted">
                    {step}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
                  <div>
                    <Badge tone={implemented ? "verified" : "neutral"} mono>
                      {status}
                    </Badge>
                  </div>
                </div>
                <p className="text-xs leading-5 text-text-secondary">{description}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      {/* Approval package contents */}
      <section aria-labelledby="approval-package-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="approval-package-heading"
              className="text-xl font-semibold tracking-tight text-text-primary"
            >
              Approval Package Contents
            </h2>
            <p className="mt-1 text-sm text-text-secondary">
              Every generated Level 2 approval package includes these structured, exportable sections
              before human review begins.
            </p>
          </div>
          <Badge tone="verified" mono>
            Enforced by Level 2 schema
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {APPROVAL_PACKAGE_FIELDS.map(({ title, description }) => (
            <Card key={title} padding="sm" className="flex flex-col gap-2 bg-surface-1/90">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-medium text-text-primary">{title}</h3>
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-verified"
                  aria-hidden="true"
                />
              </div>
              <p className="text-xs leading-5 text-text-secondary">{description}</p>
              <span className="mt-auto pt-1 font-technical text-[11px] text-verified">
                Included in JSON &amp; Markdown export
              </span>
            </Card>
          ))}
        </div>
      </section>

      {/* Explicit non-executing gate notice */}
      <section aria-label="Approval gate status">
        <Card className="flex flex-col gap-3 border-border-strong bg-surface-2/40 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-text-primary">
                Human approval gate is active and non-executing
              </h2>
              <p className="mt-1 text-xs leading-5 text-text-secondary">
                Engineers can record{" "}
                <span className="font-technical text-text-primary">approved_for_manual_change</span>,{" "}
                <span className="font-technical text-text-primary">rejected</span>, or{" "}
                <span className="font-technical text-text-primary">needs_more_evidence</span>{" "}
                decisions inside each scenario&apos;s Remediation tab. No execute controls exist.
              </p>
            </div>
          </div>
          <Badge tone="neutral" mono className="shrink-0">
            execution_enabled: false
          </Badge>
        </Card>
      </section>
    </div>
  );
}
