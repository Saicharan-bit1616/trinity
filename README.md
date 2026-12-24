# TRINITY

**Evidence-First Autonomous Incident Investigation Framework**

Developed for the **Shaastra 2027 IITM FedEx SMART Center Hackathon**.

> **Status: Investigation Engine (`v0.3.0`)**
>
> **Implemented:** Typed domain contracts, append-only sealed evidence ledger, reproducible forensic traces, secret-redaction utilities, strictly read-only connector contracts, secure filesystem incident bundle reader, deterministic end-to-end investigation engine (detection, adaptive planning, competing hypotheses, causal timeline & blast radius, counterfactual verification, forensic replay), 7 synthetic demo bundles, and the `trinity` CLI.
>
> **Not implemented yet:** React frontend, LLM/Gemini reasoning layer, LangGraph orchestration, live production integrations (Prometheus/Loki/GitHub/Cloud APIs), and Level 2 remediation.

---

## Core Architecture

```text
trinity/
├── pyproject.toml                       # Python 3.12 package, CLI entry point, tooling config
├── .env.example                         # Safe environment variable placeholders
├── demo/
│   ├── generate_bundles.py              # Standalone synthetic fixture generator (separate from engine)
│   └── incident_bundles/                # 7 clearly labeled synthetic portable bundles
├── src/trinity/
│   ├── __init__.py                      # Public package exports (__version__ = "0.3.0")
│   ├── cli.py                           # `trinity investigate` CLI entry point
│   ├── domain/
│   │   ├── _utils.py                    # UTC validation & canonical JSON SHA-256 hashing
│   │   ├── models.py                    # IncidentSignal, Evidence, Hypothesis, InvestigationStep,
│   │   │                                # RootCauseDiagnosis, IncidentReport, Provenance
│   │   ├── ledger.py                    # Append-only, redacted, entry-sealed EvidenceLedger
│   │   ├── trace.py                     # InvestigationTrace, TraceEvent, ToolInvocationRecord, TraceRecorder
│   │   └── analysis.py                  # Detection, budget, action, timeline, blast-radius, counterfactual,
│   │                                    # replay, and InvestigationOutcome models
│   ├── security/
│   │   └── redaction.py                 # SecretRedactor & untrusted-data framing utilities
│   ├── connectors/
│   │   ├── base.py                      # Abstract strictly read-only ReadOnlyConnector interface
│   │   └── bundle.py                    # Abstract IncidentBundleConnector & BundleManifest models
│   ├── infrastructure/
│   │   └── filesystem_bundle.py         # Concrete read-only FilesystemIncidentBundleConnector
│   └── engine/
│       ├── signals.py                   # Generic evidence feature extractor (no scenario hardcoding)
│       ├── detector.py                  # Abnormal incident / false-alarm / insufficient-evidence detector
│       ├── hypotheses.py                # Competing hypothesis generation & transparent scoring
│       ├── planner.py                   # Adaptive info-gain/cost planner with hard budgets
│       ├── timeline.py                  # Causal timeline ordering & blast-radius assessment
│       ├── verification.py              # Counterfactual verification & falsification criteria
│       ├── replay.py                    # ForensicReplayer trace verification & reconstruction
│       ├── reporting.py                 # JSON and Markdown report formatters
│       └── runner.py                    # Integrated InvestigationEngine workflow
└── tests/                               # Unit, security-regression, integration, and E2E tests
```

---

## Investigation Workflow

1. **Load & validate bundle (read-only):** `FilesystemIncidentBundleConnector` validates `manifest.json` (RFC 8259 strict JSON), rejects traversal/absolute/Windows/UNC/dot/control-char paths, blocks escaping symlinks, enforces `BundleLimits`, and verifies artifact `size_bytes` and SHA-256 checksums before returning bytes.
2. **Untrusted ingestion & redaction:** All signals and artifacts are forced to `TrustLevel.UNTRUSTED`, stripped of control/bidi spoofing characters, redacted via `SecretRedactor`, and recorded in the append-only, sealed `EvidenceLedger`.
3. **Incident detection:** `IncidentDetector` classifies `confirmed_incident`, `possible_anomaly`, `no_incident_detected` (false alarm), or `insufficient_evidence` from observed features.
4. **Adaptive evidence-gathering loop:** `AdaptivePlanner` prioritizes the next highest information-gain/cost read-only artifact action based on unseen source categories and unresolved hypothesis gaps. It stops cleanly on `sufficient_evidence`, `no_incident_detected`, `no_more_actions`, `information_saturated`, or budget exhaustion (`max_steps`, `max_tool_calls`, `max_seconds`).
5. **Competing hypotheses:** `HypothesisEngine` maintains competing hypotheses across active failure domains (plus `unknown`), tracking strictly disjoint `supporting_evidence_ids`, `refuting_evidence_ids`, and `inconclusive_evidence_ids`.
6. **Counterfactual verification:** `CounterfactualVerifier` checks temporal precedence, contradictions, alternative-explanation margin, and multi-source corroboration (penalizing correlation-only or single-source claims) and emits explicit falsification criteria.
7. **Causal timeline & blast radius:** `TimelineBuilder` separates observed facts (`is_observed_fact=True`) from inferred causal links (`inferred=True`) and distinguishes directly affected, observed downstream, and potentially exposed components.
8. **Forensic replay:** `InvestigationEngine` records every step, selection rationale, tool invocation, hypothesis transition, termination reason, and resource usage in `InvestigationTrace`, and computes a canonical SHA-256 `reproducibility_digest`. `ForensicReplayer` independently verifies and reconstructs runs from recorded traces.

---

## Evidence & Confidence Methodology

- **No fabricated or dangling references:** `IncidentReport` enforces referential integrity across all cited evidence and hypothesis IDs; `EvidenceLedger` verifies content hashes and full-entry canonical seals.
- **Deterministic confidence bounds:** Hypotheses start from a conservative prior (`0.20`), gain bounded bonuses for independent source diversity, signal strength, and change-before-symptom precedence, and incur penalties for contradictions, missing discriminating sources, correlation-only changes, and failed counterfactual checks. Scores are capped in `[0.05, 0.92]`.
- **Honest diagnosis statuses:**
  - `confirmed_likely`: confidence `>= 0.72`, margin `>= 0.18`, non-empty supporting evidence, no failed counterfactual checks.
  - `probable`: confidence `>= 0.50`, margin `>= 0.10`, non-empty supporting evidence, no fatal contradictions.
  - `inconclusive`: competing explanations remain too close or verification failed.
  - `insufficient_evidence`: sparse telemetry, unknown domain, or confirmed false alarm (`no_incident_detected`).

---

## Synthetic Demo Scenarios

Generated independently by `demo/generate_bundles.py` (all data is **synthetic**; no bundle contains precomputed root-cause diagnoses):

| Bundle | Failure Class |
| --- | --- |
| `demo/incident_bundles/data_pipeline_failure` | Missing upstream partition & retry exhaustion in ETL DAG (also includes prompt-injection text in logs) |
| `demo/incident_bundles/schema_contract_mismatch` | Producer contract change renaming/retyping a required column |
| `demo/incident_bundles/sql_transformation_defect` | SQL join fanout causing duplicate keys & row-count inflation |
| `demo/incident_bundles/auth_permission_failure` | IAM scope removal causing HTTP 403 denials (includes synthetic secrets to verify redaction) |
| `demo/incident_bundles/api_dependency_rate_limit` | External API throttling (`HTTP 429`) & upstream circuit breaker open |
| `demo/incident_bundles/infra_config_degradation` | Config limit reduction causing `OOMKilled` and connection pool exhaustion |
| `demo/incident_bundles/ambiguous_insufficient_evidence` | Sparse, incomplete telemetry expected to return `insufficient_evidence` |

Regenerate synthetic bundles:

```bash
.venv/bin/python demo/generate_bundles.py
```

---

## Portable Incident Bundle Format

```text
<bundle_root>/
├── manifest.json          # Required RFC 8259 JSON matching BundleManifest
├── signal.json            # Optional IncidentSignal JSON (or declared with kind="signal")
├── logs/
├── metrics/
├── metadata/
├── config/
├── execution_history/
└── git/
```

Symlinks escaping the canonical bundle root are rejected (`BundlePathEscapeError`). Symlinks resolving to a regular file inside the canonical bundle root are permitted, recorded in `metadata["accessed_via_symlink"]` / `metadata["resolved_relative_path"]`, and verified against declared `size_bytes` and `sha256`.

---

## Installation & CLI Usage

Install in editable mode with dev dependencies:

```bash
.venv/bin/pip install -e ".[dev]"
```

Run an investigation (prints Markdown report and saves redacted trace under `./traces/`):

```bash
.venv/bin/trinity investigate demo/incident_bundles/auth_permission_failure
```

Write machine-readable JSON, Markdown report, and redacted forensic trace to a chosen directory (outside the bundle):

```bash
.venv/bin/trinity investigate demo/incident_bundles/sql_transformation_defect \
  --format json \
  --output-dir ./artifacts/sql-run
```

Enforce tighter budgets:

```bash
.venv/bin/trinity investigate demo/incident_bundles/data_pipeline_failure \
  --max-steps 4 \
  --max-tool-calls 5 \
  --max-seconds 5.0
```

Additional CLI flags:
- `--trace-dir PATH`: Directory for redacted forensic trace output when `--output-dir` is omitted (default: `./traces`). Refuses paths inside the source bundle directory.
- `--no-trace-file`: Skip writing the redacted forensic trace JSON file to disk (useful for dry runs or stdout-only piping).

Note on forensic replay: `ForensicReplayer` is currently available through the **Python API** (`from trinity.engine import ForensicReplayer`) and runs automatically inside `trinity investigate`; there is no standalone `trinity replay` CLI subcommand yet.

CLI exit codes:
- `0`: Completed with `confirmed_likely`, `probable`, or `no_incident_detected`.
- `2`: Completed honestly with `inconclusive` or `insufficient_evidence`.
- `1`: Bundle validation, integrity, replay, or runtime error.

### Level 1 Hackathon Demo

See the [Level 1 Demo Runbook](docs/LEVEL1_DEMO_RUNBOOK.md) for the three selected demonstration scenarios (`auth_permission_failure`, `data_pipeline_failure`, `ambiguous_insufficient_evidence`), exact commands, expected outputs, replay checks, and suggested live presentation sequence.

---

## Reproducibility

- **Semantic reproducibility:** Investigation decisions, detection status, diagnosis status, leading/competing hypotheses, supporting and refuting evidence IDs, confidence scores, step ordering, and termination reasons remain consistent across repeated runs on the same bundle.
- **Exact digest reproducibility:** Live CLI runs include wall-clock UTC timestamps and `time.monotonic()` execution durations (`duration_ms`, `elapsed_ms`), so `reproducibility_digest` can differ between separate CLI invocations. Fixed-clock deterministic digest equality is covered in unit tests for `EvidenceLedger` (`tests/test_ledger.py`) and `TraceRecorder` (`tests/test_trace.py`).

---

## Verification Commands

```bash
.venv/bin/pytest -q
.venv/bin/ruff check src tests
.venv/bin/mypy src tests
```

---

## Known Limitations

- **Deterministic heuristic engine (no LLM yet):** Signal extraction and hypothesis scoring rely on structured parsing, metric thresholds, and domain-pattern evidence extractors. Novel phrasing or deeply obfuscated multi-hop defects without recognizable indicators fall back honestly to `unknown` / `insufficient_evidence`.
- **Single-node local bundle input only:** Live connectors (Prometheus, Loki, GitHub, cloud APIs) are not implemented yet.
- **Forensic replay is API-only:** `ForensicReplayer` runs automatically during `trinity investigate` and can be invoked from Python, but there is no standalone `trinity replay` CLI subcommand yet.
- **No cryptographic prompt-injection guarantee:** Delimiter framing in `wrap_untrusted_data` is defense-in-depth only; security relies on zero shell/write tool access and deterministic execution.
- **Secret redaction is not complete PII protection:** Pattern- and key-based masking cannot catch arbitrary custom formats, encoded/split secrets, or general PII.
- **Non-UTF-8 binary artifacts rejected:** Artifacts must be valid UTF-8 text/JSON.
- **TOCTOU window on intermediate symlink swaps:** `O_NOFOLLOW` protects the final opened file; full race-free traversal requires OS-level `openat` + `RESOLVE_BENEATH` on Linux.
- **In-memory ledger seals only:** Tamper detection protects against in-process mutation and replayed snapshot tampering, not external signing or WORM storage.
- **No dependency lockfile yet:** `pyproject.toml` bounds `pydantic>=2.7,<3.0`.
