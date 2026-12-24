"""Minimal instrumented demo service exposing real Prometheus metrics and fault injection.

Runs strictly locally via Docker Compose (`demo/live/docker-compose.yml`).
Zero external dependencies — Python 3.12 stdlib only.
"""

from __future__ import annotations

import hmac
import json
import os
import threading
import time
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

SERVICE_NAME = os.environ.get("DEMO_SERVICE_NAME", "orders-api")
SERVICE_VERSION = os.environ.get("DEMO_SERVICE_VERSION", "1.4.0")
FAULT_TOKEN = os.environ.get("DEMO_FAULT_TOKEN", "local-demo-fault-token")
PORT = int(os.environ.get("DEMO_SERVICE_PORT", "8080"))

VALID_MODES = frozenset(
    {"none", "auth_spike", "rate_limit_spike", "infra_saturation", "unknown_anomaly"}
)


class MetricsState:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.fault_mode = "none"
        self.config_changed = False
        self.config_change_ts = ""
        self.config_change_summary = ""
        self.http_requests: dict[str, int] = {
            "200": 0,
            "401": 0,
            "403": 0,
            "429": 0,
            "503": 0,
        }
        self.auth_failures = 0
        self.upstream_rate_limits = 0
        self.custom_anomalies = 0
        self.memory_ratio = 0.38
        self.conn_pool_ratio = 0.27

    def record_work(self) -> tuple[int, dict[str, object]]:
        with self._lock:
            mode = self.fault_mode
            if mode == "auth_spike":
                self.http_requests["401"] += 1
                self.auth_failures += 1
                return 401, {"status": "unauthorized", "fault_mode": mode}
            if mode == "rate_limit_spike":
                self.http_requests["429"] += 1
                self.upstream_rate_limits += 1
                return 429, {"status": "rate_limited", "fault_mode": mode}
            if mode == "infra_saturation":
                self.http_requests["503"] += 1
                self.memory_ratio = 0.94
                self.conn_pool_ratio = 0.96
                return 503, {"status": "overloaded", "fault_mode": mode}
            if mode == "unknown_anomaly":
                self.http_requests["200"] += 1
                self.custom_anomalies += 1
                return 200, {"status": "ok_with_novel_anomaly", "fault_mode": mode}
            self.http_requests["200"] += 1
            return 200, {"status": "ok", "fault_mode": "none"}

    def set_fault(self, mode: str) -> None:
        if mode not in VALID_MODES:
            raise ValueError(f"Unsupported fault mode: {mode}")
        now_iso = datetime.now(tz=UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        with self._lock:
            self.fault_mode = mode
            if mode == "none":
                self.config_changed = False
                self.config_change_ts = ""
                self.config_change_summary = ""
                self.memory_ratio = 0.38
                self.conn_pool_ratio = 0.27
            elif mode == "auth_spike":
                self.config_changed = True
                self.config_change_ts = now_iso
                self.config_change_summary = (
                    "iam_policy updated token_issuer role key rotation mismatch"
                )
            elif mode == "rate_limit_spike":
                self.config_changed = True
                self.config_change_ts = now_iso
                self.config_change_summary = "upstream rate_limit_remaining quota_used exhausted"
            elif mode == "infra_saturation":
                self.config_changed = True
                self.config_change_ts = now_iso
                self.config_change_summary = "memory_limit pool_size config changed"
                self.memory_ratio = 0.94
                self.conn_pool_ratio = 0.96
            elif mode == "unknown_anomaly":
                self.config_changed = False
                self.config_change_ts = ""
                self.config_change_summary = ""

    def render_prometheus(self) -> str:
        with self._lock:
            lines = [
                "# HELP demo_http_requests_total Total HTTP requests handled by demo service.",
                "# TYPE demo_http_requests_total counter",
            ]
            for status, count in sorted(self.http_requests.items()):
                lines.append(
                    f'demo_http_requests_total{{service="{SERVICE_NAME}",status="{status}"}} {count}'
                )
            lines.extend(
                [
                    "# HELP demo_auth_failures_total Authentication/authorization failures.",
                    "# TYPE demo_auth_failures_total counter",
                    f'demo_auth_failures_total{{service="{SERVICE_NAME}"}} {self.auth_failures}',
                    "# HELP demo_upstream_rate_limit_total Upstream throttling/429 events.",
                    "# TYPE demo_upstream_rate_limit_total counter",
                    f'demo_upstream_rate_limit_total{{service="{SERVICE_NAME}"}} '
                    f"{self.upstream_rate_limits}",
                    "# HELP demo_memory_utilization_ratio Memory utilization ratio (0-1).",
                    "# TYPE demo_memory_utilization_ratio gauge",
                    f'demo_memory_utilization_ratio{{service="{SERVICE_NAME}"}} '
                    f"{self.memory_ratio:.2f}",
                    "# HELP demo_connection_pool_used_ratio Connection pool usage ratio (0-1).",
                    "# TYPE demo_connection_pool_used_ratio gauge",
                    f'demo_connection_pool_used_ratio{{service="{SERVICE_NAME}"}} '
                    f"{self.conn_pool_ratio:.2f}",
                    "# HELP demo_custom_anomaly_events_total Unclassified custom divergence events.",
                    "# TYPE demo_custom_anomaly_events_total counter",
                    f'demo_custom_anomaly_events_total{{service="{SERVICE_NAME}"}} '
                    f"{self.custom_anomalies}",
                    "# HELP demo_service_info Runtime info and config-change metadata.",
                    "# TYPE demo_service_info gauge",
                    (
                        f'demo_service_info{{service="{SERVICE_NAME}",'
                        f'version="{SERVICE_VERSION}",'
                        f'config_changed="{str(self.config_changed).lower()}",'
                        f'config_change_ts="{self.config_change_ts}",'
                        f'config_change_summary="{self.config_change_summary}",'
                        f'fault_mode="{self.fault_mode}"}} 1'
                    ),
                ]
            )
        return "\n".join(lines) + "\n"


STATE = MetricsState()


def _background_traffic() -> None:
    while True:
        STATE.record_work()
        time.sleep(0.5)


class DemoHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def _send_json(self, code: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _is_authorized(self) -> bool:
        provided = self.headers.get("X-Demo-Token", "")
        return hmac.compare_digest(provided, FAULT_TOKEN)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self._send_json(200, {"status": "ok", "service": SERVICE_NAME})
            return
        if parsed.path == "/work":
            code, payload = STATE.record_work()
            self._send_json(code, payload)
            return
        if parsed.path == "/metrics":
            body = STATE.render_prometheus().encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self._send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path not in {"/admin/fault", "/admin/reset"}:
            self._send_json(404, {"error": "not_found"})
            return
        if not self._is_authorized():
            self._send_json(403, {"error": "forbidden"})
            return
        if parsed.path == "/admin/reset":
            STATE.set_fault("none")
            self._send_json(200, {"fault_mode": "none", "status": "reset"})
            return
        qs = parse_qs(parsed.query)
        mode = (qs.get("mode") or [""])[0]
        try:
            STATE.set_fault(mode)
        except ValueError as exc:
            self._send_json(400, {"error": str(exc), "valid_modes": sorted(VALID_MODES)})
            return
        # Generate an immediate burst of real requests so Prometheus detects the fault quickly.
        for _ in range(10):
            STATE.record_work()
        self._send_json(200, {"fault_mode": mode, "status": "active"})


def main() -> None:
    worker = threading.Thread(target=_background_traffic, daemon=True)
    worker.start()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), DemoHandler)
    server.serve_forever()


if __name__ == "__main__":
    main()
