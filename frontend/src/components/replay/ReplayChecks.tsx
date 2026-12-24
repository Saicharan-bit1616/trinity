import { CheckCircle2, ShieldQuestion, XCircle } from "lucide-react";

import { Badge, Card, EmptyState } from "../ui";

export interface ReplayChecksProps {
  readonly checksPassed: readonly string[];
  readonly discrepancies: readonly string[];
}

export function ReplayChecks({ checksPassed, discrepancies }: ReplayChecksProps) {
  if (checksPassed.length === 0 && discrepancies.length === 0) {
    return (
      <section aria-labelledby="replay-checks-heading">
        <h3
          id="replay-checks-heading"
          className="mb-3 text-base font-semibold tracking-tight text-text-primary"
        >
          Verification Checks
        </h3>
        <EmptyState
          icon={<ShieldQuestion className="h-5 w-5" aria-hidden="true" />}
          title="No checks returned"
          description="The replay verifier returned neither passed checks nor discrepancies."
        />
      </section>
    );
  }

  return (
    <section aria-labelledby="replay-checks-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="replay-checks-heading"
          className="text-base font-semibold tracking-tight text-text-primary"
        >
          Verification Checks
        </h3>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="verified" mono>
            passed: {checksPassed.length}
          </Badge>
          <Badge tone={discrepancies.length > 0 ? "danger" : "neutral"} mono>
            discrepancies: {discrepancies.length}
          </Badge>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card padding="sm" className="flex flex-col gap-3 border-verified/25">
          <div className="flex items-center gap-2 text-sm font-semibold text-verified">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Passed Checks ({checksPassed.length})
          </div>
          {checksPassed.length === 0 ? (
            <p className="text-xs text-text-muted">No checks passed.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {checksPassed.map((check) => (
                <li
                  key={check}
                  className="flex items-center gap-2 rounded-[var(--radius-control)] border border-verified/20 bg-verified/5 px-3 py-2 font-technical text-xs text-text-primary"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-verified" aria-hidden="true" />
                  <span className="break-all">{check}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          padding="sm"
          className={`flex flex-col gap-3 ${
            discrepancies.length > 0 ? "border-danger/35" : "border-border-subtle"
          }`}
        >
          <div
            className={`flex items-center gap-2 text-sm font-semibold ${
              discrepancies.length > 0 ? "text-danger" : "text-text-secondary"
            }`}
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Discrepancies ({discrepancies.length})
          </div>
          {discrepancies.length === 0 ? (
            <p className="text-xs text-text-muted">
              No discrepancies detected within the verifier&apos;s stated scope.
            </p>
          ) : (
            <ul className="flex flex-col gap-2" role="alert">
              {discrepancies.map((item, idx) => (
                <li
                  key={`${idx}-${item}`}
                  className="flex items-start gap-2 rounded-[var(--radius-control)] border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-text-primary"
                >
                  <XCircle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  );
}
