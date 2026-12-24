import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { GitBranch } from "lucide-react";

import {
  BlastRadiusPanel,
  CausalTimeline,
  CounterfactualPanel,
  DiagnosisOverview,
  MarkdownReportViewer,
} from "../components/diagnosis";
import { EmptyState } from "../components/ui";
import { selectInvestigationState, useInvestigation } from "../state";

export function DiagnosisTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);

  const evidenceIdSet = useMemo(() => {
    if (runState.status !== "completed") {
      return new Set<string>();
    }
    return new Set(runState.data.outcome.report.evidence.map((item) => item.evidence_id));
  }, [runState]);

  if (runState.status !== "completed") {
    return (
      <EmptyState
        icon={<GitBranch className="h-5 w-5" aria-hidden="true" />}
        title="No diagnosis generated yet"
        description="Start the investigation to view the engine's real root-cause diagnosis, uncertainty assessment, counterfactual checks, observed timeline facts, inferred causal links, blast radius, and full Markdown report."
      />
    );
  }

  const {
    outcome,
    confidence_note: confidenceNote,
    markdown_report: markdownReport,
  } = runState.data;
  const { report } = outcome;

  return (
    <div className="flex flex-col gap-8">
      {/* 1 & 2. Diagnosis overview + Confidence & uncertainty */}
      <DiagnosisOverview
        scenarioId={scenarioId}
        diagnosis={report.diagnosis}
        evidenceIdSet={evidenceIdSet}
        confidenceNote={confidenceNote}
        confidenceRationale={outcome.confidence_rationale}
        reportLimitations={report.limitations}
        recommendedNextChecks={report.recommended_next_checks}
      />

      {/* 3. Counterfactual verification */}
      <CounterfactualPanel
        scenarioId={scenarioId}
        counterfactuals={outcome.counterfactuals}
        evidenceIdSet={evidenceIdSet}
      />

      {/* 4 & 5. Observed causal timeline + Inferred causal links */}
      <CausalTimeline
        scenarioId={scenarioId}
        timeline={outcome.timeline}
        causalLinks={outcome.causal_links}
        evidenceIdSet={evidenceIdSet}
      />

      {/* 6. Blast-radius analysis */}
      <BlastRadiusPanel
        scenarioId={scenarioId}
        blastRadius={outcome.blast_radius}
        evidenceIdSet={evidenceIdSet}
      />

      {/* 7. Full Markdown investigation report */}
      <MarkdownReportViewer
        markdown={markdownReport}
        filename={`trinity-${scenarioId}-${report.report_id}.md`}
      />
    </div>
  );
}
