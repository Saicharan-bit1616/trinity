import type { WorkflowEdgeData, WorkflowNodeId } from "./workflowModel";

export interface NodePosition {
  readonly cx: number;
  readonly cy: number;
}

export interface NodeDimensions {
  readonly w: number;
  readonly h: number;
}

export type WorkflowPositions = Record<WorkflowNodeId, NodePosition>;

export interface ComputedEdgeGeometry {
  readonly d: string;
  readonly labelX: number;
  readonly labelY: number;
}

export const CANVAS_W = 1080;
export const CANVAS_H = 684;
export const CANVAS_PAD = 16;

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 1.9;
export const ZOOM_STEP = 0.15;

export const WORKFLOW_NODE_DIMENSIONS: Record<WorkflowNodeId, NodeDimensions> = {
  detection: { w: 176, h: 74 },
  evidence: { w: 184, h: 74 },
  hyp_gen: { w: 184, h: 74 },
  hyp_test: { w: 196, h: 74 },

  planner: { w: 204, h: 86 },
  branch_support: { w: 184, h: 60 },
  branch_refute: { w: 184, h: 60 },
  branch_inconclusive: { w: 184, h: 60 },
  diagnosis: { w: 204, h: 86 },

  timeline_blast: { w: 224, h: 76 },
  counterfactual: { w: 224, h: 76 },
  replay: { w: 224, h: 76 },

  remediation_plan: { w: 224, h: 68 },
  human_approval: { w: 224, h: 68 },
};

export const DEFAULT_NODE_POSITIONS: WorkflowPositions = {
  // Row 1: Primary intake & hypothesis pipeline
  detection: { cx: 112, cy: 76 },
  evidence: { cx: 356, cy: 76 },
  hyp_gen: { cx: 610, cy: 76 },
  hyp_test: { cx: 874, cy: 76 },

  // Row 2: Adaptive Planner hub + 3 conditional branches + Diagnosis
  planner: { cx: 198, cy: 274 },
  branch_support: { cx: 540, cy: 202 },
  branch_refute: { cx: 540, cy: 274 },
  branch_inconclusive: { cx: 540, cy: 346 },
  diagnosis: { cx: 874, cy: 274 },

  // Row 3: Synthesis, challenge verification & forensic replay
  timeline_blast: { cx: 210, cy: 462 },
  counterfactual: { cx: 540, cy: 462 },
  replay: { cx: 874, cy: 462 },

  // Row 4: Level 2 non-executing approval gate
  remediation_plan: { cx: 540, cy: 626 },
  human_approval: { cx: 874, cy: 626 },
};

const ALL_NODE_IDS = Object.keys(DEFAULT_NODE_POSITIONS) as WorkflowNodeId[];

export function clampNodePosition(nodeId: WorkflowNodeId, pos: NodePosition): NodePosition {
  const dim = WORKFLOW_NODE_DIMENSIONS[nodeId];
  const halfW = dim.w / 2;
  const halfH = dim.h / 2;
  return {
    cx: Math.round(Math.max(halfW + CANVAS_PAD, Math.min(CANVAS_W - halfW - CANVAS_PAD, pos.cx))),
    cy: Math.round(Math.max(halfH + CANVAS_PAD, Math.min(CANVAS_H - halfH - CANVAS_PAD, pos.cy))),
  };
}

export function cloneDefaultPositions(): WorkflowPositions {
  const next = {} as WorkflowPositions;
  for (const id of ALL_NODE_IDS) {
    next[id] = { ...DEFAULT_NODE_POSITIONS[id] };
  }
  return next;
}

export function layoutStorageKey(scenarioId: string): string {
  return `traceforge:workflow-layout:${scenarioId || "default"}`;
}

/**
 * Loads only custom node coordinates for a scenario from localStorage.
 * Validates every entry strictly and safely ignores missing or corrupt payloads.
 */
export function loadWorkflowPositions(scenarioId: string): WorkflowPositions {
  const fallback = cloneDefaultPositions();
  if (typeof window === "undefined" || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(layoutStorageKey(scenarioId));
    if (!raw) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("positions" in parsed) ||
      typeof (parsed as { positions?: unknown }).positions !== "object" ||
      (parsed as { positions?: unknown }).positions === null
    ) {
      return fallback;
    }
    const positions = (parsed as { positions: Record<string, unknown> }).positions;
    const result = cloneDefaultPositions();
    for (const id of ALL_NODE_IDS) {
      const entry = positions[id];
      if (
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as { cx?: unknown }).cx === "number" &&
        typeof (entry as { cy?: unknown }).cy === "number" &&
        Number.isFinite((entry as { cx: number }).cx) &&
        Number.isFinite((entry as { cy: number }).cy)
      ) {
        result[id] = clampNodePosition(id, {
          cx: (entry as { cx: number }).cx,
          cy: (entry as { cy: number }).cy,
        });
      }
    }
    return result;
  } catch {
    return fallback;
  }
}

export function saveWorkflowPositions(scenarioId: string, positions: WorkflowPositions): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(
      layoutStorageKey(scenarioId),
      JSON.stringify({ version: 1, positions }),
    );
  } catch {
    // Ignore storage quota or private-browsing failures
  }
}

export function clearWorkflowPositions(scenarioId: string): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.removeItem(layoutStorageKey(scenarioId));
  } catch {
    // Ignore storage access failures
  }
}

export function positionsDifferFromDefault(positions: WorkflowPositions): boolean {
  for (const id of ALL_NODE_IDS) {
    const cur = positions[id];
    const def = DEFAULT_NODE_POSITIONS[id];
    if (Math.abs(cur.cx - def.cx) > 1 || Math.abs(cur.cy - def.cy) > 1) {
      return true;
    }
  }
  return false;
}

function roundedOrthoPath(points: readonly (readonly [number, number])[], r = 10): string {
  if (points.length < 2) return "";
  let d = `M ${points[0]![0]} ${points[0]![1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [px, py] = points[i - 1]!;
    const [cx, cy] = points[i]!;
    const [nx, ny] = points[i + 1]!;
    const d1 = Math.hypot(cx - px, cy - py);
    const d2 = Math.hypot(nx - cx, ny - cy);
    const cr = Math.min(r, d1 / 2, d2 / 2);
    if (cr < 0.5) {
      d += ` L ${cx} ${cy}`;
      continue;
    }
    const ax = cx - ((cx - px) / d1) * cr;
    const ay = cy - ((cy - py) / d1) * cr;
    const bx = cx + ((nx - cx) / d2) * cr;
    const by = cy + ((ny - cy) / d2) * cr;
    d += ` L ${ax} ${ay} Q ${cx} ${cy}, ${bx} ${by}`;
  }
  const last = points[points.length - 1]!;
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

/**
 * Computes dynamic SVG edge geometry attached cleanly to the borders of
 * both connected nodes. Uses clean open-lane orthogonal routing when nodes
 * sit in distinct rows and smoothly adapts as users drag any node freely.
 */
export function computeEdgeGeometry(
  edge: WorkflowEdgeData,
  positions: WorkflowPositions,
): ComputedEdgeGeometry {
  const fromPos = positions[edge.from];
  const toPos = positions[edge.to];
  const fromDim = WORKFLOW_NODE_DIMENSIONS[edge.from];
  const toDim = WORKFLOW_NODE_DIMENSIONS[edge.to];

  const dx = toPos.cx - fromPos.cx;
  const dy = toPos.cy - fromPos.cy;

  // Special clean lane routing for the core architectural connections so edges
  // and labels stay in open corridors rather than cutting behind middle nodes.
  if (edge.id === "evidence->planner") {
    const x1 = fromPos.cx - 26;
    const y1 = fromPos.cy + (dy >= 0 ? fromDim.h / 2 : -fromDim.h / 2);
    const x2 = toPos.cx + 26;
    const y2 = toPos.cy + (dy >= 0 ? -toDim.h / 2 : toDim.h / 2);
    const midY = Math.round(y1 + (y2 - y1) * 0.56);
    return {
      d: roundedOrthoPath([[x1, y1], [x1, midY], [x2, midY], [x2, y2]]),
      labelX: Math.round((x1 + x2) / 2),
      labelY: midY + 12,
    };
  }

  if (edge.id === "planner->evidence") {
    const x1 = fromPos.cx - 24;
    const y1 = fromPos.cy + (dy <= 0 ? -fromDim.h / 2 : fromDim.h / 2);
    const x2 = toPos.cx + 2;
    const y2 = toPos.cy + (dy <= 0 ? fromDim.h / 2 : -toDim.h / 2);
    const midY = Math.round(y2 + (y1 - y2) * 0.34);
    return {
      d: roundedOrthoPath([[x1, y1], [x1, midY], [x2, midY], [x2, y2]]),
      labelX: Math.round((x1 + x2) / 2),
      labelY: midY - 6,
    };
  }

  if (edge.id === "planner->hyp_test" && fromPos.cy > toPos.cy + 80) {
    const x1 = fromPos.cx + fromDim.w / 2;
    const y1 = fromPos.cy - 18;
    const corridorX = Math.round(Math.min(Math.max(x1 + 78, 330), toPos.cx - 200));
    const laneY = Math.round(toPos.cy + toDim.h / 2 + 34);
    const x2 = toPos.cx - 46;
    const y2 = toPos.cy + toDim.h / 2;
    return {
      d: roundedOrthoPath([[x1, y1], [corridorX, y1], [corridorX, laneY], [x2, laneY], [x2, y2]]),
      labelX: Math.round((corridorX + x2) / 2),
      labelY: laneY - 6,
    };
  }

  if (
    (edge.id === "hyp_test->branch_support" ||
      edge.id === "hyp_test->branch_refute" ||
      edge.id === "hyp_test->branch_inconclusive") &&
    toPos.cx < fromPos.cx - 80 &&
    toPos.cy > fromPos.cy + 50
  ) {
    const x1 = fromPos.cx;
    const y1 = fromPos.cy + fromDim.h / 2;
    const laneY = Math.round(y1 + 48);
    const x2 = toPos.cx - toDim.w / 2;
    const y2 = toPos.cy;
    const gutterX = Math.round(x2 - 32);
    return {
      d: roundedOrthoPath([[x1, y1], [x1, laneY], [gutterX, laneY], [gutterX, y2], [x2, y2]]),
      labelX: Math.round((x1 + gutterX) / 2),
      labelY: laneY - 6,
    };
  }

  if (
    (edge.id === "branch_support->diagnosis" ||
      edge.id === "branch_refute->diagnosis" ||
      edge.id === "branch_inconclusive->diagnosis") &&
    dx > 40
  ) {
    const x1 = fromPos.cx + fromDim.w / 2;
    const y1 = fromPos.cy;
    const x2 = toPos.cx - toDim.w / 2;
    const endOffset =
      edge.id === "branch_support->diagnosis"
        ? -18
        : edge.id === "branch_inconclusive->diagnosis"
          ? 18
          : 0;
    const y2 = toPos.cy + endOffset;
    const midX = Math.round((x1 + x2) / 2);
    return {
      d: roundedOrthoPath([[x1, y1], [midX, y1], [midX, y2], [x2, y2]]),
      labelX: midX,
      labelY: Math.round((y1 + y2) / 2) - 8,
    };
  }

  if (
    (edge.id === "diagnosis->timeline_blast" || edge.id === "diagnosis->counterfactual") &&
    dy > 90
  ) {
    const x1 = fromPos.cx;
    const y1 = fromPos.cy + fromDim.h / 2;
    const x2 = toPos.cx;
    const y2 = toPos.cy - toDim.h / 2;
    const laneY = Math.round(y2 - 28);
    return {
      d: roundedOrthoPath([[x1, y1], [x1, laneY], [x2, laneY], [x2, y2]]),
      labelX:
        edge.id === "diagnosis->timeline_blast"
          ? Math.round(x2 + 120)
          : Math.round((x1 + x2) / 2),
      labelY: laneY - 6,
    };
  }

  if (edge.id === "timeline_blast->replay" && Math.abs(dy) < 40 && dx > 200) {
    const x1 = fromPos.cx;
    const y1 = fromPos.cy + fromDim.h / 2;
    const x2 = toPos.cx - 42;
    const y2 = toPos.cy + toDim.h / 2;
    const laneY = Math.round(Math.max(y1, y2) + 22);
    return {
      d: roundedOrthoPath([[x1, y1], [x1, laneY], [x2, laneY], [x2, y2]]),
      labelX: Math.round((x1 + x2) / 2),
      labelY: laneY + 12,
    };
  }

  if (edge.id === "replay->remediation_plan" && dy > 70) {
    const x1 = fromPos.cx;
    const y1 = fromPos.cy + fromDim.h / 2;
    const x2 = toPos.cx;
    const y2 = toPos.cy - toDim.h / 2;
    const laneY = Math.round((y1 + y2) / 2);
    return {
      d: roundedOrthoPath([[x1, y1], [x1, laneY], [x2, laneY], [x2, y2]]),
      labelX: Math.round((x1 + x2) / 2),
      labelY: laneY - 6,
    };
  }

  // General dynamic fallback for any arbitrary dragged arrangement
  const horizGap = Math.abs(dx) - (fromDim.w + toDim.w) / 2;
  const vertGap = Math.abs(dy) - (fromDim.h + toDim.h) / 2;
  const useVertical = vertGap > horizGap && Math.abs(dy) > 36;

  if (useVertical) {
    const dirY = dy >= 0 ? 1 : -1;
    const x1 = fromPos.cx;
    const y1 = fromPos.cy + dirY * (fromDim.h / 2);
    const x2 = toPos.cx;
    const y2 = toPos.cy - dirY * (toDim.h / 2);
    const dist = Math.max(Math.abs(y2 - y1) * 0.5, 40);
    const cy1 = y1 + dirY * dist;
    const cy2 = y2 - dirY * dist;
    return {
      d: `M ${x1} ${y1} C ${x1} ${cy1}, ${x2} ${cy2}, ${x2} ${y2}`,
      labelX: Math.round((x1 + x2) / 2),
      labelY: Math.round((y1 + y2) / 2) - 6,
    };
  }

  const dirX = dx >= 0 ? 1 : -1;
  const x1 = fromPos.cx + dirX * (fromDim.w / 2);
  const y1 = fromPos.cy;
  const x2 = toPos.cx - dirX * (toDim.w / 2);
  const y2 = toPos.cy;
  const dist = Math.max(Math.abs(x2 - x1) * 0.48, 36);
  const cx1 = x1 + dirX * dist;
  const cx2 = x2 - dirX * dist;

  return {
    d: `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`,
    labelX: Math.round((x1 + x2) / 2),
    labelY: Math.round((y1 + y2) / 2) - 8,
  };
}
