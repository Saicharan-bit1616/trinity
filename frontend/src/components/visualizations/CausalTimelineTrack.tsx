import { useMemo } from "react";
import { Clock } from "lucide-react";

import type { InferredCausalLink, TimelineEvent } from "../../api";
import { formatIdentifierLabel, formatUtcTimestamp } from "../../lib";
import { useInvestigation } from "../../state";
import { Badge, Card } from "../ui";

export interface CausalTimelineTrackProps {
  readonly scenarioId: string;
  readonly timeline: readonly TimelineEvent[];
  readonly causalLinks: readonly InferredCausalLink[];
  readonly evidenceIdSet: ReadonlySet<string>;
}

function parseMs(iso: string | null): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Proportional visual timeline plot of observed facts with undated events kept
 * separate and inferred causal links distinguished as dashed amber connectors.
 */
export function CausalTimelineTrack({
  scenarioId,
  timeline,
  causalLinks,
  evidenceIdSet,
}: CausalTimelineTrackProps) {
  const { openEvidence } = useInvestigation();

  const { dated, undated, minMs, maxMs } = useMemo(() => {
    const datedList: Array<{ event: TimelineEvent; ms: number }> = [];
    const undatedList: TimelineEvent[] = [];
    for (const event of timeline) {
      const ms = parseMs(event.timestamp);
      if (ms !== null) {
        datedList.push({ event, ms });
      } else {
        undatedList.push(event);
      }
    }
    datedList.sort((a, b) => a.ms - b.ms);
    const min = datedList[0]?.ms ?? 0;
    const max = datedList[datedList.length - 1]?.ms ?? min;
    return { dated: datedList, undated: undatedList, minMs: min, maxMs: max };
  }, [timeline]);

  if (timeline.length === 0) {
    return null;
  }

  const width = 760;
  const height = 160;
  const padX = 48;
  const trackY = 92;
  const span = Math.max(maxMs - minMs, 1);

  const posByEvId = new Map<string, number>();
  const plotted = dated.map((item, idx) => {
    const ratio = maxMs === minMs ? (dated.length === 1 ? 0.5 : idx / (dated.length - 1)) : (item.ms - minMs) / span;
    const x = padX + ratio * (width - padX * 2);
    posByEvId.set(item.event.evidence_id, x);
    return { ...item, x };
  });

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">
            Visual Event Timeline
          </h3>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            Observed facts plotted at their recorded UTC timestamps. Click any marker to open its
            evidence record.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="verified" mono>
            <Clock className="h-3 w-3" aria-hidden="true" />
            {dated.length} dated
          </Badge>
          {undated.length > 0 ? (
            <Badge tone="warning" mono>
              {undated.length} undated
            </Badge>
          ) : null}
        </div>
      </div>

      {plotted.length > 0 ? (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Observed timeline with ${plotted.length} dated events${
              causalLinks.length > 0 ? ` and ${causalLinks.length} inferred causal links` : ""
            }`}
            className="h-auto w-full min-w-[540px]"
          >
            {/* Base axis */}
            <line
              x1={padX}
              y1={trackY}
              x2={width - padX}
              y2={trackY}
              stroke="#cfc9bc"
              strokeWidth="2"
            />

            {/* Inferred causal links as dashed amber arcs in dedicated lane above dots */}
            {causalLinks.map((link, idx) => {
              const x1 = posByEvId.get(link.from_evidence_id);
              const x2 = posByEvId.get(link.to_evidence_id);
              if (x1 === undefined || x2 === undefined || x1 === x2) {
                return null;
              }
              const midX = (x1 + x2) / 2;
              const arcH = Math.min(28, Math.max(14, Math.abs(x2 - x1) * 0.1));
              return (
                <path
                  key={`arc-${idx}`}
                  d={`M ${x1} ${trackY - 8} Q ${midX} ${trackY - 8 - arcH} ${x2} ${trackY - 8}`}
                  fill="none"
                  stroke="#8f6419"
                  strokeWidth="1.75"
                  strokeDasharray="5 4"
                >
                  <title>{`INFERRED (not proven fact): ${link.rationale}`}</title>
                </path>
              );
            })}

            {/* Observed fact markers */}
            {plotted.map(({ event, x }, idx) => {
              const canOpen = evidenceIdSet.has(event.evidence_id);
              const isBelow = idx % 2 === 0;
              const labelY = isBelow ? trackY + 28 : trackY - 46;
              const timeStr = event.timestamp ? event.timestamp.slice(11, 19) + "Z" : "";
              return (
                <g
                  key={event.event_id}
                  onClick={() => {
                    if (canOpen && scenarioId) {
                      openEvidence(event.evidence_id);
                    }
                  }}
                  className={canOpen ? "cursor-pointer" : undefined}
                >
                  <title>{`OBSERVED: ${formatIdentifierLabel(event.phase)} · ${formatUtcTimestamp(event.timestamp)}\n${event.summary}`}</title>
                  <line
                    x1={x}
                    y1={trackY}
                    x2={x}
                    y2={isBelow ? trackY + 14 : trackY - 34}
                    stroke="#3f6b4b"
                    strokeWidth="1.25"
                    strokeOpacity="0.55"
                  />
                  <circle
                    cx={x}
                    cy={trackY}
                    r="6"
                    fill="#ffffff"
                    stroke="#3f6b4b"
                    strokeWidth="2.5"
                  />
                  <text
                    x={x}
                    y={labelY}
                    textAnchor="middle"
                    fill="#211f1b"
                    fontSize="10.5"
                    fontWeight="500"
                    fontFamily="ui-monospace, monospace"
                  >
                    {timeStr}
                  </text>
                  <text
                    x={x}
                    y={labelY + (isBelow ? 14 : -13)}
                    textAnchor="middle"
                    fill="#5c5850"
                    fontSize="9.5"
                    fontFamily="system-ui, sans-serif"
                  >
                    {formatIdentifierLabel(event.phase)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <p className="text-xs text-text-muted">
          No events carried valid timestamps, so they are listed below as undated observations.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4 border-t border-border-subtle pt-2.5 text-[11px] text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-verified bg-surface-1" aria-hidden="true" />
          Observed fact (recorded timestamp)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-5 border-t-2 border-dashed border-warning" aria-hidden="true" />
          Inferred causal link (not proven fact)
        </span>
      </div>
    </Card>
  );
}
