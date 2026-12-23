import { Component, type ReactNode } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

import { Button } from "./Button";
import { Card } from "./Card";

export interface RouteErrorBoundaryProps {
  /** Changing this key (e.g., route pathname) clears a prior error state automatically. */
  readonly resetKey?: string;
  readonly children: ReactNode;
}

interface RouteErrorBoundaryState {
  readonly hasError: boolean;
}

/**
 * Recoverable route-level error boundary catching lazy-import rejections
 * and rendering failures without exposing stack traces to end users.
 */
export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  override state: RouteErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  override componentDidCatch() {
    // Intentionally suppress user-facing stack traces and avoid logging untrusted payloads.
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  private handleReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex flex-1 items-center justify-center py-12" role="alert">
        <Card className="flex max-w-lg flex-col items-start gap-4 border-danger/35">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-danger/35 bg-danger/10 text-danger">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-text-primary">
                Unable to display this view
              </h1>
              <p className="mt-1 text-sm leading-6 text-text-secondary">
                A view module failed to load or encountered an unexpected rendering error. Your
                other workspace routes remain available.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={this.handleRetry}>
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Try again
            </Button>
            <Button variant="secondary" size="sm" onClick={this.handleReload}>
              Reload page
            </Button>
          </div>
        </Card>
      </div>
    );
  }
}
