"""TRINITY - Evidence-First Autonomous Incident Investigation Framework."""

from trinity.connectors import IncidentBundleConnector, ReadOnlyConnector
from trinity.domain import (
    Evidence,
    EvidenceLedger,
    Hypothesis,
    IncidentReport,
    IncidentSignal,
    InvestigationStep,
    InvestigationTrace,
    RootCauseDiagnosis,
    TraceRecorder,
)
from trinity.engine import InvestigationEngine
from trinity.security import SecretRedactor

__version__ = "0.3.0"

__all__ = [
    "Evidence",
    "EvidenceLedger",
    "Hypothesis",
    "IncidentBundleConnector",
    "IncidentReport",
    "IncidentSignal",
    "InvestigationEngine",
    "InvestigationStep",
    "InvestigationTrace",
    "ReadOnlyConnector",
    "RootCauseDiagnosis",
    "SecretRedactor",
    "TraceRecorder",
    "__version__",
]
