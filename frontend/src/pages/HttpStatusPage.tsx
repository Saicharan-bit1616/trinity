import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Home, RotateCw, ShieldAlert } from "lucide-react";

import {
  resolveHttp4xxSpec,
  type HttpStatusSpec,
} from "../components/status/httpStatusCatalog";
import { Badge, Button, buttonClassName } from "../components/ui";

export interface HttpStatusPageProps {
  readonly statusCode?: number | "4xx";
  readonly onRetry?: () => void;
}

const KNOWN_4XX_LINKS = ["400", "401", "403", "404", "405", "408", "409", "413", "422", "429"] as const;

function toneClass(tone: HttpStatusSpec["tone"]): string {
  switch (tone) {
    case "danger":
      return "text-danger";
    case "warning":
      return "text-warning";
    case "brand":
      return "text-brand";
    default:
      return "text-text-primary";
  }
}

export function HttpStatusPage({ statusCode, onRetry }: HttpStatusPageProps) {
  const params = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const spec = resolveHttp4xxSpec(statusCode ?? params.code);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  const handleRetry = () => {
    if (onRetry) {
      onRetry();
    } else {
      window.location.reload();
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center py-8 sm:py-14">
      <div className="blueprint-grid rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-1 p-6 sm:p-10">
        {/* Top understated header strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-4">
          <div className="flex items-center gap-2 font-technical text-[11px] uppercase tracking-[0.12em] text-text-muted">
            <ShieldAlert className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>TRACEFORGE · HTTP Status</span>
          </div>
          <Badge tone={spec.tone === "danger" ? "danger" : spec.tone === "warning" ? "warning" : "neutral"} mono>
            HTTP {spec.code}
          </Badge>
        </div>

        {/* Main editorial status block */}
        <div className="mt-8 grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
          <div
            aria-hidden="true"
            className={`font-editorial text-6xl font-normal leading-none tracking-[-0.04em] sm:text-7xl ${toneClass(spec.tone)}`}
          >
            {spec.code}
          </div>

          <div className="flex flex-col gap-3">
            <h1 className="font-editorial text-3xl font-normal tracking-[-0.015em] text-text-primary">
              {spec.title}
            </h1>
            <p className="text-sm leading-6 text-text-secondary">{spec.summary}</p>
            <p className="border-l-2 border-border-strong pl-3 text-xs leading-5 text-text-muted">
              {spec.guidance}
            </p>
          </div>
        </div>

        {/* Safe actions */}
        <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-border-subtle pt-6">
          <Link
            to="/"
            data-cursor-label="Open"
            className={`cursor-target ${buttonClassName("primary", "sm")}`}
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Go to Overview
          </Link>
          <Button
            variant="secondary"
            size="sm"
            data-cursor-label="Back"
            className="cursor-target"
            onClick={handleBack}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Go Back
          </Button>
          <Link
            to="/scenarios"
            data-cursor-label="Investigate"
            className={`cursor-target ${buttonClassName("secondary", "sm")}`}
          >
            Open Incidents
          </Link>
          {spec.retryable ? (
            <Button
              variant="ghost"
              size="sm"
              data-cursor-label="Retry"
              className="cursor-target"
              onClick={handleRetry}
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
          ) : null}
        </div>

        {/* Understated diagnostic metadata disclaimer */}
        <p className="mt-6 font-technical text-[11px] text-text-muted">
          No stack traces, internal filesystem paths, or backend secrets are exposed on status
          pages. API endpoints preserve structured JSON error responses.
        </p>
      </div>

      {/* Quick index for reviewing all status states */}
      <nav
        aria-label="HTTP status reference"
        className="mt-5 flex flex-wrap items-center gap-1.5 font-technical text-[11px]"
      >
        <span className="mr-1 text-text-muted">Status pages:</span>
        {KNOWN_4XX_LINKS.map((code) => (
          <Link
            key={code}
            to={`/status/${code}`}
            className={`transition-ui rounded-[2px] border px-2 py-0.5 ${
              String(spec.code) === code
                ? "border-brand bg-brand/10 font-semibold text-brand"
                : "border-border-subtle bg-surface-1 text-text-secondary hover:border-border-active hover:text-text-primary"
            }`}
          >
            {code}
          </Link>
        ))}
        <Link
          to="/status/4xx"
          className={`transition-ui rounded-[2px] border px-2 py-0.5 ${
            spec.code === "4xx"
              ? "border-brand bg-brand/10 font-semibold text-brand"
              : "border-border-subtle bg-surface-1 text-text-secondary hover:border-border-active hover:text-text-primary"
          }`}
        >
          4xx
        </Link>
      </nav>
    </div>
  );
}
