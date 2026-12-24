#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-}"
TOKEN="${DEMO_FAULT_TOKEN:-local-demo-fault-token}"

if [[ -z "$MODE" ]]; then
  echo "Usage: $0 <auth_spike|rate_limit_spike|infra_saturation|unknown_anomaly|clear_faults>"
  exit 1
fi

if [[ "$MODE" == "clear_faults" ]]; then
  curl -sf -X POST -H "X-Demo-Token: $TOKEN" "http://127.0.0.1:8080/admin/reset"
  echo ""
  echo "[TRACEFORGE live demo] Faults cleared; waiting 5s for Prometheus scrape..."
  sleep 5
  exit 0
fi

curl -sf -X POST -H "X-Demo-Token: $TOKEN" "http://127.0.0.1:8080/admin/fault?mode=${MODE}"
echo ""
echo "[TRACEFORGE live demo] Active fault '$MODE'. Generating requests & waiting for Prometheus scrape..."
for _ in $(seq 1 12); do
  curl -s -o /dev/null "http://127.0.0.1:8080/work" || true
  sleep 0.25
done
sleep 5
echo "[TRACEFORGE live demo] Ready to investigate via POST /api/investigate/live"
