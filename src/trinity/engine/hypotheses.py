"""Competing hypothesis generation, evidence weighting, and status evaluation."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime

from trinity.domain.analysis import FailureDomain, ObservedFeature
from trinity.domain.models import Evidence, Hypothesis, HypothesisStatus, SourceKind

_DOMAIN_STATEMENTS: dict[FailureDomain, str] = {
    FailureDomain.DATA_PIPELINE: (
        "Execution failure, stall, or missing upstream input in the data pipeline or "
        "worker runtime."
    ),
    FailureDomain.SCHEMA_CONTRACT: (
        "Schema drift, missing/renamed column, or data-contract incompatibility between producer "
        "and consumer."
    ),
    FailureDomain.SQL_TRANSFORMATION: (
        "Defect in SQL query or transformation logic causing invalid counts, joins, casts, or "
        "aggregations."
    ),
    FailureDomain.AUTH_PERMISSION: (
        "Authentication or authorization failure (expired/invalid credentials, missing scope, "
        "or RBAC/IAM policy change)."
    ),
    FailureDomain.API_DEPENDENCY: (
        "External or upstream API degradation, throttling/rate-limiting (429), or dependency "
        "timeout."
    ),
    FailureDomain.INFRA_CONFIG: (
        "Infrastructure resource saturation or configuration limit/drift degrading runtime "
        "capacity."
    ),
    FailureDomain.UNKNOWN: (
        "Unobserved or uncategorized failure cause outside the currently inspected artifacts."
    ),
}

_DISCRIMINATING_SOURCES: dict[FailureDomain, frozenset[SourceKind]] = {
    FailureDomain.DATA_PIPELINE: frozenset({SourceKind.LOGS, SourceKind.EXECUTION_HISTORY}),
    FailureDomain.SCHEMA_CONTRACT: frozenset(
        {SourceKind.LOGS, SourceKind.GIT, SourceKind.CONFIGURATION}
    ),
    FailureDomain.SQL_TRANSFORMATION: frozenset(
        {SourceKind.GIT, SourceKind.METRICS, SourceKind.LOGS}
    ),
    FailureDomain.AUTH_PERMISSION: frozenset(
        {SourceKind.LOGS, SourceKind.CONFIGURATION, SourceKind.GIT}
    ),
    FailureDomain.API_DEPENDENCY: frozenset(
        {SourceKind.LOGS, SourceKind.METRICS, SourceKind.CONFIGURATION}
    ),
    FailureDomain.INFRA_CONFIG: frozenset(
        {SourceKind.METRICS, SourceKind.CONFIGURATION, SourceKind.LOGS}
    ),
    FailureDomain.UNKNOWN: frozenset({SourceKind.LOGS, SourceKind.METRICS}),
}


def _dedupe(items: list[str]) -> tuple[str, ...]:
    return tuple(dict.fromkeys(items))


class HypothesisEngine:
    """Generates and scores competing hypotheses strictly from ledger evidence."""

    def evaluate(
        self,
        *,
        features: tuple[ObservedFeature, ...],
        evidence_items: tuple[Evidence, ...],
        available_source_kinds: frozenset[SourceKind],
        inspected_source_kinds: frozenset[SourceKind],
        timestamp: datetime,
        previous_created_at: dict[str, datetime] | None = None,
    ) -> tuple[Hypothesis, ...]:
        """Build ranked competing hypotheses backed by real supporting/refuting evidence IDs."""
        evidence_by_id = {ev.evidence_id: ev for ev in evidence_items}

        supporting: dict[FailureDomain, list[str]] = defaultdict(list)
        refuting: dict[FailureDomain, list[str]] = defaultdict(list)
        inconclusive: dict[FailureDomain, list[str]] = defaultdict(list)
        support_weight: dict[FailureDomain, float] = defaultdict(float)
        refute_weight: dict[FailureDomain, float] = defaultdict(float)
        seen_support_hashes: dict[FailureDomain, set[str]] = defaultdict(set)
        seen_refute_hashes: dict[FailureDomain, set[str]] = defaultdict(set)
        symptom_evidence: dict[FailureDomain, list[str]] = defaultdict(list)
        change_evidence: dict[FailureDomain, list[str]] = defaultdict(list)
        change_times: dict[FailureDomain, list[datetime]] = defaultdict(list)
        symptom_times: dict[FailureDomain, list[datetime]] = defaultdict(list)
        generic_anomaly_ids: list[str] = []

        for feat in features:
            ev_obj = evidence_by_id.get(feat.evidence_id)
            ev_hash = ev_obj.content_sha256 if ev_obj is not None else feat.evidence_id

            if feat.domain == FailureDomain.UNKNOWN:
                if feat.polarity == "supporting" and feat.kind in {"anomaly", "metric"}:
                    generic_anomaly_ids.append(feat.evidence_id)
                continue

            if feat.polarity == "supporting":
                supporting[feat.domain].append(feat.evidence_id)
                hash_key = f"{feat.kind}:{ev_hash}"
                if hash_key not in seen_support_hashes[feat.domain]:
                    seen_support_hashes[feat.domain].add(hash_key)
                    support_weight[feat.domain] += feat.weight
                if feat.kind == "change":
                    change_evidence[feat.domain].append(feat.evidence_id)
                    if feat.observed_at is not None:
                        change_times[feat.domain].append(feat.observed_at)
                elif feat.kind in {"anomaly", "metric"}:
                    symptom_evidence[feat.domain].append(feat.evidence_id)
                    if feat.observed_at is not None:
                        symptom_times[feat.domain].append(feat.observed_at)
            elif feat.polarity == "refuting":
                refuting[feat.domain].append(feat.evidence_id)
                hash_key = f"{feat.kind}:{ev_hash}"
                if hash_key not in seen_refute_hashes[feat.domain]:
                    seen_refute_hashes[feat.domain].add(hash_key)
                    refute_weight[feat.domain] += feat.weight
            else:
                inconclusive[feat.domain].append(feat.evidence_id)

        # Pick active domains: any domain with supporting or refuting features.
        active_domains = sorted(
            set(supporting.keys()) | set(refuting.keys()),
            key=lambda d: (-(support_weight[d] - refute_weight[d]), d.value),
        )

        # Retain all active domains (at most 6 failure domains + unknown) so no
        # evaluated/refuted hypothesis referenced by earlier steps is dropped.
        selected_domains = list(active_domains)
        unknown_previously_seen = (
            previous_created_at is not None and "hyp-unknown" in previous_created_at
        )
        if FailureDomain.UNKNOWN not in selected_domains and (
            generic_anomaly_ids or len(selected_domains) < 2 or unknown_previously_seen
        ):
            selected_domains.append(FailureDomain.UNKNOWN)
        if not selected_domains:
            selected_domains = [FailureDomain.UNKNOWN]

        # Compute raw confidence scores prior to competition margin adjustment.
        raw_scores: dict[FailureDomain, float] = {}
        for domain in selected_domains:
            if domain == FailureDomain.UNKNOWN:
                raw_scores[domain] = 0.42 if (generic_anomaly_ids and not active_domains) else 0.22
                continue

            sup_ids = _dedupe(supporting[domain])
            ref_ids = _dedupe(refuting[domain])
            sym_ids = _dedupe(symptom_evidence[domain])
            chg_ids = _dedupe(change_evidence[domain])
            src_kinds = {
                evidence_by_id[eid].provenance.source.source_kind
                for eid in sup_ids
                if eid in evidence_by_id
            }

            score = 0.20
            # Independent source corroboration bonus.
            score += min(0.30, 0.11 * max(0, len(src_kinds) - 1) + (0.08 if src_kinds else 0.0))
            # Support strength bonus (diminishing returns to avoid keyword stuffing).
            score += min(0.28, support_weight[domain] * 0.07)

            # Temporal bonus only when change precedes or coincides with symptom.
            if chg_ids and sym_ids and change_times[domain] and symptom_times[domain]:
                earliest_change = min(change_times[domain])
                earliest_symptom = min(symptom_times[domain])
                if earliest_change <= earliest_symptom:
                    score += 0.10
                else:
                    score -= 0.12

            # Guard against treating correlation/change alone as causation.
            if chg_ids and not sym_ids:
                score = min(score, 0.46)

            # Contradiction penalty.
            score -= min(0.45, 0.18 * len(ref_ids) + 0.06 * refute_weight[domain])

            # Missing critical source penalty.
            needed = _DISCRIMINATING_SOURCES[domain]
            missing_needed = needed - inspected_source_kinds
            if missing_needed:
                score -= 0.05 * len(missing_needed)

            raw_scores[domain] = max(0.05, min(0.92, round(score, 3)))

        sorted_scores = sorted(raw_scores.items(), key=lambda item: (-item[1], item[0].value))
        top_score = sorted_scores[0][1]
        second_score = sorted_scores[1][1] if len(sorted_scores) > 1 else 0.0
        margin = top_score - second_score

        hypotheses: list[Hypothesis] = []
        id_map = {domain: f"hyp-{domain.value}" for domain in selected_domains}

        for domain, score in sorted_scores:
            hid = id_map[domain]
            competing_ids = tuple(id_map[d] for d in selected_domains if d != domain)
            # Ensure supporting and refuting sets are strictly disjoint.
            sup_set = list(dict.fromkeys(supporting[domain]))
            ref_set = [eid for eid in dict.fromkeys(refuting[domain]) if eid not in sup_set]
            inc_set = list(dict.fromkeys(inconclusive[domain]))

            if domain == FailureDomain.UNKNOWN:
                sup_set = list(dict.fromkeys(generic_anomaly_ids))
                inc_set = [eid for eid in inc_set if eid not in sup_set]

            needed_kinds = _DISCRIMINATING_SOURCES[domain]
            missing_list: list[str] = []
            for sk in sorted(needed_kinds - inspected_source_kinds, key=lambda s: s.value):
                if sk in available_source_kinds:
                    missing_list.append(f"Uninspected {sk.value} artifact available in bundle")
                else:
                    missing_list.append(f"No {sk.value} artifact present in bundle")

            assumptions: list[str] = []
            if domain != FailureDomain.UNKNOWN and change_evidence[domain]:
                assumptions.append(
                    "Observed change is temporally related; direct causal mechanism requires "
                    "verification."
                )
            if domain == FailureDomain.UNKNOWN:
                assumptions.append(
                    "Unobserved external or transient factors may explain remaining symptoms."
                )

            # Determine status strictly honoring evidence requirements.
            if ref_set and (
                len(ref_set) >= len(sup_set) or refute_weight[domain] >= support_weight[domain]
            ):
                status = HypothesisStatus.REFUTED
                notes = f"Contradicted by {len(ref_set)} healthy/negative evidence item(s)."
            elif (
                domain != FailureDomain.UNKNOWN
                and sup_set
                and score == top_score
                and score >= 0.55
                and margin >= 0.10
            ):
                status = HypothesisStatus.SUPPORTED
                notes = (
                    f"Leading explanation (score={score:.2f}, margin={margin:.2f}) supported "
                    f"by {len(sup_set)} evidence item(s)."
                )
            elif sup_set:
                status = HypothesisStatus.INCONCLUSIVE
                notes = (
                    f"Plausible candidate (score={score:.2f}); competing explanations or "
                    "insufficient discriminating evidence remain."
                )
            else:
                status = HypothesisStatus.PROPOSED
                notes = "Retained as a competing alternative pending discriminating evidence."

            created_at = (
                previous_created_at.get(hid, timestamp)
                if previous_created_at is not None
                else timestamp
            )
            hypotheses.append(
                Hypothesis(
                    hypothesis_id=hid,
                    statement=_DOMAIN_STATEMENTS[domain],
                    category=domain.value,
                    status=status,
                    confidence=score,
                    supporting_evidence_ids=tuple(sup_set),
                    refuting_evidence_ids=tuple(ref_set),
                    inconclusive_evidence_ids=tuple(inc_set),
                    competing_with=competing_ids,
                    assumptions=tuple(assumptions),
                    missing_evidence=tuple(missing_list),
                    uncertainty_notes=notes,
                    created_at=created_at,
                    updated_at=timestamp,
                )
            )

        return tuple(hypotheses)
