import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  ExternalLink,
  GitBranch,
  GitFork,
  Lock,
} from "lucide-react";

import { FloatingLines } from "../components/effects/FloatingLines";
import { WorkflowDiagram } from "../components/visualizations";
import { Badge, buttonClassName } from "../components/ui";
import { formatIdentifierLabel } from "../lib";
import { useInvestigation } from "../state";

const REPO_URL = "https://github.com/Saicharan-bit1616/trinity";
const FEATURED_WORKFLOW_ROUTE = "/investigate/auth_permission_failure/workflow";

const HOW_IT_WORKS_STEPS = [
  {
    num: "01",
    title: "Detect",
    status: "Level 1 · Live",
    tone: "verified" as const,
    body: "Classifies abnormal signals, assigns severity, and narrows affected components and failure domains.",
  },
  {
    num: "02",
    title: "Investigate",
    status: "Level 1 · Live",
    tone: "verified" as const,
    body: "Gathers redacted read-only evidence adaptively based on open hypothesis gaps and bounded budgets.",
  },
  {
    num: "03",
    title: "Diagnose",
    status: "Level 1 · Live",
    tone: "verified" as const,
    body: "Weighs competing explanations, runs counterfactual checks, maps blast radius, and reports uncertainty.",
  },
  {
    num: "04",
    title: "Recommend",
    status: "Level 2 · Live",
    tone: "verified" as const,
    body: "Generates evidence-linked remediation options with heuristic risk analysis, validation checks, and manual rollback plans.",
  },
  {
    num: "05",
    title: "Human Approval",
    status: "Level 2 · Gate",
    tone: "brand" as const,
    body: "Records explicit approve, reject, or needs-more-evidence decisions with Ed25519 receipts. Zero automated execution.",
  },
] as const;

const CORE_CAPABILITIES = [
  {
    num: "01",
    title: "Evidence Ledger",
    scope: "level1",
    body: "Append-only record of inspected artifacts with provenance, timestamps, secret redaction, and SHA-256 content hashes.",
  },
  {
    num: "02",
    title: "Competing Hypotheses",
    scope: "level1",
    body: "Evaluates multiple candidate root causes side-by-side across supporting, refuting, and inconclusive evidence.",
  },
  {
    num: "03",
    title: "Adaptive Investigation",
    scope: "level1",
    body: "Prioritizes unseen evidence sources by expected information gain within configured step, tool, and time budgets.",
  },
  {
    num: "04",
    title: "Root Cause Diagnosis",
    scope: "level1",
    body: "Produces structured diagnosis outcomes with explicit limitations and heuristic confidence disclosures.",
  },
  {
    num: "05",
    title: "Timeline and Blast Radius",
    scope: "level1",
    body: "Separates timestamped facts from inferred causal arcs and distinguishes direct, downstream, and unconfirmed impact.",
  },
  {
    num: "06",
    title: "Counterfactual Verification",
    scope: "level1",
    body: "Runs deterministic challenge checks attempting to falsify the leading explanation before concluding.",
  },
  {
    num: "07",
    title: "Forensic Replay",
    scope: "level1",
    body: "Replays recorded traces and raw JSON slices to verify consistency while disclosing unauthenticated narrative fields.",
  },
  {
    num: "08",
    title: "Human-Controlled Remediation",
    scope: "level2",
    body: "Produces approval packages with risk, validation, rollback, human decisions, Ed25519 verification, and JSON/Markdown exports. Never executes changes.",
  },
] as const;

/**
 * Editorial structural schematic showing real TRACEFORGE concepts:
 * evidence, competing hypotheses, adaptive decision loop, and diagnosis.
 * Contains zero fabricated telemetry or fake percentages.
 */
function HeroInvestigationVisual({
  totalScenarios,
  totalArtifacts,
}: {
  readonly totalScenarios: number | null;
  readonly totalArtifacts: number | null;
}) {
  return (
    <div
      aria-label="Schematic of TRACEFORGE evidence-first investigation process"
      className="blueprint-grid flex flex-col border border-border-subtle border-t-2 border-t-brand bg-surface-1"
    >
      <div className="flex items-center justify-between border-b border-border-subtle bg-surface-2/60 px-4 py-2.5 font-technical text-[10px] uppercase tracking-[0.1em]">
        <span className="text-text-muted">Investigation Model · Conceptual</span>
        <span className="text-verified">Read-Only</span>
      </div>

      <div className="p-4 sm:p-5">
        <svg
          viewBox="0 0 420 264"
          role="img"
          aria-label="Evidence ledger feeding competing hypotheses and adaptive decision loop into root-cause diagnosis"
          className="h-auto w-full"
        >
          <defs>
            <marker id="hero-arrow-stone" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#a8a092" />
            </marker>
            <marker id="hero-arrow-copper" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#b44e2b" />
            </marker>
          </defs>

          {/* Column 1: Evidence Ledger */}
          <rect x="6" y="18" width="136" height="58" rx="3" fill="#ffffff" stroke="#3f6b4b" strokeWidth="1.4" />
          <text x="16" y="37" fill="#3f6b4b" fontSize="9" fontFamily="ui-monospace, monospace" letterSpacing="0.08em">
            EVIDENCE
          </text>
          <text x="16" y="53" fill="#211f1b" fontSize="11.5" fontWeight="600" fontFamily="system-ui, sans-serif">
            Evidence Ledger
          </text>
          <text x="16" y="67" fill="#726d63" fontSize="8.2" fontFamily="ui-monospace, monospace">
            logs · metrics · diff
          </text>

          {/* Adaptive Decision Hub */}
          <rect x="6" y="128" width="136" height="58" rx="3" fill="#fff8f5" stroke="#b44e2b" strokeWidth="1.6" />
          <text x="16" y="147" fill="#b44e2b" fontSize="9" fontFamily="ui-monospace, monospace" letterSpacing="0.08em">
            DECISION
          </text>
          <text x="16" y="163" fill="#211f1b" fontSize="11.5" fontWeight="600" fontFamily="system-ui, sans-serif">
            Adaptive Planner
          </text>
          <text x="16" y="177" fill="#726d63" fontSize="8.2" fontFamily="ui-monospace, monospace">
            info gain / budget
          </text>

          {/* Competing Hypotheses stacked */}
          <rect x="184" y="14" width="118" height="44" rx="3" fill="#ffffff" stroke="#3f6b4b" strokeWidth="1.3" />
          <text x="194" y="33" fill="#3f6b4b" fontSize="8.5" fontFamily="ui-monospace, monospace">SUPPORTED</text>
          <text x="194" y="48" fill="#211f1b" fontSize="10.5" fontWeight="500" fontFamily="system-ui, sans-serif">Hypothesis A</text>

          <rect x="184" y="68" width="118" height="44" rx="3" fill="#ffffff" stroke="#a83b35" strokeWidth="1.3" />
          <text x="194" y="87" fill="#a83b35" fontSize="8.5" fontFamily="ui-monospace, monospace">REFUTED</text>
          <text x="194" y="102" fill="#211f1b" fontSize="10.5" fontWeight="500" fontFamily="system-ui, sans-serif">Hypothesis B</text>

          <rect x="184" y="122" width="118" height="44" rx="3" fill="#faf9f6" stroke="#8f6419" strokeWidth="1.3" strokeDasharray="4 3" />
          <text x="194" y="141" fill="#8f6419" fontSize="8.5" fontFamily="ui-monospace, monospace">INCONCLUSIVE</text>
          <text x="194" y="156" fill="#211f1b" fontSize="10.5" fontWeight="500" fontFamily="system-ui, sans-serif">Open Gap</text>

          {/* Root Cause Diagnosis */}
          <rect x="336" y="46" width="76" height="90" rx="3" fill="#ffffff" stroke="#211f1b" strokeWidth="1.6" />
          <text x="374" y="75" textAnchor="middle" fill="#b44e2b" fontSize="8.5" fontFamily="ui-monospace, monospace">DIAG</text>
          <text x="374" y="92" textAnchor="middle" fill="#211f1b" fontSize="10.5" fontWeight="600" fontFamily="system-ui, sans-serif">Root</text>
          <text x="374" y="106" textAnchor="middle" fill="#211f1b" fontSize="10.5" fontWeight="600" fontFamily="system-ui, sans-serif">Cause</text>
          <text x="374" y="123" textAnchor="middle" fill="#726d63" fontSize="8.5" fontFamily="ui-monospace, monospace">+ limits</text>

          {/* Bottom verification strip */}
          <rect x="184" y="200" width="228" height="42" rx="3" fill="#f2f0ea" stroke="#cfc9bc" strokeWidth="1.2" />
          <text x="298" y="218" textAnchor="middle" fill="#211f1b" fontSize="10" fontWeight="600" fontFamily="system-ui, sans-serif">
            Counterfactual Checks &amp; Forensic Replay
          </text>
          <text x="298" y="233" textAnchor="middle" fill="#5c5850" fontSize="8.5" fontFamily="ui-monospace, monospace">
            SHA-256 hashes · read-only · zero writes
          </text>

          {/* Directional arrows */}
          <path d="M 142 36 L 184 36" fill="none" stroke="#a8a092" strokeWidth="1.4" markerEnd="url(#hero-arrow-stone)" />
          <path d="M 142 50 L 163 50 L 163 90 L 184 90" fill="none" stroke="#a8a092" strokeWidth="1.4" markerEnd="url(#hero-arrow-stone)" />
          <path d="M 184 144 L 142 144" fill="none" stroke="#b44e2b" strokeWidth="1.5" markerEnd="url(#hero-arrow-copper)" />
          <path d="M 74 128 L 74 76" fill="none" stroke="#b44e2b" strokeWidth="1.5" markerEnd="url(#hero-arrow-copper)" />
          <text x="80" y="106" fill="#b44e2b" fontSize="8.5" fontFamily="ui-monospace, monospace">next read</text>

          <path d="M 302 36 L 318 36 L 318 76 L 336 76" fill="none" stroke="#a8a092" strokeWidth="1.4" markerEnd="url(#hero-arrow-stone)" />
          <path d="M 302 90 L 336 90" fill="none" stroke="#a8a092" strokeWidth="1.4" markerEnd="url(#hero-arrow-stone)" />
          <path d="M 302 144 L 318 144 L 318 106 L 336 106" fill="none" stroke="#8f6419" strokeWidth="1.3" strokeDasharray="4 3" markerEnd="url(#hero-arrow-stone)" />

          <path d="M 374 136 L 374 200" fill="none" stroke="#a8a092" strokeWidth="1.4" markerEnd="url(#hero-arrow-stone)" />
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-2/50 px-4 py-2 font-technical text-[11px] text-text-muted">
        <span>
          {totalScenarios !== null
            ? `${totalScenarios} synthetic demo bundles · ${totalArtifacts} artifacts`
            : "Connecting to scenario registry…"}
        </span>
        <Link to="/scenarios" className="font-medium text-brand hover:underline">
          Browse registry →
        </Link>
      </div>
    </div>
  );
}

export function LandingPage() {
  const { state, loadScenarios } = useInvestigation();

  useEffect(() => {
    const controller = new AbortController();
    void loadScenarios({ signal: controller.signal });
    return () => {
      controller.abort();
    };
  }, [loadScenarios]);

  const featuredScenarios = useMemo(() => {
    if (state.scenarios.status !== "loaded") {
      return [];
    }
    const preferred = [
      "auth_permission_failure",
      "data_pipeline_failure",
      "ambiguous_insufficient_evidence",
    ];
    const picked = preferred
      .map((id) =>
        state.scenarios.status === "loaded"
          ? state.scenarios.scenarios.find((s) => s.scenario_id === id)
          : undefined,
      )
      .filter((item): item is NonNullable<typeof item> => item !== undefined);
    return picked.length > 0 ? picked : state.scenarios.scenarios.slice(0, 3);
  }, [state.scenarios]);

  const completedScenarioId = useMemo(() => {
    for (const [sid, run] of Object.entries(state.investigationsById)) {
      if (run.status === "completed") {
        return sid;
      }
    }
    return null;
  }, [state.investigationsById]);

  const totalScenarios = state.scenarios.status === "loaded" ? state.scenarios.scenarios.length : null;
  const totalArtifacts =
    state.scenarios.status === "loaded"
      ? state.scenarios.scenarios.reduce((acc, s) => acc + s.artifact_count, 0)
      : null;

  const handleScrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) {
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  return (
    <div className="flex flex-col gap-16 pb-8">
      {/* 1. Hero section with subtle warm-paper FloatingLines atmosphere */}
      <section
        aria-label="Product overview"
        className="relative overflow-hidden border-b border-border-subtle pb-12 pt-4 lg:pt-8"
      >
        <FloatingLines
          linesGradient={["#B44E2B", "#963F22", "#C78B70"]}
          enabledWaves={["top", "middle", "bottom"]}
          lineCount={[8, 10, 7]}
          lineDistance={[7, 6, 8]}
          lineStyle="solid"
          lineWidth={0.8}
          glow={0.35}
          brightness={0.65}
          animationSpeed={0.35}
          amplitude={0.8}
          depthOfField={0.45}
          edgeFade={0.65}
          interactive
          bendRadius={5}
          bendStrength={-0.35}
          mouseDamping={0.05}
          parallax
          parallaxStrength={0.12}
          clickSwirl
          intro
          lightMode
          opacity={0.65}
          dpr={1.5}
        />

        <div className="relative z-10 grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.95fr)] lg:items-center">
          <div className="flex flex-col items-start gap-5">
            <div className="flex flex-wrap items-center gap-3 font-technical text-[11px] text-text-muted">
              <span className="inline-flex items-center gap-1.5 text-verified">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Read-only engine
              </span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span>
                {state.health.status === "connected"
                  ? `Backend connected · engine v${state.health.data.engine_version}`
                  : state.health.status === "disconnected"
                    ? "Backend disconnected"
                    : "Checking backend…"}
              </span>
            </div>

            <div>
              <p className="font-technical text-xs uppercase tracking-[0.12em] text-brand">
                TRACEFORGE · Evidence-First Autonomous Incident Investigation
              </p>
              <h1 className="font-editorial mt-3 text-[2.45rem] font-normal leading-[1.06] tracking-[-0.02em] text-text-primary sm:text-[3.5rem]">
                Don&apos;t guess. Investigate. Prove.
              </h1>
              <p className="mt-4 max-w-xl text-[15px] leading-7 text-text-secondary">
                TRACEFORGE inspects logs, metrics, configuration, and code diffs inside read-only
                incident bundles. It evaluates competing hypotheses, verifies contradictions, and
                states uncertainty plainly — with zero automated infrastructure writes.
              </p>
            </div>

            <div className="flex w-full flex-col gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  to="/scenarios"
                  data-cursor-label="Investigate"
                  className={`cursor-target ${buttonClassName("primary", "md")}`}
                >
                  Start Investigation
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  data-cursor-label="Explore"
                  onClick={() => handleScrollTo("how-it-works")}
                  className={`cursor-target ${buttonClassName("secondary", "md")}`}
                >
                  Explore Platform
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <Link
                to={FEATURED_WORKFLOW_ROUTE}
                data-cursor-label="Explore workflow"
                className="cursor-target transition-ui group flex w-full max-w-md items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border-strong border-l-2 border-l-verified bg-surface-1/95 px-4 py-3 hover:border-verified hover:bg-surface-2/80"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-verified/35 bg-verified/[0.08] text-verified">
                    <GitFork className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[13px] font-semibold text-text-primary">
                      Explore Interactive Workflow
                    </span>
                    <span className="block font-technical text-[11px] text-text-muted">
                      Explore how an investigation unfolds
                    </span>
                  </div>
                </div>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-verified transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>

          <HeroInvestigationVisual
            totalScenarios={totalScenarios}
            totalArtifacts={totalArtifacts}
          />
        </div>
      </section>

      {/* 2. How it works */}
      <section id="how-it-works" aria-labelledby="how-it-works-heading" className="scroll-mt-8 flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
              How It Works
            </p>
            <h2
              id="how-it-works-heading"
              className="font-editorial mt-1.5 text-2xl font-normal tracking-[-0.015em] text-text-primary sm:text-[1.85rem]"
            >
              From noisy signal to evidence-backed diagnosis
            </h2>
          </div>
          <Link
            to={FEATURED_WORKFLOW_ROUTE}
            data-cursor-label="Explore workflow"
            className={`cursor-target ${buttonClassName("secondary", "sm")}`}
          >
            <GitFork className="h-3.5 w-3.5 text-verified" aria-hidden="true" />
            Open Interactive Workflow
          </Link>
        </div>

        <ol className="grid gap-px border border-border-subtle bg-border-subtle sm:grid-cols-2 lg:grid-cols-5">
          {HOW_IT_WORKS_STEPS.map((step) => (
            <li key={step.num} className="flex flex-col gap-2.5 bg-surface-1 p-5">
              <div className="flex items-center justify-between gap-2 font-technical text-[10px]">
                <span className="text-text-muted">{step.num}</span>
                <Badge tone={step.tone} mono>
                  {step.status}
                </Badge>
              </div>
              <h3 className="text-sm font-semibold text-text-primary">{step.title}</h3>
              <p className="text-xs leading-5 text-text-secondary">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 3. Interactive Workflow Diagram */}
      <section id="workflow" aria-labelledby="workflow-heading" className="scroll-mt-8">
        <WorkflowDiagram activeScenarioId={completedScenarioId} />
      </section>

      {/* 4. Core capabilities */}
      <section aria-labelledby="capabilities-heading" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
              Core Capabilities
            </p>
            <h2
              id="capabilities-heading"
              className="font-editorial mt-1.5 text-2xl font-normal tracking-[-0.015em] text-text-primary sm:text-[1.85rem]"
            >
              Built for auditability, not black-box guesses
            </h2>
          </div>
          <Link
            to="/scenarios"
            data-cursor-label="Explore"
            className={`cursor-target ${buttonClassName("secondary", "sm")}`}
          >
            Browse Scenarios
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid gap-x-8 gap-y-7 border-t border-border-subtle pt-6 sm:grid-cols-2 lg:grid-cols-4">
          {CORE_CAPABILITIES.map((cap) => (
            <div key={cap.num} className="flex flex-col gap-2 border-l border-border-strong pl-4">
              <div className="flex items-center justify-between font-technical text-[10px]">
                <span className="text-text-muted">{cap.num}</span>
                <span className={cap.scope === "level1" ? "text-verified" : "text-brand"}>
                  {cap.scope === "level1" ? "Level 1" : "Level 2 · Read-Only"}
                </span>
              </div>
              <h3 className="text-sm font-semibold text-text-primary">{cap.title}</h3>
              <p className="text-[13px] leading-6 text-text-secondary">{cap.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Evidence-first approach */}
      <section aria-labelledby="evidence-first-heading" className="flex flex-col gap-6">
        <div className="max-w-2xl">
          <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
            Evidence-First Approach
          </p>
          <h2
            id="evidence-first-heading"
            className="font-editorial mt-1.5 text-2xl font-normal tracking-[-0.015em] text-text-primary sm:text-[1.85rem]"
          >
            Separating fact, inference, and uncertainty
          </h2>
        </div>

        <div className="grid gap-px border border-border-subtle bg-border-subtle lg:grid-cols-3">
          <div className="flex flex-col gap-2.5 bg-surface-1 p-6">
            <span className="font-technical text-[11px] font-semibold uppercase tracking-[0.08em] text-verified">
              Observed Evidence
            </span>
            <h3 className="text-sm font-semibold text-text-primary">Solid, provenance-backed records</h3>
            <p className="text-[13px] leading-6 text-text-secondary">
              Every log excerpt, config diff, or metric snapshot carries a stable evidence ID,
              source path, timestamp (or explicit null), redaction status, and SHA-256 content hash.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 bg-surface-1 p-6">
            <span className="font-technical text-[11px] font-semibold uppercase tracking-[0.08em] text-warning">
              Inferred Relationships
            </span>
            <h3 className="text-sm font-semibold text-text-primary">Dashed causal arcs &amp; exposure</h3>
            <p className="text-[13px] leading-6 text-text-secondary">
              Temporal or structural correlations and potentially exposed dependencies are always
              drawn with dashed styling so they are never mistaken for directly observed failures.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 bg-surface-1 p-6">
            <span className="font-technical text-[11px] font-semibold uppercase tracking-[0.08em] text-brand">
              Explicit Uncertainty
            </span>
            <h3 className="text-sm font-semibold text-text-primary">Honest limits over false confidence</h3>
            <p className="text-[13px] leading-6 text-text-secondary">
              When data is ambiguous, TRACEFORGE reports <span className="font-technical">insufficient_evidence</span>.
              Confidence scores are heuristic rankings (0.05–0.92), never calibrated probabilities.
            </p>
          </div>
        </div>
      </section>

      {/* Featured live demo bundles */}
      {featuredScenarios.length > 0 ? (
        <section aria-labelledby="demo-bundles-heading" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="demo-bundles-heading" className="text-sm font-semibold text-text-primary">
              Reproducible Demo Incident Bundles
            </h2>
            <Link to="/scenarios" className="font-technical text-xs text-brand hover:underline">
              View all{totalScenarios !== null ? ` (${totalScenarios})` : ""} →
            </Link>
          </div>
          <div className="grid gap-px border border-border-subtle bg-border-subtle md:grid-cols-3">
            {featuredScenarios.map((sc) => (
              <Link
                key={sc.scenario_id}
                to={`/investigate/${encodeURIComponent(sc.scenario_id)}/workflow`}
                data-cursor-label="Explore workflow"
                className="cursor-target transition-ui group flex flex-col justify-between gap-3 bg-surface-1 p-5 hover:bg-surface-2"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                      {sc.artifact_count} artifacts
                    </span>
                    <GitBranch className="h-3.5 w-3.5 text-text-muted group-hover:text-brand" aria-hidden="true" />
                  </div>
                  <p className="mt-2 text-sm font-semibold text-text-primary">{sc.name}</p>
                  <p className="mt-1 font-technical text-[11px] text-text-muted">
                    {sc.evidence_categories.map(formatIdentifierLabel).join(" · ")}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-technical text-xs text-brand">
                  Open workspace
                  <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Final CTA */}
      <section
        aria-label="Get started"
        className="flex flex-col items-start justify-between gap-6 border border-border-subtle border-l-2 border-l-brand bg-surface-1 p-6 sm:flex-row sm:items-center sm:p-8"
      >
        <div className="max-w-xl">
          <h2 className="font-editorial text-2xl font-normal tracking-[-0.015em] text-text-primary">
            Run a real read-only investigation
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-text-secondary">
            Explore all seven synthetic incident scenarios, inspect redacted evidence records,
            walk the interactive workflow graph, review Level 2 approval packages, and verify
            Ed25519 signatures.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <Link
            to="/scenarios"
            data-cursor-label="Investigate"
            className={`cursor-target ${buttonClassName("primary", "md")}`}
          >
            Start Investigation
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-cursor-label="Open"
            className={`cursor-target ${buttonClassName("secondary", "md")}`}
          >
            GitHub
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </section>
    </div>
  );
}
