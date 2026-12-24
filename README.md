<div align="center">

<h1>TRACEFORGE</h1>

<h3>Evidence-First Autonomous Incident Investigation Framework</h3>

<p><strong>Don't guess. Investigate. Prove.</strong></p>

<p>
  <em>Built for the Shaastra 2027 IITM FedEx SMART Center Hackathon</em>
</p>

<p>
  <img src="https://img.shields.io/badge/release-v0.3.0-211f1b?style=for-the-badge&labelColor=5c5850&color=b44e2b" alt="Release v0.3.0" />
  <img src="https://img.shields.io/badge/python-3.12%2B-211f1b?style=for-the-badge&labelColor=5c5850&color=3f6b4b" alt="Python 3.12+" />
  <img src="https://img.shields.io/badge/frontend-React%2019%20%2B%20Vite-211f1b?style=for-the-badge&labelColor=5c5850&color=963f22" alt="React 19 + Vite" />
  <img src="https://img.shields.io/badge/mode-read--only-211f1b?style=for-the-badge&labelColor=5c5850&color=3f6b4b" alt="Read-Only Mode" />
</p>

<p>
  <a href="#quickstart">Quickstart</a> &middot;
  <a href="#live-prometheus-demo">Live Prometheus Demo</a> &middot;
  <a href="#api-reference">API Reference</a> &middot;
  <a href="#cryptographic-attestation-vs-replay">Verification & Signing</a> &middot;
  <a href="#vercel-deployment">Vercel Deployment</a>
</p>

</div>

---

> **Naming note:** The displayed web product identity is **TRACEFORGE**. The repository URL, Python package (`src/trinity/`), CLI binary (`trinity`), and scenario IDs retain the original internal identifier `trinity` for backward compatibility.

## Overview

TRACEFORGE replaces guesswork during incident triage with an **auditable, strictly read-only, evidence-first investigation pipeline**:

1. **Genuine live observability (Prometheus):** Connects read-only to a server-configured Prometheus instance, compares recent vs baseline windows using allowlisted PromQL templates (no raw client PromQL, no SSRF URLs), and normalizes scraped metrics into untrusted, provenance-backed evidence records.
2. **Generalized investigation (no scenario-ID coupling):** Investigates both the **7 portable offline incident bundles** and **arbitrary unseen live/custom evidence** without requiring a predefined scenario ID. Unknown anomalies are preserved with exact metric/component summaries and honestly return `insufficient_evidence` when causation cannot be justified.
3. **Evidence-backed root-cause claims & counterfactual checks:** Enforces referential integrity across every diagnosis, hypothesis, and step. A non-null `root_cause_statement` is rejected if `supporting_evidence_ids` is empty or references missing ledger entries.
4. **Full-report Ed25519 attestation:** Signs the entire semantic outcome (signal, diagnosis, root-cause claim, confidence, supporting/contradicting evidence IDs, full evidence ledger entries including summaries/metadata/provenance, hypotheses, counterfactual checks, timeline, blast radius, and trace digest) with **Ed25519**.
5. **Interactive warm-paper web workspace:** React 19 + TypeScript + Vite frontend featuring the 14-node draggable investigation workflow canvas, `ContextMeter` real-budget breakdown, `StaggeredMenu`, `FloatingLines` hero shader, `TargetCursor`, and full-stack FastAPI single-origin hosting.

---

## Live Prometheus Demo

Requires Docker and Docker Compose (tested with Docker `29.10.2` and Compose `5.8.1`). No Loki, Grafana, or external cloud accounts are required.

```bash
# 1. Start the instrumented demo service (127.0.0.1:8080) and Prometheus (127.0.0.1:9090)
./demo/live/start_demo.sh

# 2. Start the TRACEFORGE FastAPI backend pointing at Prometheus
TRINITY_PROMETHEUS_URL=http://127.0.0.1:9090 \
  .venv/bin/uvicorn api.index:app --host 127.0.0.1 --port 8000

# 3. Start the Vite frontend (proxies /api -> 127.0.0.1:8000)
npm --prefix frontend run dev -- --host 127.0.0.1
```

### Repeatable Judge Demo Sequence

```bash
# Baseline (healthy) -> returns no_incident_detected / insufficient_evidence
curl -sS -X POST http://127.0.0.1:8000/api/investigate/live \
  -H "Content-Type: application/json" \
  -d '{"service":"orders-api","lookback_minutes":2,"baseline_minutes":5}'

# Inject real auth failure spike (401/403 + auth_failure counter)
./demo/live/inject_fault.sh auth_spike

# Inject rate-limit or infra saturation faults
./demo/live/inject_fault.sh rate_limit_spike
./demo/live/inject_fault.sh infra_saturation

# Inject an unseen custom metric divergence -> returns insufficient_evidence (hyp-unknown)
./demo/live/inject_fault.sh unknown_anomaly

# Recover / reset all fault toggles
./demo/live/inject_fault.sh clear_faults

# Stop containers after the demo
docker compose -f demo/live/docker-compose.yml down -v
```

**Fallback path:** When `TRINITY_PROMETHEUS_URL` is unset or unreachable (e.g., on Vercel Preview without a reachable Prometheus server), `GET /api/live/status` reports `configured: false` / `reachable: false` with `fallback: "offline_bundles"`, `POST /api/investigate/live` returns HTTP `503 connector_unavailable`, and all seven portable offline demo bundles remain fully interactive.

---

## Quickstart (Local Full Stack & CLI)

```bash
# Python 3.12+ dependencies (locked via uv.lock)
uv sync --locked --extra api --extra dev --python 3.12

# Frontend dependencies
npm --prefix frontend ci

# CLI investigation over an offline bundle
.venv/bin/trinity investigate demo/incident_bundles/auth_permission_failure

# Single-origin production preview (FastAPI serves built frontend/dist + /api/*)
npm --prefix frontend run build
.venv/bin/uvicorn api.vercel_app:app --host 127.0.0.1 --port 8000
```

---

## API Reference

All endpoints run read-only with a `2 MiB` body cap, JSON nesting depth cap (`32`), RFC 9112 framing checks, and security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Request-ID`, `Cache-Control: no-store` on `/api/*`).

| Method & Path | Purpose |
| --- | --- |
| `GET /api/health` | Liveness check returning `status`, `engine_version`, `api_version` |
| `GET /api/scenarios` | Lists the 7 allowlisted offline demo bundles (no precomputed diagnoses) |
| `GET /api/scenarios/{bundle_id}/manifest` | Returns validated manifest metadata without host filesystem paths |
| `POST /api/investigate` | Runs `InvestigationEngine` on one of the 7 allowlisted offline scenarios |
| `POST /api/replay` | Replays and checks trace consistency (`report_fully_authenticated` is always `false` for unsigned replay) |
| `GET /api/live/status` | Reports whether server-configured Prometheus is reachable (`fallback: "offline_bundles"`) |
| `POST /api/investigate/live` | Scrapes server-configured Prometheus read-only (no arbitrary URL or raw PromQL accepted), runs investigation, returns Ed25519 attestation |
| `POST /api/investigate/evidence` | Generalized investigation over caller-supplied `IncidentSignal` + normalized `ConnectorRecord` items (max 50 records) |
| `POST /api/verify-attestation` | Verifies Ed25519 signature and all canonical semantic digests over an outcome |

---

## Cryptographic Attestation vs Replay

| Mechanism | What it verifies | Limitation |
| --- | --- | --- |
| **Unsigned Replay (`POST /api/replay`)** | `config_sha256`, `read_only=True`, `termination_reason`, `trace_id`, `reproducibility_digest`, evidence presence, and `ev.content_sha256` | **`report_fully_authenticated: false`**. Does not authenticate `diagnosis` narrative, `confidence`, `hypotheses`, `ev.summary`/`metadata`/`provenance`. Anyone editing both trace and report can recompute SHA-256. |
| **Ed25519 Attestation (`POST /api/verify-attestation`)** | Cryptographic signature + canonical SHA-256 bindings over `signal`, full `diagnosis` (incl. `root_cause_statement`, `confidence`, evidence IDs), `hypotheses`, full `evidence` ledger entries, `counterfactuals`, `timeline`, `blast_radius`, `termination_reason`, and `trace_digest` | Signature validity proves integrity under `key_id`. **Signer identity trust** requires pinning `trusted_public_key_b64` out-of-band (`key_trust: "caller_pinned"`). Unpinned keys report `embedded_untrusted_key`. Set `TRINITY_SIGNING_PRIVATE_KEY_B64` for persistent server signing keys; otherwise an ephemeral per-process keypair is generated (`ephemeral_local_key`). |

---

## Seven Offline Demo Scenarios

| Bundle ID | Failure Class | Detection | Diagnosis | Leading Hypothesis | Conf. |
| --- | --- | --- | --- | --- | :---: |
| `data_pipeline_failure` | Data pipeline failure *(+ prompt injection)* | `confirmed_incident` | `confirmed_likely` | `hyp-data_pipeline` | `0.80` |
| `schema_contract_mismatch` | Schema / contract mismatch | `confirmed_incident` | `confirmed_likely` | `hyp-schema_contract` | `0.92` |
| `sql_transformation_defect` | SQL join-fanout defect | `confirmed_incident` | `confirmed_likely` | `hyp-sql_transformation` | `0.92` |
| `auth_permission_failure` | IAM / permission denial *(+ synthetic secrets)* | `confirmed_incident` | `confirmed_likely` | `hyp-auth_permission` | `0.92` |
| `api_dependency_rate_limit` | External API throttling (`HTTP 429`) | `confirmed_incident` | `confirmed_likely` | `hyp-api_dependency` | `0.92` |
| `infra_config_degradation` | Config / resource saturation (`OOMKilled`) | `confirmed_incident` | `confirmed_likely` | `hyp-infra_config` | `0.92` |
| `ambiguous_insufficient_evidence` | Incomplete / ambiguous telemetry | `possible_anomaly` | `insufficient_evidence` | `hyp-unknown` | `0.31` |

See **[docs/LEVEL1_DEMO_RUNBOOK.md](docs/LEVEL1_DEMO_RUNBOOK.md)** for the guided offline walkthrough.

---

## Repository Structure

```text
trinity/
├── pyproject.toml                       # Python 3.12 packaging, [tool.vercel] entrypoint, deps
├── uv.lock                              # Locked Python dependencies (incl. fastapi 0.168.4, cryptography)
├── .python-version                      # 3.12
├── vercel.json                          # Single-origin FastAPI preset + Vite buildCommand + excludeFiles
├── api/
│   ├── index.py                         # FastAPI routes, security/body-limit middleware, error handlers
│   ├── models.py                        # Pydantic v2 API contracts (offline, live, attestation)
│   ├── service.py                       # Stateless adapter over InvestigationEngine & connectors
│   ├── vercel_app.py                    # Single-origin ASGI entrypoint (app.frontend + /api guard)
│   └── requirements.txt                 # Aligned deployment requirements mirror
├── src/trinity/
│   ├── connectors/                      # Abstract ReadOnlyConnector & IncidentBundleConnector
│   ├── domain/                          # Models, EvidenceLedger, TraceRecorder, analysis contracts
│   ├── engine/                          # signals, detector, hypotheses, planner, timeline, verification, replay, reporting, runner
│   ├── infrastructure/                  # filesystem_bundle, live_snapshot_connector, prometheus_connector
│   └── security/                        # redaction, signing (Ed25519ReportSigner)
├── demo/
│   ├── incident_bundles/                # 7 portable synthetic incident bundles
│   └── live/                            # Docker Compose demo_service + Prometheus + fault/startup scripts
├── frontend/                            # React 19 + TypeScript + Vite + Tailwind v4 workspace UI
└── tests/                               # Engine, security, bundle, API, live, Prometheus & Ed25519 tests
```

---

## Vercel Deployment

Single-origin deployment uses the GA Vercel FastAPI preset (`vercel.json` + `[tool.vercel] entrypoint = "api.vercel_app:app"`):

1. Import `https://github.com/Saicharan-bit1616/trinity` in Vercel with **`main`** set as Production Branch.
2. Deploy branch **`vercel-preview`** first as a **Preview** deployment.
3. `vercel.json` builds `frontend/dist` (`npm --prefix frontend ci && npm --prefix frontend run build`) and serves both the SPA and `/api/*` through `api/vercel_app.py` (with `_ApiNotFoundGuardMiddleware` ensuring unknown `/api/*` routes return JSON `404`).
4. Optional server env vars: `TRINITY_PROMETHEUS_URL` (for live Prometheus; omit on cloud previews to use the offline bundles cleanly) and `TRINITY_SIGNING_PRIVATE_KEY_B64` (32-byte raw Ed25519 seed, base64-encoded).

---

## Testing & Validation

```bash
# Python
uv lock --check
.venv/bin/pytest -q
.venv/bin/ruff check src api tests
.venv/bin/mypy src api

# Frontend
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run test
npm --prefix frontend run build
```

Verified results:
- **Python (`pytest`):** `134 passed, 1 warning` (`StarletteDeprecationWarning`)
- **Lint (`ruff check src api tests`):** `All checks passed!`
- **Typecheck (`mypy src api`, strict):** `Success: no issues found in 33 source files`
- **Frontend (`vitest` / `tsc` / `eslint` / `vite build`):** `17 passed (17)` files, `103 passed (103)` tests; clean typecheck, lint, and production build (`2.66s`)
- **Live Docker E2E (`demo/live/`):** Verified `baseline` (`no_incident_detected`), `auth_spike` (`confirmed_incident` → `hyp-auth_permission`), Ed25519 valid + tamper detection (`diagnosis_sha256 mismatch`), `unknown_anomaly` (`insufficient_evidence` → `hyp-unknown`), and `clear_faults` recovery against real Prometheus `v3.2.1`.

---

## Honest Limitations & License

- Heuristic confidence scores (`[0.05, 0.92]`) are deterministic rankings, not calibrated probabilities.
- Level 2 remediation execution and human-approval gates remain planned; TRACEFORGE is strictly read-only.
- Secret redaction is pattern/key-based defense-in-depth and cannot guarantee detection of arbitrary custom secret formats.
- Ed25519 attestation proves integrity under the signing key; trusted signer identity requires out-of-band public-key pinning.
- No `LICENSE` file is currently present in this repository.

<div align="center">
  <sub>TRACEFORGE (internal package: <code>trinity v0.3.0</code>) &middot; Shaastra 2027 IITM FedEx SMART Center Hackathon</sub>
</div>
