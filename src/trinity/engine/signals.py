"""Generic evidence normalization and feature extraction for TRINITY.

Extracts structured, evidence-ID-linked `ObservedFeature` records from redacted
`Evidence` entries across logs, metrics, configuration, Git diffs/logs,
execution history, metadata, and alerts.

Contains zero scenario-specific rules, incident IDs, or hardcoded diagnoses.
All input is treated strictly as untrusted data.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Any

from trinity.domain.analysis import FailureDomain, ObservedFeature
from trinity.domain.models import Evidence, SourceKind

_ISO_TS_RE = re.compile(
    r"\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\b"
)
_COMPONENT_KV_RE = re.compile(
    r"\b(?:service|component|pipeline|job|dag|dataset|table|upstream|downstream)\s*[=:]\s*"
    r"([A-Za-z0-9_./-]+)",
    re.IGNORECASE,
)

# Generic domain indicator patterns: (regex, weight, kind, description).
_ANOMALY_PATTERNS: dict[FailureDomain, tuple[tuple[re.Pattern[str], float, str], ...]] = {
    FailureDomain.DATA_PIPELINE: (
        (
            re.compile(
                r"\b(?:pipeline|dag|etl|batch|ingestion|worker|airflow|spark)\b.{0,45}"
                r"\b(?:fail(?:ed|ure)?|crash(?:ed)?|abort(?:ed)?|stall(?:ed)?|dead[- ]?letter|"
                r"retries? exhausted|exit code [1-9]|backfill failed|watermark)\b",
                re.IGNORECASE | re.DOTALL,
            ),
            1.4,
            "pipeline/task execution failure indicator",
        ),
        (
            re.compile(
                r"\b(?:task_status|run_status|dag_status|job_status)\s*[:=]\s*['\"]?"
                r"(?:failed|error|aborted|killed|timed_out|crashed)\b",
                re.IGNORECASE,
            ),
            1.5,
            "failed pipeline run status",
        ),
        (
            re.compile(
                r"\b(?:freshness_lag|sla_breach|dead_letter_count|backlog_depth|"
                r"dropped_records|retries_exhausted|failed_tasks)\b",
                re.IGNORECASE,
            ),
            1.0,
            "pipeline lag or backlog indicator",
        ),
        (
            re.compile(
                r"\b(?:upstream partition missing|partition not found|checkpoint corrupt|"
                r"cursor expired|offset out of range|missing input file)\b",
                re.IGNORECASE,
            ),
            1.4,
            "missing input partition or corrupt checkpoint",
        ),
    ),
    FailureDomain.SCHEMA_CONTRACT: (
        (
            re.compile(
                r"\b(?:schema[_ ]?mismatch|schema validation fail|contract violation|"
                r"contract validation fail|incompatible schema|breaking schema|"
                r"schema drift|data contract)\b",
                re.IGNORECASE,
            ),
            1.7,
            "schema or data contract violation",
        ),
        (
            re.compile(
                r"\b(?:missing required (?:column|field)|unknown (?:column|field)|"
                r"column .+ (?:not found|does not exist)|unexpected field|"
                r"cannot cast|type mismatch|invalid type|null constraint|not[- ]null violation|"
                r"avro|parquet schema|json schema)\b",
                re.IGNORECASE,
            ),
            1.5,
            "column/type/nullability mismatch",
        ),
        (
            re.compile(
                r"\b(?:required_columns|column_renamed|field_removed|type_changed|"
                r"nullable\s*:\s*false|schema_version)\b|"
                r"(?:contracts?/[^\s]+|\.(?:avsc|proto|graphql|schema\.json)\b)",
                re.IGNORECASE,
            ),
            1.0,
            "schema definition indicator",
        ),
    ),
    FailureDomain.SQL_TRANSFORMATION: (
        (
            re.compile(
                r"\b(?:division by zero|zero division|sql syntax error|duplicate primary key|"
                r"join fanout|fan-out|cartesian product|row[_ ]?count (?:explosion|spike|drop|"
                r"mismatch)|cardinality explosion|wrong aggregation|negative total|"
                r"double[- ]count(?:ed|ing)?|incorrect revenue|null coalesce)\b",
                re.IGNORECASE,
            ),
            1.7,
            "SQL or transformation logic defect",
        ),
        (
            re.compile(
                r"\b(?:group by|left join|inner join|outer join|having|coalesce|"
                r"distinct|window function|partition by)\b",
                re.IGNORECASE,
            ),
            0.7,
            "SQL transformation clause present",
        ),
        (
            re.compile(
                r"\b(?:output_rows|expected_rows|row_ratio|duplicate_keys|"
                r"reconciliation_diff|metric_drift_pct|transformation_error)\b",
                re.IGNORECASE,
            ),
            1.1,
            "transformation reconciliation indicator",
        ),
    ),
    FailureDomain.AUTH_PERMISSION: (
        (
            re.compile(
                r"\b(?:http\s*401|http\s*403|status(?:_code)?\s*[:=]\s*['\"]?(?:401|403)|"
                r"unauthorized|forbidden|permission denied|access denied|"
                r"invalid (?:token|credential|signature|api key|cert)|"
                r"expired (?:token|certificate|credential|secret)|"
                r"insufficient (?:scope|permissions|privileges)|"
                r"iam policy denied|rbac denied|acl denied|authentication fail|"
                r"authorization fail|key rotation mismatch|missing scope)\b",
                re.IGNORECASE,
            ),
            1.8,
            "authentication or authorization failure",
        ),
        (
            re.compile(
                r"\b(?:role|iam_policy|rbac|acl|scopes?|service_account|"
                r"principal|token_issuer|jwks|cert_expiry)\b",
                re.IGNORECASE,
            ),
            0.8,
            "auth/permission configuration indicator",
        ),
    ),
    FailureDomain.API_DEPENDENCY: (
        (
            re.compile(
                r"\b(?:http\s*429|status(?:_code)?\s*[:=]\s*['\"]?(?:429|502|503|504)|"
                r"rate[_ ]?limit(?:ed|ing)?|too many requests|quota exceeded|throttl(?:ed|ing)|"
                r"retry-after|circuit[_ ]?breaker open|upstream timeout|dependency timeout|"
                r"upstream unavailable|bad gateway|gateway timeout|external api error|"
                r"downstream dependency fail|connection reset by peer|connection refused)\b",
                re.IGNORECASE,
            ),
            1.8,
            "API rate-limit or upstream dependency failure",
        ),
        (
            re.compile(
                r"\b(?:retry_after|rate_limit_remaining|quota_used|upstream_latency|"
                r"requests_per_second|rps_limit|http_429|http_503|http_504)\b",
                re.IGNORECASE,
            ),
            1.1,
            "API quota or dependency metric indicator",
        ),
    ),
    FailureDomain.INFRA_CONFIG: (
        (
            re.compile(
                r"\b(?:oomkilled|out of memory|memory exhaustion|disk full|no space left|"
                r"inode exhaustion|cpu throttling|cpu saturation|pool exhausted|"
                r"connection pool exhausted|too many open files|file descriptor|"
                r"crashloopbackoff|evicted|node not ready|socket timeout|"
                r"thread pool exhausted|gc overhead|memory_limit)\b",
                re.IGNORECASE,
            ),
            1.8,
            "infrastructure saturation or config limit failure",
        ),
        (
            re.compile(
                r"\b(?:max_connections|pool_size|memory_limit|cpu_limit|disk_usage|"
                r"replica_count|timeout_ms|worker_concurrency|keepalive|sysctl|"
                r"heap_size|ulimit)\b",
                re.IGNORECASE,
            ),
            0.9,
            "infrastructure/resource configuration indicator",
        ),
    ),
}

# Explicit healthy/negative indicators used as REFUTING evidence against competing domains.
_HEALTHY_PATTERNS: dict[FailureDomain, tuple[tuple[re.Pattern[str], float, str], ...]] = {
    FailureDomain.AUTH_PERMISSION: (
        (
            re.compile(
                r"\b(?:auth(?:_errors|_failures)?\s*[:=]\s*0|401_count\s*[:=]\s*0|"
                r"403_count\s*[:=]\s*0|permission check(?:s)? passed|token valid|"
                r"credentials? valid|iam unchanged|rbac unchanged)\b",
                re.IGNORECASE,
            ),
            1.1,
            "authentication and permission checks healthy",
        ),
    ),
    FailureDomain.API_DEPENDENCY: (
        (
            re.compile(
                r"\b(?:429_count\s*[:=]\s*0|rate_limit_errors\s*[:=]\s*0|"
                r"upstream(?:_status)?\s*[:=]\s*['\"]?(?:ok|healthy|200)|"
                r"external api healthy|no throttling|circuit_breaker\s*[:=]\s*['\"]?closed)\b",
                re.IGNORECASE,
            ),
            1.1,
            "upstream API and rate-limit status healthy",
        ),
    ),
    FailureDomain.INFRA_CONFIG: (
        (
            re.compile(
                r"\b(?:oom_kills?\s*[:=]\s*0|no resource saturation|"
                r"infra(?:_status)?\s*[:=]\s*['\"]?(?:ok|healthy)|"
                r"pool_exhausted\s*[:=]\s*false|config_changed\s*[:=]\s*false)\b",
                re.IGNORECASE,
            ),
            1.1,
            "infrastructure capacity healthy",
        ),
    ),
    FailureDomain.SCHEMA_CONTRACT: (
        (
            re.compile(
                r"\b(?:schema_validation_errors?\s*[:=]\s*0|schema unchanged|"
                r"contract_valid\s*[:=]\s*true|schema check passed)\b",
                re.IGNORECASE,
            ),
            1.1,
            "schema validation passed with zero errors",
        ),
    ),
    FailureDomain.DATA_PIPELINE: (
        (
            re.compile(
                r"\b(?:pipeline_failures?\s*[:=]\s*0|failed_tasks?\s*[:=]\s*0|"
                r"dag_status\s*[:=]\s*['\"]?succeeded|all tasks succeeded)\b",
                re.IGNORECASE,
            ),
            1.0,
            "pipeline execution reported healthy",
        ),
    ),
    FailureDomain.SQL_TRANSFORMATION: (
        (
            re.compile(
                r"\b(?:sql_errors?\s*[:=]\s*0|reconciliation_passed\s*[:=]\s*true|"
                r"duplicate_keys\s*[:=]\s*0|row_count_match\s*[:=]\s*true)\b",
                re.IGNORECASE,
            ),
            1.1,
            "SQL transformation reconciliation healthy",
        ),
    ),
}

_CHANGE_TEXT_RE = re.compile(
    r"(?:^diff --git|^commit [0-9a-f]{7,40}|^[+-][^+-]|deployed|rolled out|"
    r"config[_ ]changed\s*[:=]\s*true|config changed|migration applied|merged|updated)",
    re.IGNORECASE | re.MULTILINE,
)

_GENERIC_ERROR_RE = re.compile(
    r"\b(?:error|exception|fatal|critical|failed|failure|timeout|panic|5xx|anomaly|degraded)\b",
    re.IGNORECASE,
)


def _flatten_text(value: Any, *, key_prefix: str = "") -> list[str]:
    lines: list[str] = []
    if isinstance(value, str):
        lines.append(f"{key_prefix}: {value}" if key_prefix else value)
    elif isinstance(value, dict):
        for k, v in value.items():
            sub_key = f"{key_prefix}.{k}" if key_prefix else str(k)
            lines.extend(_flatten_text(v, key_prefix=sub_key))
    elif isinstance(value, list | tuple):
        for item in value:
            lines.extend(_flatten_text(item, key_prefix=key_prefix))
    elif isinstance(value, bool | int | float):
        lines.append(f"{key_prefix}: {value}" if key_prefix else str(value))
    return lines


def parse_iso_timestamp(raw: str) -> datetime | None:
    """Parse an ISO-8601 timestamp string into timezone-aware UTC datetime."""
    cleaned = raw.strip().replace(" ", "T")
    if cleaned.endswith("Z"):
        cleaned = f"{cleaned[:-1]}+00:00"
    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _extract_timestamp(evidence: Evidence, text: str) -> datetime | None:
    if isinstance(evidence.content, dict):
        for key in (
            "timestamp",
            "ts",
            "changed_at",
            "detected_at",
            "started_at",
            "event_time",
            "time",
        ):
            raw = evidence.content.get(key)
            if isinstance(raw, str):
                parsed = parse_iso_timestamp(raw)
                if parsed is not None:
                    return parsed
    match = _ISO_TS_RE.search(text)
    if match:
        parsed = parse_iso_timestamp(match.group(1))
        if parsed is not None:
            return parsed
    return evidence.observed_at


def _extract_all_timestamps(text: str) -> list[datetime]:
    timestamps: list[datetime] = []
    for match in _ISO_TS_RE.finditer(text):
        dt = parse_iso_timestamp(match.group(1))
        if dt is not None:
            timestamps.append(dt)
    return timestamps


def _extract_components(
    evidence: Evidence,
    text: str,
) -> tuple[tuple[str, ...], tuple[str, ...], tuple[str, ...]]:
    direct: list[str] = []
    upstream: list[str] = []
    downstream: list[str] = []

    def _add_list(target: list[str], val: Any) -> None:
        if isinstance(val, str) and val.strip():
            target.append(val.strip())
        elif isinstance(val, list | tuple):
            for item in val:
                if isinstance(item, str) and item.strip():
                    target.append(item.strip())

    if isinstance(evidence.content, dict):
        for k in ("service", "component", "affected_components", "pipeline", "job", "dag"):
            if k in evidence.content:
                _add_list(direct, evidence.content[k])
        for k in ("upstream", "upstream_components", "depends_on", "dependencies"):
            if k in evidence.content:
                _add_list(upstream, evidence.content[k])
        for k in ("downstream", "downstream_components", "consumers", "impacted_services"):
            if k in evidence.content:
                _add_list(downstream, evidence.content[k])

        dep_map = evidence.content.get("dependency_graph")
        if isinstance(dep_map, dict):
            for node, deps in dep_map.items():
                if isinstance(node, str) and node.strip():
                    direct.append(node.strip())
                _add_list(downstream, deps)

        # Also inspect nested event/record lists commonly found in structured logs/metadata.
        for list_key in ("events", "records", "commits", "changes", "metrics", "runs"):
            items = evidence.content.get(list_key)
            if isinstance(items, list):
                for item in items:
                    if isinstance(item, dict):
                        for ck in ("service", "component", "pipeline", "job", "dag"):
                            if ck in item:
                                _add_list(direct, item[ck])
                        for uk in ("upstream", "depends_on"):
                            if uk in item:
                                _add_list(upstream, item[uk])
                        for dk in ("downstream", "consumers"):
                            if dk in item:
                                _add_list(downstream, item[dk])

    for match in _COMPONENT_KV_RE.finditer(text):
        key_word = match.group(0).split("=")[0].split(":")[0].strip().lower()
        name = match.group(1).strip(".,;)")
        if not name or name.startswith("[REDACTED"):
            continue
        if key_word == "upstream":
            upstream.append(name)
        elif key_word == "downstream":
            downstream.append(name)
        else:
            direct.append(name)

    return (
        tuple(dict.fromkeys(direct)),
        tuple(dict.fromkeys(upstream)),
        tuple(dict.fromkeys(downstream)),
    )


def _extract_numeric_metrics(
    evidence: Evidence,
    base_ts: datetime | None,
    components: tuple[str, ...],
    seq_counter: list[int],
) -> list[ObservedFeature]:
    """Detect quantitative baseline/threshold breaches inside structured metric dicts."""
    features: list[ObservedFeature] = []
    if not isinstance(evidence.content, dict):
        return features

    metric_entries: list[tuple[str, dict[str, Any]]] = []
    metrics_obj = evidence.content.get("metrics")
    if isinstance(metrics_obj, list):
        for idx, item in enumerate(metrics_obj):
            if isinstance(item, dict):
                metric_entries.append((str(item.get("name", f"metric_{idx}")), item))
    elif isinstance(metrics_obj, dict):
        for name, item in metrics_obj.items():
            if isinstance(item, dict):
                metric_entries.append((str(name), item))
    else:
        for name, item in evidence.content.items():
            if isinstance(item, dict) and (
                "threshold" in item or "baseline" in item or "limit" in item
            ):
                metric_entries.append((str(name), item))

    def _infer_domain(metric_name: str) -> FailureDomain:
        low = metric_name.lower()
        if any(tok in low for tok in ("401", "403", "auth", "perm", "rbac", "iam")):
            return FailureDomain.AUTH_PERMISSION
        if any(
            tok in low for tok in ("429", "502", "503", "504", "quota", "rate_limit", "upstream")
        ):
            return FailureDomain.API_DEPENDENCY
        if any(tok in low for tok in ("schema", "contract", "null_", "column", "parse_error")):
            return FailureDomain.SCHEMA_CONTRACT
        if any(tok in low for tok in ("sql", "row_ratio", "duplicate_key", "reconcil", "fanout")):
            return FailureDomain.SQL_TRANSFORMATION
        if any(
            tok in low for tok in ("dag", "pipeline", "task", "freshness", "lag", "dead_letter")
        ):
            return FailureDomain.DATA_PIPELINE
        if any(tok in low for tok in ("cpu", "mem", "disk", "pool", "conn", "oom", "fd_", "heap")):
            return FailureDomain.INFRA_CONFIG
        return FailureDomain.UNKNOWN

    for metric_name, entry in metric_entries:
        current = entry.get("current", entry.get("value"))
        if not isinstance(current, int | float) or isinstance(current, bool):
            continue
        threshold = entry.get("threshold", entry.get("limit"))
        baseline = entry.get("baseline")
        domain = _infer_domain(metric_name)
        m_ts = (
            parse_iso_timestamp(entry["timestamp"])
            if isinstance(entry.get("timestamp"), str)
            else base_ts
        )

        breached = False
        healthy = False
        detail = ""
        if isinstance(threshold, int | float) and not isinstance(threshold, bool):
            if current > threshold:
                breached = True
                detail = f"{metric_name}={current} exceeded threshold {threshold}"
            elif current == 0 and threshold >= 0 and domain != FailureDomain.UNKNOWN:
                healthy = True
                detail = f"{metric_name}=0 within threshold {threshold}"
            elif threshold > 0 and current <= threshold * 0.75:
                healthy = True
                detail = f"{metric_name}={current} well below threshold {threshold}"
        if (
            not breached
            and isinstance(baseline, int | float)
            and not isinstance(baseline, bool)
            and baseline > 0
        ):
            ratio = current / baseline
            if ratio >= 2.0:
                breached = True
                detail = f"{metric_name}={current} is {ratio:.1f}x baseline ({baseline})"
            elif 0.8 <= ratio <= 1.15:
                healthy = True
                detail = f"{metric_name}={current} near baseline ({baseline})"

        if breached:
            seq_counter[0] += 1
            comp_suffix = f" on {', '.join(components)}" if components else ""
            prefix = (
                "Unclassified metric anomaly"
                if domain == FailureDomain.UNKNOWN
                else "Metric anomaly"
            )
            features.append(
                ObservedFeature(
                    feature_id=f"feat-{seq_counter[0]:05d}",
                    evidence_id=evidence.evidence_id,
                    source_kind=evidence.provenance.source.source_kind,
                    domain=domain,
                    polarity="supporting",
                    kind="metric",
                    summary=f"{prefix}: {detail}{comp_suffix}",
                    weight=1.5 if domain != FailureDomain.UNKNOWN else 0.9,
                    observed_at=m_ts,
                    components=components,
                    trust_level=evidence.trust_level,
                )
            )
        elif healthy and domain != FailureDomain.UNKNOWN:
            seq_counter[0] += 1
            features.append(
                ObservedFeature(
                    feature_id=f"feat-{seq_counter[0]:05d}",
                    evidence_id=evidence.evidence_id,
                    source_kind=evidence.provenance.source.source_kind,
                    domain=domain,
                    polarity="refuting",
                    kind="healthy",
                    summary=f"Healthy metric: {detail}",
                    weight=0.95,
                    observed_at=m_ts,
                    components=components,
                    trust_level=evidence.trust_level,
                )
            )

    return features


def _extract_git_change_timestamps(
    evidence: Evidence, fallback_ts: datetime | None
) -> datetime | None:
    if isinstance(evidence.content, dict):
        commits = evidence.content.get("commits")
        if isinstance(commits, list):
            parsed_times: list[datetime] = []
            for item in commits:
                if isinstance(item, dict):
                    raw = item.get("timestamp") or item.get("date") or item.get("committed_at")
                    if isinstance(raw, str):
                        dt = parse_iso_timestamp(raw)
                        if dt is not None:
                            parsed_times.append(dt)
            if parsed_times:
                return min(parsed_times)
    return fallback_ts


def _is_change_evidence(evidence: Evidence, text: str) -> bool:
    if evidence.provenance.source.source_kind in {
        SourceKind.GIT,
        SourceKind.CONFIGURATION,
    }:
        return (
            bool(_CHANGE_TEXT_RE.search(text))
            or evidence.provenance.source.source_kind == SourceKind.GIT
        )
    return False


def extract_features(evidence_items: tuple[Evidence, ...]) -> tuple[ObservedFeature, ...]:
    """Extract normalized, evidence-backed features from a tuple of Evidence entries."""
    features: list[ObservedFeature] = []
    seq = [0]

    def _next_id() -> str:
        seq[0] += 1
        return f"feat-{seq[0]:05d}"

    for evidence in evidence_items:
        lines = _flatten_text(evidence.content)
        full_text = "\n".join(lines)
        base_ts = _extract_timestamp(evidence, full_text)
        if evidence.provenance.source.source_kind == SourceKind.GIT:
            base_ts = _extract_git_change_timestamps(evidence, base_ts)
        components, upstream, downstream = _extract_components(evidence, full_text)
        is_change = _is_change_evidence(evidence, full_text)

        # Dependency-graph context feature (for blast radius inference).
        if upstream or downstream:
            features.append(
                ObservedFeature(
                    feature_id=_next_id(),
                    evidence_id=evidence.evidence_id,
                    source_kind=evidence.provenance.source.source_kind,
                    domain=FailureDomain.UNKNOWN,
                    polarity="neutral",
                    kind="dependency",
                    summary=f"Dependency metadata for {components or ('unknown',)}",
                    weight=0.1,
                    observed_at=base_ts,
                    components=components,
                    upstream_components=upstream,
                    downstream_components=downstream,
                    trust_level=evidence.trust_level,
                )
            )

        # Quantitative metric anomaly/healthy detection.
        metric_features = _extract_numeric_metrics(evidence, base_ts, components, seq)
        features.extend(metric_features)

        matched_domain_anomaly = False
        matched_domain_healthy = False

        # Domain-specific anomaly / change indicators.
        for domain, rules in _ANOMALY_PATTERNS.items():
            best_weight = 0.0
            descriptions: list[str] = []
            for regex, weight, desc in rules:
                if regex.search(full_text):
                    best_weight = max(best_weight, weight)
                    descriptions.append(desc)
            if descriptions:
                # Cap repeated minor context matches when no strong indicator matched.
                total_weight = min(2.4, best_weight + 0.25 * (len(descriptions) - 1))
                # Slightly boost change evidence containing concrete domain terms.
                if is_change:
                    feat_kind = "change"
                    matched_domain_anomaly = True
                elif total_weight < 1.0 or evidence.provenance.source.source_kind in {
                    SourceKind.CONFIGURATION,
                    SourceKind.METADATA,
                }:
                    feat_kind = "context"
                else:
                    feat_kind = "anomaly"
                    matched_domain_anomaly = True
                features.append(
                    ObservedFeature(
                        feature_id=_next_id(),
                        evidence_id=evidence.evidence_id,
                        source_kind=evidence.provenance.source.source_kind,
                        domain=domain,
                        polarity="supporting",
                        kind=feat_kind,
                        summary=f"{domain.value}: {', '.join(descriptions[:2])}",
                        weight=round(total_weight, 3),
                        observed_at=base_ts,
                        components=components,
                        upstream_components=upstream,
                        downstream_components=downstream,
                        trust_level=evidence.trust_level,
                    )
                )

        # Explicit healthy / contradicting indicators.
        for domain, rules in _HEALTHY_PATTERNS.items():
            for regex, weight, desc in rules:
                if regex.search(full_text):
                    matched_domain_healthy = True
                    features.append(
                        ObservedFeature(
                            feature_id=_next_id(),
                            evidence_id=evidence.evidence_id,
                            source_kind=evidence.provenance.source.source_kind,
                            domain=domain,
                            polarity="refuting",
                            kind="healthy",
                            summary=f"{domain.value}: {desc}",
                            weight=weight,
                            observed_at=base_ts,
                            components=components,
                            trust_level=evidence.trust_level,
                        )
                    )

        # Fallback generic anomaly indicator (supports unknown incident classes / ambiguity).
        if (
            not matched_domain_anomaly
            and not matched_domain_healthy
            and not metric_features
            and _GENERIC_ERROR_RE.search(full_text)
            and evidence.provenance.source.source_kind != SourceKind.ALERT
        ):
            all_ts = _extract_all_timestamps(full_text)
            ts = all_ts[0] if all_ts else base_ts
            features.append(
                ObservedFeature(
                    feature_id=_next_id(),
                    evidence_id=evidence.evidence_id,
                    source_kind=evidence.provenance.source.source_kind,
                    domain=FailureDomain.UNKNOWN,
                    polarity="supporting",
                    kind="anomaly",
                    summary="Generic error or degradation signal without domain-specific signature",
                    weight=0.7,
                    observed_at=ts,
                    components=components,
                    trust_level=evidence.trust_level,
                )
            )

    return tuple(features)
