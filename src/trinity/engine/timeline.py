"""Causal timeline construction and blast-radius assessment."""

from __future__ import annotations

from collections import defaultdict, deque
from datetime import UTC, datetime

from trinity.domain.analysis import (
    BlastRadiusAssessment,
    FailureDomain,
    InferredCausalLink,
    ObservedFeature,
    TimelineEvent,
    TimelinePhase,
)
from trinity.domain.models import Evidence, IncidentSignal, SourceKind

_PHASE_RANK: dict[TimelinePhase, int] = {
    TimelinePhase.CHANGE: 0,
    TimelinePhase.TRIGGER: 1,
    TimelinePhase.SYMPTOM: 2,
    TimelinePhase.IMPACT: 3,
    TimelinePhase.VERIFICATION: 4,
    TimelinePhase.CONTEXT: 5,
}


class TimelineBuilder:
    """Orders observed facts temporally and distinguishes them from inferred causal links."""

    def build(
        self,
        *,
        signal: IncidentSignal,
        evidence_items: tuple[Evidence, ...],
        features: tuple[ObservedFeature, ...],
        primary_domain: FailureDomain,
    ) -> tuple[
        tuple[TimelineEvent, ...],
        tuple[InferredCausalLink, ...],
        BlastRadiusAssessment,
    ]:
        """Construct timeline events, inferred causal links, and blast radius."""
        events: list[TimelineEvent] = []
        features_by_ev: dict[str, list[ObservedFeature]] = defaultdict(list)
        for feat in features:
            features_by_ev[feat.evidence_id].append(feat)

        for seq, ev in enumerate(evidence_items, start=1):
            ev_feats = features_by_ev.get(ev.evidence_id, [])
            phase = self._classify_phase(ev, ev_feats, primary_domain)
            domain = self._pick_domain(ev_feats, primary_domain)
            ts = self._pick_timestamp(ev, ev_feats)
            comps: list[str] = []
            for f in ev_feats:
                for c in f.components:
                    if c not in comps:
                        comps.append(c)
            if ev.provenance.source.source_kind == SourceKind.ALERT:
                for c in signal.affected_components:
                    if c not in comps:
                        comps.append(c)

            summary = ev.summary
            if ev_feats:
                best = max(ev_feats, key=lambda f: f.weight)
                summary = f"{ev.summary} [{best.summary}]"

            events.append(
                TimelineEvent(
                    event_id=f"tl-{seq:04d}",
                    evidence_id=ev.evidence_id,
                    timestamp=ts,
                    phase=phase,
                    source_kind=ev.provenance.source.source_kind,
                    domain=domain,
                    summary=summary,
                    components=tuple(comps),
                    is_observed_fact=True,
                )
            )

        epoch_max = datetime(9999, 12, 31, tzinfo=UTC)
        ordered = tuple(
            sorted(
                events,
                key=lambda e: (
                    e.timestamp if e.timestamp is not None else epoch_max,
                    _PHASE_RANK[e.phase],
                    e.evidence_id,
                ),
            )
        )

        causal_links = self._infer_causal_links(ordered, primary_domain)
        blast_radius = self._assess_blast_radius(
            signal=signal,
            events=ordered,
            features=features,
            primary_domain=primary_domain,
        )
        return ordered, causal_links, blast_radius

    @staticmethod
    def _classify_phase(
        evidence: Evidence,
        ev_feats: list[ObservedFeature],
        primary_domain: FailureDomain,
    ) -> TimelinePhase:
        if any(f.kind == "change" for f in ev_feats):
            return TimelinePhase.CHANGE
        if evidence.provenance.source.source_kind == SourceKind.ALERT:
            return TimelinePhase.IMPACT
        if any(f.kind in {"anomaly", "metric"} and f.domain == primary_domain for f in ev_feats):
            return TimelinePhase.SYMPTOM
        if any(f.kind in {"anomaly", "metric"} for f in ev_feats):
            return TimelinePhase.IMPACT
        if any(f.kind == "healthy" for f in ev_feats):
            return TimelinePhase.VERIFICATION
        return TimelinePhase.CONTEXT

    @staticmethod
    def _pick_domain(
        ev_feats: list[ObservedFeature],
        primary_domain: FailureDomain,
    ) -> FailureDomain:
        if not ev_feats:
            return FailureDomain.UNKNOWN
        domain_feats = [f for f in ev_feats if f.domain == primary_domain]
        if domain_feats:
            return primary_domain
        non_unknown = [f for f in ev_feats if f.domain != FailureDomain.UNKNOWN]
        if non_unknown:
            return max(non_unknown, key=lambda f: f.weight).domain
        return FailureDomain.UNKNOWN

    @staticmethod
    def _pick_timestamp(
        evidence: Evidence,
        ev_feats: list[ObservedFeature],
    ) -> datetime | None:
        feat_times = [f.observed_at for f in ev_feats if f.observed_at is not None]
        if feat_times:
            return min(feat_times)
        return evidence.observed_at

    @staticmethod
    def _infer_causal_links(
        ordered_events: tuple[TimelineEvent, ...],
        primary_domain: FailureDomain,
    ) -> tuple[InferredCausalLink, ...]:
        """Infer candidate causal/propagation links without presenting them as proven facts."""
        links: list[InferredCausalLink] = []
        changes = [
            e
            for e in ordered_events
            if e.phase == TimelinePhase.CHANGE and e.domain == primary_domain
        ]
        symptoms = [
            e
            for e in ordered_events
            if e.phase == TimelinePhase.SYMPTOM and e.domain == primary_domain
        ]
        impacts = [e for e in ordered_events if e.phase == TimelinePhase.IMPACT]

        if changes and symptoms:
            first_change = changes[0]
            first_symptom = symptoms[0]
            delta: float | None = None
            conf = 0.45
            if first_change.timestamp is not None and first_symptom.timestamp is not None:
                delta = (first_symptom.timestamp - first_change.timestamp).total_seconds()
                if delta >= 0:
                    conf = 0.72
                    rationale = (
                        f"Inferred link: change in domain '{primary_domain.value}' preceded "
                        f"primary symptom by {delta:.1f}s (temporal precedence, not proof)."
                    )
                else:
                    conf = 0.20
                    rationale = (
                        "Weak/reversed temporal order: change followed symptom by "
                        f"{abs(delta):.1f}s."
                    )
            else:
                rationale = (
                    f"Inferred link: change and symptom share domain '{primary_domain.value}', "
                    "but timestamps are incomplete."
                )
            links.append(
                InferredCausalLink(
                    from_evidence_id=first_change.evidence_id,
                    to_evidence_id=first_symptom.evidence_id,
                    from_component=first_change.components[0] if first_change.components else None,
                    to_component=first_symptom.components[0] if first_symptom.components else None,
                    temporal_delta_seconds=delta,
                    confidence=conf,
                    rationale=rationale,
                    inferred=True,
                )
            )

        if symptoms and impacts:
            first_symptom = symptoms[0]
            for impact in impacts[:3]:
                if impact.evidence_id == first_symptom.evidence_id:
                    continue
                delta = None
                if first_symptom.timestamp is not None and impact.timestamp is not None:
                    delta = (impact.timestamp - first_symptom.timestamp).total_seconds()
                    if delta < -5.0:
                        continue
                links.append(
                    InferredCausalLink(
                        from_evidence_id=first_symptom.evidence_id,
                        to_evidence_id=impact.evidence_id,
                        from_component=(
                            first_symptom.components[0] if first_symptom.components else None
                        ),
                        to_component=impact.components[0] if impact.components else None,
                        temporal_delta_seconds=delta,
                        confidence=0.60 if delta is not None and delta >= 0 else 0.35,
                        rationale=(
                            "Inferred propagation from observed symptom to subsequent impact/alert."
                        ),
                        inferred=True,
                    )
                )

        return tuple(links)

    @staticmethod
    def _assess_blast_radius(
        *,
        signal: IncidentSignal,
        events: tuple[TimelineEvent, ...],
        features: tuple[ObservedFeature, ...],
        primary_domain: FailureDomain,
    ) -> BlastRadiusAssessment:
        """Separate directly observed impact from inferred downstream exposure."""
        direct: list[str] = list(signal.affected_components)
        supporting_ids: list[str] = []
        adj: dict[str, set[str]] = defaultdict(set)

        for feat in features:
            if feat.kind in {"anomaly", "metric"} and feat.polarity == "supporting":
                supporting_ids.append(feat.evidence_id)
                for comp in feat.components:
                    if comp not in direct:
                        direct.append(comp)
            if feat.kind == "dependency":
                supporting_ids.append(feat.evidence_id)
                for comp in feat.components:
                    for down in feat.downstream_components:
                        adj[comp].add(down)
                    for up in feat.upstream_components:
                        adj[up].add(comp)

        observed_comps = set(direct)
        for ev in events:
            if ev.phase in {TimelinePhase.SYMPTOM, TimelinePhase.IMPACT}:
                observed_comps.update(ev.components)

        # BFS over dependency graph starting from directly affected components.
        observed_downstream: list[str] = []
        potential_downstream: list[str] = []
        paths: list[tuple[str, ...]] = []
        visited = set(direct)

        queue: deque[tuple[str, tuple[str, ...]]] = deque((c, (c,)) for c in direct)
        while queue:
            node, path = queue.popleft()
            if len(path) > 4:
                continue
            for nxt in sorted(adj.get(node, ())):
                if nxt in visited:
                    continue
                visited.add(nxt)
                new_path = (*path, nxt)
                paths.append(new_path)
                if nxt in observed_comps:
                    observed_downstream.append(nxt)
                else:
                    potential_downstream.append(nxt)
                queue.append((nxt, new_path))

        # Surface any observed component from impact events not already listed.
        for ev in events:
            if ev.phase == TimelinePhase.IMPACT and ev.domain == primary_domain:
                for comp in ev.components:
                    if comp not in direct and comp not in observed_downstream:
                        observed_downstream.append(comp)

        if direct or observed_downstream or potential_downstream:
            parts: list[str] = []
            if direct:
                parts.append(f"directly observed: {', '.join(dict.fromkeys(direct))}")
            if observed_downstream:
                parts.append(
                    f"observed downstream: {', '.join(dict.fromkeys(observed_downstream))}"
                )
            if potential_downstream:
                parts.append(
                    "potentially exposed via dependencies (unconfirmed): "
                    f"{', '.join(dict.fromkeys(potential_downstream))}"
                )
            summary = "; ".join(parts) + "."
            confidence = 0.72 if observed_downstream else (0.58 if direct else 0.35)
        else:
            summary = "Insufficient component metadata to quantify downstream blast radius."
            confidence = 0.25

        return BlastRadiusAssessment(
            directly_affected_components=tuple(dict.fromkeys(direct)),
            observed_downstream_components=tuple(dict.fromkeys(observed_downstream)),
            potentially_affected_components=tuple(dict.fromkeys(potential_downstream)),
            propagation_paths=tuple(paths),
            supporting_evidence_ids=tuple(dict.fromkeys(supporting_ids)),
            confidence=confidence,
            summary=summary,
        )
