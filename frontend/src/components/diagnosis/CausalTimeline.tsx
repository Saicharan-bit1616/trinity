import { useMemo } from "react";
import { ArrowRight, Clock, GitBranch, Sparkles } from "lucide-react";

import type { InferredCausalLink, TimelineEvent } from "../../api";
import { formatIdentifierLabel, formatUtcTimestamp } from "../../lib";
import { Badge, Card, EmptyState } from "../ui";
import { CausalTimelineTrack } from "../visualizations";
import { EvidenceRefList } from "./EvidenceRefList";

export interface CausalTimelineProps {
  readonly scenarioId: string;
  readonly timeline: readonly TimelineEvent[];
  readonly causalLinks: readonly InferredCausalLink[];
  readonly evidenceIdSet: ReadonlySet<string>;
}

function parseMillis(iso: string | null): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function formatDeltaSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "Delta unknown";
  }
  const abs = Math.abs(seconds);
  const sign = seconds >= 0 ? "+" : "-";
  if (abs < 60) {
    return `${sign}${abs.toFixed(0)}s`;
  }
  if (abs < 3600) {
    return `${sign}${(abs / 60).toFixed(1)}m (${sign}${abs.toFixed(0)}s)`;
  }
  return `${sign}${(abs / 3600).toFixed(2)}h`;
}

/**
 * Separates observed timeline events (`is_observed_fact: true`) from inferred
 * causal links (`inferred: true`) as distinct epistemic categories.
 */
export function CausalTimeline({
  scenarioId,
  timeline,
  causalLinks,
  evidenceIdSet,
}: CausalTimelineProps) {
  const orderedEvents = useMemo(() => {
    return [...timeline].sort((a, b) => {
      const aMs = parseMillis(a.timestamp);
      const bMs = parseMillis(b.timestamp);
      if (aMs !== null && bMs !== null) {
        return aMs - bMs;
      }
      if (aMs !== null) {
        return -1;
      }
      if (bMs !== null) {
        return 1;
      }
      return 0;
    });
  }, [timeline]);

  return (
    <div className="flex flex-col gap-6">
      {/* 4. Observed Causal Timeline */}
      <section aria-labelledby="observed-timeline-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="observed-timeline-heading"
              className="text-base font-semibold tracking-tight text-text-primary"
            >
              Observed Causal Timeline
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Directly recorded evidence events ordered chronologically. Undated observations are
              kept separate without fabricated timestamps.
            </p>
          </div>
          <Badge tone="verified" mono>
            observed facts ({orderedEvents.length})
          </Badge>
        </div>

        {orderedEvents.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-5 w-5" aria-hidden="true" />}
            title="No observed timeline events"
            description="No timeline events were recorded for this investigation."
          />
        ) : (
          <>
            <CausalTimelineTrack
              scenarioId={scenarioId}
              timeline={orderedEvents}
              causalLinks={causalLinks}
              evidenceIdSet={evidenceIdSet}
            />
            <ol className="relative flex flex-col gap-3 border-l border-border-strong pl-5">
            {orderedEvents.map((event) => {
              const hasValidDate = parseMillis(event.timestamp) !== null;
              return (
                <li key={event.event_id} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[25px] top-4 h-2.5 w-2.5 rounded-full border-2 border-surface-1 bg-verified"
                  />
                  <Card padding="sm" className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="verified" mono>
                          observed fact
                        </Badge>
                        <Badge tone="brand" mono>
                          {event.phase}
                        </Badge>
                        <Badge tone="neutral" mono>
                          {formatIdentifierLabel(event.source_kind)}
                        </Badge>
                        <Badge tone="neutral" mono>
                          {formatIdentifierLabel(event.domain)}
                        </Badge>
                      </div>
                      <span
                        className={`font-technical ${
                          hasValidDate ? "text-text-secondary" : "text-warning"
                        }`}
                      >
                        {hasValidDate ? formatUtcTimestamp(event.timestamp) : "Undated"}
                      </span>
                    </div>

                    <p className="text-sm leading-6 text-text-primary">{event.summary}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-technical text-text-muted">{event.event_id}</span>
                        <EvidenceRefList
                          ids={[event.evidence_id]}
                          scenarioId={scenarioId}
                          evidenceIdSet={evidenceIdSet}
                          tone="verified"
                        />
                      </div>

                      {event.components.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {event.components.map((comp) => (
                            <Badge key={comp} tone="neutral" mono>
                              {comp}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </Card>
                </li>
              );
            })}
            </ol>
          </>
        )}
      </section>

      {/* 5. Inferred Causal Links (distinct epistemic category) */}
      <section aria-labelledby="inferred-links-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="inferred-links-heading"
              className="text-base font-semibold tracking-tight text-text-primary"
            >
              Inferred Causal Links
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Hypothesized propagation links inferred by temporal ordering and metadata. Never
              equate temporal sequence with proven causation.
            </p>
          </div>
          <Badge tone="warning" mono>
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            INFERRED — NOT DIRECTLY OBSERVED ({causalLinks.length})
          </Badge>
        </div>

        {causalLinks.length === 0 ? (
          <EmptyState
            icon={<GitBranch className="h-5 w-5" aria-hidden="true" />}
            title="No inferred causal links"
            description="The engine did not infer any propagation links between observed events."
          />
        ) : (
          <ul className="flex flex-col gap-3" aria-label="Inferred causal links">
            {causalLinks.map((link, idx) => (
              <li key={`${link.from_evidence_id}-${link.to_evidence_id}-${idx}`}>
                <Card
                  padding="sm"
                  className="flex flex-col gap-3 border-dashed border-warning/45 bg-warning/5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone="warning" mono>
                      INFERRED — NOT DIRECTLY OBSERVED
                    </Badge>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Badge tone="neutral" mono>
                        {formatDeltaSeconds(link.temporal_delta_seconds)}
                      </Badge>
                      <Badge tone="warning" mono>
                        heuristic: {link.confidence.toFixed(2)}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <EvidenceRefList
                      ids={[link.from_evidence_id]}
                      scenarioId={scenarioId}
                      evidenceIdSet={evidenceIdSet}
                      tone="warning"
                    />
                    {link.from_component ? (
                      <Badge tone="neutral" mono>
                        {link.from_component}
                      </Badge>
                    ) : null}
                    <ArrowRight className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                    <EvidenceRefList
                      ids={[link.to_evidence_id]}
                      scenarioId={scenarioId}
                      evidenceIdSet={evidenceIdSet}
                      tone="warning"
                    />
                    {link.to_component ? (
                      <Badge tone="neutral" mono>
                        {link.to_component}
                      </Badge>
                    ) : null}
                  </div>

                  <p className="text-sm leading-6 text-text-secondary">{link.rationale}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
