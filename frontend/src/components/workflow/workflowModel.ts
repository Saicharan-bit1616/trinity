import type {
  InvestigationOutcome,
  InvestigationStep,
  ScenarioManifestResponse,
} from "../../api";
import { deriveConfidenceBand, formatIdentifierLabel } from "../../lib";

export type WorkflowNodeId =
  | "detection"
  | "evidence"
  | "planner"
  | "hyp_gen"
  | "hyp_test"
  | "branch_support"
  | "branch_refute"
  | "branch_inconclusive"
  | "diagnosis"
  | "timeline_blast"
  | "counterfactual"
  | "replay"
  | "remediation_plan"
  | "human_approval";

export type WorkflowNodeStatus =
  | "completed"
  | "warning"
  | "active"
  | "ready"
  | "planned"
  | "unavailable";

export type WorkflowNodeKind = "stage" | "hub" | "branch" | "planned";

export interface WorkflowNodeMetric {
  readonly label: string;
  readonly value: string;
}

export interface WorkflowNodeData {
  readonly id: WorkflowNodeId;
  readonly stepCode: string;
  readonly title: string;
  readonly subtitle: string;
  readonly kind: WorkflowNodeKind;
  readonly level: 1 | 2;
  readonly status: WorkflowNodeStatus;
  readonly description: string;
  readonly targetTab?: string;
  readonly metrics: readonly WorkflowNodeMetric[];
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly steps: readonly InvestigationStep[];
  readonly notes: readonly string[];
  readonly upstreamIds: readonly WorkflowNodeId[];
  readonly downstreamIds: readonly WorkflowNodeId[];
}

export interface WorkflowEdgeData {
  readonly id: string;
  readonly from: WorkflowNodeId;
  readonly to: WorkflowNodeId;
  readonly kind: "solid" | "dashed" | "loop" | "planned";
  readonly label?: string;
}

export interface WorkflowGraph {
  readonly nodes: readonly WorkflowNodeData[];
  readonly nodeMap: ReadonlyMap<WorkflowNodeId, WorkflowNodeData>;
  readonly edges: readonly WorkflowEdgeData[];
}

/**
 * Maps a real recorded `InvestigationStep` to the primary workflow node it
 * exercises during client-side trace playback.
 */
export function mapStepToWorkflowNode(step: InvestigationStep): WorkflowNodeId {
  const tool = (step.tool_name ?? "").toLowerCase();
  const name = step.name.toLowerCase();
  if (tool === "read_signal" || name.includes("ingest incident signal")) {
    return "detection";
  }
  if (
    tool.startsWith("read_") ||
    name.startsWith("inspect ") ||
    step.evidence_ids_produced.length > 0
  ) {
    return step.hypothesis_ids_affected.length > 0 ? "planner" : "evidence";
  }
  if (step.hypothesis_ids_affected.length > 0) {
    return "hyp_test";
  }
  return "planner";
}

/**
 * Returns the workflow edges highlighted while a recorded step plays back.
 */
export function getActiveEdgesForStep(step: InvestigationStep): readonly string[] {
  const tool = (step.tool_name ?? "").toLowerCase();
  if (tool === "read_signal") {
    return ["detection->evidence", "evidence->planner"];
  }
  if (step.hypothesis_ids_affected.length > 0) {
    return [
      "evidence->planner",
      "planner->evidence",
      "planner->hyp_test",
      "hyp_test->branch_support",
      "hyp_test->branch_refute",
      "hyp_test->branch_inconclusive",
    ];
  }
  return ["detection->evidence", "evidence->planner"];
}

export function buildWorkflowGraph(
  outcome: InvestigationOutcome | null,
  manifest: ScenarioManifestResponse | null,
  replayVerified?: boolean | null,
): WorkflowGraph {
  const evidence = outcome?.report.evidence ?? [];
  const hypotheses = outcome?.report.hypotheses ?? [];
  const steps = outcome?.trace.steps ?? [];
  const counterfactuals = outcome?.counterfactuals ?? [];
  const timeline = outcome?.timeline ?? [];
  const causalLinks = outcome?.causal_links ?? [];
  const blast = outcome?.blast_radius ?? null;
  const diagnosis = outcome?.report.diagnosis ?? null;
  const detection = outcome?.detection ?? null;
  const usage = outcome?.resource_usage ?? null;

  const redactedCount = evidence.filter((e) => e.redaction_applied).length;
  const sourceKinds = Array.from(new Set(evidence.map((e) => e.provenance.source.source_kind)));
  const signalSteps = steps.filter(
    (s) => (s.tool_name ?? "").toLowerCase() === "read_signal",
  );
  const readSteps = steps.filter((s) => {
    const t = (s.tool_name ?? "").toLowerCase();
    return t.startsWith("read_") && t !== "read_signal";
  });
  const plannerSteps = steps.filter((s) => s.sequence > 0);

  const supportIds = Array.from(
    new Set(hypotheses.flatMap((h) => h.supporting_evidence_ids)),
  );
  const refuteIds = Array.from(
    new Set(hypotheses.flatMap((h) => h.refuting_evidence_ids)),
  );
  const inconclusiveIds = Array.from(
    new Set(hypotheses.flatMap((h) => h.inconclusive_evidence_ids)),
  );

  const cfPassed = counterfactuals.filter((c) => c.status === "passed").length;
  const cfWarn = counterfactuals.filter((c) => c.status === "warning").length;
  const cfFail = counterfactuals.filter((c) => c.status === "failed").length;

  const conf = diagnosis?.uncertainty.confidence;
  const confBand = typeof conf === "number" && Number.isFinite(conf) ? deriveConfidenceBand(conf) : null;

  const isUncertain =
    diagnosis?.status === "insufficient_evidence" || diagnosis?.status === "inconclusive";

  const preRun = outcome === null;

  const nodes: WorkflowNodeData[] = [
    {
      id: "detection",
      stepCode: "01",
      title: "Incident Detection",
      subtitle: detection ? `${detection.severity} · ${detection.status}` : "Signal & severity",
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : detection?.status === "confirmed_incident" ? "completed" : "warning",
      description:
        "Ingests the initiating alert signal, classifies whether an incident is present, assigns severity, and scopes candidate failure domains and affected components.",
      targetTab: "progress",
      metrics: detection
        ? [
            { label: "Status", value: formatIdentifierLabel(detection.status) },
            { label: "Severity", value: detection.severity },
            { label: "Primary domain", value: formatIdentifierLabel(detection.primary_domain) },
            { label: "Affected", value: String(detection.affected_components.length) },
          ]
        : [
            { label: "Bundle", value: manifest?.bundle_id ?? "Pending" },
            { label: "Artifacts", value: manifest ? String(manifest.artifact_count) : "—" },
          ],
      inputs: manifest
        ? [`Bundle manifest: ${manifest.bundle_id}`, `${manifest.artifact_count} catalogued artifacts`]
        : ["Incident bundle manifest", "Initiating alert signal"],
      outputs: detection
        ? [
            `Detection: ${detection.status}`,
            `Domain: ${formatIdentifierLabel(detection.primary_domain)}`,
            `Components: ${detection.affected_components.join(", ") || "None observed"}`,
          ]
        : ["Detection classification (runs on investigation start)"],
      evidenceIds: detection?.anomaly_evidence_ids ?? [],
      steps: signalSteps,
      notes: detection
        ? [detection.rationale]
        : ["Start the investigation to run the real detection engine."],
      upstreamIds: [],
      downstreamIds: ["evidence"],
    },
    {
      id: "evidence",
      stepCode: "02",
      title: "Evidence Collection",
      subtitle: preRun
        ? manifest
          ? `${manifest.artifact_count} bundle artifacts`
          : "Read-only connectors"
        : `${evidence.length} records · ${sourceKinds.length} kinds`,
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : evidence.length > 0 ? "completed" : "warning",
      description:
        "Reads bundle artifacts through strictly read-only connectors, applies secret redaction before recording, and appends immutable SHA-256-hashed items to the Evidence Ledger.",
      targetTab: "evidence",
      metrics: preRun
        ? [
            { label: "Readable categories", value: manifest ? String(manifest.evidence_categories.length) : "—" },
            { label: "Mode", value: "read_only" },
          ]
        : [
            { label: "Evidence recorded", value: String(evidence.length) },
            { label: "Source kinds", value: String(sourceKinds.length) },
            { label: "Redacted records", value: String(redactedCount) },
            {
              label: "Artifacts read",
              value: usage ? `${usage.artifacts_inspected} / ${usage.artifacts_available}` : "—",
            },
          ],
      inputs: [
        "Read-only filesystem incident bundle",
        "Targeted read requests from Adaptive Planner",
      ],
      outputs: preRun
        ? ["Append-only Evidence Ledger with SHA-256 hashes"]
        : [
            `${evidence.length} hashed evidence record(s)`,
            `Sources: ${sourceKinds.join(", ") || "none"}`,
            `${redactedCount} record(s) with secret redaction applied`,
          ],
      evidenceIds: evidence.map((e) => e.evidence_id),
      steps: readSteps,
      notes: [
        "All connectors operate read-only; no shell execution or file mutation occurs.",
        ...(redactedCount > 0 ? [`${redactedCount} evidence item(s) had secrets redacted before storage.`] : []),
      ],
      upstreamIds: ["detection", "planner"],
      downstreamIds: ["planner", "hyp_gen"],
    },
    {
      id: "planner",
      stepCode: "HUB",
      title: "Adaptive Planner",
      subtitle: outcome
        ? `${usage?.steps_executed ?? steps.length} steps · ${formatIdentifierLabel(outcome.termination_reason)}`
        : "Information-gain loop",
      kind: "hub",
      level: 1,
      status: preRun ? "ready" : "completed",
      description:
        "Orchestrates bounded read-only investigation steps. Scores unseen artifacts by expected information gain and hypothesis discrimination until proof threshold or budget exhaustion.",
      targetTab: "progress",
      metrics: outcome && usage
        ? [
            { label: "Steps executed", value: String(usage.steps_executed) },
            { label: "Tool calls", value: String(usage.tool_calls_executed) },
            { label: "Elapsed", value: `${usage.elapsed_ms.toFixed(1)} ms` },
            { label: "Stop reason", value: outcome.termination_reason },
          ]
        : [
            { label: "Execution mode", value: "Bounded, read-only" },
            { label: "Streaming", value: "Synchronous (no SSE)" },
          ],
      inputs: [
        "Current Evidence Ledger coverage",
        "Open hypothesis evidence gaps",
        "Configured step / tool / time budget",
      ],
      outputs: outcome
        ? [
            `${plannerSteps.length} adaptive inspection action(s)`,
            `Termination: ${outcome.termination_reason}`,
          ]
        : ["Next highest-priority read-only artifact inspection"],
      evidenceIds: Array.from(new Set(plannerSteps.flatMap((s) => s.evidence_ids_produced))),
      steps: plannerSteps,
      notes: outcome
        ? [outcome.termination_rationale]
        : ["Note: backend execution is synchronous; trace playback walks the recorded sequence client-side."],
      upstreamIds: ["evidence", "hyp_test"],
      downstreamIds: ["evidence", "hyp_test"],
    },
    {
      id: "hyp_gen",
      stepCode: "03",
      title: "Hypothesis Generation",
      subtitle: preRun ? "Candidate causes" : `${hypotheses.length} candidates`,
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : hypotheses.length > 0 ? "completed" : "warning",
      description:
        "Creates competing root-cause hypotheses across failure domains so the engine actively tests alternatives instead of anchoring on the first plausible alert.",
      targetTab: "hypotheses",
      metrics: preRun
        ? [{ label: "Mode", value: "Multi-hypothesis" }]
        : [
            { label: "Candidates", value: String(hypotheses.length) },
            {
              label: "Categories",
              value: String(new Set(hypotheses.map((h) => h.category)).size),
            },
          ],
      inputs: ["Detection classification", "Initial evidence observations"],
      outputs: hypotheses.length > 0
        ? hypotheses.map((h) => `${h.hypothesis_id} (${h.status})`)
        : ["Candidate root-cause hypothesis set"],
      evidenceIds: [],
      steps: [],
      notes: hypotheses.length > 0
        ? ["All candidate hypotheses are evaluated side-by-side against recorded evidence."]
        : ["No hypotheses generated yet."],
      upstreamIds: ["evidence"],
      downstreamIds: ["hyp_test"],
    },
    {
      id: "hyp_test",
      stepCode: "04",
      title: "Hypothesis Testing",
      subtitle: preRun
        ? "Support / refute / inconclusive"
        : `${supportIds.length}S · ${refuteIds.length}R · ${inconclusiveIds.length}I`,
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : isUncertain ? "warning" : "completed",
      description:
        "Links every collected evidence record to candidate hypotheses as supporting, refuting, or inconclusive — flagging evidence gaps back to the Adaptive Planner.",
      targetTab: "hypotheses",
      metrics: preRun
        ? [{ label: "Branches", value: "3 conditional paths" }]
        : [
            { label: "Supported", value: String(hypotheses.filter((h) => h.status === "supported").length) },
            { label: "Refuted", value: String(hypotheses.filter((h) => h.status === "refuted").length) },
            {
              label: "Inconclusive",
              value: String(hypotheses.filter((h) => h.status === "inconclusive").length),
            },
          ],
      inputs: ["Candidate hypotheses", "Redacted Evidence Ledger items"],
      outputs: [
        "Supporting evidence links",
        "Refuting evidence links",
        "Inconclusive evidence & gap signals",
      ],
      evidenceIds: Array.from(new Set([...supportIds, ...refuteIds, ...inconclusiveIds])),
      steps: steps.filter((s) => s.hypothesis_ids_affected.length > 0),
      notes: [
        "Heuristic scores compare relative evidentiary weight; they are not calibrated probabilities.",
      ],
      upstreamIds: ["hyp_gen", "planner"],
      downstreamIds: ["branch_support", "branch_refute", "branch_inconclusive", "planner"],
    },
    {
      id: "branch_support",
      stepCode: "COND",
      title: "Supporting Evidence",
      subtitle: preRun ? "Consistent signal" : `${supportIds.length} unique record${supportIds.length === 1 ? "" : "s"}`,
      kind: "branch",
      level: 1,
      status: preRun ? "ready" : supportIds.length > 0 ? "completed" : "warning",
      description: "Evidence records consistent with one or more candidate hypotheses.",
      targetTab: "hypotheses",
      metrics: [{ label: "Unique evidence IDs", value: preRun ? "—" : String(supportIds.length) }],
      inputs: ["Hypothesis-evidence evaluation"],
      outputs: ["Positive weight toward candidate ranking"],
      evidenceIds: supportIds,
      steps: [],
      notes: ["Supporting observations alone never prove causation without counterfactual checks."],
      upstreamIds: ["hyp_test"],
      downstreamIds: ["diagnosis"],
    },
    {
      id: "branch_refute",
      stepCode: "COND",
      title: "Refuting Evidence",
      subtitle: preRun ? "Contradicting signal" : `${refuteIds.length} unique record${refuteIds.length === 1 ? "" : "s"}`,
      kind: "branch",
      level: 1,
      status: preRun ? "ready" : refuteIds.length > 0 ? "completed" : "ready",
      description: "Evidence records that contradict or weaken alternative hypotheses.",
      targetTab: "hypotheses",
      metrics: [{ label: "Unique evidence IDs", value: preRun ? "—" : String(refuteIds.length) }],
      inputs: ["Hypothesis-evidence evaluation"],
      outputs: ["Eliminates or weakens unsupported explanations"],
      evidenceIds: refuteIds,
      steps: [],
      notes: ["Refuting alternative explanations raises confidence margin only when observed directly."],
      upstreamIds: ["hyp_test"],
      downstreamIds: ["diagnosis"],
    },
    {
      id: "branch_inconclusive",
      stepCode: "COND",
      title: "Inconclusive / Gap",
      subtitle: preRun ? "Triggers loop if open" : `${inconclusiveIds.length} unique record${inconclusiveIds.length === 1 ? "" : "s"}`,
      kind: "branch",
      level: 1,
      status: preRun ? "ready" : inconclusiveIds.length > 0 ? "warning" : "ready",
      description:
        "Ambiguous or partial observations that cannot cleanly confirm or refute a hypothesis, driving further inspection or honest uncertainty disclosure.",
      targetTab: "hypotheses",
      metrics: [{ label: "Unique evidence IDs", value: preRun ? "—" : String(inconclusiveIds.length) }],
      inputs: ["Hypothesis-evidence evaluation"],
      outputs: ["Uncertainty notes and gap indicators"],
      evidenceIds: inconclusiveIds,
      steps: [],
      notes: ["TRACEFORGE prefers reporting insufficient_evidence over guessing a root cause."],
      upstreamIds: ["hyp_test"],
      downstreamIds: ["diagnosis"],
    },
    {
      id: "diagnosis",
      stepCode: "05",
      title: "Root Cause Diagnosis",
      subtitle: diagnosis
        ? `${diagnosis.status} · ${typeof conf === "number" ? conf.toFixed(2) : "—"}`
        : "Cause & uncertainty",
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : isUncertain ? "warning" : "completed",
      description:
        "Synthesizes the leading candidate explanation, supporting/contradicting evidence IDs, explicit uncertainty assessment, assumptions, and limitations.",
      targetTab: "diagnosis",
      metrics: diagnosis
        ? [
            { label: "Status", value: diagnosis.status },
            {
              label: "Heuristic score",
              value: typeof conf === "number" ? `${conf.toFixed(2)} (${confBand})` : "—",
            },
            { label: "Primary hyp", value: diagnosis.primary_hypothesis_id ?? "None" },
            { label: "Alternatives", value: String(diagnosis.alternative_hypothesis_ids.length) },
          ]
        : [{ label: "Confidence model", value: "Heuristic (0.05–0.92)" }],
      inputs: ["Ranked competing hypotheses", "Supporting, refuting & inconclusive evidence"],
      outputs: diagnosis
        ? [diagnosis.summary]
        : ["Diagnosis status, summary, and uncertainty disclosures"],
      evidenceIds: diagnosis
        ? Array.from(
            new Set([
              ...diagnosis.supporting_evidence_ids,
              ...diagnosis.contradicting_evidence_ids,
            ]),
          )
        : [],
      steps: [],
      notes: diagnosis
        ? [
            "Confidence is a heuristic score, not a calibrated probability.",
            ...(diagnosis.uncertainty.notes ? [diagnosis.uncertainty.notes] : []),
          ]
        : ["Not yet generated for this scenario."],
      upstreamIds: ["branch_support", "branch_refute", "branch_inconclusive"],
      downstreamIds: ["timeline_blast", "counterfactual"],
    },
    {
      id: "timeline_blast",
      stepCode: "06",
      title: "Timeline & Blast Radius",
      subtitle: preRun
        ? "Facts vs inferred"
        : `${timeline.length} events · ${causalLinks.length} inferred`,
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : "completed",
      description:
        "Separates timestamped observed facts from dashed inferred causal links and models direct, observed downstream, and unconfirmed potential service impact.",
      targetTab: "diagnosis",
      metrics: preRun
        ? [{ label: "Graph type", value: "Observed vs inferred" }]
        : [
            { label: "Timeline events", value: String(timeline.length) },
            { label: "Inferred links", value: String(causalLinks.length) },
            { label: "Direct impact", value: String(blast?.directly_affected_components.length ?? 0) },
            {
              label: "Potential (unconf.)",
              value: String(blast?.potentially_affected_components.length ?? 0),
            },
          ],
      inputs: ["Dated Evidence Ledger items", "Dependency propagation rules"],
      outputs: blast
        ? [blast.summary]
        : ["Observed timeline, inferred arcs, and blast-radius map"],
      evidenceIds: blast?.supporting_evidence_ids ?? [],
      steps: [],
      notes: [
        "Inferred causal links reflect temporal/structural correlation — not controlled reproduction.",
      ],
      upstreamIds: ["diagnosis"],
      downstreamIds: ["replay"],
    },
    {
      id: "counterfactual",
      stepCode: "07",
      title: "Counterfactual Checks",
      subtitle: preRun
        ? "Falsification suite"
        : `${cfPassed} pass · ${cfWarn} warn · ${cfFail} fail`,
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : cfFail > 0 ? "warning" : "completed",
      description:
        "Runs challenge checks attempting to falsify the leading diagnosis (temporal ordering, contradicting evidence, alternatives, multi-source corroboration).",
      targetTab: "diagnosis",
      metrics: preRun
        ? [{ label: "Checks", value: "Run after diagnosis" }]
        : [
            { label: "Total checks", value: String(counterfactuals.length) },
            { label: "Passed", value: String(cfPassed) },
            { label: "Warning", value: String(cfWarn) },
            { label: "Failed", value: String(cfFail) },
          ],
      inputs: ["Leading hypothesis", "Timeline & contradicting observations"],
      outputs: counterfactuals.map((c) => `${c.name}: ${c.status}`),
      evidenceIds: Array.from(new Set(counterfactuals.flatMap((c) => c.evidence_ids_checked))),
      steps: [],
      notes: ["Counterfactual checks test whether the leading explanation survives contradiction."],
      upstreamIds: ["diagnosis"],
      downstreamIds: ["replay"],
    },
    {
      id: "replay",
      stepCode: "08",
      title: "Forensic Replay & Report",
      subtitle: preRun
        ? "Integrity verification"
        : replayVerified === true
          ? "Replay checked"
          : `${steps.length} steps · ready`,
      kind: "stage",
      level: 1,
      status: preRun ? "ready" : "completed",
      description:
        "Verifies recorded trace consistency, tool calls, and canonical hashes using raw JSON slices, while explicitly disclosing that narrative report fields are not cryptographically authenticated.",
      targetTab: "replay",
      metrics: outcome
        ? [
            { label: "Trace ID", value: outcome.trace.trace_id },
            { label: "Trace events", value: String(outcome.trace.events.length) },
            { label: "Tool calls", value: String(outcome.trace.tool_invocations.length) },
            { label: "Full report auth", value: "false (disclosed)" },
          ]
        : [{ label: "Full report auth", value: "Always false (honest)" }],
      inputs: ["Original verbatim trace JSON", "Original report JSON (optional)"],
      outputs: [
        "Reconstructed action sequence",
        "Hypothesis transition log",
        "Markdown & JSON investigation report",
      ],
      evidenceIds: outcome?.trace.evidence_ids ?? [],
      steps,
      notes: [
        "Replay verifies recorded trace integrity — it does not authenticate every narrative field.",
      ],
      upstreamIds: ["timeline_blast", "counterfactual"],
      downstreamIds: ["remediation_plan"],
    },
    {
      id: "remediation_plan",
      stepCode: "L2 · 09",
      title: "Remediation Proposal",
      subtitle: "Available · non-executing",
      kind: "planned",
      level: 2,
      status: "ready",
      description:
        "Level 2 advisor and package builder that generate deterministic remediation recommendations, heuristic risk analysis, validation plans, and manual rollback strategies grounded in Level 1 evidence.",
      targetTab: "remediation",
      metrics: [
        { label: "Implementation status", value: "Implemented (Level 2)" },
        { label: "Execution mode", value: "Disabled (manual only)" },
      ],
      inputs: ["Verified Level 1 diagnosis package"],
      outputs: ["Approval package (JSON & Markdown)"],
      evidenceIds: [],
      steps: [],
      notes: ["TRACEFORGE generates manual proposals only — zero automated writes or shell execution."],
      upstreamIds: ["replay"],
      downstreamIds: ["human_approval"],
    },
    {
      id: "human_approval",
      stepCode: "GATE · 10",
      title: "Human Approval Gate",
      subtitle: "Read-only · approval gate",
      kind: "planned",
      level: 2,
      status: "ready",
      description:
        "Explicit human review gate recording approve, reject, or needs-more-evidence decisions with Ed25519-verifiable receipts. Reviewer identity is self-asserted in stateless mode.",
      targetTab: "remediation",
      metrics: [
        { label: "Write access", value: "Disabled (read-only)" },
        { label: "Decision gate", value: "Implemented (stateless)" },
      ],
      inputs: ["Approval package & Level 1 evidence"],
      outputs: ["Decision receipt & audit record"],
      evidenceIds: [],
      steps: [],
      notes: [
        "execution_enabled is strictly false. Reviewer identity is self-asserted, not authenticated.",
      ],
      upstreamIds: ["remediation_plan"],
      downstreamIds: [],
    },
  ];

  const edges: WorkflowEdgeData[] = [
    { id: "detection->evidence", from: "detection", to: "evidence", kind: "solid", label: "signal" },
    { id: "evidence->planner", from: "evidence", to: "planner", kind: "solid", label: "ledger" },
    { id: "planner->evidence", from: "planner", to: "evidence", kind: "loop", label: "targeted read" },
    { id: "evidence->hyp_gen", from: "evidence", to: "hyp_gen", kind: "solid" },
    { id: "hyp_gen->hyp_test", from: "hyp_gen", to: "hyp_test", kind: "solid" },
    { id: "planner->hyp_test", from: "planner", to: "hyp_test", kind: "loop", label: "gap check" },
    { id: "hyp_test->branch_support", from: "hyp_test", to: "branch_support", kind: "solid" },
    { id: "hyp_test->branch_refute", from: "hyp_test", to: "branch_refute", kind: "solid" },
    { id: "hyp_test->branch_inconclusive", from: "hyp_test", to: "branch_inconclusive", kind: "dashed" },
    { id: "branch_support->diagnosis", from: "branch_support", to: "diagnosis", kind: "solid" },
    { id: "branch_refute->diagnosis", from: "branch_refute", to: "diagnosis", kind: "solid" },
    { id: "branch_inconclusive->diagnosis", from: "branch_inconclusive", to: "diagnosis", kind: "dashed" },
    { id: "diagnosis->timeline_blast", from: "diagnosis", to: "timeline_blast", kind: "dashed", label: "inferred links" },
    { id: "diagnosis->counterfactual", from: "diagnosis", to: "counterfactual", kind: "solid", label: "challenge" },
    { id: "timeline_blast->replay", from: "timeline_blast", to: "replay", kind: "solid" },
    { id: "counterfactual->replay", from: "counterfactual", to: "replay", kind: "solid" },
    { id: "replay->remediation_plan", from: "replay", to: "remediation_plan", kind: "planned", label: "boundary" },
    { id: "remediation_plan->human_approval", from: "remediation_plan", to: "human_approval", kind: "planned" },
  ];

  const nodeMap = new Map<WorkflowNodeId, WorkflowNodeData>();
  for (const node of nodes) {
    nodeMap.set(node.id, node);
  }

  return { nodes, nodeMap, edges };
}
