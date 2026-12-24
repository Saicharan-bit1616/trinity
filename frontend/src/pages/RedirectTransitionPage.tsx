import { useEffect, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Home, Loader2 } from "lucide-react";

import {
  DEFAULT_300_CHOICES,
  validateSafeRedirectTarget,
} from "../components/status/httpStatusCatalog";
import { Badge, buttonClassName } from "../components/ui";
import { HttpStatusPage } from "./HttpStatusPage";

const ALLOWED_REDIRECT_CODES = new Set(["300", "301", "302", "303", "307", "308"]);

/**
 * Branded transition experience for application-controlled 3xx redirects.
 * Standard browser HTTP redirects and API redirects are never intercepted;
 * this view validates destinations against open-redirect and loop hazards.
 */
export function RedirectTransitionPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const rawCode = searchParams.get("code") ?? "302";
  const code = ALLOWED_REDIRECT_CODES.has(rawCode) ? rawCode : "302";
  const rawTo = searchParams.get("to");
  const reason = searchParams.get("reason");
  const previewOnly = searchParams.get("preview") === "1";

  const isMultipleChoices = code === "300";

  const validation = useMemo(
    () => (isMultipleChoices ? null : validateSafeRedirectTarget(rawTo, "/redirect")),
    [isMultipleChoices, rawTo],
  );

  useEffect(() => {
    if (isMultipleChoices || previewOnly || !validation || !validation.safe) {
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delayMs = reduced ? 120 : 1200;

    const timer = setTimeout(() => {
      navigate(validation.path, { replace: true });
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [isMultipleChoices, previewOnly, validation, navigate]);

  // Refuse unsafe / external / looping redirects explicitly as 400
  if (!isMultipleChoices && validation && !validation.safe) {
    return <HttpStatusPage statusCode={400} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center py-8 sm:py-14">
      <div className="blueprint-grid rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-1 p-6 sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-4">
          <div className="flex items-center gap-2 font-technical text-[11px] uppercase tracking-[0.12em] text-text-muted">
            {isMultipleChoices ? null : (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" aria-hidden="true" />
            )}
            <span>TRACEFORGE · Navigation Transition</span>
          </div>
          <Badge tone="brand" mono>
            HTTP {code}
          </Badge>
        </div>

        <div className="mt-8 grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
          <div
            aria-hidden="true"
            className="font-editorial text-6xl font-normal leading-none tracking-[-0.04em] text-brand sm:text-7xl"
          >
            {code}
          </div>

          <div className="flex flex-col gap-3">
            <h1 className="font-editorial text-3xl font-normal tracking-[-0.015em] text-text-primary">
              {isMultipleChoices ? "Choose a Destination" : "Redirecting"}
            </h1>
            <p className="text-sm leading-6 text-text-secondary">
              {isMultipleChoices
                ? "Multiple valid destinations match this request. Select where you would like to continue."
                : reason
                  ? reason
                  : "This application route is transitioning to its updated destination."}
            </p>

            {!isMultipleChoices && validation?.safe ? (
              <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface-2 px-3 py-2 font-technical text-xs">
                <span className="text-text-muted">Destination:</span>
                <span className="text-text-primary">{validation.path}</span>
              </div>
            ) : null}
          </div>
        </div>

        {isMultipleChoices ? (
          <ul className="mt-8 divide-y divide-border-subtle border border-border-subtle bg-surface-1">
            {DEFAULT_300_CHOICES.map((choice) => (
              <li key={choice.to}>
                <Link
                  to={choice.to}
                  data-cursor-label="Open"
                  className="cursor-target transition-ui group flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-surface-2"
                >
                  <div>
                    <p className="text-sm font-medium text-text-primary">{choice.label}</p>
                    {choice.description ? (
                      <p className="mt-0.5 text-xs text-text-secondary">{choice.description}</p>
                    ) : null}
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-text-muted group-hover:text-brand" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-border-subtle pt-6">
            {validation?.safe ? (
              <Link
                to={validation.path}
                data-cursor-label="Open"
                className={`cursor-target ${buttonClassName("primary", "sm")}`}
              >
                Continue now
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            <Link
              to="/"
              data-cursor-label="Open"
              className={`cursor-target ${buttonClassName("secondary", "sm")}`}
            >
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              Go to Overview
            </Link>
            {previewOnly ? (
              <span className="font-technical text-[11px] text-text-muted">
                Preview mode active — auto-redirect paused.
              </span>
            ) : null}
          </div>
        )}

        <p className="mt-6 font-technical text-[11px] text-text-muted">
          Standard server 301/302/303/307/308 redirects and 304 caching responses are never
          intercepted. External and looping redirect targets are blocked automatically.
        </p>
      </div>
    </div>
  );
}
