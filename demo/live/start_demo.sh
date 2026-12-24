#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export DEMO_FAULT_TOKEN="${DEMO_FAULT_TOKEN:-local-demo-fault-token}"

echo "[TRACEFORGE live demo] Starting demo-service and Prometheus..."
docker compose -f "$SCRIPT_DIR/docker-compose.yml" up -d --build

echo -n "[TRACEFORGE live demo] Waiting for demo-service (/health)..."
for _ in $(seq 1 30); do
  if curl -sf http://127.0.0.1:8080/health >/dev/null 2>&1; then
    echo " ready."
    break
  fi
  sleep 1
done

echo -n "[TRACEFORGE live demo] Waiting for Prometheus (/-/ready)..."
for _ in $(seq 1 30); do
  if curl -sf http://127.0.0.1:9090/-/ready >/dev/null 2>&1; then
    echo " ready."
    break
  fi
  sleep 1
done

echo "[TRACEFORGE live demo] Warming baseline traffic (~8s)..."
for _ in $(seq 1 10); do
  curl -sf http://127.0.0.1:8080/work >/dev/null 2>&1 || true
  sleep 0.4
done
sleep 4

echo ""
echo "Live demo stack is ready:"
echo "  demo-service : http://127.0.0.1:8080/metrics"
echo "  Prometheus   : http://127.0.0.1:9090"
echo ""
echo "Run TRACEFORGE API with:"
echo "  TRINITY_PROMETHEUS_URL=http://127.0.0.1:9090 .venv/bin/uvicorn api.index:app --host 127.0.0.1 --port 8000"
echo ""
echo "Inject faults with:"
echo "  ./demo/live/inject_fault.sh auth_spike|rate_limit_spike|infra_saturation|unknown_anomaly|clear_faults"
