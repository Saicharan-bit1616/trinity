"""Counterfactual verification challenging the leading root-cause hypothesis."""

from __future__ import annotations

from trinity.domain.analysis import (
    CounterfactualCheck,
    CounterfactualStatus,
    FailureDomain,
    ObservedFeature,
)
from trinity.domain.models import Evidence, Hypothesis


class CounterfactualVerifier:
    """Tests temporal order, contradictions, alternatives, and falsifiability."""

    def verify(
        self,
        *,
        hypotheses: tuple[Hypothesis, ...],
        features: tuple[ObservedFeature, ...],
        evidence_items: tuple[Evidence, ...],
    ) -> tuple[tuple[CounterfactualCheck, ...], float]:
        """Run counterfactual checks on the leading hypothesis.

        Returns `(checks, total_confidence_delta)`.
        """
        if not hypotheses:
            return (), 0.0

        leading = hypotheses[0]
        runner_up = hypotheses[1] if len(hypotheses) > 1 else None
        evidence_by_id = {ev.evidence_id: ev for ev in evidence_items}

        try:
            lead_domain = FailureDomain(leading.category)
        except ValueError:
            lead_domain = FailureDomain.UNKNOWN

        checks: list[CounterfactualCheck] = []
        total_delta = 0.0

        lead_feats = [f for f in features if f.domain == lead_domain]
        change_feats = [f for f in lead_feats if f.kind == "change" and f.polarity == "supporting"]
        symptom_feats = [
            f for f in lead_feats if f.kind in {"anomaly", "metric"} and f.polarity == "supporting"
        ]

        # 1. Temporal ordering check.
        change_times = [f.observed_at for f in change_feats if f.observed_at is not None]
        symptom_times = [f.observed_at for f in symptom_feats if f.observed_at is not None]
        checked_ids = tuple(dict.fromkeys(f.evidence_id for f in (*change_feats, *symptom_feats)))
        if change_times and symptom_times:
            earliest_change = min(change_times)
            earliest_symptom = min(symptom_times)
            delta_s = (earliest_symptom - earliest_change).total_seconds()
            if delta_s >= 0:
                status = CounterfactualStatus.PASSED
                delta = 0.03
                finding = (
                    f"Earliest relevant change preceded earliest symptom by {delta_s:.1f}s "
                    "(consistent with causal order)."
                )
            elif delta_s >= -30.0:
                status = CounterfactualStatus.WARNING
                delta = -0.05
                finding = (
                    f"Change and symptom occurred within {abs(delta_s):.1f}s (possible clock skew "
                    "or concurrent events; causal direction ambiguous)."
                )
            else:
                status = CounterfactualStatus.FAILED
                delta = -0.22
                finding = (
                    f"Relevant change occurred {abs(delta_s):.1f}s AFTER the first symptom, "
                    "failing temporal precedence."
                )
        else:
            status = CounterfactualStatus.WARNING
            delta = -0.03
            finding = (
                "Cannot strictly verify change-before-symptom ordering due to missing change "
                "records or timestamps."
            )
        total_delta += delta
        checks.append(
            CounterfactualCheck(
                check_id="cf-temporal-order",
                name="Temporal Ordering Check",
                status=status,
                hypothesis_id=leading.hypothesis_id,
                question="Did the hypothesized trigger occur before the first observed symptom?",
                finding=finding,
                falsification_criterion=(
                    "Proof that symptoms began strictly before the hypothesized change refutes "
                    f"{leading.hypothesis_id}."
                ),
                evidence_ids_checked=checked_ids,
                confidence_delta=delta,
            )
        )

        # 2. Contradiction check.
        if leading.refuting_evidence_ids:
            ref_count = len(leading.refuting_evidence_ids)
            delta = -min(0.30, 0.14 * ref_count)
            status = (
                CounterfactualStatus.FAILED
                if ref_count >= len(leading.supporting_evidence_ids)
                else CounterfactualStatus.WARNING
            )
            finding = (
                f"Found {ref_count} contradicting evidence item(s) against "
                f"{leading.hypothesis_id}: {list(leading.refuting_evidence_ids)}."
            )
        else:
            status = CounterfactualStatus.PASSED
            delta = 0.0
            finding = f"No inspected evidence directly contradicts {leading.hypothesis_id}."
        total_delta += delta
        checks.append(
            CounterfactualCheck(
                check_id="cf-contradictions",
                name="Contradictory Evidence Check",
                status=status,
                hypothesis_id=leading.hypothesis_id,
                question="Does any observed healthy metric or log refute the leading hypothesis?",
                finding=finding,
                falsification_criterion=(
                    f"Healthy verification metrics proving '{leading.category}' operated normally "
                    "during the incident window would refute this hypothesis."
                ),
                evidence_ids_checked=leading.refuting_evidence_ids,
                confidence_delta=delta,
            )
        )

        # 3. Alternative explanation / margin check.
        if runner_up is not None:
            margin = leading.confidence - runner_up.confidence
            alt_evidence = tuple(
                dict.fromkeys(
                    (*runner_up.supporting_evidence_ids, *runner_up.refuting_evidence_ids)
                )
            )
            if margin < 0.12:
                status = CounterfactualStatus.WARNING
                delta = -0.10
                finding = (
                    f"Alternative '{runner_up.hypothesis_id}' (confidence="
                    f"{runner_up.confidence:.2f}) remains close to leading hypothesis "
                    f"(margin={margin:.2f})."
                )
            elif margin < 0.20:
                status = CounterfactualStatus.WARNING
                delta = -0.04
                finding = (
                    f"Moderate separation (margin={margin:.2f}) over '{runner_up.hypothesis_id}'."
                )
            else:
                status = CounterfactualStatus.PASSED
                delta = 0.02
                finding = (
                    f"Clear separation (margin={margin:.2f}) over runner-up "
                    f"'{runner_up.hypothesis_id}'."
                )
            total_delta += delta
            checks.append(
                CounterfactualCheck(
                    check_id="cf-alternative-explanations",
                    name="Alternative Explanation Check",
                    status=status,
                    hypothesis_id=leading.hypothesis_id,
                    question="Can a competing hypothesis explain the observations equally well?",
                    finding=finding,
                    falsification_criterion=(
                        f"Discriminating evidence confirming '{runner_up.category}' as the primary "
                        "trigger would supersede the leading hypothesis."
                    ),
                    evidence_ids_checked=alt_evidence,
                    confidence_delta=delta,
                )
            )

        # 4. Correlation-vs-causation & multi-source corroboration check.
        supporting_kinds = {
            evidence_by_id[eid].provenance.source.source_kind
            for eid in leading.supporting_evidence_ids
            if eid in evidence_by_id
        }
        if change_feats and not symptom_feats:
            status = CounterfactualStatus.FAILED
            delta = -0.18
            finding = (
                "Hypothesis relies on a change event alone with no corroborating error/metric "
                "symptom (correlation does not establish causation)."
            )
        elif len(supporting_kinds) >= 2:
            status = CounterfactualStatus.PASSED
            delta = 0.03
            names = ", ".join(sorted(k.value for k in supporting_kinds))
            finding = (
                f"Corroborated across {len(supporting_kinds)} independent source types: {names}."
            )
        elif len(supporting_kinds) == 1:
            status = CounterfactualStatus.WARNING
            delta = -0.08
            only_kind = next(iter(supporting_kinds)).value
            finding = (
                f"Supported by only a single source type ('{only_kind}'); independent "
                "corroboration is missing."
            )
        else:
            status = CounterfactualStatus.FAILED
            delta = -0.20
            finding = "No supporting source evidence backs the leading hypothesis."
        total_delta += delta
        checks.append(
            CounterfactualCheck(
                check_id="cf-corroboration",
                name="Multi-Source Corroboration Check",
                status=status,
                hypothesis_id=leading.hypothesis_id,
                question=(
                    "Is the hypothesis corroborated beyond a single source or mere correlation?"
                ),
                finding=finding,
                falsification_criterion=(
                    "Reproducing or confirming the failure independently via a different source "
                    "type would validate this hypothesis; absence weakens it."
                ),
                evidence_ids_checked=leading.supporting_evidence_ids,
                confidence_delta=delta,
            )
        )

        return tuple(checks), round(total_delta, 3)
