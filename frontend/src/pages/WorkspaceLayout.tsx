import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useParams } from "react-router-dom";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  FileSearch,
  GitBranch,
  History,
  Loader2,
  Lock,
  Play,
  RotateCw,
  Scale,
  SlidersHorizontal,
} from "lucide-react";

import { EvidenceDetailDrawer } from "../components/evidence";
import {
  DEFAULT_INVESTIGATION_CONFIG,
  InvestigationConfigDrawer,
  toInvestigationBudget,
  type InvestigationConfig,
} from "../components/workspace";
import { Badge, Button, Card, ErrorBanner, type BadgeTone } from "../components/ui";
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

const WORKSPACE_TABS = [
  { segment: "progress", label: "Progress", icon: Activity },
  { segment: "evidence", label: "Evidence", icon: FileSearch },
  { segment: "hypotheses", label: "Hypotheses", icon: Scale },
  { segment: "diagnosis", label: "Diagnosis & Timeline", icon: GitBranch },
  { segment: "replay", label: "Replay", icon: History },
] as const;

function severityTone(severity: string): BadgeTone {
  switch (severity) {
    case "critical":
    case "high":
      return "danger";
    case "medium":
      return "warning";
    case "low":
    case "info":
      return "brand";
    default:
      return "neutral";
  }
}

export function WorkspaceLayout() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const [showArtifacts, setShowArtifacts] = useState(false);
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
    setConfigOpen(false);
    setConfig(DEFAULT_INVESTIGATION_CONFIG);
    selectScenario(scenarioId || null);
    if (!scenarioId) {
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

  const displayName = scenarioSummary?.name ?? formatIdentifierLabel(scenarioId);
  const description =
    manifestState.status === "loaded"
      ? manifestState.data.description
      : scenarioSummary?.description ?? "";
  const isSynthetic =
    manifestState.status === "loaded"
      ? manifestState.data.synthetic
      : (scenarioSummary?.synthetic ?? false);
  const evidenceCategories =
    manifestState.status === "loaded"
      ? manifestState.data.evidence_categories
      : (scenarioSummary?.evidence_categories ?? []);

  const healthMeta: { tone: BadgeTone; label: string } =
    state.health.status === "connected"
      ? { tone: "verified", label: "Backend connected" }
      : state.health.status === "disconnected"
        ? { tone: "danger", label: "Backend disconnected" }
        : { tone: "warning", label: "Checking backend…" };

  const handleStart = () => {
    if (!scenarioId || isRunning) {
      return;
    }
    void runInvestigation(scenarioId, {
      budget: toInvestigationBudget(config),
      randomSeed: config.random_seed,
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 border-b border-border-subtle pb-4">
        {/* Top identity & action row */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-text-muted">
                Investigation Workspace
              </p>
              {isSynthetic ? (
                <Badge tone="warning" mono>
                  synthetic
                </Badge>
              ) : null}
              <Badge tone="neutral" mono>
                <Lock className="h-3 w-3" aria-hidden="true" />
                Read-Only
              </Badge>
              <Badge tone={healthMeta.tone} mono>
                {healthMeta.label}
              </Badge>
              {!hasCompleted && !isRunning && investigationState.status !== "error" ? (
                <Badge tone="neutral" mono>
                  Not started
                </Badge>
              ) : null}
            </div>

            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-text-primary">
              {displayName}
            </h1>
            <p className="mt-0.5 break-all font-technical text-xs text-text-muted">
              {scenarioId}
            </p>
            {description ? (
              <p className="mt-2 max-w-3xl text-sm leading-6 text-text-secondary">{description}</p>
            ) : null}

            {evidenceCategories.length > 0 ? (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {evidenceCategories.map((cat) => (
                  <Badge key={cat} tone="brand" mono>
                    {formatIdentifierLabel(cat)}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-col items-start gap-2 lg:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                disabled={isRunning}
                onClick={() => setConfigOpen(true)}
                aria-label="Configure investigation"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                Configure
              </Button>
              <Button
                variant="primary"
                disabled={!scenarioId || isRunning}
                onClick={handleStart}
                aria-busy={isRunning}
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Investigating…
                  </>
                ) : hasCompleted ? (
                  <>
                    <RotateCw className="h-4 w-4" aria-hidden="true" />
                    Re-run Investigation
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Start Investigation
                  </>
                )}
              </Button>
            </div>
            <p className="font-technical text-[11px] text-text-muted">
              steps ≤ {config.max_steps} · tools ≤ {config.max_tool_calls} · time ≤{" "}
              {config.max_seconds}s · seed {config.random_seed}
            </p>
          </div>
        </div>

        {/* Manifest strip */}
        {manifestState.status === "loading" ? (
          <div className="flex items-center gap-2 text-xs text-text-secondary" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" aria-hidden="true" />
            Loading scenario manifest…
          </div>
        ) : null}

        {manifestState.status === "error" ? (
          <ErrorBanner
            title="Unable to load scenario manifest"
            error={manifestState.error}
            onRetry={() => {
              void loadManifest(scenarioId, { force: true });
            }}
          />
        ) : null}

        {manifestState.status === "loaded" ? (
          <Card surface="1" padding="sm" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-technical text-text-secondary">
                <span>bundle: {manifestState.data.bundle_id}</span>
                <span>schema: {manifestState.data.schema_version}</span>
                <span>artifacts: {manifestState.data.artifact_count}</span>
                <span>size: {formatBytes(manifestState.data.total_size_bytes)}</span>
                {manifestState.requestId ? (
                  <span className="text-text-muted">req: {manifestState.requestId}</span>
                ) : null}
              </div>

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

            {showArtifacts ? (
              <div className="overflow-x-auto border-t border-border-subtle pt-3">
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
          </Card>
        ) : null}

        {/* Active request & error banners */}
        {isRunning ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-[var(--radius-card-lg)] border border-brand/35 bg-brand/10 px-4 py-3 text-sm text-text-primary"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" aria-hidden="true" />
            <span>
              Executing synchronous investigation via the TRINITY Python engine. The backend does
              not stream live events while running.
            </span>
          </div>
        ) : null}

        {investigationState.status === "error" ? (
          <ErrorBanner
            title="Investigation failed"
            error={investigationState.error}
            onRetry={handleStart}
          />
        ) : null}

        {/* Real post-investigation detection & outcome summary */}
        {hasCompleted ? (
          <section
            aria-label="Investigation outcome summary"
            className="flex flex-col gap-2.5 rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-1 p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  investigationState.data.outcome.report.diagnosis.status === "confirmed_likely" ||
                  investigationState.data.outcome.report.diagnosis.status === "probable"
                    ? "verified"
                    : "warning"
                }
                mono
              >
                outcome: {investigationState.data.outcome.report.diagnosis.status}
              </Badge>
              <Badge tone="neutral" mono>
                detection: {investigationState.data.outcome.detection.status}
              </Badge>
              <Badge tone={severityTone(investigationState.data.outcome.detection.severity)} mono>
                severity: {investigationState.data.outcome.detection.severity}
              </Badge>
              {investigationState.data.outcome.detection.primary_domain ? (
                <Badge tone="brand" mono>
                  domain:{" "}
                  {formatIdentifierLabel(investigationState.data.outcome.detection.primary_domain)}
                </Badge>
              ) : null}
              <Badge tone="brand" mono>
                heuristic:{" "}
                {investigationState.data.outcome.report.diagnosis.uncertainty.confidence.toFixed(2)}{" "}
                (
                {deriveConfidenceBand(
                  investigationState.data.outcome.report.diagnosis.uncertainty.confidence,
                )}
                )
              </Badge>
              <Badge tone="neutral" mono>
                termination: {investigationState.data.outcome.termination_reason}
              </Badge>
              {investigationState.requestId ? (
                <span className="font-technical text-text-muted">
                  request_id: {investigationState.requestId}
                </span>
              ) : null}
            </div>

            {investigationState.data.outcome.detection.affected_components.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-text-muted">
                <span>Affected components:</span>
                {investigationState.data.outcome.detection.affected_components.map((comp) => (
                  <Badge key={comp} tone="neutral" mono>
                    {comp}
                  </Badge>
                ))}
              </div>
            ) : null}

            <p className="text-[11px] text-text-muted">
              Confidence is a heuristic score, not a calibrated probability.
            </p>
          </section>
        ) : null}

        {/* Workspace tab navigation */}
        <nav aria-label="Workspace tabs" className="-mx-1 -mb-px flex gap-1 overflow-x-auto p-1">
          {WORKSPACE_TABS.map(({ segment, label, icon: Icon }) => (
            <NavLink
              key={segment}
              to={`/investigate/${encodeURIComponent(scenarioId)}/${segment}`}
              className={({ isActive }) =>
                `transition-ui inline-flex shrink-0 items-center gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-sm font-medium ${
                  isActive
                    ? "border-border-active bg-surface-2 text-brand"
                    : "border-transparent text-text-secondary hover:bg-surface-1 hover:text-text-primary"
                }`
              }
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
      </div>

      <Outlet />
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
