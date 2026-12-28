"""FastAPI entry point exposing the existing TRINITY v0.3.0 investigation engine.

Run locally with:
    .venv/bin/uvicorn api.index:app --reload --port 8000
"""

from __future__ import annotations

import logging
import sys
import uuid
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

# Ensure both the repository root (`api.*`) and `src/` (`trinity.*`) are
# importable in serverless environments that do not run an editable install.
_REPO_ROOT = Path(__file__).resolve().parent.parent
_SRC_DIR = _REPO_ROOT / "src"
for _entry in (_REPO_ROOT, _SRC_DIR):
    _entry_str = str(_entry)
    if _entry.is_dir() and _entry_str not in sys.path:
        sys.path.insert(0, _entry_str)

from fastapi import FastAPI, Query, Request  # noqa: E402
from fastapi.exceptions import RequestValidationError  # noqa: E402
from fastapi.responses import JSONResponse, PlainTextResponse  # noqa: E402
from starlette.exceptions import HTTPException as StarletteHTTPException  # noqa: E402
from starlette.types import ASGIApp, Message, Receive, Scope, Send  # noqa: E402

from api import API_VERSION  # noqa: E402
from api.models import (  # noqa: E402
    MAX_JSON_NESTING_DEPTH,
    CustomEvidenceInvestigateRequest,
    ErrorDetail,
    ErrorResponse,
    HealthResponse,
    InvestigateRequest,
    InvestigateResponse,
    LiveInvestigateRequest,
    LiveInvestigateResponse,
    LiveStatusResponse,
    ReplayRequest,
    ReplayResponse,
    ScenarioListResponse,
    ScenarioManifestResponse,
    VerifyAttestationRequest,
)
from api.remediation_models import (  # noqa: E402
    ApprovalDecisionResponse,
    ApprovalPackageResponse,
    GenerateApprovalPackageRequest,
    GenerateFromOutcomeRequest,
    RemediationStatusResponse,
    SignApprovalPackageRequest,
    SignApprovalPackageResponse,
    SubmitApprovalDecisionRequest,
    VerifyApprovalBundleRequest,
    VerifyApprovalBundleResponse,
    VerifyApprovalPackageRequest,
    VerifyDecisionReceiptRequest,
)
from api.remediation_service import (  # noqa: E402
    ApprovalConflictError,
    RemediationApiService,
    SigningKeyUnavailableError,
)
from api.service import ScenarioNotFoundError, TrinityApiService  # noqa: E402
from trinity import __version__ as ENGINE_VERSION  # noqa: E402
from trinity.connectors import (  # noqa: E402
    ArtifactNotFoundError,
    ConnectorError,
    ConnectorUnavailableError,
)
from trinity.domain._utils import utc_now  # noqa: E402
from trinity.engine.remediation_advisor import TargetEnvironment  # noqa: E402
from trinity.security import AttestationVerificationResult  # noqa: E402
from trinity.security.approval_signing import (  # noqa: E402
    ApprovalSignatureVerificationResult,
)

MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024  # 2 MiB (well under Vercel's 4.5 MiB cap)

logger = logging.getLogger("trinity.api")


def _error_json(
    status_code: int,
    code: str,
    message: str,
    *,
    request_id: str | None = None,
) -> JSONResponse:
    payload = ErrorResponse(error=ErrorDetail(code=code, message=message))
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
    }
    if request_id is not None:
        headers["X-Request-ID"] = request_id
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(mode="json"),
        headers=headers,
    )


def check_json_nesting_depth(raw_body: bytes, *, max_depth: int = MAX_JSON_NESTING_DEPTH) -> bool:
    """Iteratively verify JSON bracket/brace nesting does not exceed `max_depth`.

    Ignores brackets inside JSON string literals and handles backslash escapes.
    Runs in O(n) time without recursion so deeply nested DoS payloads cannot
    trigger `RecursionError` or serializer depth errors.
    """
    depth = 0
    in_string = False
    escaped = False

    for byte in raw_body:
        if in_string:
            if escaped:
                escaped = False
            elif byte == 0x5C:  # '\'
                escaped = True
            elif byte == 0x22:  # '"'
                in_string = False
            continue

        if byte == 0x22:  # '"'
            in_string = True
        elif byte in (0x7B, 0x5B):  # '{', '['
            depth += 1
            if depth > max_depth:
                return False
        elif byte in (0x7D, 0x5D) and depth > 0:  # '}', ']'
            depth -= 1

    return True


def _get_header_values(scope: Scope, target_name: bytes) -> list[bytes]:
    headers: list[tuple[bytes, bytes]] = scope.get("headers", ())
    return [value for name, value in headers if name.lower() == target_name]


class SecurityAndBodyLimitMiddleware:
    """Pure ASGI middleware enforcing framing, body size, JSON depth, and headers."""

    def __init__(
        self,
        app: ASGIApp,
        *,
        max_body_bytes: int = MAX_REQUEST_BODY_BYTES,
        max_json_depth: int = MAX_JSON_NESTING_DEPTH,
    ) -> None:
        self.app = app
        self._max_body_bytes = max_body_bytes
        self._max_json_depth = max_json_depth

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = uuid.uuid4().hex[:16]
        state = scope.setdefault("state", {})
        state["request_id"] = request_id
        path: str = scope.get("path", "")
        method: str = scope.get("method", "GET").upper()

        cl_values = _get_header_values(scope, b"content-length")
        te_values = _get_header_values(scope, b"transfer-encoding")

        # Reject ambiguous Content-Length + Transfer-Encoding framing (RFC 9112 §6.1).
        if cl_values and te_values:
            resp = _error_json(
                400,
                "ambiguous_framing",
                "Requests must not include both Content-Length and Transfer-Encoding headers.",
                request_id=request_id,
            )
            await resp(scope, receive, send)
            return

        if cl_values:
            if len(cl_values) > 1 and len(set(v.strip() for v in cl_values)) > 1:
                resp = _error_json(
                    400,
                    "invalid_content_length",
                    "Conflicting Content-Length headers.",
                    request_id=request_id,
                )
                await resp(scope, receive, send)
                return
            try:
                declared_size = int(cl_values[0].strip())
            except ValueError:
                resp = _error_json(
                    400,
                    "invalid_content_length",
                    "Invalid Content-Length header.",
                    request_id=request_id,
                )
                await resp(scope, receive, send)
                return
            if declared_size < 0:
                resp = _error_json(
                    400,
                    "invalid_content_length",
                    "Invalid Content-Length header.",
                    request_id=request_id,
                )
                await resp(scope, receive, send)
                return
            if declared_size > self._max_body_bytes:
                resp = _error_json(
                    413,
                    "payload_too_large",
                    f"Request body exceeds maximum limit of {self._max_body_bytes} bytes.",
                    request_id=request_id,
                )
                await resp(scope, receive, send)
                return

        replay_receive: Receive = receive
        if method in {"POST", "PUT", "PATCH"}:
            # Always enforce actual streamed byte count regardless of headers.
            chunks: list[bytes] = []
            total = 0
            while True:
                message: Message = await receive()
                if message["type"] == "http.disconnect":
                    return
                chunk = message.get("body", b"")
                total += len(chunk)
                if total > self._max_body_bytes:
                    resp = _error_json(
                        413,
                        "payload_too_large",
                        f"Request body exceeds maximum limit of {self._max_body_bytes} bytes.",
                        request_id=request_id,
                    )
                    await resp(scope, receive, send)
                    return
                if chunk:
                    chunks.append(chunk)
                if not message.get("more_body", False):
                    break

            body = b"".join(chunks)
            ct_values = _get_header_values(scope, b"content-type")
            is_json = any(b"json" in ct.lower() for ct in ct_values)
            if body and is_json and not check_json_nesting_depth(
                body, max_depth=self._max_json_depth
            ):
                resp = _error_json(
                    422,
                    "json_depth_exceeded",
                    f"JSON nesting depth exceeds maximum limit of {self._max_json_depth}.",
                    request_id=request_id,
                )
                await resp(scope, receive, send)
                return

            sent = False

            async def _replay_receive() -> Message:
                nonlocal sent
                if not sent:
                    sent = True
                    return {"type": "http.request", "body": body, "more_body": False}
                return {"type": "http.disconnect"}

            replay_receive = _replay_receive

        async def _send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                raw_headers = list(message.get("headers", []))
                existing = {name.lower() for name, _ in raw_headers}
                if b"x-content-type-options" not in existing:
                    raw_headers.append((b"x-content-type-options", b"nosniff"))
                if b"referrer-policy" not in existing:
                    raw_headers.append((b"referrer-policy", b"no-referrer"))
                if b"x-request-id" not in existing:
                    raw_headers.append((b"x-request-id", request_id.encode("ascii")))
                if path.startswith("/api/") and b"cache-control" not in existing:
                    raw_headers.append((b"cache-control", b"no-store"))
                message = {**message, "headers": raw_headers}
            await send(message)

        await self.app(scope, replay_receive, _send_with_headers)


def create_app(
    *,
    bundles_root: Path | None = None,
    prometheus_url: str | None = None,
    prometheus_connector: object | None = None,
    signer: object | None = None,
    approval_signer: object | None = None,
    clock: Callable[[], datetime] = utc_now,
) -> FastAPI:
    """Create and configure a stateless FastAPI application instance."""
    service = TrinityApiService(
        bundles_root=bundles_root,
        prometheus_url=prometheus_url,
        prometheus_connector=prometheus_connector,  # type: ignore[arg-type]
        signer=signer,  # type: ignore[arg-type]
    )
    remediation_service = RemediationApiService(
        service,
        approval_signer=approval_signer,  # type: ignore[arg-type]
        clock=clock,
    )

    application = FastAPI(
        title="TRINITY API",
        version=API_VERSION,
        description=(
            "Read-only FastAPI backend exposing the TRINITY v0.3.0 evidence-first "
            "incident investigation engine."
        ),
    )
    application.add_middleware(
        SecurityAndBodyLimitMiddleware,
        max_body_bytes=MAX_REQUEST_BODY_BYTES,
        max_json_depth=MAX_JSON_NESTING_DEPTH,
    )

    @application.exception_handler(ScenarioNotFoundError)
    async def handle_scenario_not_found(
        request: Request,
        _exc: ScenarioNotFoundError,
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return _error_json(
            404,
            "scenario_not_found",
            "Requested scenario was not found.",
            request_id=req_id,
        )

    @application.exception_handler(ArtifactNotFoundError)
    async def handle_artifact_not_found(
        request: Request,
        exc: ArtifactNotFoundError,
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return _error_json(
            404,
            "artifact_not_found",
            service.sanitize_error_message(str(exc)),
            request_id=req_id,
        )

    @application.exception_handler(ConnectorUnavailableError)
    async def handle_connector_unavailable(
        request: Request,
        exc: ConnectorUnavailableError,
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return _error_json(
            503,
            "connector_unavailable",
            service.sanitize_error_message(str(exc)),
            request_id=req_id,
        )

    @application.exception_handler(ConnectorError)
    async def handle_connector_error(
        request: Request,
        exc: ConnectorError,
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return _error_json(
            422,
            "bundle_error",
            service.sanitize_error_message(str(exc)),
            request_id=req_id,
        )

    @application.exception_handler(SigningKeyUnavailableError)
    async def handle_signing_key_unavailable(
        request: Request,
        exc: SigningKeyUnavailableError,
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return _error_json(
            503,
            "signing_key_unavailable",
            service.sanitize_error_message(str(exc)),
            request_id=req_id,
        )

    @application.exception_handler(ApprovalConflictError)
    async def handle_approval_conflict(
        request: Request,
        exc: ApprovalConflictError,
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return _error_json(
            409,
            exc.code,
            service.sanitize_error_message(exc.message),
            request_id=req_id,
        )

    @application.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        details: list[str] = []
        for err in exc.errors()[:5]:
            loc = ".".join(str(part) for part in err.get("loc", ()))
            msg = str(err.get("msg", "Invalid value"))
            details.append(f"{loc}: {msg}" if loc else msg)
        summary = "; ".join(details) if details else "Invalid request payload."
        return _error_json(
            422,
            "validation_error",
            service.sanitize_error_message(summary),
            request_id=req_id,
        )

    @application.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        req_id = getattr(request.state, "request_id", None)
        return _error_json(
            exc.status_code,
            "http_error",
            service.sanitize_error_message(str(exc.detail)),
            request_id=req_id,
        )

    @application.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        req_id = getattr(request.state, "request_id", uuid.uuid4().hex[:16])
        # Log only safe metadata — never request bodies, secrets, or evidence content.
        logger.error(
            "Unhandled API error request_id=%s method=%s path=%s error_type=%s",
            req_id,
            request.method,
            request.url.path,
            type(exc).__name__,
        )
        return _error_json(
            500,
            "internal_error",
            f"Internal server error (ref: {req_id}).",
            request_id=req_id,
        )

    @application.get("/api/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            engine_version=ENGINE_VERSION,
            api_version=API_VERSION,
        )

    @application.get("/api/scenarios", response_model=ScenarioListResponse, tags=["scenarios"])
    def list_scenarios() -> ScenarioListResponse:
        return ScenarioListResponse(scenarios=service.list_scenarios())

    @application.get(
        "/api/scenarios/{bundle_id}/manifest",
        response_model=ScenarioManifestResponse,
        tags=["scenarios"],
    )
    def get_scenario_manifest(bundle_id: str) -> ScenarioManifestResponse:
        return service.get_manifest(bundle_id)

    @application.post(
        "/api/investigate",
        response_model=InvestigateResponse,
        tags=["investigation"],
    )
    def investigate(payload: InvestigateRequest) -> InvestigateResponse:
        return service.investigate(
            scenario_id=payload.scenario_id,
            budget=payload.budget,
            random_seed=payload.random_seed,
        )

    @application.post(
        "/api/replay",
        response_model=ReplayResponse,
        tags=["replay"],
    )
    def replay(payload: ReplayRequest) -> ReplayResponse:
        return service.replay(trace=payload.trace, report=payload.report)

    @application.get("/api/live/status", response_model=LiveStatusResponse, tags=["live"])
    def live_status() -> LiveStatusResponse:
        return service.get_live_status()

    @application.post(
        "/api/investigate/live",
        response_model=LiveInvestigateResponse,
        tags=["live"],
    )
    def investigate_live(payload: LiveInvestigateRequest) -> LiveInvestigateResponse:
        return service.investigate_live(
            service=payload.service,
            lookback_minutes=payload.lookback_minutes,
            baseline_minutes=payload.baseline_minutes,
            budget=payload.budget,
            random_seed=payload.random_seed,
        )

    @application.post(
        "/api/investigate/evidence",
        response_model=LiveInvestigateResponse,
        tags=["live"],
    )
    def investigate_evidence(
        payload: CustomEvidenceInvestigateRequest,
    ) -> LiveInvestigateResponse:
        return service.investigate_custom_evidence(
            bundle_id=payload.bundle_id,
            signal=payload.signal,
            evidence_records=payload.evidence_records,
            budget=payload.budget,
            random_seed=payload.random_seed,
        )

    @application.post(
        "/api/verify-attestation",
        response_model=AttestationVerificationResult,
        tags=["replay"],
    )
    def verify_attestation(payload: VerifyAttestationRequest) -> AttestationVerificationResult:
        return service.verify_attestation(
            outcome=payload.outcome,
            attestation=payload.attestation,
            trusted_public_key_b64=payload.trusted_public_key_b64,
        )

    @application.get(
        "/api/remediation/status",
        response_model=RemediationStatusResponse,
        tags=["remediation"],
    )
    def remediation_status() -> RemediationStatusResponse:
        return remediation_service.get_status()

    @application.post(
        "/api/remediation/packages",
        response_model=ApprovalPackageResponse,
        tags=["remediation"],
    )
    def generate_approval_package(
        payload: GenerateApprovalPackageRequest,
    ) -> ApprovalPackageResponse:
        return remediation_service.generate_package_for_scenario(
            scenario_id=payload.scenario_id,
            target_environment=payload.target_environment,
            ttl_minutes=payload.ttl_minutes,
            budget=payload.budget,
            random_seed=payload.random_seed,
            sign=payload.sign,
        )

    @application.post(
        "/api/remediation/packages/from-outcome",
        response_model=ApprovalPackageResponse,
        tags=["remediation"],
    )
    def generate_approval_package_from_outcome(
        payload: GenerateFromOutcomeRequest,
    ) -> ApprovalPackageResponse:
        return remediation_service.generate_package_from_client_outcome(
            outcome=payload.outcome,
            target_environment=payload.target_environment,
            ttl_minutes=payload.ttl_minutes,
            sign=payload.sign,
        )

    @application.post(
        "/api/remediation/packages/sign",
        response_model=SignApprovalPackageResponse,
        tags=["remediation"],
    )
    def sign_approval_package(
        payload: SignApprovalPackageRequest,
    ) -> SignApprovalPackageResponse:
        return remediation_service.sign_package(
            package=payload.package,
            include_public_key=payload.include_public_key,
        )

    @application.post(
        "/api/remediation/packages/verify",
        response_model=ApprovalSignatureVerificationResult,
        tags=["remediation"],
    )
    def verify_approval_package(
        payload: VerifyApprovalPackageRequest,
    ) -> ApprovalSignatureVerificationResult:
        return remediation_service.verify_package(
            package=payload.package,
            signature=payload.signature,
            trusted_public_key_b64=payload.trusted_public_key_b64,
            trusted_public_keys_by_id=payload.trusted_public_keys_by_id,
            require_pinned_key=payload.require_pinned_key,
        )

    @application.get(
        "/api/remediation/packages/{scenario_id}",
        response_model=ApprovalPackageResponse,
        tags=["remediation"],
    )
    def get_approval_package(
        scenario_id: str,
        target_environment: TargetEnvironment = "unspecified",
        ttl_minutes: int = Query(default=60, ge=1, le=1440),
        random_seed: int = Query(default=0, ge=0, le=2_147_483_647),
    ) -> ApprovalPackageResponse:
        return remediation_service.generate_package_for_scenario(
            scenario_id=scenario_id,
            target_environment=target_environment,
            ttl_minutes=ttl_minutes,
            random_seed=random_seed,
            sign=False,
        )

    @application.get(
        "/api/remediation/packages/{scenario_id}/markdown",
        response_class=PlainTextResponse,
        tags=["remediation"],
    )
    def get_approval_package_markdown(
        scenario_id: str,
        target_environment: TargetEnvironment = "unspecified",
        ttl_minutes: int = Query(default=60, ge=1, le=1440),
        random_seed: int = Query(default=0, ge=0, le=2_147_483_647),
    ) -> PlainTextResponse:
        res = remediation_service.generate_package_for_scenario(
            scenario_id=scenario_id,
            target_environment=target_environment,
            ttl_minutes=ttl_minutes,
            random_seed=random_seed,
            sign=False,
        )
        return PlainTextResponse(
            content=res.markdown,
            media_type="text/markdown; charset=utf-8",
        )

    @application.post(
        "/api/remediation/decisions",
        response_model=ApprovalDecisionResponse,
        tags=["remediation"],
    )
    def submit_approval_decision(
        payload: SubmitApprovalDecisionRequest,
    ) -> ApprovalDecisionResponse:
        return remediation_service.submit_decision(
            package=payload.package,
            decision_request=payload.decision_request,
            require_signature=payload.require_signature,
            include_public_key=payload.include_public_key,
        )

    @application.post(
        "/api/remediation/decisions/verify",
        response_model=ApprovalSignatureVerificationResult,
        tags=["remediation"],
    )
    def verify_approval_decision(
        payload: VerifyDecisionReceiptRequest,
    ) -> ApprovalSignatureVerificationResult:
        return remediation_service.verify_decision(
            package=payload.package,
            decision=payload.decision,
            signature=payload.signature,
            trusted_public_key_b64=payload.trusted_public_key_b64,
            trusted_public_keys_by_id=payload.trusted_public_keys_by_id,
            require_pinned_key=payload.require_pinned_key,
        )

    @application.post(
        "/api/remediation/bundles/verify",
        response_model=VerifyApprovalBundleResponse,
        tags=["remediation"],
    )
    def verify_approval_bundle(
        payload: VerifyApprovalBundleRequest,
    ) -> VerifyApprovalBundleResponse:
        return remediation_service.verify_bundle(
            bundle=payload.bundle,
            package_signature=payload.package_signature,
            decision_signatures=payload.decision_signatures,
            trusted_public_key_b64=payload.trusted_public_key_b64,
            trusted_public_keys_by_id=payload.trusted_public_keys_by_id,
            require_pinned_key=payload.require_pinned_key,
        )

    return application


app = create_app()
