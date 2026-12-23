import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FileBox, FolderSearch, RefreshCw, Search, X } from "lucide-react";

import { ManifestPreviewDrawer } from "../components/scenarios";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Skeleton,
  type BadgeTone,
} from "../components/ui";
import { deriveConfidenceBand, formatIdentifierLabel } from "../lib";
import { useInvestigation } from "../state";

function healthBadgeMeta(status: "checking" | "connected" | "disconnected"): {
  tone: BadgeTone;
  label: string;
} {
  if (status === "connected") {
    return { tone: "verified", label: "Backend connected" };
  }
  if (status === "disconnected") {
    return { tone: "danger", label: "Backend disconnected" };
  }
  return { tone: "warning", label: "Checking backend…" };
}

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

  const healthMeta = healthBadgeMeta(health.status);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Investigation Scenarios
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-text-secondary">
            Synthetic, reproducible incident bundles used to explore TRINITY. Inspect a bundle
            manifest first or launch a real read-only investigation through the backend engine.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={healthMeta.tone} mono>
            {healthMeta.label}
          </Badge>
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

      {scenarios.status === "idle" || scenarios.status === "loading" ? (
        <div
          role="status"
          aria-label="Loading investigation scenarios"
          className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <Card key={idx} className="flex flex-col gap-3">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-12 w-full" />
              <div className="flex gap-2">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
              <Skeleton className="mt-2 h-8 w-full" />
            </Card>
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
          <Card padding="sm" className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1 max-w-md">
                <label htmlFor="scenario-search" className="sr-only">
                  Search scenarios
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <input
                  id="scenario-search"
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search by ID, name, description, or category…"
                  className="transition-ui w-full rounded-[var(--radius-control)] border border-border-strong bg-surface-2 py-2 pl-9 pr-9 text-sm text-text-primary placeholder:text-text-muted hover:border-border-active focus:border-brand focus:outline-none"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="transition-ui absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-text-muted hover:bg-elevated hover:text-text-primary"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
                <span className="font-technical" aria-live="polite">
                  Showing {filteredScenarios.length} of {allScenarios.length} scenario
                  {allScenarios.length === 1 ? "" : "s"}
                </span>
                {scenarios.requestId ? (
                  <span className="font-technical">req: {scenarios.requestId}</span>
                ) : null}
              </div>
            </div>

            {availableCategories.length > 0 ? (
              <div
                role="group"
                aria-label="Filter by evidence category"
                className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-3"
              >
                <span className="mr-1 text-xs font-medium text-text-muted">Category:</span>
                <button
                  type="button"
                  aria-pressed={activeCategory === "all"}
                  onClick={() => setActiveCategory("all")}
                  className={`transition-ui rounded-full border px-2.5 py-0.5 font-technical text-xs font-medium ${
                    activeCategory === "all"
                      ? "border-brand/50 bg-brand/15 text-brand"
                      : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active hover:text-text-primary"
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
                      className={`transition-ui rounded-full border px-2.5 py-0.5 font-technical text-xs font-medium ${
                        selected
                          ? "border-brand/50 bg-brand/15 text-brand"
                          : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active hover:text-text-primary"
                      }`}
                    >
                      {formatIdentifierLabel(category)}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </Card>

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
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredScenarios.map((scenario) => {
                const runState = state.investigationsById[scenario.scenario_id];
                const manifestState = state.manifestsById[scenario.scenario_id];
                const manifestCount =
                  manifestState?.status === "loaded"
                    ? manifestState.data.artifact_count
                    : null;

                return (
                  <Card
                    key={scenario.scenario_id}
                    className="transition-ui flex flex-col justify-between gap-4 hover:border-border-active"
                  >
                    <div className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-base font-semibold tracking-tight text-text-primary">
                          {scenario.name}
                        </h2>
                        {scenario.synthetic ? (
                          <Badge tone="warning" mono>
                            synthetic
                          </Badge>
                        ) : null}
                      </div>

                      <p className="break-all font-technical text-xs text-text-muted">
                        {scenario.scenario_id}
                      </p>

                      {scenario.description ? (
                        <p className="text-sm leading-6 text-text-secondary">
                          {scenario.description}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap gap-1.5">
                        {scenario.evidence_categories.map((category) => (
                          <Badge key={category} tone="brand" mono>
                            {formatIdentifierLabel(category)}
                          </Badge>
                        ))}
                      </div>

                      {runState?.status === "completed" ? (
                        <div className="flex flex-col gap-1.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface-2/60 px-3 py-2">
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
                          <p className="text-[11px] text-text-muted">
                            Heuristic score, not calibrated probability.
                          </p>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-3 border-t border-border-subtle pt-4">
                      <span className="font-technical text-xs text-text-muted">
                        {manifestCount !== null
                          ? `${manifestCount} manifest artifact${manifestCount === 1 ? "" : "s"}`
                          : `${scenario.artifact_count} evidence artifact${
                              scenario.artifact_count === 1 ? "" : "s"
                            }`}
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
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
                          Start investigation
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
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
