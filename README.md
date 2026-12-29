<div align="center">

# TRACEFORGE

### Evidence-First Autonomous Incident Investigation Framework

**Don't guess. Investigate. Prove.**

Built for the **Shaastra 2027 · IITM FedEx SMART Center Hackathon**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Open%20TRACEFORGE-b44e2b?style=for-the-badge)](https://trinity-68v99gi9z-teamhydera.vercel.app/)
![Release](https://img.shields.io/badge/release-v0.3.0-211f1b?style=for-the-badge)
![Python](https://img.shields.io/badge/python-3.12%2B-3f6b4b?style=for-the-badge)
![Frontend](https://img.shields.io/badge/frontend-React%2019%20%2B%20Vite-963f22?style=for-the-badge)
![Safety](https://img.shields.io/badge/investigation-read--only-3f6b4b?style=for-the-badge)

[Live Demo](https://trinity-68v99gi9z-teamhydera.vercel.app/) · [Quickstart](#quickstart) · [Live Prometheus Demo](#live-prometheus-demo) · [API Reference](#api-reference) · [Attestation](#cryptographic-attestation) · [Limitations](#honest-limitations)

</div>

---

> **Naming:** The web product is branded **TRACEFORGE**. The repository, Python package (`src/trinity/`), CLI command (`trinity`), and some API identifiers retain the original internal name for compatibility.

## Live Demo

**[Open the public TRACEFORGE demo](https://trinity-68v99gi9z-teamhydera.vercel.app/)**

Open the live demo to explore TRACEFORGE's incident investigation workflow. This is the tested public share URL; use it rather than older deployment-specific links that may require Vercel team access.

The hosted application runs the seven synthetic offline incident bundles. The Prometheus-backed live integration is demonstrated separately using the local Docker Compose environment; the hosted deployment does not connect to a local Prometheus instance.

## The problem

An alert tells an operator that something looks wrong. It rarely explains **what failed, where it failed, why it may have failed, and which evidence supports that conclusion**.

TRACEFORGE turns an abnormal signal into a structured, inspectable investigation. It collects provenance-backed evidence, evaluates competing hypotheses, records its reasoning trace, and produces an evidence-linked diagnosis — while remaining read-only.

## What TRACEFORGE does

1. **Observe and detect.** Accepts an incident signal from a portable incident bundle, custom evidence, or a server-configured Prometheus connector.
2. **Collect evidence.** Normalizes alerts, logs, metrics, configuration and Git records into a provenance-aware evidence ledger. Inputs are treated as untrusted data.
3. **Investigate.** Uses an adaptive, evidence-gathering workflow to test competing hypotheses and identify evidence gaps or contradictions.
4. **Diagnose.** Produces a root-cause assessment with supporting evidence references, a heuristic confidence score, timeline and blast-radius information. Unsupported conclusions are rejected; insufficient evidence is reported honestly.
5. **Verify.** Records a replayable trace and supports Ed25519 attestation over the full semantic investigation report.

The current engine is deterministic and evidence-driven; it does **not** rely on an LLM to invent a diagnosis. Level 2 remediation recommendations are also deterministic and template-based. Confidence and risk values are heuristic rankings, not calibrated probabilities.

## Architecture at a glance

```mermaid
flowchart LR
    A[Abnormal signal] --> B[Read-only connectors]
    B --> C[Evidence ledger]
    C --> D[Adaptive investigation planner]
    D --> E[Hypothesis generation]
    E --> F[Evidence and counterfactual checks]
    F -->|More evidence needed| D
    F --> G[Root-cause diagnosis]
    G --> H[Trace and report]
    H --> I[Ed25519 attestation]
    style A fill:#f5e8df,stroke:#b44e2b,color:#211f1b
    style G fill:#e7efe8,stroke:#3f6b4b,color:#211f1b
```

All investigation connectors are read-only. TRACEFORGE does not apply fixes or mutate the systems it investigates.

## Live application

**[Open the deployed TRACEFORGE application](https://trinity-68v99gi9z-teamhydera.vercel.app/)**

The hosted application runs the portable offline scenario bundles. The Prometheus-backed live integration is demonstrated separately using a local Docker Compose environment; the local Prometheus service is not exposed to the Vercel deployment.

## Quickstart

### Requirements

- Python 3.12+
- Node.js and npm
- `uv` for Python dependency management

### Run the full application locally

```bash
# Python dependencies
uv sync --locked --extra api --extra dev --python 3.12

# Frontend dependencies
npm --prefix frontend ci

# Build the frontend
npm --prefix frontend run build

# Start the single-origin FastAPI application
.venv/bin/uvicorn api.vercel_app:app --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000`.

### Run an offline CLI investigation

```bash
.venv/bin/trinity investigate demo/incident_bundles/auth_permission_failure
```

## Live Prometheus demo

This reproducible local demo runs an instrumented service and Prometheus. It requires Docker and Docker Compose. No Grafana, Loki, or external cloud account is required.

```bash
# 1. Start the demo service and Prometheus
./demo/live/start_demo.sh

# 2. Start the API with the local Prometheus endpoint
TRINITY_PROMETHEUS_URL=http://127.0.0.1:9090 \
  .venv/bin/uvicorn api.index:app --host 127.0.0.1 --port 8000

# 3. Start the frontend in another terminal
npm --prefix frontend run dev -- --host 127.0.0.1
```

### Repeatable fault-injection walkthrough

```bash
# Healthy baseline
curl -sS -X POST http://127.0.0.1:8000/api/investigate/live \
  -H "Content-Type: application/json" \
  -d '{"service":"orders-api","lookback_minutes":2,"baseline_minutes":5}'

# Trigger a real authentication failure spike
./demo/live/inject_fault.sh auth_spike

# Other supported faults
./demo/live/inject_fault.sh rate_limit_spike
./demo/live/inject_fault.sh infra_saturation

# Unknown metric anomaly: expected to preserve uncertainty
./demo/live/inject_fault.sh unknown_anomaly

# Reset the demo
./demo/live/inject_fault.sh clear_faults
docker compose -f demo/live/docker-compose.yml down -v
```

The Prometheus connector is strictly GET-only. It uses server-configured `TRINITY_PROMETHEUS_URL`, allowlisted PromQL templates, validated service labels, a four-second timeout and a response-size cap. Callers cannot supply arbitrary URLs or raw PromQL.

When Prometheus is unset or unreachable (as on the hosted Vercel demo), `GET /api/live/status` reports the connector state and the offline scenario bundles remain available. The live investigation endpoint returns `503 connector_unavailable` when no live connector is reachable.

## Investigation workflow

The web workspace exposes the investigation as inspectable stages:

- **Incident detection** — records the incoming signal and severity.
- **Evidence collection** — gathers and normalizes source records.
- **Hypothesis generation** — proposes competing explanations.
- **Hypothesis testing** — evaluates supporting, refuting and inconclusive evidence.
- **Root-cause diagnosis** — links claims to evidence IDs and records uncertainty.
- **Forensic replay** — exposes the recorded trace and integrity checks.

The interface also provides evidence coverage, metric comparisons, investigation progress, diagnosis and impact views. The hosted demo includes the implemented Level 2 remediation and human-approval workflow: evidence-backed proposals, risk and impact assessment, read-only validation plans, manual rollback guidance, and cryptographically verifiable decision receipts. The workflow stops at human approval; it never executes remediation.

## Level 2 remediation and human approval

The hosted application includes the Level 2 workflow from branch `vercel-preview` (latest frontend polish: `2144d65`). It creates evidence-backed remediation approval packages, assesses heuristic risk and impact, provides read-only validation checks and manual rollback guidance, and records human decisions with optional Ed25519 signatures. It is a **non-executing approval gate**: `execution_enabled` remains `false`; no changes are applied to investigated systems. Reviewer identity is self-asserted, approval state is stateless, and heuristic scores are not calibrated probabilities. See the [`vercel-preview` branch](https://github.com/Saicharan-bit1616/trinity/tree/vercel-preview) for the implementation.

## API reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | API and engine health |
| `GET` | `/api/scenarios` | Lists the seven offline demo bundles |
| `GET` | `/api/scenarios/{bundle_id}/manifest` | Validated scenario manifest |
| `POST` | `/api/investigate` | Investigates an allowlisted offline scenario |
| `POST` | `/api/replay` | Replays and checks trace consistency |
| `GET` | `/api/live/status` | Reports Prometheus connector status |
| `POST` | `/api/investigate/live` | Runs a read-only Prometheus investigation |
| `POST` | `/api/investigate/evidence` | Investigates caller-supplied normalized evidence |
| `POST` | `/api/verify-attestation` | Verifies an Ed25519 report attestation |
| `GET` | `/api/remediation/status` | Reports Level 2 signing readiness |
| `POST` | `/api/remediation/packages` | Builds a remediation approval package |
| `POST` | `/api/remediation/packages/from-outcome` | Builds a package from an explicitly unverified client outcome |
| `POST` | `/api/remediation/packages/sign` | Signs an approval package |
| `POST` | `/api/remediation/packages/verify` | Verifies an approval package signature |
| `POST` | `/api/remediation/decisions` | Records a human approval decision and receipt |
| `POST` | `/api/remediation/decisions/verify` | Verifies a decision receipt |

The API applies request-body and JSON-depth limits, framing checks, and security headers. See `api/` and `docs/` for implementation details.

## Seven offline demo scenarios

| Scenario | Failure class | Expected diagnosis |
|---|---|---|
| `data_pipeline_failure` | Data pipeline failure / prompt injection test | `confirmed_likely` |
| `schema_contract_mismatch` | Schema or contract mismatch | `confirmed_likely` |
| `sql_transformation_defect` | SQL join-fanout defect | `confirmed_likely` |
| `auth_permission_failure` | IAM / permission denial | `confirmed_likely` |
| `api_dependency_rate_limit` | External API throttling (HTTP 429) | `confirmed_likely` |
| `infra_config_degradation` | Configuration / resource saturation | `confirmed_likely` |
| `ambiguous_insufficient_evidence` | Incomplete or ambiguous telemetry | `insufficient_evidence` |

See [`docs/LEVEL1_DEMO_RUNBOOK.md`](docs/LEVEL1_DEMO_RUNBOOK.md) for a guided offline walkthrough.

## Cryptographic attestation

TRACEFORGE distinguishes trace replay from full-report authentication.

| Mechanism | What it establishes | Important limitation |
|---|---|---|
| Unsigned replay (`POST /api/replay`) | Trace consistency checks, configuration digest, read-only marker, termination reason and evidence integrity fields | It does **not** authenticate the full diagnosis report; `report_fully_authenticated` remains `false`. |
| Ed25519 attestation | Signature and canonical digests bind the signal, diagnosis, hypotheses, evidence ledger, counterfactuals, timeline, blast radius, termination reason and trace digest | A valid signature establishes integrity under a key. Signer identity requires independently pinning the trusted public key. |

Set `TRINITY_SIGNING_PRIVATE_KEY_B64` to a base64-encoded 32-byte Ed25519 seed for a persistent server key. If unset, the application generates an ephemeral local keypair. An embedded public key alone is not proof of signer identity.

## Repository structure

```text
trinity/
├── api/                    # FastAPI routes, models, services and Vercel entrypoint
├── src/trinity/
│   ├── connectors/         # Read-only connector abstractions
│   ├── domain/             # Evidence ledger, models and trace contracts
│   ├── engine/             # Detection, planning, hypotheses, diagnosis and replay
│   ├── infrastructure/     # Bundle, live snapshot and Prometheus connectors
│   └── security/           # Redaction and Ed25519 signing
├── demo/
│   ├── incident_bundles/   # Seven portable synthetic scenarios
│   └── live/               # Docker Compose, Prometheus and fault-injection scripts
├── frontend/               # React, TypeScript, Vite and Tailwind workspace
├── tests/                  # Engine, API, security, live and frontend tests
├── docs/                   # Design notes and demo runbooks
├── pyproject.toml
├── uv.lock
└── vercel.json
```

## Testing and validation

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

Latest recorded validation for this release:

- **Python:** 134 tests passed (one Starlette deprecation warning).
- **Ruff:** all checks passed.
- **Mypy:** no issues in 33 source files.
- **Frontend:** 103 tests passed across 17 test files; typecheck, lint and production build passed.
- **Live Docker E2E:** baseline, authentication spike, unknown anomaly, recovery, valid attestation and tamper detection were exercised against Prometheus v3.2.1.

## Vercel deployment

The project uses the Vercel FastAPI preset and a single-origin ASGI application:

- `vercel.json` defines the deployment build.
- `api/vercel_app.py` serves the built frontend and API from one origin.
- Keep `main` as the Production Branch. Pushes to the configured production branch create Production deployments; other branches can be deployed as Preview deployments.
- Do not set `TRINITY_PROMETHEUS_URL` on Vercel unless the Prometheus service is intentionally reachable from the deployment environment. The local demo Prometheus instance is not publicly exposed.
- `TRINITY_SIGNING_PRIVATE_KEY_B64` is optional; configure a securely managed persistent key if stable server signing identity is required.

The current hosted demo is available at **[trinity-me7k31o7k-teamhydera.vercel.app](https://trinity-68v99gi9z-teamhydera.vercel.app/)**.

## Honest limitations

- The seven bundled incidents are synthetic demonstration data, not production incident telemetry.
- Heuristic confidence scores are deterministic rankings, not calibrated probabilities.
- The Prometheus integration is a local, read-only prototype connector; no production third-party observability provider is configured in the hosted demo.
- Secret redaction uses pattern/key-based defense in depth and cannot guarantee detection of every custom secret format.
- Ed25519 proves report integrity under the signing key; signer identity requires out-of-band public-key pinning.
- Level 2 remediation planning and human approval packages are implemented in the hosted demo. Remediation execution is intentionally not implemented; TRACEFORGE remains read-only.
- No `LICENSE` file is currently present in this repository.

---

<div align="center">
<sub>TRACEFORGE · internal package: trinity v0.3.0 · Shaastra 2027 IITM FedEx SMART Center Hackathon</sub>
</div>
