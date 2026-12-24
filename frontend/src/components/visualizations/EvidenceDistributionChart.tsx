import { useMemo } from "react";
import { Layers } from "lucide-react";

import type { Evidence, TimelineEvent } from "../../api";
import { formatIdentifierLabel } from "../../lib";
import { Badge, Card } from "../ui";

export interface EvidenceDistributionChartProps {
  readonly evidence: readonly Evidence[];
  readonly timeline?: readonly TimelineEvent[];
  readonly selectedSourceKind?: string | null;
  readonly onSelectSourceKind?: (sourceKind: string | null) => void;
}

interface BarEntry {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly pct: number;
}

function buildDistribution(counts: Map<string, number>, total: number): readonly BarEntry[] {
  const safeTotal = Math.max(total, 1);
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => ({
      key,
      label: formatIdentifierLabel(key),
      count,
      pct: Math.round((count / safeTotal) * 100),
    }));
}

/**
 * Side-by-side distribution bars showing evidence by source classification and
 * by attributed component. Records without a component reference are grouped
 * honestly as "Bundle-wide / unattributed".
 */
export function EvidenceDistributionChart({
  evidence,
  timeline = [],
  selectedSourceKind = null,
  onSelectSourceKind,
}: EvidenceDistributionChartProps) {
  const { bySourceKind, byComponent } = useMemo(() => {
    const sourceMap = new Map<string, number>();
    const componentMap = new Map<string, number>();

    const timelineComps = new Map<string, Set<string>>();
    for (const ev of timeline) {
      if (ev.components.length > 0) {
        const set = timelineComps.get(ev.evidence_id) ?? new Set<string>();
        for (const c of ev.components) {
          set.add(c);
        }
        timelineComps.set(ev.evidence_id, set);
      }
    }

    for (const item of evidence) {
      const kind = item.provenance.source.source_kind;
      sourceMap.set(kind, (sourceMap.get(kind) ?? 0) + 1);

      const attributed = new Set<string>();
      const tlSet = timelineComps.get(item.evidence_id);
      if (tlSet) {
        for (const c of tlSet) {
          attributed.add(c);
        }
      }
      if (typeof item.content === "object" && item.content !== null && !Array.isArray(item.content)) {
        const c = item.content as Record<string, unknown>;
        if (typeof c["service"] === "string" && c["service"].trim()) {
          attributed.add(c["service"].trim());
        }
        if (Array.isArray(c["affected_components"])) {
          for (const comp of c["affected_components"]) {
            if (typeof comp === "string" && comp.trim()) {
              attributed.add(comp.trim());
            }
          }
        }
      }

      if (attributed.size === 0) {
        componentMap.set("Bundle-wide / unattributed", (componentMap.get("Bundle-wide / unattributed") ?? 0) + 1);
      } else {
        for (const comp of attributed) {
          componentMap.set(comp, (componentMap.get(comp) ?? 0) + 1);
        }
      }
    }

    return {
      bySourceKind: buildDistribution(sourceMap, evidence.length),
      byComponent: buildDistribution(componentMap, evidence.length),
    };
  }, [evidence, timeline]);

  if (evidence.length === 0) {
    return null;
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">
            Evidence Coverage &amp; Distribution
          </h3>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            Breakdown of real evidence records collected in this investigation. Records that do not
            name a specific service are labelled &ldquo;Bundle-wide / unattributed&rdquo;.
            {onSelectSourceKind ? " Click a source bar to filter the ledger below." : ""}
          </p>
        </div>
        <Badge tone="neutral" mono>
          <Layers className="h-3 w-3" aria-hidden="true" />
          {evidence.length} record{evidence.length === 1 ? "" : "s"}
        </Badge>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-2.5">
          <h4 className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
            By Source Classification
          </h4>
          {bySourceKind.map((entry) => {
            const isActive = selectedSourceKind === entry.key;
            const inner = (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span className={isActive ? "font-semibold text-brand" : "text-text-primary"}>
                    {entry.label}
                  </span>
                  <span className="font-technical text-text-muted">
                    {entry.count} ({entry.pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-[2px] bg-surface-2">
                  <div
                    style={{ width: `${Math.max(entry.pct, 4)}%` }}
                    className={`h-full rounded-[2px] transition-all duration-300 ${
                      isActive ? "bg-brand" : "bg-brand/75"
                    }`}
                  />
                </div>
              </>
            );

            return onSelectSourceKind ? (
              <button
                key={entry.key}
                type="button"
                aria-pressed={isActive}
                data-cursor-label="Filter"
                onClick={() => onSelectSourceKind(isActive ? null : entry.key)}
                className={`cursor-target transition-ui flex flex-col gap-1 rounded-[var(--radius-control)] px-1.5 py-1 text-left ${
                  isActive ? "bg-brand/8 ring-1 ring-brand/40" : "hover:bg-surface-2/80"
                }`}
              >
                {inner}
              </button>
            ) : (
              <div key={entry.key} className="flex flex-col gap-1">
                {inner}
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5">
          <h4 className="text-xs font-medium uppercase tracking-[0.06em] text-text-muted">
            By Attributed Component
          </h4>
          {byComponent.map((entry) => {
            const isUnattributed = entry.key === "Bundle-wide / unattributed";
            return (
              <div key={entry.key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`truncate ${
                      isUnattributed ? "italic text-text-muted" : "font-technical text-text-primary"
                    }`}
                  >
                    {entry.key}
                  </span>
                  <span className="shrink-0 font-technical text-text-muted">
                    {entry.count}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-[2px] bg-surface-2">
                  <div
                    style={{ width: `${Math.max(Math.min(entry.pct, 100), 4)}%` }}
                    className={`h-full rounded-[2px] transition-all duration-300 ${
                      isUnattributed ? "bg-text-muted/50" : "bg-verified/75"
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
