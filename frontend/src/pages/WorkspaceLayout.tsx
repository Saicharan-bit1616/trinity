import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useParams } from "react-router-dom";
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronUp,
  FileSearch,
  GitBranch,
  GitMerge,
  HelpCircle,
  History,
  Loader2,
  Lock,
  Play,
  RotateCw,
  Scale,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";

import { EvidenceDetailDrawer } from "../components/evidence";
import {
  DEFAULT_INVESTIGATION_CONFIG,
  InvestigationConfigDrawer,
  toInvestigationBudget,
  type InvestigationConfig,
} from "../components/workspace";
import { Badge, Button, buttonClassName, ErrorBanner } from "../components/ui";
import {
  deriveConfidenceBand,
  formatBytes,
  formatIdentifierLabel,
  truncateHash,
} from "../lib";
import {
  selectInvestigationState,
  selectManifestState,
  useInvestigation,
} from "../state";

const WORKSPACE_SECTIONS = [
  { segment: "workflow", label: "Workflow", sub: "Interactive pipeline", icon: GitMerge },
  { segment: "metrics", label: "Metrics", sub: "Investigation analytics", icon: BarChart3 },
  { segment: "progress", label: "Overview & Progress", sub: "Steps & execution", icon: Activity },
  { segment: "evidence", label: "Evidence", sub: "Coverage & metrics", icon: FileSearch },
  { segment: "hypotheses", label: "Hypotheses", sub: "Competing causes", icon: Scale },
  { segment: "diagnosis", label: "Diagnosis & Impact", sub: "Timeline & blast radius", icon: GitBranch },
  { segment: "replay", label: "Forensic Replay", sub: "Integrity verification", icon: History },
] as const;

const PLAIN_ENGLISH_GLOSSARY = [
  {
    term: "Evidence Ledger",
    meaning:
      "Append-only record of everything TRACEFORGE read, each stamped with an ID and SHA-256 content hash.",
  },
  {
    term: "Hypothesis",
    meaning:
      "A candidate explanation evaluated side-by-side against supporting, refuting, and inconclusive proof.",
  },
  {
    term: "Heuristic Confidence",
    meaning:
      "A bounded relative score (0.05–0.92) comparing evidentiary support — not a calibrated probability.",
  },
  {
    term: "Counterfactual Check",
    meaning:
      "A challenge test attempting to disprove the leading idea (e.g., timing order or conflicting logs).",
  },
  {
    term: "Blast Radius",
    meaning:
      "Separates directly failed services from observed downstream impact and unconfirmed potential exposure.",
  },
  {
    term: "Forensic Replay",
    meaning:
      "Verifies recorded trace consistency and content hashes. Does not cryptographically seal narrative text.",
  },
] as const;

export function WorkspaceLayout() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const [showArtifacts, setShowArtifacts] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [config, setConfig] = useState<InvestigationConfig>(DEFAULT_INVESTIGATION_CONFIG);

  const { state, selectScenario, loadManifest, runInvestigation } = useInvestigation();
  const manifestState = selectManifestState(state, scenarioId);
  const investigationState = selectInvestigationState(state, scenarioId);

  const scenarioSummary = useMemo(() => {
    if (state.scenarios.status !== "loaded") {
      return undefined;
    }
    return state.scenarios.scenarios.find((s) => s.scenario_id === scenarioId);
  }, [state.scenarios, scenarioId]);

  useEffect(() => {
    setShowArtifacts(false);
    setShowGlossary(false);
    setConfigOpen(false);
    setConfig(DEFAULT_INVESTIGATION_CONFIG);
    selectScenario(scenarioId || null);
    if (!scenarioId || scenarioId.startsWith("live-") || scenarioId.startsWith("custom-")) {
      return;
    }
    const controller = new AbortController();
    void loadManifest(scenarioId, { signal: controller.signal });
    return () => {
      controller.abort();
    };
  }, [scenarioId, selectScenario, loadManifest]);

  const isRunning = investigationState.status === "running";
  const hasCompleted = investigationState.status === "completed";
  const isScenarioNotFound =
    manifestState.status === "error" && manifestState.error.code === "scenario_not_found";

  const displayName = scenarioSummary?.name ?? formatIdentifierLabel(scenarioId);
  const description =
    manifestState.status === "loaded"
      ? manifestState.data.description
      : scenarioSummary?.description ?? "";
  const isSynthetic =
    manifestState.status === "loaded"
      ? manifestState.data.synthetic
      : (scenarioSummary?.synthetic ?? false);

  const handleStart = () => {
    if (!scenarioId || isRunning || isScenarioNotFound) {
      return;
    }
    void runInvestigation(scenarioId, {
      budget: toInvestigationBudget(config),
      randomSeed: config.random_seed,
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Authoritative quiet workspace header */}
      <div className="flex flex-col gap-4 border-b border-border-subtle pb-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-technical text-[11px] text-text-muted">
              <Link to="/scenarios" className="transition-ui hover:text-text-primary">
                Incidents
              </Link>
              <span aria-hidden="true">/</span>
              <span className="truncate text-text-secondary">{scenarioId}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Read-only
              </span>
              {isSynthetic ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-warning">Synthetic bundle</span>
                </>
              ) : null}
              {!hasCompleted && !isRunning && investigationState.status !== "error" ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Not started</span>
                </>
              ) : null}
            </div>

            <h1 className="font-editorial mt-2 text-2xl font-normal tracking-[-0.015em] text-text-primary sm:text-3xl">
              {displayName}
            </h1>
            {description ? (
              <p className="mt-1.5 max-w-3xl text-sm leading-6 text-text-secondary">
                {description}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-col items-start gap-1.5 lg:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={isRunning || isScenarioNotFound}
                onClick={() => setConfigOpen(true)}
                aria-label="Configure investigation"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Configure
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!scenarioId || isRunning || isScenarioNotFound}
                onClick={handleStart}
                aria-busy={isRunning}
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Investigating…
                  </>
                ) : hasCompleted ? (
                  <>
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Re-run Investigation
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Start Investigation
                  </>
                )}
              </Button>
            </div>
            <p className="font-technical text-[11px] text-text-muted">
              Budget: steps ≤ {config.max_steps} · tools ≤ {config.max_tool_calls} · time ≤{" "}
              {config.max_seconds}s · seed {config.random_seed}
            </p>
          </div>
        </div>

        {/* Clean single-row hairline summary ribbon once investigation completes */}
        {hasCompleted ? (
          <section
            aria-label="Investigation outcome summary"
            className="flex flex-col gap-2 border border-border-subtle bg-surface-1"
          >
            <dl className="grid grid-cols-2 divide-y divide-border-subtle sm:grid-cols-5 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-2.5">
                <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                  Outcome
                </dt>
                <dd
                  className={`mt-0.5 font-technical text-xs font-semibold ${
                    investigationState.data.outcome.report.diagnosis.status ===
                      "confirmed_likely" ||
                    investigationState.data.outcome.report.diagnosis.status === "probable"
                      ? "text-verified"
                      : "text-warning"
                  }`}
                >
                  outcome: {investigationState.data.outcome.report.diagnosis.status}
                </dd>
              </div>
              <div className="px-4 py-2.5">
                <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                  Severity
                </dt>
                <dd
                  className={`mt-0.5 font-technical text-xs font-semibold ${
                    investigationState.data.outcome.detection.severity === "critical" ||
                    investigationState.data.outcome.detection.severity === "high"
                      ? "text-danger"
                      : investigationState.data.outcome.detection.severity === "medium"
                        ? "text-warning"
                        : "text-text-primary"
                  }`}
                >
                  {investigationState.data.outcome.detection.severity}
                </dd>
              </div>
              <div className="px-4 py-2.5">
                <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                  Domain
                </dt>
                <dd className="mt-0.5 truncate font-technical text-xs text-text-primary">
                  {investigationState.data.outcome.detection.primary_domain
                    ? formatIdentifierLabel(
                        investigationState.data.outcome.detection.primary_domain,
                      )
                    : "Unclassified"}
                </dd>
              </div>
              <div className="px-4 py-2.5">
                <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                  Heuristic score
                </dt>
                <dd className="mt-0.5 font-technical text-xs font-semibold text-brand">
                  {investigationState.data.outcome.report.diagnosis.uncertainty.confidence.toFixed(
                    2,
                  )}{" "}
                  (
                  {deriveConfidenceBand(
                    investigationState.data.outcome.report.diagnosis.uncertainty.confidence,
                  )}
                  )
                </dd>
              </div>
              <div className="col-span-2 px-4 py-2.5 sm:col-span-1">
                <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                  Affected
                </dt>
                <dd className="mt-0.5 truncate font-technical text-xs text-text-primary">
                  {investigationState.data.outcome.detection.affected_components.length > 0
                    ? investigationState.data.outcome.detection.affected_components.join(", ")
                    : "None observed"}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-canvas/50 px-4 py-1.5 text-[11px] text-text-muted">
              <span>Confidence is a heuristic score, not a calibrated probability.</span>
              <span className="font-technical">
                detection: {investigationState.data.outcome.detection.status} · termination:{" "}
                {investigationState.data.outcome.termination_reason}
                {investigationState.requestId ? ` · req ${investigationState.requestId}` : ""}
              </span>
            </div>
          </section>
        ) : null}

        {/* Active request & error banners */}
        {isRunning ? (
          <div
            role="status"
            className="flex items-center gap-3 border border-brand/40 bg-brand/8 px-4 py-2.5 text-sm text-text-primary"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" aria-hidden="true" />
            <span>
              Executing synchronous investigation via the TRACEFORGE investigation engine (no live streaming).
            </span>
          </div>
        ) : null}

        {manifestState.status === "error" ? (
          <div className="flex flex-col gap-3">
            <ErrorBanner
              title="Unable to load scenario manifest"
              error={manifestState.error}
              onRetry={() => {
                void loadManifest(scenarioId, { force: true });
              }}
            />
            {isScenarioNotFound ? (
              <div>
                <Link to="/scenarios" className={buttonClassName("secondary", "sm")}>
                  Back to Demo Incidents
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        {investigationState.status === "error" ? (
          <ErrorBanner
            title="Investigation failed"
            error={investigationState.error}
            onRetry={handleStart}
          />
        ) : null}

        {/* Collapsible manifest metadata bar */}
        {manifestState.status === "loaded" ? (
          <div className="flex flex-col border border-border-subtle bg-surface-1/60 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-technical text-text-muted">
                <span>bundle: {manifestState.data.bundle_id}</span>
                <span>artifacts: {manifestState.data.artifact_count}</span>
                <span>size: {formatBytes(manifestState.data.total_size_bytes)}</span>
              </div>
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  aria-expanded={showGlossary}
                  onClick={() => setShowGlossary((prev) => !prev)}
                  className="transition-ui inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary"
                >
                  <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  {showGlossary ? "Hide term guide" : "Explain terms"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowArtifacts((prev) => !prev)}
                  className="transition-ui inline-flex items-center gap-1 text-xs font-medium text-brand hover:opacity-85"
                  aria-expanded={showArtifacts}
                >
                  {showArtifacts ? "Hide" : "Inspect"} Manifest Artifacts
                  {showArtifacts ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {showGlossary ? (
              <div
                aria-label="Plain-English investigation glossary"
                className="grid gap-3 border-t border-border-subtle bg-canvas/50 px-4 py-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                {PLAIN_ENGLISH_GLOSSARY.map(({ term, meaning }) => (
                  <div key={term} className="flex flex-col gap-0.5 text-xs">
                    <span className="font-semibold text-text-primary">{term}</span>
                    <span className="leading-5 text-text-secondary">{meaning}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {showArtifacts ? (
              <div className="overflow-x-auto border-t border-border-subtle px-4 py-3">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="text-text-muted">
                    <tr className="border-b border-border-subtle">
                      <th scope="col" className="pb-2 pr-4 font-medium">Artifact</th>
                      <th scope="col" className="pb-2 pr-4 font-medium">Kind</th>
                      <th scope="col" className="pb-2 pr-4 font-medium">Media Type</th>
                      <th scope="col" className="pb-2 pr-4 font-medium">Size</th>
                      <th scope="col" className="pb-2 pr-4 font-medium">Trust</th>
                      <th scope="col" className="pb-2 font-medium">SHA-256</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle/60 font-technical text-text-secondary">
                    {manifestState.data.artifacts.map((artifact) => (
                      <tr key={artifact.artifact_id}>
                        <td className="py-2 pr-4 text-text-primary">{artifact.relative_path}</td>
                        <td className="py-2 pr-4">{formatIdentifierLabel(artifact.kind)}</td>
                        <td className="py-2 pr-4">{artifact.media_type}</td>
                        <td className="py-2 pr-4">{formatBytes(artifact.size_bytes)}</td>
                        <td className="py-2 pr-4">{artifact.trust_level}</td>
                        <td className="py-2" title={artifact.sha256 ?? undefined}>
                          {artifact.sha256 ? truncateHash(artifact.sha256) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Coherent Left-Rail Investigation Workbench */}
      <div className="grid min-w-0 gap-8 lg:grid-cols-[216px_minmax(0,1fr)]">
        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <nav
            aria-label="Workspace sections"
            className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0"
          >
            {WORKSPACE_SECTIONS.map(({ segment, label, sub, icon: Icon }) => (
              <NavLink
                key={segment}
                to={`/investigate/${encodeURIComponent(scenarioId)}/${segment}`}
                className={({ isActive }) =>
                  `transition-ui flex shrink-0 items-start gap-2.5 border-l-2 px-3 py-2 text-left ${
                    isActive
                      ? "border-text-primary bg-surface-1 text-text-primary"
                      : "border-transparent text-text-secondary hover:bg-surface-1/50 hover:text-text-primary"
                  }`
                }
              >
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="flex flex-col leading-tight">
                  <span className="text-[13px] font-medium">{label}</span>
                  <span aria-hidden="true" className="mt-0.5 hidden text-[11px] text-text-muted lg:block">{sub}</span>
                </span>
              </NavLink>
            ))}

            <div className="my-2 hidden border-t border-border-subtle lg:block" />

            <Link
              to="/remediation"
              className="transition-ui hidden items-start gap-2.5 border-l-2 border-dashed border-warning/40 px-3 py-2 text-left text-text-secondary hover:border-warning hover:bg-warning/5 hover:text-text-primary lg:flex"
            >
              <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
              <span className="flex flex-col leading-tight">
                <span className="text-[13px] font-medium">Remediation</span>
                <span className="mt-0.5 flex items-center gap-1 text-[11px] text-warning">
                  Level 2 · Planned
                </span>
              </span>
            </Link>
          </nav>

          {!hasCompleted && !isScenarioNotFound ? (
            <div className="mt-4 hidden border-l border-brand/50 pl-3 text-xs leading-5 text-text-muted lg:block">
              Click <span className="font-medium text-text-primary">Start Investigation</span>{" "}
              above to run the engine and populate all sections.
            </div>
          ) : (
            <div className="mt-4 hidden border-l border-border-strong pl-3 text-[11px] leading-5 text-text-muted lg:block">
              <Badge tone="verified" mono>
                Read-only complete
              </Badge>
            </div>
          )}
        </aside>

        <div className="min-w-0">
          <Outlet />
        </div>
      </div>

      <EvidenceDetailDrawer scenarioId={scenarioId} />
      <InvestigationConfigDrawer
        open={configOpen}
        config={config}
        onApply={setConfig}
        onClose={() => setConfigOpen(false)}
      />
    </div>
  );
}
