"""Generic incident detector distinguishing confirmed incidents from false alarms."""

from __future__ import annotations

from collections import defaultdict

from trinity.domain.analysis import (
    DetectionResult,
    DetectionStatus,
    FailureDomain,
    ObservedFeature,
)
from trinity.domain.models import IncidentSignal, SeverityLevel


class IncidentDetector:
    """Evaluates extracted observations to classify incident status and failure domains."""

    def detect(
        self,
        signal: IncidentSignal,
        features: tuple[ObservedFeature, ...],
        *,
        artifacts_inspected: int,
        evidence_hashes: dict[str, str] | None = None,
    ) -> DetectionResult:
        """Classify whether evidence confirms an incident, anomaly, false alarm, or gap."""
        domain_scores: dict[FailureDomain, float] = defaultdict(float)
        anomaly_evidence: list[str] = []
        unique_anomaly_hashes: set[str] = set()
        healthy_evidence: list[str] = []
        components: list[str] = list(signal.affected_components)

        strong_anomaly_count = 0
        metric_breach_count = 0

        for feat in features:
            for comp in feat.components:
                if comp not in components:
                    components.append(comp)

            ev_hash = (
                evidence_hashes.get(feat.evidence_id, feat.evidence_id)
                if evidence_hashes is not None
                else feat.evidence_id
            )

            if feat.kind in {"anomaly", "metric"} and feat.polarity == "supporting":
                if feat.evidence_id not in anomaly_evidence:
                    anomaly_evidence.append(feat.evidence_id)
                dedup_key = f"{feat.domain.value}:{feat.kind}:{ev_hash}"
                is_unique_content = dedup_key not in unique_anomaly_hashes
                unique_anomaly_hashes.add(dedup_key)
                if is_unique_content:
                    if feat.weight >= 1.0:
                        strong_anomaly_count += 1
                    if feat.kind == "metric":
                        metric_breach_count += 1
                    domain_scores[feat.domain] += feat.weight
            elif feat.kind == "change" and feat.domain != FailureDomain.UNKNOWN:
                domain_scores[feat.domain] += feat.weight * 0.45
            elif (
                feat.kind == "healthy"
                and feat.polarity == "refuting"
                and feat.evidence_id not in healthy_evidence
            ):
                healthy_evidence.append(feat.evidence_id)

        ranked_domains = [
            domain
            for domain, _ in sorted(
                ((d, s) for d, s in domain_scores.items() if d != FailureDomain.UNKNOWN and s > 0),
                key=lambda item: (-item[1], item[0].value),
            )
        ]
        primary_domain = ranked_domains[0] if ranked_domains else FailureDomain.UNKNOWN

        # Determine detection status honestly without trusting alert labels blindly.
        if artifacts_inspected == 0 and not anomaly_evidence:
            return DetectionResult(
                status=DetectionStatus.INSUFFICIENT_EVIDENCE,
                severity=signal.severity,
                primary_domain=FailureDomain.UNKNOWN,
                candidate_domains=(),
                affected_components=tuple(dict.fromkeys(components)),
                anomaly_evidence_ids=(),
                healthy_evidence_ids=(),
                rationale="No investigative artifacts were inspected beyond the initial signal.",
                confidence=0.15,
            )

        if not anomaly_evidence:
            if healthy_evidence:
                return DetectionResult(
                    status=DetectionStatus.NO_INCIDENT_DETECTED,
                    severity=SeverityLevel.INFO,
                    primary_domain=FailureDomain.UNKNOWN,
                    candidate_domains=(),
                    affected_components=tuple(dict.fromkeys(components)),
                    anomaly_evidence_ids=(),
                    healthy_evidence_ids=tuple(healthy_evidence),
                    rationale=(
                        "Inspected artifacts show healthy indicators with no corroborating "
                        "error or metric anomalies (possible false alarm or transient alert)."
                    ),
                    confidence=0.72,
                )
            return DetectionResult(
                status=DetectionStatus.INSUFFICIENT_EVIDENCE,
                severity=signal.severity,
                primary_domain=primary_domain,
                candidate_domains=tuple(ranked_domains),
                affected_components=tuple(dict.fromkeys(components)),
                anomaly_evidence_ids=(),
                healthy_evidence_ids=(),
                rationale=(
                    "No corroborating anomaly or healthy-confirmation signals were found in "
                    "the inspected evidence."
                ),
                confidence=0.25,
            )

        # Confirmed incident requires strong anomaly or multiple DISTINCT anomaly contents.
        unique_count = len(unique_anomaly_hashes)
        if strong_anomaly_count >= 1 and (unique_count >= 2 or metric_breach_count >= 1):
            severity = self._estimate_severity(
                signal.severity,
                strong_anomaly_count=strong_anomaly_count,
                component_count=len(set(components)),
            )
            return DetectionResult(
                status=DetectionStatus.CONFIRMED_INCIDENT,
                severity=severity,
                primary_domain=primary_domain,
                candidate_domains=tuple(ranked_domains),
                affected_components=tuple(dict.fromkeys(components)),
                anomaly_evidence_ids=tuple(anomaly_evidence),
                healthy_evidence_ids=tuple(healthy_evidence),
                rationale=(
                    f"Corroborated incident detected across {unique_count} unique evidence "
                    f"item(s) ({len(anomaly_evidence)} total); leading failure domain "
                    f"'{primary_domain.value}'."
                ),
                confidence=min(0.9, 0.55 + 0.08 * min(4, unique_count)),
            )

        return DetectionResult(
            status=DetectionStatus.POSSIBLE_ANOMALY,
            severity=signal.severity,
            primary_domain=primary_domain,
            candidate_domains=tuple(ranked_domains),
            affected_components=tuple(dict.fromkeys(components)),
            anomaly_evidence_ids=tuple(anomaly_evidence),
            healthy_evidence_ids=tuple(healthy_evidence),
            rationale=(
                f"Detected {len(anomaly_evidence)} anomalous observation(s), but additional "
                "corroborating evidence is needed to confirm the incident and root domain."
            ),
            confidence=0.42,
        )

    @staticmethod
    def _estimate_severity(
        reported: SeverityLevel,
        *,
        strong_anomaly_count: int,
        component_count: int,
    ) -> SeverityLevel:
        if reported in {SeverityLevel.CRITICAL, SeverityLevel.HIGH}:
            return reported
        if strong_anomaly_count >= 4 or component_count >= 4:
            return SeverityLevel.HIGH
        if reported == SeverityLevel.UNKNOWN:
            return SeverityLevel.MEDIUM
        return reported
