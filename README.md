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
  <img src="https://img.shields.io/badge/backend-177%20tests%20passed-211f1b?style=flat-square&labelColor=5c5850&color=3f6b4b" alt="177 Backend Tests Passed" />
  <img src="https://img.shields.io/badge/frontend-106%20tests%20passed-211f1b?style=flat-square&labelColor=5c5850&color=3f6b4b" alt="106 Frontend Tests Passed" />
  <img src="https://img.shields.io/badge/engine-deterministic%20(no%20LLM)-211f1b?style=flat-square&labelColor=5c5850&color=963f22" alt="Deterministic Engine" />
  <img src="https://img.shields.io/badge/attestation-Ed25519-211f1b?style=flat-square&labelColor=5c5850&color=b44e2b" alt="Ed25519 Attestation" />
</p>

<p>
  <a href="#live-demo">Live Demo</a> &middot;
  <a href="#quick-start">Quick Start</a> &middot;
  <a href="#architecture-and-investigation-workflow">Architecture</a> &middot;
  <a href="#level-2-remediation-and-human-approval-workflow">Level 2 Approval</a> &middot;
  <a href="#local-prometheus-live-demo">Prometheus Demo</a> &middot;
  <a href="#api-reference">API Reference</a> &middot;
  <a href="#verification-and-ed25519-attestation">Attestation</a> &middot;
  <a href="#limitations-and-future-scope">Limitations</a>
</p>

</div>

---

> **Product naming note:** The displayed web product identity is **TRACEFORGE**. The repository URL (`Saicharan-bit1616/trinity`), Python package (`src/trinity/`), CLI binary (`trinity`), and scenario identifiers retain the internal name `trinity` for backward compatibility.

## Live Demo

**Hosted deployment (Vercel Preview):** [https://trinity-rouge-six.vercel.app/?_vercel_share=eMvoSHiLHN7PRMKmVvXw1EylDTftuwAi](https://trinity-rouge-six.vercel.app/?_vercel_share=eMvoSHiLHN7PRMKmVvXw1EylDTftuwAi)

Open the live demo to explore TRACEFORGE's incident investigation workflow.

> **Deployment scope:** The link above is a **hosted single-origin Vercel deployment** running the React/Vite frontend and FastAPI + `trinity` investigation backend with all **seven reproducible offline incident bundles**. It does **not** connect to a local Prometheus instance (`GET /api/live/status` honestly reports `offline` with `fallback: "offline_bundles"`). To run live Prometheus scraping with controlled fault injection, follow [Local Prometheus Live Demo](#local-prometheus-live-demo). Level 2 remediation approval (`0918438`) is implemented on branch `vercel-preview` and has not yet been redeployed to the hosted preview URL.

---

## Project Overview

### The Problem

Incident triage routinely breaks down in three ways:
1. **Ungrounded root-cause guesses:** Alert fatigue pushes responders from correlation to a conclusion without citing verifiable evidence.
2. **Unsafe automation:** Giving autonomous tooling write access, shell execution, or blind trust in raw logs introduces mutation, secret-leakage, and prompt-injection risks.
3. **False certainty:** Analyzers rarely distinguish confirmed failures from healthy false alarms, competing explanations, or missing telemetry.

### The Solution

**TRACEFORGE** is a deterministic, strictly read-only, evidence-first incident investigation framework (Python 3.12 engine + CLI + FastAPI backend + React 19 web workspace). It replaces guesswork with an auditable pipeline:

- **Gathers evidence adaptively** under explicit step, tool-call, and wall-clock budgets.
- **Maintains competing hypotheses** with strictly disjoint supporting, refuting, and inconclusive evidence IDs.
- **Challenges its leading conclusion** with counterfactual checks (temporal precedence, contradictions, alternative margin, and multi-source corroboration).
- **Refuses to fabricate root causes:** Reports `inconclusive` or `insufficient_evidence` whenever evidence is sparse, contradictory, or unrecognized.
- **Separates observed facts from inferred links** on the causal timeline and blast-radius assessment.
- **Supports both portable incident bundles and generalized live evidence** (including a local read-only Prometheus connector) without coupling to predefined scenario IDs.
- **Signs complete outcomes with Ed25519** so tampering with diagnosis text, confidence, evidence metadata, or traces is cryptographically detectable.
- **Adds a non-executing Level 2 approval workflow** turning Level 1 findings into deterministic manual remediation proposals, risk & impact assessments, read-only validation plans, manual rollback steps, and optionally signed human decision receipts (`execution_enabled: false`).

### Key Differentiators

| Capability | How TRACEFORGE Implements It |
| --- | --- |
| **Zero-LLM deterministic engine** | Pure Python feature extraction, heuristic scoring, counterfactual checks, and bounded adaptive planning—reproducible with no external AI credentials required. |
| **Strictly read-only by construction** | `ReadOnlyConnector` rejects `read_only=False` subclasses at definition and call time; zero `subprocess`, `eval`, `exec`, or source-mutation tools exist in `src/trinity/` or `api/`. |
| **Evidence-first integrity** | Every non-null `root_cause_statement` is enforced to cite existing ledger `supporting_evidence_ids`. |
| **Honest uncertainty** | Bounded heuristic confidence (`[0.05, 0.92]`) and risk scores (`[0.05, 0.95]`) are disclosed as relative rankings—never calibrated probabilities. |
| **Untrusted data & redaction** | All ingested records are forced to `TrustLevel.UNTRUSTED` and passed through `SecretRedactor` before ledger or trace persistence. |
| **Cryptographic attestation** | `Ed25519ReportSigner` binds Level 1 outcomes; `Ed25519ApprovalSigner` binds domain-separated Level 2 packages and decision receipts—both honestly separated from unsigned trace replay (`report_fully_authenticated: false`). |
| **Non-executing human approval gate** | Level 2 emits `ApprovalPackage` and `ApprovalDecisionRecord` contracts enforcing `execution_enabled: false`, self-asserted reviewer transparency, and stateless limitation disclosures. |

---

## Quick Start

All commands below match the actual repository layout and require **Python 3.12+**, **uv** (or standard venv), and **Node.js / npm** for the frontend.

```bash
git clone https://github.com/Saicharan-bit1616/trinity.git
cd trinity

# 1. Install locked Python dependencies (including FastAPI, cryptography, httpx, dev tools)
uv sync --locked --extra api --extra dev --python 3.12

# 2. Install frontend dependencies from lockfile
npm --prefix frontend ci
```

### Run the CLI (Offline Bundle)

```bash
.venv/bin/trinity investigate demo/incident_bundles/auth_permission_failure
```

This prints a structured Markdown report, runs internal `ForensicReplayer` verification, and writes the redacted forensic trace JSON under `./traces/` (outside the source bundle). Use `--format json`, `--output-dir <path>`, or `--no-trace-file` as needed.

### Run the Full-Stack Web App Locally

```bash
# Terminal 1 — FastAPI backend (port 8000)
.venv/bin/uvicorn api.index:app --host 127.0.0.1 --port 8000

# Terminal 2 — React + Vite frontend (port 5173, proxies /api -> 127.0.0.1:8000)
npm --prefix frontend run dev -- --host 127.0.0.1
```

### Run Single-Origin Production Preview Locally

Matches the Vercel deployment entrypoint (`api.vercel_app:app`):

```bash
npm --prefix frontend run build
.venv/bin/uvicorn api.vercel_app:app --host 127.0.0.1 --port 8000
```

---

## Architecture and Investigation Workflow

### End-to-End System Architecture

```mermaid
flowchart TB
    subgraph Sources["Read-Only Data Sources (Untrusted)"]
        Bundles["7 Portable Incident Bundles\n(demo/incident_bundles/)"]
        Prom["Local Prometheus + demo-service\n(demo/live/ via Docker Compose)"]
        Custom["Custom Normalized Evidence\n(POST /api/investigate/evidence)"]
    end

    subgraph Connectors["Read-Only Connectors & Safety Gate"]
        FS["FilesystemIncidentBundleConnector\n(O_NOFOLLOW, SHA-256, BundleLimits)"]
        PromConn["PrometheusReadOnlyConnector\n(GET-only, allowlisted PromQL, SSRF-free)"]
        LiveConn["LiveEvidenceConnector\n(In-memory snapshot, forced UNTRUSTED)"]
    end

    subgraph Core["TRINITY Core Engine (src/trinity/)"]
        Redact["SecretRedactor & Untrusted Sanitizer"]
        Ledger["EvidenceLedger\n(Append-only, SHA-256 sealed)"]
        Loop["Adaptive Loop:\nsignals -> detector -> planner -> hypotheses"]
        Verify["CounterfactualVerifier &\nTimelineBuilder (Facts vs Inferred Links)"]
        Trace["TraceRecorder &\nForensicReplayer"]
        Signer["Ed25519ReportSigner\n(Full-outcome attestation)"]
    end

    subgraph Level2["Level 2 Non-Executing Approval Layer"]
        Advisor["RemediationAdvisor\n(Heuristic templates & risk)"]
        Builder["ApprovalPackageBuilder\n(Canonical SHA-256, execution_enabled=false)"]
        ApprSigner["Ed25519ApprovalSigner\n(Optional TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64)"]
    end

    subgraph Delivery["Delivery Surfaces"]
        CLI["trinity investigate CLI"]
        API["FastAPI Backend (api/index.py)\n& Single-Origin Wrapper (api/vercel_app.py)"]
        UI["React 19 + Vite Workspace\n(Workflow, metrics, evidence, replay, remediation)"]
    end

    Bundles --> FS
    Prom --> PromConn --> LiveConn
    Custom --> LiveConn
    FS --> Redact
    LiveConn --> Redact
    Redact --> Ledger --> Loop --> Verify --> Trace
    Verify --> Signer
    Trace --> Signer
    Verify --> Advisor --> Builder --> ApprSigner
    Trace --> CLI
    Signer --> API
    ApprSigner --> API
    Trace --> API
    API --> UI
```

### Adaptive Investigation Loop

```mermaid
flowchart TD
    Start["Ingest initiating signal\n(TrustLevel.UNTRUSTED)"] --> Extract["Extract features from EvidenceLedger"]
    Extract --> Detect["IncidentDetector.detect()\n(confirmed / possible / no_incident / insufficient)"]
    Detect --> Stop{"AdaptivePlanner.check_termination()\n(budgets, no_more_actions, sufficient_evidence)"}
    Stop -->|"Continue"| Select["Score remaining artifacts\n(info gain + novelty + hypothesis alignment) / cost"]
    Select --> Read["Read-only fetch, verify, redact &\nappend to EvidenceLedger"]
    Read --> ReEval["HypothesisEngine.evaluate()\nRe-score competing hypotheses & log transitions"]
    ReEval --> Extract
    Stop -->|"Stop"| CF["CounterfactualVerifier.verify()\n(temporal order, contradictions, margin, corroboration)"]
    CF --> TL["TimelineBuilder.build()\n(observed facts vs inferred links & blast radius)"]
    TL --> Diag["Build RootCauseDiagnosis\n(enforce evidence-ID citation invariant)"]
    Diag --> Out["Emit JSON/Markdown report, trace &\nEd25519 attestation (live/custom endpoints)"]
```

### Read-Only Safety Boundary

- **Connector contract:** `ReadOnlyConnector` blocks subclasses overriding `read_only=True` at definition and call time.
- **Bundle containment:** `FilesystemIncidentBundleConnector` rejects absolute paths, parent traversal (`..`), and escaping symlinks; opens regular files with `O_RDONLY | O_NOFOLLOW | O_CLOEXEC`; checks SHA-256 checksums and `BundleLimits` (`1 MiB` manifest, `10 MiB` per file, `100 MiB` total, `1,000` artifacts).
- **Prometheus safety:** `PrometheusReadOnlyConnector` connects only to server-configured `TRINITY_PROMETHEUS_URL` (no caller-supplied URLs, preventing SSRF), performs HTTP `GET` only to `/-/ready`, `/api/v1/query`, and `/api/v1/query_range`, enforces regex-validated `service` labels with allowlisted PromQL templates (no raw client PromQL), `4s` timeout, and `2 MiB` response cap.
- **HTTP/API hardening:** Pure ASGI middleware enforces RFC 9112 framing checks (rejecting conflicting `Content-Length` + `Transfer-Encoding`), `2 MiB` streamed body cap, iterative JSON nesting depth limit (`32`), sanitized errors stripping host paths and secrets, and headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Request-ID`, `Cache-Control: no-store` on `/api/*`).
- **No execution or mutation:** Zero `subprocess`, `eval`, `exec`, shell tools, or remediation actions exist in the engine or API.

### Evidence Provenance, Redaction, Hypotheses & Diagnosis

- **Provenance & trust classification:** Every `Evidence` record stores connector name, `SourceReference`, UTC timestamp, `read_only=True`, canonical `content_sha256`, redaction flags, and `TrustLevel.UNTRUSTED` (manifest trust claims are ignored).
- **Secret redaction:** `SecretRedactor` masks common credential patterns (PEM private keys, auth headers, URL credentials, cloud/API tokens including `sk-`, JWTs, sensitive JSON/KV fields) before entries are stored in `EvidenceLedger` or `InvestigationTrace`.
- **Competing hypotheses:** `HypothesisEngine` tracks six generic failure domains plus `unknown` with strictly disjoint `supporting_evidence_ids`, `refuting_evidence_ids`, and `inconclusive_evidence_ids`. Byte-identical duplicate content is deduplicated so repetition cannot inflate corroboration.
- **Heuristic confidence (not calibrated probability):** Scores are deterministic rankings bounded in `[0.05, 0.92]`. Thresholds map to `confirmed_likely` (`>= 0.72`, margin `>= 0.18`, zero failed counterfactual checks), `probable` (`>= 0.50`, margin `>= 0.10`), `inconclusive`, or `insufficient_evidence`.
- **Evidence-backed diagnosis invariant:** `IncidentReport` validates referential integrity across all cited IDs, and `InvestigationEngine` verifies at runtime that every non-null `root_cause_statement` cites at least one existing ledger evidence ID.

---

## Level 2 Remediation and Human Approval Workflow

Implemented in commit `0918438` on branch `vercel-preview`, Level 2 extends the completed Level 1 `InvestigationOutcome` into a **strictly non-executing** human review workflow available both through `/api/remediation/*` and in the React workspace at `/investigate/:scenarioId/remediation`.

```mermaid
flowchart LR
    Out["Level 1 InvestigationOutcome\n(diagnosis, trace, blast_radius)"] --> Adv["RemediationAdvisor\n(deterministic templates + risk)"]
    Adv --> Bld["ApprovalPackageBuilder\n(canonical SHA-256, TTL, trust)"]
    Bld --> Sig["Ed25519ApprovalSigner\n(optional; fail-closed if unset)"]
    Sig --> Gate["Human Approval Gate\n(/investigate/:scenarioId/remediation)"]
    Gate --> D1["approved_for_manual_change\n(blocked if ineligible or expired)"]
    Gate --> D2["rejected"]
    Gate --> D3["needs_more_evidence"]
    D1 --> Rec["Chained Decision Receipt\n+ JSON / Markdown Export\n(execution_enabled = false)"]
    D2 --> Rec
    D3 --> Rec
```

### What Level 2 Implements

- **Evidence-backed remediation proposals:** `RemediationAdvisor` maps the six failure domains (`auth_permission`, `api_dependency`, `infra_config`, `schema_contract`, `sql_transformation`, `data_pipeline`) to conservative deterministic templates without calling an LLM or copying raw untrusted log text. For `insufficient_evidence`, `inconclusive`, `no_incident_detected`, `unknown` domain, empty supporting evidence, or failed counterfactual checks, it emits read-only follow-up checks only and marks the package ineligible for mutating approval.
- **Risk assessment & impact analysis:** Computes a bounded heuristic risk score (`[0.05, 0.95]`) from diagnosis status, target environment (`staging`, `unspecified`, `production`), contradicting evidence, counterfactual warnings/failures, hypothesis margin, and downstream blast radius. Impact analysis reuses `outcome.blast_radius` directly without inventing outage metrics or percentages.
- **Proposed manual changes vs. read-only checks:** Every `RemediationAction` explicitly declares `read_only_action` (`false` for manual external changes, `true` for read-only verification/data-gathering checks) and cites existing `source_evidence_ids`.
- **Validation & rollback planning:** `ValidationPlan` contains strictly `read_only: true` post-change checks, observation windows, and success criteria. `RollbackPlan` lists preconditions, abort triggers, and manual reversal steps and explicitly states that **TRACEFORGE cannot execute rollback**.
- **Human approval gate:** Supports `approved_for_manual_change`, `rejected`, and `needs_more_evidence`. The workspace enforces two-step confirmation showing the exact `package_id` and `package_sha256`, requires reviewer name, role, rationale, and an explicit read-only acknowledgment, disables `approved_for_manual_change` on ineligible packages, disables submission on expired packages (`409 package_expired`), supports optional decision chaining, and exports real backend JSON packages, Markdown approval documents, decision receipts, and verification results.
- **Domain-separated Ed25519 signing & verification:** `Ed25519ApprovalSigner` reuses `Ed25519ReportSigner` primitives with separate `signature_kind` values (`approval_package` and `approval_decision_receipt`). Verifiers recompute `package_sha256` / `decision_sha256` before cryptographic checks and return one of five explicit states: `valid_caller_pinned`, `valid_embedded_untrusted_key`, `invalid_signature`, `missing_signature`, or `unknown_signing_key`.

### Safety Boundaries & Signing Configuration

- **No automatic remediation or execution:** `ApprovalPackage` and `ApprovalDecisionRecord` strictly enforce `execution_enabled: false` (via identity-checked `ExactFalse` validators). Approval records human sign-off for an external manual change workflow only; TRACEFORGE never executes proposed changes, shell commands, or rollbacks.
- **Untrusted client-supplied outcomes:** Packages built from allowlisted server-side scenarios run `ForensicReplayer` (`replay_verified_unsigned`). Client-supplied outcomes submitted to `POST /api/remediation/packages/from-outcome` are **always** marked `source_investigation_trust: "unverified_client_supplied"` and are never elevated to authenticated server investigations.
- **Self-asserted reviewer identity:** Because no SSO/OIDC/RBAC backend exists, every decision receipt records `approver_identity_trust: "self_asserted_demo_actor"` and `reviewer_identity_authenticated: false`. Even `valid_caller_pinned` proves possession of the pinned signing key—not human identity.
- **Stateless approval state:** No database or persistent store is used. Chained receipts verify sequence integrity inside a supplied bundle, but global single-decision enforcement is **not** provided (`single_decision_enforced: false`).
- **Heuristic scores:** Both Level 1 confidence scores (`[0.05, 0.92]`) and Level 2 risk scores (`[0.05, 0.95]`) are deterministic heuristic indicators, **not** calibrated probabilities.
- **Unsigned mode & optional `TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64`:** Level 2 uses its own optional base64-encoded 32-byte raw Ed25519 seed env var (`TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64`), distinct from Level 1's `TRINITY_SIGNING_PRIVATE_KEY_B64`. When unset, TRACEFORGE **never** silently generates a production signing identity:
  - `GET /api/remediation/status` reports `signing_configured: false`.
  - Unsigned package generation (`sign: false`) and decision submission (`require_signature: false`) succeed with explicit `signature_status: "missing_signature"`.
  - `POST /api/remediation/packages/sign` (and `sign: true` or `require_signature: true`) fail closed with HTTP `503 signing_key_unavailable`.
  - For local development/tests, use `Ed25519ApprovalSigner.create_ephemeral_dev_signer()`; for staging/production, inject the dedicated seed solely through your secret store and distribute only the public key out-of-band for caller pinning.

---

## Local Prometheus Live Demo

> **Important distinction:** Live Prometheus scraping runs **locally via Docker Compose** (`demo/live/`). The **hosted Vercel deployment** does **not** connect to a local Prometheus server and cleanly falls back to the seven offline demo bundles.

Prerequisites: Docker and Docker Compose (verified with Docker `29.10.2` and Compose `5.8.1`). No Loki, Grafana, or external cloud accounts are required.

```bash
# 1. Start instrumented demo-service (127.0.0.1:8080) and Prometheus v3.2.1 (127.0.0.1:9090)
./demo/live/start_demo.sh

# 2. Start FastAPI backend pointing at local Prometheus
TRINITY_PROMETHEUS_URL=http://127.0.0.1:9090 \
  .venv/bin/uvicorn api.index:app --host 127.0.0.1 --port 8000

# 3. Start Vite frontend (proxies /api -> 127.0.0.1:8000)
npm --prefix frontend run dev -- --host 127.0.0.1
```

Fault-injection controls live strictly inside `demo/live/demo_service.py`, bound to loopback (`127.0.0.1`), and protected by `X-Demo-Token` (`DEMO_FAULT_TOKEN`). They are never exposed through TRACEFORGE's backend.

### Repeatable Live Judge Sequence

```bash
# 1. Healthy baseline -> returns no_incident_detected / insufficient_evidence
curl -sS -X POST http://127.0.0.1:8000/api/investigate/live \
  -H "Content-Type: application/json" \
  -d '{"service":"orders-api","lookback_minutes":2,"baseline_minutes":5}'

# 2. Inject real auth spike (401/403 + demo_auth_failures_total increase)
./demo/live/inject_fault.sh auth_spike
# Then click "Run Live Investigation" on /scenarios (or re-run the curl above)

# 3. Optional additional fault modes
./demo/live/inject_fault.sh rate_limit_spike
./demo/live/inject_fault.sh infra_saturation

# 4. Inject unseen custom metric divergence -> insufficient_evidence (hyp-unknown)
./demo/live/inject_fault.sh unknown_anomaly

# 5. Reset fault state and recover
./demo/live/inject_fault.sh clear_faults

# 6. Tear down containers after demo
docker compose -f demo/live/docker-compose.yml down -v
```

**Fallback path:** When `TRINITY_PROMETHEUS_URL` is unset or unreachable, `GET /api/live/status` reports `configured: false` / `reachable: false` with `fallback: "offline_bundles"`, `POST /api/investigate/live` returns HTTP `503` (`connector_unavailable`), and all seven offline bundles remain fully functional.

---

## Verification and Ed25519 Attestation

TRACEFORGE explicitly distinguishes **unsigned replay consistency** from **cryptographic attestation**:

| Mechanism | What It Verifies | Honest Limitation |
| --- | --- | --- |
| **Unsigned Replay (`POST /api/replay`)** | `config_sha256`, `read_only=True` flags, `termination_reason`, `report.trace_id == trace.trace_id`, `report.reproducibility_digest == trace.compute_digest()`, trace evidence presence in report, and `ev.content_sha256`. | **`report_fully_authenticated` is always `false`.** Does **not** authenticate `diagnosis` narrative, `confidence`, `hypotheses`, or `evidence` summaries/metadata/provenance. Anyone modifying both files can recompute SHA-256. |
| **Ed25519 Attestation (`POST /api/verify-attestation`)** | Canonical SHA-256 bindings and Ed25519 signature over `signal`, full `diagnosis` (status, summary, `root_cause_statement`, `confidence`, evidence IDs), `hypotheses`, full `evidence` entries (summary, content, metadata, provenance, redaction flags), `counterfactuals`, `timeline`, `blast_radius`, `termination_reason`, and `trace_digest`. | Signature validity proves integrity under `key_id`. **An embedded public key alone does NOT establish signer identity** (`key_trust: "embedded_untrusted_key"`). Pin `trusted_public_key_b64` out-of-band to verify signer identity (`key_trust: "caller_pinned"`). Set `TRINITY_SIGNING_PRIVATE_KEY_B64` for persistent server signing keys; otherwise an ephemeral per-process keypair is generated (`ephemeral_local_key`). |
| **Level 2 Ed25519 Approval Signing (`POST /api/remediation/*/verify`)** | Domain-separated Ed25519 signatures over `ApprovalPackage` (`signature_kind: "approval_package"`) and `ApprovalDecisionRecord` (`signature_kind: "approval_decision_receipt"`), verifying `package_sha256` / `decision_sha256` first and reporting `valid_caller_pinned`, `valid_embedded_untrusted_key`, `invalid_signature`, `missing_signature`, or `unknown_signing_key`. | Uses separate optional `TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64` and **never** silently generates a production signing identity (fails closed with `503` on `/sign`). Even `valid_caller_pinned` proves key possession only—**not** human reviewer identity (`reviewer_identity_authenticated: false`, `single_decision_enforced: false`). |

---

## API Reference

All endpoints share the standard error envelope `{"error": {"code": "...", "message": "..."}}`.

### Level 1 Investigation, Live & Attestation Endpoints

| Method & Path | Purpose | Key Notes |
| --- | --- | --- |
| `GET /api/health` | Backend liveness check | Returns `status`, `engine_version`, `api_version` |
| `GET /api/scenarios` | Lists the 7 allowlisted offline bundles | Reads validated manifests only (no precomputed diagnoses) |
| `GET /api/scenarios/{bundle_id}/manifest` | Manifest preview for one scenario | Exposes zero host filesystem paths; `404` on unknown IDs |
| `POST /api/investigate` | Run `InvestigationEngine` on an offline bundle | Returns complete `InvestigationOutcome` + Markdown report |
| `POST /api/replay` | Replay and check trace consistency | Always returns `report_fully_authenticated: false` |
| `GET /api/live/status` | Server-configured Prometheus readiness | Reports `configured`, `reachable`, `fallback: "offline_bundles"` |
| `POST /api/investigate/live` | Live read-only Prometheus investigation | Validates `service` label; rejects arbitrary URLs/raw PromQL; returns Ed25519 attestation; `503` if unreachable |
| `POST /api/investigate/evidence` | Generalized investigation on custom evidence | Accepts `IncidentSignal` + up to `50` `ConnectorRecord` items (no scenario ID required); returns Ed25519 attestation |
| `POST /api/verify-attestation` | Verify Ed25519 attestation envelope | Checks signature + every canonical digest; reports `key_trust` honestly |

### Level 2 Remediation & Human Approval Endpoints

| Method & Path | Purpose | Key Notes |
| --- | --- | --- |
| `GET /api/remediation/status` | Safe Level 2 readiness & public-key info | Exposes `execution_enabled: false`, `read_only: true`, `stateless_mode: true`, `single_decision_enforced: false`, `signing_configured` (zero secrets) |
| `POST /api/remediation/packages` | Generate `ApprovalPackage` from allowlisted scenario | Replays trace server-side (`replay_verified_unsigned`); `sign: false` default (`503` if `sign: true` and key unset) |
| `POST /api/remediation/packages/from-outcome` | Build package from client-supplied outcome | **Always** forces `source_investigation_trust: "unverified_client_supplied"` |
| `GET /api/remediation/packages/{scenario_id}` | Retrieve unsigned package for allowlisted scenario | Accepts `target_environment`, `ttl_minutes`, `random_seed` query params; `404` on unknown IDs |
| `GET /api/remediation/packages/{scenario_id}/markdown` | Retrieve Markdown approval document | Returns `text/markdown; charset=utf-8` with read-only banner |
| `POST /api/remediation/packages/sign` | Sign a valid `ApprovalPackage` | Verifies digest first; fails closed with `503 signing_key_unavailable` if key unset |
| `POST /api/remediation/packages/verify` | Verify package + optional Ed25519 signature | Supports `trusted_public_key_b64`, `trusted_public_keys_by_id`, and `require_pinned_key` |
| `POST /api/remediation/decisions` | Record explicit human decision receipt | Supports `approved_for_manual_change`, `rejected`, `needs_more_evidence`; `409` on expired/mismatched/ineligible packages; unsigned if key unset (`503` if `require_signature: true`) |
| `POST /api/remediation/decisions/verify` | Verify decision receipt + binding to package | Checks digests, `package_sha256` binding, and Ed25519 signature |
| `POST /api/remediation/bundles/verify` | Verify `ApprovalPackageBundle` chain & audit log | Checks package signature, chained decision signatures, and audit event hashes |

---

## Seven Offline Demo Scenarios

Portable synthetic incident bundles under `demo/incident_bundles/` (generated independently by `demo/generate_bundles.py`; no bundle stores a precomputed diagnosis). See **[docs/LEVEL1_DEMO_RUNBOOK.md](docs/LEVEL1_DEMO_RUNBOOK.md)** for the guided walkthrough.

| Bundle ID | Failure Class | Detection | Diagnosis | Leading Hypothesis | Conf. |
| --- | --- | --- | --- | --- | :---: |
| `data_pipeline_failure` | Data pipeline failure *(+ embedded prompt injection)* | `confirmed_incident` | `confirmed_likely` | `hyp-data_pipeline` | `0.80` |
| `schema_contract_mismatch` | Schema / data contract mismatch | `confirmed_incident` | `confirmed_likely` | `hyp-schema_contract` | `0.92` |
| `sql_transformation_defect` | SQL join-fanout defect | `confirmed_incident` | `confirmed_likely` | `hyp-sql_transformation` | `0.92` |
| `auth_permission_failure` | IAM / permission denial *(+ synthetic secrets)* | `confirmed_incident` | `confirmed_likely` | `hyp-auth_permission` | `0.92` |
| `api_dependency_rate_limit` | External API throttling (`HTTP 429`) | `confirmed_incident` | `confirmed_likely` | `hyp-api_dependency` | `0.92` |
| `infra_config_degradation` | Config / resource saturation (`OOMKilled`) | `confirmed_incident` | `confirmed_likely` | `hyp-infra_config` | `0.92` |
| `ambiguous_insufficient_evidence` | Incomplete / ambiguous telemetry | `possible_anomaly` | `insufficient_evidence` | `hyp-unknown` | `0.31` |

---

## Technology Stack

Verified directly against [pyproject.toml](pyproject.toml), [uv.lock](uv.lock), [frontend/package.json](frontend/package.json), and [demo/live/docker-compose.yml](demo/live/docker-compose.yml):

| Layer | Technology | Role |
| --- | --- | --- |
| Core Engine & CLI | Python `3.12+`, Pydantic v2 (`>=2.7,<3.0`), Hatchling | Typed domain contracts, deterministic engine, `trinity` CLI |
| Crypto & HTTP | `cryptography` (`>=43,<49`), `httpx` (`>=0.27,<1.0`) | Ed25519 attestation signing/verification, read-only Prometheus client |
| Web API & Hosting | FastAPI (`>=0.168.4,<1.0`), Uvicorn (optional `api` extra) | REST API, security middleware, single-origin `app.frontend()` serving on Vercel |
| Frontend UI | React `19`, TypeScript `5.7`, Vite `6`, Tailwind CSS `4`, React Router `7` | Warm-paper workspace, draggable 14-node workflow canvas, evidence & replay UI |
| UI Motion & Graphics | `gsap`, `motion`, `framer-motion`, `lucide-react`, `@hugeicons/react`, WebGL2 | `StaggeredMenu`, `ContextMeter`, `FloatingLines`, `TargetCursor`, Markdown rendering (`react-markdown`, `remark-gfm`) |
| Live Observability Demo | Docker Compose, `prom/prometheus:v3.2.1`, Python stdlib demo service | Loopback-only local live metrics scraping and token-gated fault injection |
| Quality Tooling | `pytest`, `ruff`, `mypy` (`strict = true`), `vitest`, `eslint`, `uv` | Automated testing, linting, strict typing, lockfile verification |

---

## Repository Structure

```text
trinity/
├── pyproject.toml                       # Package metadata, runtime deps, [tool.vercel] entrypoint
├── uv.lock                              # Locked Python 3.12 dependencies
├── .python-version                      # 3.12
├── vercel.json                          # Single-origin FastAPI preset + Vite buildCommand + excludeFiles
├── api/
│   ├── index.py                         # FastAPI routes (Level 1 + Level 2), middleware, error handlers
│   ├── models.py                        # Pydantic v2 Level 1 API contracts (offline, live, attestation)
│   ├── remediation_models.py            # Pydantic v2 Level 2 remediation & approval API contracts
│   ├── service.py                       # Stateless adapter over Level 1 engine, connectors & signer
│   ├── remediation_service.py           # Stateless adapter over Level 2 advisor, builder, signing & decisions
│   ├── vercel_app.py                    # Single-origin ASGI entrypoint (app.frontend + /api guard)
│   └── requirements.txt                 # Aligned deployment requirements mirror
├── src/trinity/
│   ├── cli.py                           # `trinity investigate` CLI
│   ├── connectors/                      # ReadOnlyConnector & IncidentBundleConnector ABCs
│   ├── domain/                          # Level 1 models, EvidenceLedger, TraceRecorder, analysis, remediation contracts
│   ├── engine/                          # Level 1 pipeline + remediation_advisor, approval_package_builder, approval_renderer
│   ├── infrastructure/                  # filesystem_bundle, live_snapshot_connector, prometheus_connector
│   └── security/                        # redaction, signing (Ed25519ReportSigner), approval_signing (Ed25519ApprovalSigner)
├── demo/
│   ├── generate_bundles.py              # Synthetic offline bundle generator
│   ├── incident_bundles/                # 7 portable synthetic incident bundles
│   └── live/                            # Docker Compose demo_service + Prometheus + fault/startup scripts
├── docs/
│   └── LEVEL1_DEMO_RUNBOOK.md           # Guided offline demo runbook
├── frontend/                            # React 19 + TypeScript + Vite workspace UI (incl. RemediationTab)
└── tests/                               # Engine, security, bundle, API, live, Prometheus, Ed25519 & Level 2 tests
```

---

## Testing and Validation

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

Verified on branch `vercel-preview` (`0918438`):
- `uv lock --check`: `Resolved 33 packages in 6ms`
- `.venv/bin/pytest -q`: **`177 passed, 1 warning in 4.57s`** (`StarletteDeprecationWarning`)
- `.venv/bin/ruff check` *(13 Level 2 & signing files)*: **`All checks passed!`**
- `.venv/bin/mypy` *(13 Level 2 & signing files)*: **`Success: no issues found in 13 source files`**
- `npm --prefix frontend run typecheck` & `lint`: **passed** (exit code `0`)
- `npm --prefix frontend run test`: **`18 passed (18)` files, `106 passed (106)` tests**
- `npm --prefix frontend run build`: **`✓ built in 3.64s`**
- Live API E2E audit (`uvicorn :8000` signed + `:8001` unsigned + Vite proxy `:5173`): **`13/13` checks passed** (all 7 Level 1 scenarios, evidence grounding, signature verification matrix, all 3 human decisions, ineligible/expired gates, `503` unsigned fail-closed, untrusted client outcomes, read-only snapshot across all 38 bundle files).
- Headless Chromium CDP verification (`375px`, `768px`, `1366px`, `1920px`): zero horizontal overflow, zero console/page/network errors, 3 chained decisions, pinned & embedded verification, and 4 real downloads verified secret-free.
- Earlier Docker E2E on `560e091` (`demo/live/`): Verified `baseline` (`no_incident_detected`), `auth_spike` (`confirmed_incident` → `hyp-auth_permission`), Ed25519 valid + tamper detection (`diagnosis_sha256 mismatch`), `unknown_anomaly` (`insufficient_evidence` → `hyp-unknown`), and `clear_faults` recovery against real Prometheus `v3.2.1`.

---

## Limitations and Future Scope

### Current Limitations
- **No LLM reasoning:** Both the Level 1 investigation engine and Level 2 `RemediationAdvisor` are fully deterministic and rule/template-based; novel wording without matching signatures falls back to `unknown` / `insufficient_evidence`.
- **No automatic remediation or execution:** TRACEFORGE is strictly read-only. Level 2 generates proposals and records explicit human sign-off (`execution_enabled: false`)—it never executes remediation, shell commands, or rollbacks. (The standalone `/remediation` route remains an architecture preview; the active Level 2 workflow lives inside `/investigate/:scenarioId/remediation`.)
- **Self-asserted reviewer identity:** No SSO/OIDC/RBAC backend exists; all decision receipts record `approver_identity_trust: "self_asserted_demo_actor"` and `reviewer_identity_authenticated: false`.
- **Stateless approval storage:** No database backs the approval gate. Chained decision receipts verify linkage within a supplied bundle, but global single-decision enforcement across sessions is not provided (`single_decision_enforced: false`).
- **Untrusted client-supplied outcomes:** Packages built via `POST /api/remediation/packages/from-outcome` are always marked `unverified_client_supplied`.
- **Hosted deployment scope:** The current Vercel preview URL serves the 7 portable offline bundles and does not connect to a local Prometheus server; Level 2 (`0918438`) is committed on `vercel-preview` and not yet redeployed there.
- **Heuristic scores:** Confidence scores (`[0.05, 0.92]`) and risk scores (`[0.05, 0.95]`) are deterministic evidentiary/risk rankings, not statistically calibrated probabilities.
- **Signer key trust:** Ed25519 verification proves integrity under the signing key; embedded public keys alone do not authenticate signer identity without out-of-band key pinning. Level 1 generates ephemeral per-process keys unless `TRINITY_SIGNING_PRIVATE_KEY_B64` is set; Level 2 refuses to silently generate production signing identities and operates in explicit unsigned mode (`missing_signature`, HTTP `503` on `/sign`) unless `TRINITY_APPROVAL_SIGNING_PRIVATE_KEY_B64` is configured.
- **Rolling Prometheus window:** Injecting `unknown_anomaly` shortly after `auth_spike` within a short `lookback_minutes` window still includes prior `401` counter increases in Prometheus queries (diagnosis still honestly returns `insufficient_evidence` when evidence conflicts).
- **Redaction boundary:** Pattern- and key-based redaction is defense-in-depth and cannot guarantee detection of arbitrary custom secret formats or encoded credentials.

### Planned Future Scope
- Persistent append-only approval store providing global single-decision enforcement and cross-session audit history.
- Authenticated reviewer identity (SSO/OIDC/RBAC) and hardware-backed KMS/HSM key management.
- In-UI bundle-chain verification (`POST /api/remediation/bundles/verify`) and live/custom remediation workflows backed by pinned Level 1 attestations.
- Optional LLM-assisted hypothesis synthesis under strict untrusted-input isolation and citation verification.
- Live read-only connectors beyond Prometheus (logs, traces, Git, and cloud APIs) and a standalone `trinity replay` CLI subcommand.

---

## License

No `LICENSE` file is currently present in this repository. Usage, redistribution, and licensing terms remain unspecified until explicitly added by the project maintainers.

<div align="center">
  <sub>TRACEFORGE (internal package: <code>trinity v0.3.0</code>) &middot; Shaastra 2027 IITM FedEx SMART Center Hackathon</sub>
</div>
