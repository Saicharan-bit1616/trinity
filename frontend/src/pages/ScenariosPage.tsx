import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FileBox, FolderSearch, RefreshCw, Search, X } from "lucide-react";

import { ManifestPreviewDrawer } from "../components/scenarios";
import { LivePrometheusStrip } from "../components/scenarios/LivePrometheusStrip";
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  Skeleton,
} from "../components/ui";
import { deriveConfidenceBand, formatIdentifierLabel } from "../lib";
import { useInvestigation } from "../state";

export function ScenariosPage() {
  const navigate = useNavigate();
  const { state, loadScenarios, selectScenario } = useInvestigation();
  const { scenarios, health } = state;

  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [previewScenarioId, setPreviewScenarioId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void loadScenarios({ signal: controller.signal });
    return () => {
      controller.abort();
    };
  }, [loadScenarios]);

  const allScenarios = useMemo(
    () => (scenarios.status === "loaded" ? scenarios.scenarios : []),
    [scenarios],
  );

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const scenario of allScenarios) {
      for (const category of scenario.evidence_categories) {
        set.add(category);
      }
    }
    return Array.from(set).sort();
  }, [allScenarios]);

  const filteredScenarios = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return allScenarios.filter((scenario) => {
      if (activeCategory !== "all" && !scenario.evidence_categories.includes(activeCategory)) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return (
        scenario.scenario_id.toLowerCase().includes(needle) ||
        scenario.name.toLowerCase().includes(needle) ||
        scenario.description.toLowerCase().includes(needle) ||
        scenario.evidence_categories.some((cat) => {
          const normalized = cat.toLowerCase();
          return normalized.includes(needle) || formatIdentifierLabel(normalized).includes(needle);
        })
      );
    });
  }, [allScenarios, activeCategory, searchQuery]);

  const previewScenario = useMemo(
    () => allScenarios.find((s) => s.scenario_id === previewScenarioId),
    [allScenarios, previewScenarioId],
  );

  const hasActiveFilters = activeCategory !== "all" || searchQuery.trim().length > 0;
  const resetFilters = () => {
    setSearchQuery("");
    setActiveCategory("all");
  };

  const handleStartInvestigation = (scenarioId: string) => {
    setPreviewScenarioId(null);
    selectScenario(scenarioId);
    navigate(`/investigate/${encodeURIComponent(scenarioId)}/progress`);
  };

  const investigatedCount = allScenarios.filter(
    (s) => state.investigationsById[s.scenario_id]?.status === "completed",
  ).length;
  const totalArtifacts = allScenarios.reduce((sum, s) => sum + s.artifact_count, 0);

  return (
    <div className="flex flex-col gap-6">
      {/* Header + inline real-data metrics bar */}
      <div className="flex flex-col gap-5 border-b border-border-subtle pb-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
              Incident Registry · Synthetic Demo Bundles
            </p>
            <h1 className="font-editorial mt-1.5 text-3xl font-normal tracking-[-0.015em] text-text-primary sm:text-[2.25rem]">
              Investigation Scenarios
            </h1>
            <p className="mt-1.5 text-sm leading-6 text-text-secondary">
              Select a reproducible incident bundle to inspect its manifest or execute a real
              read-only investigation. Severity and affected components appear only after an
              investigation runs.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-technical text-xs text-text-muted">
              {health.status === "connected"
                ? "Backend connected"
                : health.status === "disconnected"
                  ? "Backend disconnected"
                  : "Checking backend…"}
            </span>
            {scenarios.status === "loaded" ? (
              <Badge tone="neutral" mono>
                {allScenarios.length} scenario{allScenarios.length === 1 ? "" : "s"}
              </Badge>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              disabled={scenarios.status === "loading"}
              onClick={() => {
                void loadScenarios({ force: true });
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${scenarios.status === "loading" ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        </div>

        <LivePrometheusStrip />

        {scenarios.status === "loaded" && allScenarios.length > 0 ? (
          <dl
            aria-label="Incident registry totals"
            className="grid grid-cols-2 gap-4 border-t border-border-subtle pt-4 sm:grid-cols-4 sm:divide-x sm:divide-border-subtle sm:gap-0"
          >
            <div className="sm:pr-6">
              <dt className="text-[11px] text-text-muted">Available incidents</dt>
              <dd className="mt-1 font-technical text-xl font-semibold text-text-primary">
                {allScenarios.length}
              </dd>
            </div>
            <div className="sm:px-6">
              <dt className="text-[11px] text-text-muted">Evidence categories</dt>
              <dd className="mt-1 font-technical text-xl font-semibold text-text-primary">
                {availableCategories.length}
              </dd>
            </div>
            <div className="sm:px-6">
              <dt className="text-[11px] text-text-muted">Readable artifacts</dt>
              <dd className="mt-1 font-technical text-xl font-semibold text-text-primary">
                {totalArtifacts}
              </dd>
            </div>
            <div className="sm:pl-6">
              <dt className="text-[11px] text-text-muted">Investigated this session</dt>
              <dd className="mt-1 font-technical text-xl font-semibold text-verified">
                {investigatedCount} / {allScenarios.length}
              </dd>
            </div>
          </dl>
        ) : null}
      </div>

      {/* Loading skeleton */}
      {scenarios.status === "idle" || scenarios.status === "loading" ? (
        <div
          role="status"
          aria-label="Loading investigation scenarios"
          className="divide-y divide-border-subtle border border-border-subtle bg-surface-1"
        >
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="flex flex-col gap-2 px-5 py-4">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3 w-96 max-w-full" />
            </div>
          ))}
        </div>
      ) : null}

      {scenarios.status === "error" ? (
        <ErrorBanner
          title="Unable to load investigation scenarios"
          error={scenarios.error}
          onRetry={() => {
            void loadScenarios({ force: true });
          }}
        />
      ) : null}

      {scenarios.status === "loaded" && allScenarios.length === 0 ? (
        <EmptyState
          icon={<FolderSearch className="h-5 w-5" aria-hidden="true" />}
          title="No scenarios returned"
          description="The backend responded successfully with an empty scenario list."
        />
      ) : null}

      {scenarios.status === "loaded" && allScenarios.length > 0 ? (
        <>
          {/* Filter bar */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-sm">
              <label htmlFor="scenario-search" className="sr-only">
                Search scenarios
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                aria-hidden="true"
              />
              <input
                id="scenario-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search scenarios…"
                className="transition-ui w-full rounded-[var(--radius-control)] border border-border-strong bg-surface-1 py-1.5 pl-8 pr-8 text-sm text-text-primary placeholder:text-text-muted hover:border-border-active focus:border-text-primary focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="transition-ui absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-text-muted hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {availableCategories.length > 0 ? (
                <div
                  role="group"
                  aria-label="Filter by evidence category"
                  className="flex flex-wrap items-center gap-1"
                >
                  <button
                    type="button"
                    aria-pressed={activeCategory === "all"}
                    onClick={() => setActiveCategory("all")}
                    className={`transition-ui rounded-[3px] border px-2.5 py-1 font-technical text-[11px] font-medium ${
                      activeCategory === "all"
                        ? "border-text-primary bg-surface-2 text-text-primary"
                        : "border-transparent text-text-muted hover:text-text-primary"
                    }`}
                  >
                    All
                  </button>
                  {availableCategories.map((category) => {
                    const selected = activeCategory === category;
                    return (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setActiveCategory(category)}
                        className={`transition-ui rounded-[3px] border px-2.5 py-1 font-technical text-[11px] font-medium ${
                          selected
                            ? "border-brand/60 bg-brand/10 text-brand"
                            : "border-transparent text-text-muted hover:text-text-primary"
                        }`}
                      >
                        {formatIdentifierLabel(category)}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <span className="font-technical text-[11px] text-text-muted" aria-live="polite">
                Showing {filteredScenarios.length} of {allScenarios.length} scenario
                {allScenarios.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>

          {filteredScenarios.length === 0 ? (
            <EmptyState
              icon={<FolderSearch className="h-5 w-5" aria-hidden="true" />}
              title="No matching scenarios"
              description="No scenarios matched your current search and category filters."
              action={
                hasActiveFilters ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    Reset filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="border border-border-subtle bg-surface-1">
              {/* Desktop column headers */}
              <div
                aria-hidden="true"
                className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_auto] gap-4 border-b border-border-subtle bg-canvas/60 px-5 py-2.5 font-technical text-[10px] uppercase tracking-[0.12em] text-text-muted lg:grid"
              >
                <span>Incident</span>
                <span>Evidence</span>
                <span>Investigation Status</span>
                <span className="w-[210px] text-right">Actions</span>
              </div>

              <ul className="divide-y divide-border-subtle">
                {filteredScenarios.map((scenario) => {
                  const runState = state.investigationsById[scenario.scenario_id];
                  const manifestState = state.manifestsById[scenario.scenario_id];
                  const manifestCount =
                    manifestState?.status === "loaded"
                      ? manifestState.data.artifact_count
                      : null;

                  return (
                    <li
                      key={scenario.scenario_id}
                      className="transition-ui grid gap-4 px-5 py-4 hover:bg-surface-2/40 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_auto] lg:items-center"
                    >
                      {/* Incident identity */}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[15px] font-semibold tracking-tight text-text-primary">
                            {scenario.name}
                          </h2>
                          {scenario.synthetic ? (
                            <span className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                              synthetic
                            </span>
                          ) : null}
                        </div>
                        {scenario.description ? (
                          <p className="mt-1 text-[13px] leading-5 text-text-secondary">
                            {scenario.description}
                          </p>
                        ) : null}
                        <p className="mt-1 break-all font-technical text-[11px] text-text-muted">
                          {scenario.scenario_id}
                        </p>
                      </div>

                      {/* Evidence available */}
                      <div className="flex flex-col gap-1.5">
                        <span className="font-technical text-xs text-text-primary">
                          {manifestCount !== null
                            ? `${manifestCount} manifest artifact${manifestCount === 1 ? "" : "s"}`
                            : `${scenario.artifact_count} readable artifact${
                                scenario.artifact_count === 1 ? "" : "s"
                              }`}
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {scenario.evidence_categories.map((category) => (
                            <Badge key={category} tone="neutral" mono>
                              {formatIdentifierLabel(category)}
                            </Badge>
                          ))}
                        </div>
                      </div>

                      {/* Honest status / real post-run result */}
                      <div className="flex flex-col gap-1">
                        {runState?.status === "completed" ? (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                tone={
                                  runState.data.outcome.report.diagnosis.status ===
                                    "confirmed_likely" ||
                                  runState.data.outcome.report.diagnosis.status === "probable"
                                    ? "verified"
                                    : "warning"
                                }
                                mono
                              >
                                {runState.data.outcome.report.diagnosis.status}
                              </Badge>
                              <Badge
                                tone={
                                  runState.data.outcome.detection.severity === "critical" ||
                                  runState.data.outcome.detection.severity === "high"
                                    ? "danger"
                                    : runState.data.outcome.detection.severity === "medium"
                                      ? "warning"
                                      : "neutral"
                                }
                                mono
                              >
                                {runState.data.outcome.detection.severity}
                              </Badge>
                              <Badge tone="brand" mono>
                                {deriveConfidenceBand(
                                  runState.data.outcome.report.diagnosis.uncertainty.confidence,
                                )}{" "}
                                (
                                {runState.data.outcome.report.diagnosis.uncertainty.confidence.toFixed(
                                  2,
                                )}
                                )
                              </Badge>
                            </div>
                            {runState.data.outcome.detection.affected_components.length > 0 ? (
                              <span className="truncate font-technical text-[11px] text-text-secondary">
                                {runState.data.outcome.detection.affected_components.join(", ")}
                              </span>
                            ) : null}
                            <span className="text-[11px] text-text-muted">
                              Heuristic score, not calibrated probability.
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="font-technical text-xs text-text-muted">
                              Not investigated yet
                            </span>
                            <span className="text-[11px] text-text-muted">
                              Severity computed live on run
                            </span>
                          </>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-2 lg:w-[210px] lg:justify-end">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setPreviewScenarioId(scenario.scenario_id)}
                        >
                          <FileBox className="h-3.5 w-3.5" aria-hidden="true" />
                          Inspect bundle
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleStartInvestigation(scenario.scenario_id)}
                        >
                          Investigate
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      ) : null}

      <ManifestPreviewDrawer
        scenarioId={previewScenarioId}
        scenarioName={previewScenario?.name}
        onClose={() => setPreviewScenarioId(null)}
        onStartInvestigation={handleStartInvestigation}
      />
    </div>
  );
}
