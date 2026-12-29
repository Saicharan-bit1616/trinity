import { Link } from "react-router-dom";
import { ArrowDown, ArrowRight, CornerDownLeft, Lock } from "lucide-react";

interface StageSpec {
  readonly step: string;
  readonly title: string;
  readonly level: 1 | 2;
  readonly description: string;
  readonly input: string;
  readonly output: string;
  readonly to: string;
  readonly ctaLabel: string;
  readonly gate?: boolean;
}

const LEVEL1_STAGES: readonly StageSpec[] = [
  {
    step: "01",
    title: "Incident Detection",
    level: 1,
    description: "Classifies abnormal signals, severity, and likely failure domain.",
    input: "Alert signal & manifest",
    output: "Detection status & scope",
    to: "/scenarios",
    ctaLabel: "Open incidents",
  },
  {
    step: "02",
    title: "Evidence Collection",
    level: 1,
    description: "Reads logs, metrics, config, and diffs strictly read-only with secret masking.",
    input: "Bundle artifacts",
    output: "Hashed Evidence Ledger",
    to: "/scenarios",
    ctaLabel: "Explore evidence",
  },
  {
    step: "03",
    title: "Hypothesis Generation & Testing",
    level: 1,
    description: "Weighs competing causes and records supporting, refuting, or inconclusive proof.",
    input: "Evidence records",
    output: "Ranked explanations",
    to: "/scenarios",
    ctaLabel: "Compare hypotheses",
  },
  {
    step: "04",
    title: "Root Cause Diagnosis",
    level: 1,
    description: "Synthesizes cause, timeline, blast radius, counterfactual checks, and replay trace.",
    input: "Tested hypotheses",
    output: "Diagnosis & uncertainty",
    to: "/scenarios",
    ctaLabel: "View diagnosis flow",
  },
];

const LEVEL2_STAGES: readonly StageSpec[] = [
  {
    step: "05",
    title: "Remediation Recommendation",
    level: 2,
    description:
      "Drafts targeted manual actions, heuristic risk assessment, validation checks, and rollback steps.",
    input: "Verified Level 1 diagnosis",
    output: "Approval package (JSON/MD)",
    to: "/remediation",
    ctaLabel: "Open remediation",
  },
  {
    step: "06",
    title: "Human Approval",
    level: 2,
    description:
      "Explicit approve, reject, or needs-more-evidence decision with signed receipt. Zero automated execution.",
    input: "Approval package & proof",
    output: "Decision receipt & audit trail",
    to: "/remediation",
    ctaLabel: "Open approval gate",
    gate: true,
  },
];

function StageBox({
  stage,
  href,
}: {
  readonly stage: StageSpec;
  readonly href: string;
}) {
  const isLevel2 = stage.level === 2;

  return (
    <Link
      to={href}
      className={`transition-ui group flex h-full flex-col rounded-[var(--radius-control)] border p-4 text-left ${
        isLevel2
          ? "border-dashed border-warning/45 bg-surface-1/90 hover:border-warning/80 hover:bg-surface-2"
          : "border-border-strong bg-surface-1 hover:border-verified/65 hover:bg-surface-2"
      }`}
    >
      {/* Top index + scope marker */}
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
        <span
          className={`font-technical text-xs font-semibold ${
            isLevel2 ? "text-warning" : "text-verified"
          }`}
        >
          {stage.step}
        </span>
        <span
          className={`font-technical text-[10px] uppercase tracking-[0.08em] ${
            isLevel2 ? "text-warning" : "text-verified"
          }`}
        >
          {stage.gate
            ? "Level 2 · Approval Gate"
            : isLevel2
              ? "Level 2 · Live"
              : "Level 1 · Live"}
        </span>
      </div>

      {/* Title & action */}
      <h3 className="mt-3 text-[14px] font-semibold leading-snug text-text-primary">
        {stage.title}
      </h3>
      <p className="mt-1.5 text-xs leading-5 text-text-secondary">{stage.description}</p>

      {/* In / Out technical spec */}
      <dl className="mt-auto grid gap-1.5 border-t border-border-subtle pt-3 font-technical text-[11px]">
        <div className="flex items-baseline gap-2">
          <dt className="w-8 shrink-0 text-[10px] uppercase tracking-[0.06em] text-text-muted">
            In
          </dt>
          <dd className="min-w-0 text-text-secondary">{stage.input}</dd>
        </div>
        <div className="flex items-baseline gap-2">
          <dt className="w-8 shrink-0 text-[10px] uppercase tracking-[0.06em] text-text-muted">
            Out
          </dt>
          <dd className="min-w-0 text-text-primary">{stage.output}</dd>
        </div>
      </dl>

      <div className="mt-3 flex items-center justify-between text-[11px] font-medium">
        <span className={isLevel2 ? "text-warning/90" : "text-text-secondary group-hover:text-text-primary"}>
          {stage.ctaLabel}
        </span>
        <ArrowRight
          className="h-3 w-3 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary"
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}

function HorizontalConnector({ dashed = false }: { readonly dashed?: boolean }) {
  return (
    <div className="hidden items-center justify-center lg:flex" aria-hidden="true">
      <div className="flex w-full items-center">
        <div
          className={`h-0 flex-1 border-t-[1.5px] ${
            dashed ? "border-dashed border-warning/60" : "border-border-active"
          }`}
        />
        <span
          className={`h-0 w-0 border-y-[4px] border-l-[6px] border-y-transparent ${
            dashed ? "border-l-warning/70" : "border-l-border-active"
          }`}
        />
      </div>
    </div>
  );
}

function VerticalConnector({ dashed = false }: { readonly dashed?: boolean }) {
  return (
    <div className="flex justify-center py-1 lg:hidden" aria-hidden="true">
      <div className="flex flex-col items-center">
        <div
          className={`h-5 w-0 border-l-[1.5px] ${
            dashed ? "border-dashed border-warning/60" : "border-border-active"
          }`}
        />
        <span
          className={`h-0 w-0 border-x-[4px] border-t-[6px] border-x-transparent ${
            dashed ? "border-t-warning/70" : "border-t-border-active"
          }`}
        />
      </div>
    </div>
  );
}

export interface WorkflowDiagramProps {
  /** If a scenario was already investigated in this session, stages 02-04 deep-link directly into its real tabs. */
  readonly activeScenarioId?: string | null;
}

/**
 * Connected architectural schematic showing TRACEFORGE's 6-stage incident lifecycle,
 * the adaptive evidence-gap loop between stages 02 and 03, and the explicit
 * Level 1 (read-only investigation) to Level 2 (non-executing approval gate) boundary.
 */
export function WorkflowDiagram({ activeScenarioId }: WorkflowDiagramProps) {
  const resolveHref = (stage: StageSpec): string => {
    if (!activeScenarioId) {
      return stage.to;
    }
    const base = `/investigate/${encodeURIComponent(activeScenarioId)}`;
    switch (stage.step) {
      case "02":
        return `${base}/evidence`;
      case "03":
        return `${base}/hypotheses`;
      case "04":
        return `${base}/diagnosis`;
      case "05":
      case "06":
        return `${base}/remediation`;
      default:
        return `${base}/progress`;
    }
  };

  return (
    <div className="blueprint-grid rounded-[var(--radius-card-lg)] border border-border-subtle bg-canvas p-4 sm:p-6">
      {/* Schematic header & legend */}
      <div className="mb-6 flex flex-col gap-3 border-b border-border-subtle pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
            System Architecture · Fig. 01
          </p>
          <h2 id="workflow-heading" className="font-editorial mt-1 text-2xl font-normal tracking-[-0.015em] text-text-primary">
            End-to-End Investigation Lifecycle
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-technical text-[11px] text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 border border-verified/70 bg-verified/10" aria-hidden="true" />
            Level 1 live (read-only)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 border border-dashed border-warning/70 bg-warning/10" aria-hidden="true" />
            Level 2 approval (non-executing)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-[1.5px] border-brand" aria-hidden="true" />
            Adaptive loop
          </span>
        </div>
      </div>

      {/* LEVEL 1 ROW: 01 -> 02 -> 03 -> 04 */}
      <div className="mb-2 flex items-center gap-2 font-technical text-[10px] uppercase tracking-[0.12em] text-verified">
        <Lock className="h-3 w-3" aria-hidden="true" />
        <span>Level 1 — Autonomous Read-Only Investigation (Implemented)</span>
      </div>

      <div
        role="list"
        aria-label="Level 1 implemented investigation stages"
        className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)_28px_minmax(0,1fr)_28px_minmax(0,1fr)] lg:items-stretch"
      >
        {LEVEL1_STAGES.map((stage, idx) => (
          <div key={stage.step} role="listitem" className="contents">
            <StageBox stage={stage} href={resolveHref(stage)} />
            {idx < LEVEL1_STAGES.length - 1 ? (
              <>
                <HorizontalConnector />
                <VerticalConnector />
              </>
            ) : null}
          </div>
        ))}
      </div>

      {/* REAL ADAPTIVE INVESTIGATION LOOP between 02 and 03 */}
      <div className="mt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)_28px_minmax(0,1fr)_28px_minmax(0,1fr)]">
        <div className="hidden lg:block" />
        <div className="hidden lg:block" />
        <div
          aria-label="Adaptive investigation loop between Hypothesis Testing and Evidence Collection"
          className="col-span-3 flex flex-col items-center"
        >
          {/* SVG elbow return bracket from 03 back left to 02 */}
          <div className="hidden w-full lg:block" aria-hidden="true">
            <svg viewBox="0 0 400 30" className="h-7 w-full" preserveAspectRatio="none">
              <defs>
                <marker
                  id="loop-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#b44e2b" />
                </marker>
              </defs>
              <path
                d="M 300 0 L 300 20 L 100 20 L 100 4"
                fill="none"
                stroke="#b44e2b"
                strokeWidth="1.75"
                markerEnd="url(#loop-arrow)"
              />
            </svg>
          </div>
          <div className="mt-1 flex w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border border-brand/35 bg-brand/8 px-3 py-1.5 text-center font-technical text-[11px] text-brand lg:mt-0">
            <CornerDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Adaptive loop: evidence gaps in stage 03 trigger targeted reads in stage 02 until
              sufficient proof or budget limit
            </span>
          </div>
        </div>
        <div className="hidden lg:block" />
        <div className="hidden lg:block" />
      </div>

      {/* BOUNDARY CONNECTOR: 04 -> Level 2 */}
      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 border-t border-dashed border-warning/45" />
        <div className="flex items-center gap-2 font-technical text-[10px] uppercase tracking-[0.12em] text-warning">
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Read-Only Boundary · Level 2 Approval Gate (No Automated Execution)</span>
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
        <div className="h-px flex-1 border-t border-dashed border-warning/45" />
      </div>

      {/* LEVEL 2 ROW: Handoff contract spec + 05 -> 06 */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] lg:items-stretch">
        <div className="hidden flex-col justify-between rounded-[var(--radius-card)] border border-border-subtle bg-surface-1/60 p-4 lg:flex">
          <div>
            <p className="font-technical text-[10px] uppercase tracking-[0.12em] text-text-muted">
              Boundary Specification · Level 1 → Level 2
            </p>
            <p className="mt-2 text-xs leading-5 text-text-secondary">
              Level 1 stops at verified diagnosis. Level 2 consumes that diagnosis to produce
              evidence-backed manual change proposals, validation and rollback plans, and
              Ed25519-verifiable decision receipts — with execution strictly disabled.
            </p>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border-subtle pt-3 font-technical text-[11px]">
            <div>
              <dt className="text-[10px] uppercase tracking-[0.08em] text-text-muted">
                Write access
              </dt>
              <dd className="mt-0.5 text-verified">Disabled (read-only)</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-[0.08em] text-text-muted">
                Execution gate
              </dt>
              <dd className="mt-0.5 text-warning">Human approval · manual only</dd>
            </div>
          </dl>
        </div>
        <div className="hidden lg:block" aria-hidden="true" />
        <div
          role="list"
          aria-label="Level 2 remediation and approval stages"
          className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)] lg:items-stretch"
        >
          {LEVEL2_STAGES.map((stage, idx) => (
            <div key={stage.step} role="listitem" className="contents">
              <StageBox stage={stage} href={resolveHref(stage)} />
              {idx < LEVEL2_STAGES.length - 1 ? (
                <>
                  <HorizontalConnector dashed />
                  <VerticalConnector dashed />
                </>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
