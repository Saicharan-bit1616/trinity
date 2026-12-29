import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GripVertical,
  Maximize2,
  Repeat,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import {
  CANVAS_H,
  CANVAS_W,
  clampNodePosition,
  clearWorkflowPositions,
  cloneDefaultPositions,
  computeEdgeGeometry,
  loadWorkflowPositions,
  MAX_ZOOM,
  MIN_ZOOM,
  positionsDifferFromDefault,
  saveWorkflowPositions,
  WORKFLOW_NODE_DIMENSIONS,
  ZOOM_STEP,
  type NodePosition,
  type WorkflowPositions,
} from "./workflowLayout";
import type {
  WorkflowEdgeData,
  WorkflowGraph,
  WorkflowNodeData,
  WorkflowNodeId,
} from "./workflowModel";

export interface WorkflowCanvasProps {
  readonly scenarioId?: string;
  readonly graph: WorkflowGraph;
  readonly selectedNodeId: WorkflowNodeId | null;
  readonly activeNodeId: WorkflowNodeId | null;
  readonly activeEdgeIds: ReadonlySet<string>;
  readonly onSelectNode: (id: WorkflowNodeId) => void;
}

const DRAG_THRESHOLD_PX = 5;
const KEYBOARD_STEP_PX = 16;

function nodeBorderClasses(
  node: WorkflowNodeData,
  selected: boolean,
  active: boolean,
  dragging: boolean,
): string {
  if (dragging) {
    return "border-2 border-brand bg-[#fff8f5] shadow-[0_10px_28px_rgb(33_31_27_/_0.18)] ring-2 ring-brand/25";
  }
  if (active) {
    return "border-2 border-brand bg-[#fff8f5] ring-2 ring-brand/25";
  }
  if (selected) {
    return "border-2 border-text-primary bg-surface-1 shadow-[0_2px_10px_rgb(33_31_27_/_0.08)]";
  }
  if (node.kind === "planned") {
    return "border border-dashed border-warning/65 bg-[#faf6ee] hover:border-warning hover:bg-[#f6efe0]";
  }
  if (node.kind === "hub") {
    return "border-2 border-brand/75 bg-surface-1 hover:border-brand";
  }
  if (node.kind === "branch") {
    if (node.id === "branch_support") {
      return "border border-verified/60 bg-[#f4f8f5] hover:border-verified";
    }
    if (node.id === "branch_refute") {
      return "border border-danger/60 bg-[#faf4f3] hover:border-danger";
    }
    return "border border-dashed border-warning/65 bg-[#faf6ee] hover:border-warning";
  }
  if (node.status === "warning") {
    return "border border-warning/55 bg-surface-1 hover:border-warning";
  }
  if (node.status === "completed") {
    return "border border-verified/55 bg-surface-1 hover:border-verified";
  }
  return "border border-border-strong bg-surface-1 hover:border-text-primary";
}

function edgeStroke(edge: WorkflowEdgeData, isActive: boolean): {
  stroke: string;
  dash: string | undefined;
  marker: string;
  width: number;
  opacity: number;
} {
  if (isActive) {
    return {
      stroke: "#b44e2b",
      dash: edge.kind === "dashed" || edge.kind === "planned" ? "5 4" : undefined,
      marker: "url(#wf-arrow-brand)",
      width: 2.4,
      opacity: 1,
    };
  }
  switch (edge.kind) {
    case "loop":
      return {
        stroke: "#b44e2b",
        dash: undefined,
        marker: "url(#wf-arrow-brand)",
        width: 1.55,
        opacity: 0.84,
      };
    case "dashed":
      return {
        stroke: "#8f6419",
        dash: "5 4",
        marker: "url(#wf-arrow-amber)",
        width: 1.4,
        opacity: 0.85,
      };
    case "planned":
      return {
        stroke: "#8f6419",
        dash: "4 4",
        marker: "url(#wf-arrow-amber)",
        width: 1.35,
        opacity: 0.78,
      };
    default:
      return {
        stroke: "#9e9688",
        dash: undefined,
        marker: "url(#wf-arrow-stone)",
        width: 1.45,
        opacity: 0.92,
      };
  }
}

interface NodeDragSession {
  nodeId: WorkflowNodeId;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startPos: NodePosition;
  moved: boolean;
}

interface PanSession {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startPanX: number;
  startPanY: number;
}

export function WorkflowCanvas({
  scenarioId = "default",
  graph,
  selectedNodeId,
  activeNodeId,
  activeEdgeIds,
  onSelectNode,
}: WorkflowCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<NodeDragSession | null>(null);
  const panRef = useRef<PanSession | null>(null);
  const suppressClickNodeRef = useRef<WorkflowNodeId | null>(null);

  const [positions, setPositions] = useState<WorkflowPositions>(() =>
    loadWorkflowPositions(scenarioId),
  );
  const [draggingNodeId, setDraggingNodeId] = useState<WorkflowNodeId | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [announcement, setAnnouncement] = useState("");

  // Keep positions isolated when scenarioId changes even if parent omits key
  const prevScenarioRef = useRef(scenarioId);
  useEffect(() => {
    if (prevScenarioRef.current !== scenarioId) {
      prevScenarioRef.current = scenarioId;
      setPositions(loadWorkflowPositions(scenarioId));
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setDraggingNodeId(null);
      setIsPanning(false);
    }
  }, [scenarioId]);

  const hasCustomLayout = useMemo(() => positionsDifferFromDefault(positions), [positions]);

  const fitToScreen = useCallback(
    (targetPositions?: WorkflowPositions) => {
      const vp = viewportRef.current;
      const pts = targetPositions ?? positions;
      let minX = CANVAS_W;
      let minY = CANVAS_H;
      let maxX = 0;
      let maxY = 0;

      for (const node of graph.nodes) {
        const p = pts[node.id];
        const d = WORKFLOW_NODE_DIMENSIONS[node.id];
        minX = Math.min(minX, p.cx - d.w / 2);
        minY = Math.min(minY, p.cy - d.h / 2);
        maxX = Math.max(maxX, p.cx + d.w / 2);
        maxY = Math.max(maxY, p.cy + d.h / 2);
      }

      const contentW = Math.max(maxX - minX + 48, 200);
      const contentH = Math.max(maxY - minY + 48, 200);

      if (!vp || vp.clientWidth === 0) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }

      const vpW = vp.clientWidth;
      const vpH = vp.clientHeight || 660;
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(1.05, Math.min(vpW / contentW, vpH / contentH)),
      );
      const roundedZoom = Math.round(nextZoom * 100) / 100;
      const midX = (minX + maxX) / 2;
      const midY = (minY + maxY) / 2;

      setZoom(roundedZoom);
      setPan({
        x: Math.round(vpW / 2 - midX * roundedZoom),
        y: Math.round(vpH / 2 - midY * roundedZoom),
      });
    },
    [graph.nodes, positions],
  );

  // Fit cleanly on initial mount when viewport is narrower than canvas (tablet)
  useEffect(() => {
    const vp = viewportRef.current;
    if (vp && vp.clientWidth > 0 && vp.clientWidth < CANVAS_W) {
      fitToScreen();
    } else if (vp && vp.clientWidth >= CANVAS_W) {
      setPan({ x: Math.round((vp.clientWidth - CANVAS_W) / 2), y: 12 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResetLayout = useCallback(() => {
    const defaults = cloneDefaultPositions();
    clearWorkflowPositions(scenarioId);
    setPositions(defaults);
    setAnnouncement("Workflow layout reset to default positions.");
    const vp = viewportRef.current;
    if (vp && vp.clientWidth > 0 && vp.clientWidth < CANVAS_W) {
      fitToScreen(defaults);
    } else if (vp && vp.clientWidth >= CANVAS_W) {
      setZoom(1);
      setPan({ x: Math.round((vp.clientWidth - CANVAS_W) / 2), y: 12 });
    } else {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [scenarioId, fitToScreen]);

  const handleZoomBy = useCallback((delta: number) => {
    setZoom((prev) => {
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round((prev + delta) * 100) / 100));
      const vp = viewportRef.current;
      if (vp && vp.clientWidth > 0) {
        const cx = vp.clientWidth / 2;
        const cy = (vp.clientHeight || 660) / 2;
        const ratio = next / prev;
        setPan((p) => ({
          x: Math.round(cx - (cx - p.x) * ratio),
          y: Math.round(cy - (cy - p.y) * ratio),
        }));
      }
      return next;
    });
  }, []);

  const handleNodePointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, nodeId: WorkflowNodeId) => {
      // Allow middle-button pan to bubble to viewport handler
      if (e.button === 1) {
        return;
      }
      if (e.button !== 0) {
        return;
      }
      e.stopPropagation();
      suppressClickNodeRef.current = null;
      dragRef.current = {
        nodeId,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPos: positions[nodeId],
        moved: false,
      };
      if (typeof e.currentTarget.setPointerCapture === "function") {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    },
    [positions],
  );

  const handleNodePointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, nodeId: WorkflowNodeId) => {
      const session = dragRef.current;
      if (!session || session.nodeId !== nodeId || session.pointerId !== e.pointerId) {
        return;
      }
      const dxScreen = e.clientX - session.startClientX;
      const dyScreen = e.clientY - session.startClientY;

      if (!session.moved && Math.hypot(dxScreen, dyScreen) < DRAG_THRESHOLD_PX) {
        return;
      }

      if (!session.moved) {
        session.moved = true;
        suppressClickNodeRef.current = nodeId;
        setDraggingNodeId(nodeId);
      }

      e.preventDefault();
      const nextPos = clampNodePosition(nodeId, {
        cx: session.startPos.cx + dxScreen / zoom,
        cy: session.startPos.cy + dyScreen / zoom,
      });

      setPositions((prev) => {
        if (prev[nodeId].cx === nextPos.cx && prev[nodeId].cy === nextPos.cy) {
          return prev;
        }
        return { ...prev, [nodeId]: nextPos };
      });
    },
    [zoom],
  );

  const finishNodeDrag = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, nodeId: WorkflowNodeId) => {
      const session = dragRef.current;
      if (!session || session.nodeId !== nodeId || session.pointerId !== e.pointerId) {
        return;
      }
      dragRef.current = null;
      if (
        typeof e.currentTarget.hasPointerCapture === "function" &&
        e.currentTarget.hasPointerCapture(e.pointerId)
      ) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (session.moved) {
        setDraggingNodeId(null);
        // Save the latest committed positions for this scenario
        setPositions((prev) => {
          saveWorkflowPositions(scenarioId, prev);
          return prev;
        });
        setAnnouncement(`Moved ${nodeId} node. Layout saved locally.`);
        // Keep click suppression just long enough to block the post-pointerup click
        window.setTimeout(() => {
          if (suppressClickNodeRef.current === nodeId) {
            suppressClickNodeRef.current = null;
          }
        }, 0);
      }
    },
    [scenarioId],
  );

  const handleNodeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, node: WorkflowNodeData) => {
      if (!e.shiftKey) {
        return;
      }
      let dx = 0;
      let dy = 0;
      if (e.key === "ArrowLeft") dx = -KEYBOARD_STEP_PX;
      else if (e.key === "ArrowRight") dx = KEYBOARD_STEP_PX;
      else if (e.key === "ArrowUp") dy = -KEYBOARD_STEP_PX;
      else if (e.key === "ArrowDown") dy = KEYBOARD_STEP_PX;
      else return;

      e.preventDefault();
      setPositions((prev) => {
        const nextPos = clampNodePosition(node.id, {
          cx: prev[node.id].cx + dx,
          cy: prev[node.id].cy + dy,
        });
        const next = { ...prev, [node.id]: nextPos };
        saveWorkflowPositions(scenarioId, next);
        return next;
      });
      setAnnouncement(`${node.title} moved via keyboard.`);
    },
    [scenarioId],
  );

  const handleViewportPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Pan on background primary drag OR middle-mouse drag anywhere
      if (e.button !== 0 && e.button !== 1) {
        return;
      }
      if (e.button === 0 && (e.target as Element).closest("button[data-workflow-node]")) {
        return;
      }
      e.preventDefault();
      panRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      setIsPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [pan],
  );

  const handleViewportPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const session = panRef.current;
    if (!session || session.pointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    setPan({
      x: Math.round(session.startPanX + (e.clientX - session.startClientX)),
      y: Math.round(session.startPanY + (e.clientY - session.startClientY)),
    });
  }, []);

  const handleViewportPointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const session = panRef.current;
    if (!session || session.pointerId !== e.pointerId) {
      return;
    }
    panRef.current = null;
    setIsPanning(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  // Precompute all dynamic SVG edge geometries directly from current node coordinates
  const edgeGeometries = useMemo(() => {
    return graph.edges.map((edge) => ({
      edge,
      geom: computeEdgeGeometry(edge, positions),
    }));
  }, [graph.edges, positions]);

  const mobileGroups = useMemo(() => {
    const pick = (ids: readonly WorkflowNodeId[]) =>
      ids.map((id) => graph.nodeMap.get(id)).filter((n): n is WorkflowNodeData => n !== undefined);
    return {
      pipeline: pick(["detection", "evidence", "planner", "hyp_gen", "hyp_test"]),
      branches: pick(["branch_support", "branch_refute", "branch_inconclusive"]),
      synthesis: pick(["diagnosis", "timeline_blast", "counterfactual", "replay"]),
      planned: pick(["remediation_plan", "human_approval"]),
    };
  }, [graph]);

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="flex flex-col gap-3">
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      {/* Legend strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-technical">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 rounded-[2px] border border-verified bg-surface-1" aria-hidden="true" />
            Observed / implemented
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-[1.75px] border-brand" aria-hidden="true" />
            Adaptive loop
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-[1.75px] border-dashed border-warning" aria-hidden="true" />
            Inferred / approval boundary
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 rounded-[2px] border border-dashed border-warning bg-warning/[0.06]" aria-hidden="true" />
            Level 2 (non-executing)
          </span>
        </div>
        <span className="font-technical text-text-muted">
          Click node: inspect · Drag node: move · Shift+Arrow: nudge
        </span>
      </div>

      {/* Desktop / tablet compact canvas toolbar */}
      <div
        role="toolbar"
        aria-label="Workflow canvas controls"
        className="hidden flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-border-subtle bg-surface-1 px-3 py-2 md:flex"
      >
        <div className="flex flex-wrap items-center gap-2 font-technical text-[11px] text-text-muted">
          <span className="inline-flex items-center gap-1 rounded-[2px] border border-border-subtle bg-surface-2 px-2 py-0.5 text-text-secondary">
            <GripVertical className="h-3 w-3 text-text-muted" aria-hidden="true" />
            Drag nodes
          </span>
          <span aria-hidden="true">·</span>
          <span>Drag background or middle-click to pan</span>
          {hasCustomLayout ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-brand">Custom layout saved</span>
            </>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleZoomBy(-ZOOM_STEP)}
            disabled={zoom <= MIN_ZOOM + 0.01}
            aria-label="Zoom out"
            data-cursor-label="Zoom"
            className="cursor-target transition-ui inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border border-border-subtle bg-surface-1 text-text-secondary hover:border-border-active hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span
            aria-live="polite"
            className="min-w-[48px] text-center font-technical text-[11px] font-medium text-text-primary"
          >
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() => handleZoomBy(ZOOM_STEP)}
            disabled={zoom >= MAX_ZOOM - 0.01}
            aria-label="Zoom in"
            data-cursor-label="Zoom"
            className="cursor-target transition-ui inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border border-border-subtle bg-surface-1 text-text-secondary hover:border-border-active hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="mx-1 h-4 w-px bg-border-subtle" aria-hidden="true" />
          <button
            type="button"
            onClick={() => fitToScreen()}
            aria-label="Fit workflow to screen"
            data-cursor-label="Fit"
            className="cursor-target transition-ui inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface-1 px-2.5 font-technical text-[11px] text-text-secondary hover:border-border-active hover:text-text-primary"
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            Fit to Screen
          </button>
          <button
            type="button"
            onClick={handleResetLayout}
            aria-label="Reset workflow layout"
            data-cursor-label="Reset"
            className="cursor-target transition-ui inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface-1 px-2.5 font-technical text-[11px] text-text-secondary hover:border-brand hover:text-brand"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset Layout
          </button>
        </div>
      </div>

      {/* Desktop / tablet draggable & pannable orchestration canvas */}
      <div
        ref={viewportRef}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerEnd}
        onPointerCancel={handleViewportPointerEnd}
        role="region"
        aria-label="Interactive TRACEFORGE investigation workflow canvas"
        className={`blueprint-grid relative hidden overflow-hidden rounded-[var(--radius-card-lg)] border border-border-subtle bg-canvas md:block ${
          isPanning ? "cursor-grabbing select-none" : "cursor-grab"
        } ${draggingNodeId ? "select-none" : ""}`}
        style={{ height: CANVAS_H + 24 }}
      >
        <div
          className="relative origin-top-left"
          style={{
            width: CANVAS_W,
            height: CANVAS_H,
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          }}
        >
          {/* Dynamically computed SVG Directional Edges */}
          <svg
            viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
            width={CANVAS_W}
            height={CANVAS_H}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            <defs>
              <marker id="wf-arrow-stone" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#9e9688" />
              </marker>
              <marker id="wf-arrow-brand" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#b44e2b" />
              </marker>
              <marker id="wf-arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#8f6419" />
              </marker>
            </defs>

            {/* Subtle Level 1 / Level 2 boundary divider */}
            <line
              x1="24"
              y1="564"
              x2={CANVAS_W - 24}
              y2="564"
              stroke="#8f6419"
              strokeWidth="1"
              strokeDasharray="6 5"
              strokeOpacity="0.55"
            />
            <text
              x="36"
              y="556"
              fill="#8f6419"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              letterSpacing="0.08em"
            >
              READ-ONLY BOUNDARY · LEVEL 2 APPROVAL GATE (NON-EXECUTING)
            </text>

            {/* Edges dynamically updated on every node move */}
            {edgeGeometries.map(({ edge, geom }) => {
              const active = activeEdgeIds.has(edge.id);
              const style = edgeStroke(edge, active);
              const labelW = edge.label ? Math.max(edge.label.length * 6.2 + 10, 40) : 0;
              return (
                <g key={edge.id} data-edge-id={edge.id}>
                  <path
                    d={geom.d}
                    fill="none"
                    stroke={style.stroke}
                    strokeWidth={style.width}
                    strokeDasharray={style.dash}
                    strokeOpacity={style.opacity}
                    markerEnd={style.marker}
                  />
                  {edge.label ? (
                    <g pointerEvents="none">
                      <rect
                        x={geom.labelX - labelW / 2}
                        y={geom.labelY - 10}
                        width={labelW}
                        height={14}
                        rx={2}
                        fill="#faf9f6"
                        fillOpacity={0.92}
                      />
                      <text
                        x={geom.labelX}
                        y={geom.labelY}
                        textAnchor="middle"
                        fill={active || edge.kind === "loop" ? "#b44e2b" : "#5c5850"}
                        fontSize="9.5"
                        fontFamily="ui-monospace, monospace"
                      >
                        {edge.label}
                      </text>
                    </g>
                  ) : null}
                </g>
              );
            })}
          </svg>

          {/* Interactive Draggable HTML Node Buttons */}
          {graph.nodes.map((node) => {
            const pos = positions[node.id];
            const dim = WORKFLOW_NODE_DIMENSIONS[node.id];
            const selected = selectedNodeId === node.id;
            const active = activeNodeId === node.id;
            const dragging = draggingNodeId === node.id;
            return (
              <button
                key={node.id}
                type="button"
                data-workflow-node={node.id}
                data-cursor-label={dragging ? "Moving" : "Move / Inspect"}
                aria-pressed={selected}
                aria-label={`${node.stepCode} ${node.title}: ${node.subtitle}. Click to inspect, drag or press Shift+Arrow to reposition.`}
                onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                onPointerMove={(e) => handleNodePointerMove(e, node.id)}
                onPointerUp={(e) => finishNodeDrag(e, node.id)}
                onPointerCancel={(e) => finishNodeDrag(e, node.id)}
                onKeyDown={(e) => handleNodeKeyDown(e, node)}
                onClick={() => {
                  if (suppressClickNodeRef.current === node.id) {
                    suppressClickNodeRef.current = null;
                    return;
                  }
                  onSelectNode(node.id);
                }}
                style={{
                  left: pos.cx - dim.w / 2,
                  top: pos.cy - dim.h / 2,
                  width: dim.w,
                  height: dim.h,
                  touchAction: "none",
                }}
                className={`cursor-target absolute flex flex-col justify-center rounded-[var(--radius-card)] px-3 py-1.5 text-left leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  dragging ? "z-30 cursor-grabbing select-none" : selected || active ? "z-20 cursor-grab" : "z-10 cursor-grab transition-[border-color,background-color,box-shadow] duration-150"
                } ${nodeBorderClasses(node, selected, active, dragging)}`}
              >
                <div className="flex items-center justify-between gap-1 font-technical text-[10px] uppercase tracking-[0.06em]">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      node.kind === "hub"
                        ? "font-semibold text-brand"
                        : node.level === 2
                          ? "text-warning"
                          : node.id === "branch_refute"
                            ? "text-danger"
                            : node.id === "branch_inconclusive"
                              ? "text-warning"
                              : node.status === "completed" || node.id === "branch_support"
                                ? "text-verified"
                                : "text-text-muted"
                    }`}
                  >
                    {node.kind === "hub" ? <Repeat className="h-3 w-3" aria-hidden="true" /> : null}
                    {node.stepCode}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {active ? (
                      <span className="font-semibold text-brand">playing</span>
                    ) : node.level === 2 ? (
                      <span className="text-warning">approval</span>
                    ) : null}
                    <GripVertical
                      className="h-3 w-3 text-text-muted/55"
                      aria-hidden="true"
                    />
                  </span>
                </div>
                <span className={`mt-0.5 truncate font-semibold text-text-primary ${node.kind === "branch" ? "text-[11.5px]" : "text-[12.5px]"}`}>
                  {node.title}
                </span>
                <span className="mt-0.5 truncate font-technical text-[10px] text-text-muted">
                  {node.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile responsive stacked node list */}
      <div className="flex flex-col gap-4 md:hidden" aria-label="Investigation workflow stages">
        {[
          { label: "Level 1 · Pipeline & Adaptive Hub", items: mobileGroups.pipeline },
          { label: "Conditional Evidence Branches", items: mobileGroups.branches },
          { label: "Synthesis & Verification", items: mobileGroups.synthesis },
          { label: "Level 2 · Remediation & Approval (Non-Executing)", items: mobileGroups.planned },
        ].map((group) => (
          <div key={group.label} className="flex flex-col gap-2">
            <p className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
              {group.label}
            </p>
            <div className="flex flex-col gap-2">
              {group.items.map((node) => {
                const selected = selectedNodeId === node.id;
                const active = activeNodeId === node.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectNode(node.id)}
                    className={`transition-ui flex min-w-0 items-center justify-between gap-3 rounded-[var(--radius-card)] px-3.5 py-2.5 text-left ${nodeBorderClasses(
                      node,
                      selected,
                      active,
                      false,
                    )}`}
                  >
                    <div className="min-w-0">
                      <span className="font-technical text-[10px] uppercase tracking-[0.06em] text-text-muted">
                        {node.stepCode}
                      </span>
                      <p className="truncate text-sm font-semibold text-text-primary">{node.title}</p>
                      <p className="truncate font-technical text-[11px] text-text-muted">{node.subtitle}</p>
                    </div>
                    <span className="shrink-0 font-technical text-[11px] text-brand">
                      {active ? "Playing" : "Inspect"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
