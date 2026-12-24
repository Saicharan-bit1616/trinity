export type ApiErrorKind = "http" | "network" | "parse" | "malformed";

export interface ApiErrorInfo {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly code: string;
  readonly message: string;
  readonly requestId: string | null;
}

/**
 * Structured error thrown by the typed TRINITY API client.
 * Captures the backend `{ error: { code, message } }` envelope and `X-Request-ID`.
 */
export class ApiError extends Error implements ApiErrorInfo {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly code: string;
  readonly requestId: string | null;

  constructor(info: ApiErrorInfo, options?: { cause?: unknown }) {
    super(info.message, options);
    this.name = "ApiError";
    this.kind = info.kind;
    this.status = info.status;
    this.code = info.code;
    this.requestId = info.requestId;
  }

  toInfo(): ApiErrorInfo {
    return {
      kind: this.kind,
      status: this.status,
      code: this.code,
      message: this.message,
      requestId: this.requestId,
    };
  }
}

export function toApiErrorInfo(error: unknown): ApiErrorInfo {
  if (error instanceof ApiError) {
    return error.toInfo();
  }
  return {
    kind: "network",
    status: null,
    code: "unexpected_error",
    message: error instanceof Error ? error.message : "An unexpected request error occurred.",
    requestId: null,
  };
}
