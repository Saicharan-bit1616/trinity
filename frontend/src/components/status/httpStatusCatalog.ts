export interface HttpStatusSpec {
  readonly code: number | "4xx";
  readonly title: string;
  readonly summary: string;
  readonly guidance: string;
  readonly retryable: boolean;
  readonly tone: "neutral" | "brand" | "warning" | "danger";
}

export const HTTP_4XX_STATUS_SPECS: Readonly<Record<string, HttpStatusSpec>> = {
  "400": {
    code: 400,
    title: "Bad Request",
    summary: "The request could not be processed because its syntax or parameters are invalid.",
    guidance: "Check the link or input fields and try again from a valid TRACEFORGE view.",
    retryable: false,
    tone: "warning",
  },
  "401": {
    code: 401,
    title: "Unauthorized",
    summary: "Authentication is required to access the requested resource.",
    guidance: "Sign in with valid credentials or return to an open read-only workspace view.",
    retryable: false,
    tone: "warning",
  },
  "403": {
    code: 403,
    title: "Forbidden",
    summary: "Access to this resource is restricted by the current security policy.",
    guidance: "TRACEFORGE enforces strict read-only boundaries and allowlisted resource access.",
    retryable: false,
    tone: "danger",
  },
  "404": {
    code: 404,
    title: "Not Found",
    summary: "The requested page or investigation view does not exist.",
    guidance: "The route may have moved, or the scenario identifier is not available in this instance.",
    retryable: false,
    tone: "neutral",
  },
  "405": {
    code: 405,
    title: "Method Not Allowed",
    summary: "This endpoint does not permit the HTTP method used for the request.",
    guidance: "Read-only endpoints reject mutating operations by design.",
    retryable: false,
    tone: "warning",
  },
  "408": {
    code: 408,
    title: "Request Timeout",
    summary: "The request did not complete within the allowed time window.",
    guidance: "The server may be busy. You can safely retry the request or return to the incidents list.",
    retryable: true,
    tone: "warning",
  },
  "409": {
    code: 409,
    title: "Conflict",
    summary: "The request conflicted with the current state of the resource.",
    guidance: "Refresh the view to inspect the latest state before submitting again.",
    retryable: true,
    tone: "warning",
  },
  "413": {
    code: 413,
    title: "Content Too Large",
    summary: "The submitted payload exceeds the maximum accepted size limit.",
    guidance: "TRACEFORGE bounds request payloads to protect backend stability and replay integrity.",
    retryable: false,
    tone: "danger",
  },
  "422": {
    code: 422,
    title: "Unprocessable Content",
    summary: "The request was well-formed JSON but failed schema or integrity validation.",
    guidance: "Verify required fields, bounded depth, and scenario parameters before resubmitting.",
    retryable: false,
    tone: "warning",
  },
  "429": {
    code: 429,
    title: "Too Many Requests",
    summary: "Too many requests were sent in a short period.",
    guidance: "Pause briefly before retrying to avoid overwhelming the investigation API.",
    retryable: true,
    tone: "warning",
  },
  "4xx": {
    code: "4xx",
    title: "Client Request Error",
    summary: "The request could not be completed due to a client-side error status.",
    guidance: "Return to a known page or browse the available incident scenarios.",
    retryable: false,
    tone: "neutral",
  },
};

export function resolveHttp4xxSpec(rawCode: string | number | undefined): HttpStatusSpec {
  const key = rawCode === undefined ? "4xx" : String(rawCode).trim();
  return HTTP_4XX_STATUS_SPECS[key] ?? HTTP_4XX_STATUS_SPECS["4xx"]!;
}

export interface SafeRedirectChoice {
  readonly label: string;
  readonly to: string;
  readonly description?: string;
}

export const DEFAULT_300_CHOICES: readonly SafeRedirectChoice[] = [
  {
    label: "Demo Incident Registry",
    to: "/scenarios",
    description: "Inspect the seven reproducible synthetic incident bundles.",
  },
  {
    label: "Platform Overview",
    to: "/",
    description: "Return to the TRACEFORGE landing page and architecture schematic.",
  },
  {
    label: "Remediation & Approval (Level 2)",
    to: "/remediation",
    description:
      "Review evidence-backed recommendations, risk analysis, validation, rollback, and human approval.",
  },
];

/**
 * Validates that an application-controlled redirect target is strictly a safe
 * same-origin relative path (starts with single `/`, no protocol, no `//`, no
 * control chars) and does not loop back to `/redirect`.
 */
export function validateSafeRedirectTarget(
  raw: string | null | undefined,
  currentPath = "/redirect",
): { readonly safe: true; readonly path: string } | { readonly safe: false; readonly reason: string } {
  if (!raw || typeof raw !== "string") {
    return { safe: false, reason: "No redirect destination was provided." };
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) {
    return { safe: false, reason: "Only relative internal application routes are permitted." };
  }
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return { safe: false, reason: "Protocol-relative redirects are blocked for security." };
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return { safe: false, reason: "Redirect path contains invalid control characters." };
    }
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes("javascript:") || lower.includes("data:") || lower.includes("vbscript:")) {
    return { safe: false, reason: "Unsafe URI schemes are blocked." };
  }
  const pathnameOnly = trimmed.split("?")[0]?.split("#")[0] ?? trimmed;
  if (pathnameOnly === currentPath || pathnameOnly === "/redirect") {
    return { safe: false, reason: "Redirect loop detected — destination points back to itself." };
  }
  return { safe: true, path: trimmed };
}
