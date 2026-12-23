"""Thin single-origin ASGI entrypoint serving the built React SPA alongside TRINITY API.

This wrapper keeps `api/index.py` and its middleware completely untouched while
mounting `frontend/dist` through FastAPI's built-in `app.frontend()` helper.

Run locally after building the frontend (`npm --prefix frontend run build`):
    .venv/bin/uvicorn api.vercel_app:app --port 8000
"""

from __future__ import annotations

import sys
import uuid
from pathlib import Path

# Ensure both the repository root (`api.*`) and `src/` (`trinity.*`) are
# importable in environments that do not run an editable install.
_REPO_ROOT = Path(__file__).resolve().parent.parent
_SRC_DIR = _REPO_ROOT / "src"
for _entry in (_REPO_ROOT, _SRC_DIR):
    _entry_str = str(_entry)
    if _entry.is_dir() and _entry_str not in sys.path:
        sys.path.insert(0, _entry_str)

from fastapi import FastAPI  # noqa: E402
from starlette.routing import Match  # noqa: E402
from starlette.types import ASGIApp, Receive, Scope, Send  # noqa: E402

from api.index import _error_json, create_app  # noqa: E402

FRONTEND_DIST_DIR = _REPO_ROOT / "frontend" / "dist"


class _ApiNotFoundGuardMiddleware:
    """Return JSON 404 for unknown `/api` paths even on browser `Accept: text/html` requests.

    FastAPI's `app.frontend(..., fallback="index.html")` falls back to `index.html`
    for unmatched GET/HEAD HTML navigation requests. Checking only the pre-frontend
    API route snapshot preserves normal 405 responses for wrong methods on real
    `/api/*` routes while ensuring unknown `/api/*` paths never return SPA HTML.
    """

    def __init__(self, app: ASGIApp, *, api_routes: tuple[object, ...]) -> None:
        self._app = app
        self._api_routes = api_routes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope.get("method") in ("GET", "HEAD"):
            path: str = scope.get("path", "")
            if path == "/api" or path.startswith("/api/"):
                matched = False
                for route in self._api_routes:
                    matches_fn = getattr(route, "matches", None)
                    if callable(matches_fn):
                        match_state, _ = matches_fn(scope)
                        if match_state in (Match.FULL, Match.PARTIAL):
                            matched = True
                            break
                if not matched:
                    response = _error_json(
                        404,
                        "http_error",
                        "Not Found",
                        request_id=uuid.uuid4().hex[:16],
                    )
                    await response(scope, receive, send)
                    return

        await self._app(scope, receive, send)


def create_single_origin_app(frontend_dir: Path | None = None) -> FastAPI:
    """Create a FastAPI instance serving the API and (if built) the React SPA."""
    dist_dir = frontend_dir if frontend_dir is not None else FRONTEND_DIST_DIR
    application = create_app()
    api_routes = tuple(application.routes)

    if dist_dir.is_dir():
        application.frontend("/", directory=dist_dir, fallback="index.html")
        application.add_middleware(_ApiNotFoundGuardMiddleware, api_routes=api_routes)

    return application


app: FastAPI = create_single_origin_app()
