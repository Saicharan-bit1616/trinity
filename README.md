# TRINITY

**Evidence-First Autonomous Incident Investigation Framework**

Developed for the **Shaastra 2027 IITM FedEx SMART Center Hackathon**.

> **Status: Foundation only (`v0.1.0`)**  
> This repository currently establishes the typed domain contracts, append-only evidence ledger, reproducible trace models, secret-redaction utilities, and abstract read-only connector interfaces.  
> **Not built yet:** React frontend, LangGraph orchestration workflow, concrete live integrations, and Level 2 remediation.

---

## Core Engineering Principles

1. **Strictly read-only:** Investigation interfaces enforce `read_only=True` at both the Pydantic model level and subclass-definition time (`ReadOnlyConnector.__init_subclass__`). No shell execution or mutating tools are exposed.
2. **Evidence-backed findings:** Every finding, supported/refuted hypothesis, and confirmed/probable diagnosis must cite valid evidence IDs present in the report and ledger.
3. **No fabricated evidence:** Referential integrity validators on `IncidentReport` and hash verification on `EvidenceLedger` reject dangling or tampered evidence references.
4. **Competing hypotheses:** `Hypothesis` models explicitly track `competing_with`, supporting, refuting, and inconclusive evidence IDs.
5. **Unknown incident classes:** `IncidentSignal.incident_class` and `Hypothesis.category` default to `"unknown"` without hardcoding incident IDs or expected answers.
6. **Untrusted input isolation:** External records default to `TrustLevel.UNTRUSTED`, with helper utilities (`sanitize_untrusted_text`, `wrap_untrusted_data`) to frame logs and source data strictly as data, never instructions.
7. **Secret redaction:** `SecretRedactor` masks common credentials, tokens, PEM private keys, DSN passwords, and sensitive mapping keys before storage in the ledger or traces.
8. **Honest uncertainty:** `RootCauseDiagnosis` allows `INCONCLUSIVE` and `INSUFFICIENT_EVIDENCE` outcomes and records `UncertaintyAssessment` data gaps, assumptions, and limitations.
9. **Reproducible traces:** `InvestigationTrace` and `TraceRecorder` maintain ordered, redacted steps, tool invocations, events, reproducibility metadata, and deterministic SHA-256 digests.

---

## Project Structure

```text
trinity/
├── pyproject.toml                  # Python 3.12 package & tooling configuration
├── .env.example                    # Safe environment variable placeholders
├── .gitignore
├── README.md
├── src/
│   └── trinity/
│       ├── __init__.py             # Top-level exports and __version__
│       ├── domain/
│       │   ├── _utils.py           # UTC timestamp validation & canonical SHA-256 helpers
│       │   ├── models.py           # IncidentSignal, Evidence, Hypothesis, InvestigationStep,
│       │   │                       # RootCauseDiagnosis, IncidentReport, Provenance, etc.
│       │   ├── ledger.py           # Append-only EvidenceLedger with redaction & integrity checks
│       │   └── trace.py            # InvestigationTrace, TraceEvent, ToolInvocationRecord, TraceRecorder
│       ├── security/
│       │   └── redaction.py        # SecretRedactor, patterns, untrusted-data framing helpers
│       ├── connectors/
│       │   ├── base.py             # Abstract ReadOnlyConnector interface & models
│       │   └── bundle.py           # Abstract IncidentBundleConnector interface & manifest models
│       └── infrastructure/
│           └── __init__.py         # Reserved for future concrete read-only adapters
└── tests/
    ├── test_models.py
    ├── test_ledger.py
    ├── test_trace.py
    ├── test_redaction.py
    └── test_connectors.py
```

---

## Requirements

- Python `3.12+`
- Virtual environment at `.venv/`

### Dependencies

- **Runtime:** `pydantic>=2.7,<3.0`
- **Development (`[dev]`):** `pytest>=8.0`, `ruff>=0.6`, `mypy>=1.11`

---

## Setup & Verification Commands

Install the package in editable mode with development dependencies:

```bash
.venv/bin/pip install -e ".[dev]"
```

Verify imports:

```bash
.venv/bin/python -c "import trinity; print(trinity.__version__, sorted(trinity.__all__))"
```

Run unit tests:

```bash
.venv/bin/pytest -v
```

Run lint checks:

```bash
.venv/bin/ruff check src tests
```

Run strict type checks:

```bash
.venv/bin/mypy src tests
```

---

## Architecture Boundaries

| Package | Responsibility |
| --- | --- |
| `trinity.domain` | Pure Pydantic v2 domain models, evidence ledger, trace records, and canonical hashing |
| `trinity.security` | Secret redaction and untrusted-data sanitization/framing utilities |
| `trinity.connectors` | Abstract strictly read-only data-source and incident-bundle contracts |
| `trinity.infrastructure` | Future concrete read-only adapters (empty in foundation release) |
