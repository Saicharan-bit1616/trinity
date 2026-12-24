import { GitCommitHorizontal } from "lucide-react";

import type { HypothesisTransition } from "../../api";
import { deriveConfidenceBand, formatUtcTimestamp } from "../../lib";
import { Badge, Card, EmptyState } from "../ui";

export interface HypothesisTransitionsProps {
  readonly transitions: readonly HypothesisTransition[];
}

export function HypothesisTransitions({ transitions }: HypothesisTransitionsProps) {
  return (
    <section aria-labelledby="hypothesis-transitions-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            id="hypothesis-transitions-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            Hypothesis Transitions
          </h3>
          <p className="mt-0.5 text-xs text-text-muted">
            Recorded state updates reconstructed from trace events. Confidence values are heuristic
            scores, not calibrated probabilities.
          </p>
        </div>
        <Badge tone="neutral" mono>
          {transitions.length} transition{transitions.length === 1 ? "" : "s"}
        </Badge>
      </div>

      {transitions.length === 0 ? (
        <EmptyState
          icon={<GitCommitHorizontal className="h-5 w-5" aria-hidden="true" />}
          title="No hypothesis transitions recorded"
          description="The replay response contained zero hypothesis transition events."
        />
      ) : (
        <Card padding="sm" className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-border-subtle text-text-muted">
              <tr>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Seq
                </th>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Timestamp
                </th>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Hypothesis
                </th>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Status
                </th>
                <th scope="col" className="pb-2 pr-3 font-medium">
                  Heuristic Confidence
                </th>
                <th scope="col" className="pb-2 font-medium">
                  Message
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/60">
              {transitions.map((t, idx) => {
                const validConf =
                  typeof t.confidence === "number" && Number.isFinite(t.confidence);
                return (
                  <tr key={`${t.sequence}-${t.hypothesis_id}-${idx}`}>
                    <td className="py-2.5 pr-3 font-technical text-brand">#{t.sequence}</td>
                    <td className="py-2.5 pr-3 font-technical text-text-muted">
                      {formatUtcTimestamp(t.timestamp)}
                    </td>
                    <td className="py-2.5 pr-3 font-technical text-text-primary">
                      {t.hypothesis_id}
                    </td>
                    <td className="py-2.5 pr-3">
                      {t.status ? (
                        <Badge tone="neutral" mono>
                          {t.status}
                        </Badge>
                      ) : (
                        <span className="text-text-muted">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-technical text-text-secondary">
                      {validConf
                        ? `${t.confidence.toFixed(2)} (${deriveConfidenceBand(t.confidence)})`
                        : "—"}
                    </td>
                    <td className="py-2.5 text-text-secondary">{t.message}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}
