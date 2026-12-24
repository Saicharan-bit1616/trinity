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
    status: "Planned (Level 2)",
    implemented: false,
    description:
      "Proposed corrective actions generated strictly from verified root-cause findings and explicit evidence IDs.",
    icon: Wrench,
  },
  {
    step: "03",
    title: "Impact & Risk Analysis",
    status: "Planned (Level 2)",
    implemented: false,
    description:
      "Assessment of blast radius, affected services, operational risk, and prerequisites before any change is considered.",
    icon: AlertTriangle,
  },
  {
    step: "04",
    title: "Validation Plan",
    status: "Planned (Level 2)",
    implemented: false,
    description:
      "Read-only post-change checks and measurable success criteria to verify recovery without masking side effects.",
    icon: CheckSquare,
  },
  {
    step: "05",
    title: "Rollback Strategy",
    status: "Planned (Level 2)",
    implemented: false,
    description:
      "Explicit reversal steps and abort triggers defined ahead of time if validation checks fail.",
    icon: RotateCcw,
  },
  {
    step: "06",
    title: "Approval Package Generation",
    status: "Planned (Level 2)",
    implemented: false,
    description:
      "Immutable, auditable change proposal bundling diagnosis provenance, risk, validation, and rollback instructions.",
    icon: PackageCheck,
  },
  {
    step: "07",
    title: "Human Review & Approval Gate",
    status: "Planned (Level 2)",
    implemented: false,
    description:
      "Mandatory human sign-off before any downstream change workflow can proceed. Autonomous execution is never enabled by default.",
    icon: UserCheck,
  },
] as const;

const APPROVAL_PACKAGE_FIELDS = [
  {
    title: "Proposed remediation",
    description:
      "Exact target change scoped to the diagnosed component, avoiding unrelated configuration drift.",
  },
  {
    title: "Expected impact",
    description:
      "Services expected to recover, temporary disruptions, and downstream dependency effects.",
  },
  {
    title: "Risk assessment",
    description:
      "Categorized operational risk level, failure modes, and confidence limits carried forward from Level 1.",
  },
  {
    title: "Preconditions",
    description:
      "State checks, backups, permissions, and maintenance constraints that must hold before applying a change.",
  },
  {
    title: "Validation steps",
    description:
      "Targeted read-only queries, health checks, and metric thresholds confirming the incident is resolved.",
  },
  {
    title: "Rollback strategy",
    description:
      "Step-by-step revert path and stop conditions to restore the prior known state safely.",
  },
  {
    title: "Evidence supporting the recommendation",
    description:
      "Links back to immutable Level 1 Evidence Ledger IDs and counterfactual checks justifying the proposal.",
  },
  {
    title: "Human approval requirements",
    description:
      "Required reviewer role, approval rationale, expiration window, and audit trail entry before any execution.",
  },
] as const;

export function RemediationPage() {
  const { state } = useInvestigation();

  // Read only genuine completed Level 1 diagnosis context from the active session.
  // Never synthesize remediation proposals, risk levels, or approval packages.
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

  return (
    <div className="flex flex-col gap-8 pb-6">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-border-subtle pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="warning" mono>
              <Lock className="h-3 w-3" aria-hidden="true" />
              Future Phase · Level 2 Preview
            </Badge>
            <Badge tone="neutral" mono>
              Read-Only Engine (Level 1)
            </Badge>
          </div>
          <h1 className="font-editorial mt-3 text-3xl font-normal tracking-[-0.015em] text-text-primary sm:text-[2.25rem]">
            Human-Controlled Remediation Architecture
          </h1>
          <p className="mt-2 text-sm leading-6 text-text-secondary sm:text-base">
            This page previews the planned Level 2 workflow connecting TRACEFORGE&apos;s verified
            Level 1 root-cause diagnosis to a human-reviewed change approval package. No
            remediation backend endpoints exist yet, and TRACEFORGE performs zero infrastructure writes.
          </p>
        </div>

        <Link to="/scenarios" className={buttonClassName("secondary", "sm", "shrink-0")}>
          Explore Level 1 Scenarios
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </header>

      {/* Honest availability disclosure */}
      <div
        role="note"
        aria-label="Level 2 availability notice"
        className="rounded-[var(--radius-card-lg)] border border-warning/40 bg-warning/10 p-4 text-sm"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-text-primary">
              Not implemented in Level 1 — preview only
            </h2>
            <p className="mt-1 leading-6 text-text-secondary">
              The current backend exposes only read-only investigation and replay endpoints. No
              remediation recommendations, risk assessments, approval packages, or execution
              controls are generated or active in this release.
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
                Level 1 Root-Cause Statement (Stage 01 Input Only)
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
              Heuristic confidence score, not a calibrated probability. This Level 1 diagnosis is
              shown strictly as context — no Level 2 remediation proposal has been computed for it.
            </p>
          </Card>
        ) : (
          <Card className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-text-primary">
                  Run a Level 1 investigation to attach real diagnosis context
                </h3>
                <p className="mt-1 text-xs leading-5 text-text-secondary">
                  Once you investigate a scenario, its real read-only diagnosis summary will appear
                  here as Stage 01 context without fabricating remediation actions.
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

      {/* 7-stage intended Level 2 workflow */}
      <section aria-labelledby="level2-workflow-heading" className="flex flex-col gap-4">
        <div className="max-w-2xl">
          <p className="font-technical text-xs uppercase tracking-[0.1em] text-brand">
            Intended Architecture
          </p>
          <h2
            id="level2-workflow-heading"
            className="mt-1 text-xl font-semibold tracking-tight text-text-primary sm:text-2xl"
          >
            Seven-stage gated remediation workflow
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Only Stage 01 is implemented today. Stages 02–07 are planned extensions requiring
            explicit human oversight.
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

      {/* Approval package schema preview */}
      <section aria-labelledby="approval-package-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="approval-package-heading"
              className="text-xl font-semibold tracking-tight text-text-primary"
            >
              Planned Approval Package Contents
            </h2>
            <p className="mt-1 text-sm text-text-secondary">
              Every future Level 2 remediation proposal will require these structured sections
              before human review can begin.
            </p>
          </div>
          <Badge tone="neutral" mono>
            Schema preview · not populated
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {APPROVAL_PACKAGE_FIELDS.map(({ title, description }) => (
            <Card key={title} padding="sm" className="flex flex-col gap-2 bg-surface-1/70">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-medium text-text-primary">{title}</h3>
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted"
                  aria-hidden="true"
                />
              </div>
              <p className="text-xs leading-5 text-text-secondary">{description}</p>
              <span className="mt-auto pt-1 font-technical text-[11px] text-text-muted">
                Pending Level 2 backend
              </span>
            </Card>
          ))}
        </div>
      </section>

      {/* Explicit non-interactive gate notice */}
      <section aria-label="Approval gate status">
        <Card className="flex flex-col gap-3 border-border-strong bg-surface-2/40 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-text-primary">
                Human approval gate is not active in Level 1
              </h2>
              <p className="mt-1 text-xs leading-5 text-text-secondary">
                No approve, reject, or execute controls are rendered here because there is no
                remediation engine or approval workflow behind this preview.
              </p>
            </div>
          </div>
          <Badge tone="warning" mono className="shrink-0">
            Read-only release
          </Badge>
        </Card>
      </section>
    </div>
  );
}
