import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { GitMerge, Play } from "lucide-react";

import {
  buildWorkflowGraph,
  getActiveEdgesForStep,
  mapStepToWorkflowNode,
  WorkflowCanvas,
  WorkflowNodeInspector,
  WorkflowPlaybackBar,
  type WorkflowNodeId,
} from "../components/workflow";
import { Badge, Button, Card } from "../components/ui";
import {
  selectInvestigationState,
  selectManifestState,
  selectReplayState,
  useInvestigation,
} from "../state";

export function WorkflowTab() {
  const { scenarioId = "" } = useParams<{ scenarioId: string }>();
  const { state, runInvestigation } = useInvestigation();
  const runState = selectInvestigationState(state, scenarioId);
  const manifestState = selectManifestState(state, scenarioId);
  const replayState = selectReplayState(state, scenarioId);

  const [selectedNodeId, setSelectedNodeId] = useState<WorkflowNodeId | null>(null);
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(1);

  const outcome = runState.status === "completed" ? runState.data.outcome : null;
  const manifest = manifestState.status === "loaded" ? manifestState.data : null;
  const replayVerified = replayState.status === "verified";

  const graph = useMemo(
    () => buildWorkflowGraph(outcome, manifest, replayVerified),
    [outcome, manifest, replayVerified],
  );

  const evidenceIdSet = useMemo(() => {
    if (!outcome) {
      return new Set<string>();
    }
    return new Set(outcome.report.evidence.map((e) => e.evidence_id));
  }, [outcome]);

  const steps = outcome?.trace.steps ?? [];
  const safeIndex = steps.length > 0 ? Math.min(playbackIndex, steps.length - 1) : 0;
  const activeStep = steps[safeIndex] ?? null;

  const activeNodeId = useMemo(
    () => (activeStep && (isPlaying || playbackIndex > 0) ? mapStepToWorkflowNode(activeStep) : null),
    [activeStep, isPlaying, playbackIndex],
  );

  const activeEdgeIds = useMemo(() => {
    if (!activeStep || (!isPlaying && playbackIndex === 0)) {
      return new Set<string>();
    }
    return new Set(getActiveEdgesForStep(activeStep));
  }, [activeStep, isPlaying, playbackIndex]);

  const selectedNode = selectedNodeId ? (graph.nodeMap.get(selectedNodeId) ?? null) : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-technical text-[10px] uppercase tracking-[0.14em] text-text-muted">
            Interactive Pipeline Viewer · Read-Only Topology
          </p>
          <h2 className="font-editorial mt-1 text-2xl font-normal tracking-[-0.015em] text-text-primary">
            Investigation Orchestration Graph
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-text-secondary">
            Explore how TRACEFORGE routes incident signals through evidence collection, the Adaptive
            Planner loop, competing hypothesis branches, counterfactual checks, and forensic
            replay.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={outcome ? "verified" : "neutral"} mono>
            <GitMerge className="h-3 w-3" aria-hidden="true" />
            {outcome ? `${steps.length} recorded steps` : "Pre-run architecture"}
          </Badge>
          {!outcome && runState.status !== "running" ? (
            <Button
              variant="primary"
              size="sm"
              data-cursor-label="Investigate"
              className="cursor-target"
              onClick={() => {
                void runInvestigation(scenarioId);
              }}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Start Investigation
            </Button>
          ) : null}
        </div>
      </div>

      {/* Synchronized recorded trace playback */}
      <WorkflowPlaybackBar
        key={`${scenarioId}:${outcome?.trace.trace_id ?? "idle"}`}
        steps={steps}
        selectedIndex={safeIndex}
        isPlaying={isPlaying}
        speedIndex={speedIndex}
        onSelectIndex={setPlaybackIndex}
        onPlayingChange={setIsPlaying}
        onSpeedChange={setSpeedIndex}
        onStepClick={(step) => setSelectedNodeId(mapStepToWorkflowNode(step))}
      />

      {/* Node-based interactive draggable workflow canvas */}
      <WorkflowCanvas
        key={scenarioId}
        scenarioId={scenarioId}
        graph={graph}
        selectedNodeId={selectedNodeId}
        activeNodeId={activeNodeId}
        activeEdgeIds={activeEdgeIds}
        onSelectNode={(id) => {
          setSelectedNodeId(id);
        }}
      />

      {/* Honest viewer note */}
      <Card padding="sm" className="bg-surface-2 text-xs leading-5 text-text-secondary">
        <span className="font-semibold text-text-primary">Viewer boundary:</span> This canvas is a
        read-only investigation viewer reflecting the real Python engine topology and completed
        trace. Pipeline nodes cannot be rewired or executed arbitrarily, and Level 2 remediation
        generates manual approval packages only with zero write access.
      </Card>

      <WorkflowNodeInspector
        scenarioId={scenarioId}
        node={selectedNode}
        nodeMap={graph.nodeMap}
        evidenceIdSet={evidenceIdSet}
        onSelectNode={(id) => setSelectedNodeId(id)}
        onClose={() => setSelectedNodeId(null)}
      />
    </div>
  );
}
