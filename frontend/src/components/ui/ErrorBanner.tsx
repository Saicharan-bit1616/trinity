import { AlertTriangle, RotateCcw } from "lucide-react";

import type { ApiErrorInfo } from "../../api";
import { Button } from "./Button";

export interface ErrorBannerProps {
  readonly title?: string;
  readonly error: ApiErrorInfo;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
  readonly className?: string;
}

export function ErrorBanner({
  title = "Request failed",
  error,
  onRetry,
  retryLabel = "Retry",
  className = "",
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className={`rounded-[var(--radius-card-lg)] border border-danger/35 bg-danger/10 p-4 text-sm ${className}`.trim()}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-text-primary">{title}</p>
            <p className="mt-1 text-text-secondary">{error.message}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-technical text-xs text-text-muted">
              <span>code: {error.code}</span>
              {error.status !== null ? <span>http: {error.status}</span> : null}
              {error.requestId ? <span>request_id: {error.requestId}</span> : null}
            </div>
          </div>
        </div>
        {onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry} className="shrink-0">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {retryLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
