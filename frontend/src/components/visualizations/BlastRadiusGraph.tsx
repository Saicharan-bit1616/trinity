import { useMemo } from "react";
import { Network } from "lucide-react";

import type { BlastRadiusAssessment } from "../../api";
import { Card } from "../ui";

export interface BlastRadiusGraphProps {
  readonly blastRadius: BlastRadiusAssessment;
  readonly selectedComponent?: string | null;
  readonly onSelectComponent?: (component: string | null) => void;
}

type NodeTier = "direct" | "downstream" | "potential";

interface GraphNode {
  readonly id: string;
  readonly tier: NodeTier;
  readonly x: number;
  readonly y: number;
}

interface GraphEdge {
  readonly from: GraphNode;
  readonly to: GraphNode;
  readonly isPotential: boolean;
}

/**
 * Interactive SVG service-dependency / blast-radius graph built strictly from
 * real `directly_affected_components`, `observed_downstream_components`,
 * `potentially_affected_components`, and `propagation_paths`.
 */
export function BlastRadiusGraph({
  blastRadius,
  selectedComponent = null,
  onSelectComponent,
}: BlastRadiusGraphProps) {
  const { nodes, edges, height } = useMemo(() => {
    const direct = blastRadius.directly_affected_components;
    const downstream = blastRadius.observed_downstream_components;
    const potential = blastRadius.potentially_affected_components;

    const maxRows = Math.max(direct.length, downstream.length, potential.length, 1);
    const rowGap = 62;
    const topPad = 56;
    const h = Math.max(152, topPad + maxRows * rowGap + 24);

    const nodeMap = new Map<string, GraphNode>();
    const built: GraphNode[] = [];

    const placeCol = (list: readonly string[], tier: NodeTier, cx: number) => {
      const startY = topPad + ((maxRows - list.length) * rowGap) / 2 + 22;
      list.forEach((id, idx) => {
        if (!nodeMap.has(id)) {
          const node: GraphNode = { id, tier, x: cx, y: startY + idx * rowGap };
          nodeMap.set(id, node);
          built.push(node);
        }
      });
    };

    placeCol(direct, "direct", 125);
    placeCol(downstream, "downstream", 380);
    placeCol(potential, "potential", 635);

    const edgeSet = new Set<string>();
    const builtEdges: GraphEdge[] = [];
    for (const path of blastRadius.propagation_paths) {
      for (let i = 0; i < path.length - 1; i++) {
        const fromId = path[i];
        const toId = path[i + 1];
        if (!fromId || !toId) {
          continue;
        }
        const from = nodeMap.get(fromId);
        const to = nodeMap.get(toId);
        if (!from || !to) {
          continue;
        }
        const key = `${fromId}->${toId}`;
        if (edgeSet.has(key)) {
          continue;
        }
        edgeSet.add(key);
        builtEdges.push({
          from,
          to,
          isPotential: from.tier === "potential" || to.tier === "potential",
        });
      }
    }

    return { nodes: built, edges: builtEdges, height: h };
  }, [blastRadius]);

  const connectedIds = useMemo(() => {
    if (!selectedComponent) {
      return null;
    }
    const set = new Set<string>([selectedComponent]);
    for (const e of edges) {
      if (e.from.id === selectedComponent || e.to.id === selectedComponent) {
        set.add(e.from.id);
        set.add(e.to.id);
      }
    }
    return set;
  }, [selectedComponent, edges]);

  if (nodes.length === 0) {
    return null;
  }

  const nodeW = 196;
  const nodeH = 38;

  const tierStyle = (tier: NodeTier) => {
    switch (tier) {
      case "direct":
        return { stroke: "#a83b35", fill: "rgba(168, 59, 53, 0.08)", dash: undefined, label: "Directly observed failure" };
      case "downstream":
        return { stroke: "#b44e2b", fill: "rgba(180, 78, 43, 0.08)", dash: undefined, label: "Observed downstream impact" };
      case "potential":
        return { stroke: "#8f6419", fill: "rgba(143, 100, 25, 0.07)", dash: "5 4", label: "Potentially exposed (unconfirmed)" };
    }
  };

  return (
    <Card padding="sm" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Network className="h-4 w-4 text-brand" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">
            Service Impact &amp; Dependency Map
          </h3>
        </div>
        <span className="text-[11px] text-text-muted">
          {onSelectComponent
            ? "Click any component to highlight relationships · dashed = unconfirmed"
            : "Dashed borders indicate unconfirmed dependency exposure"}
        </span>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 760 ${height}`}
          role="img"
          aria-label={`Service impact map with ${nodes.length} components and ${edges.length} propagation paths`}
          className="h-auto w-full min-w-[580px]"
        >
          <defs>
            <marker
              id="br-arrow-solid"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#b44e2b" />
            </marker>
            <marker
              id="br-arrow-dashed"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#8f6419" />
            </marker>
          </defs>

          {/* Column headers */}
          <text x="125" y="24" textAnchor="middle" fill="#a83b35" fontSize="11" fontWeight="600" fontFamily="system-ui, sans-serif">
            Direct Impact ({blastRadius.directly_affected_components.length})
          </text>
          <text x="380" y="24" textAnchor="middle" fill="#b44e2b" fontSize="11" fontWeight="600" fontFamily="system-ui, sans-serif">
            Observed Downstream ({blastRadius.observed_downstream_components.length})
          </text>
          <text x="635" y="24" textAnchor="middle" fill="#8f6419" fontSize="11" fontWeight="600" fontFamily="system-ui, sans-serif">
            Potential — Unconfirmed ({blastRadius.potentially_affected_components.length})
          </text>

          {/* Subtle column guides */}
          <line x1="252" y1="36" x2="252" y2={height - 12} stroke="#e5e1d8" strokeWidth="1" strokeDasharray="3 4" />
          <line x1="508" y1="36" x2="508" y2={height - 12} stroke="#e5e1d8" strokeWidth="1" strokeDasharray="3 4" />

          {/* Edges */}
          {edges.map((edge) => {
            const x1 = edge.from.x + nodeW / 2;
            const x2 = edge.to.x - nodeW / 2 - 4;
            const midX = (x1 + x2) / 2;
            const d = `M ${x1} ${edge.from.y} C ${midX} ${edge.from.y}, ${midX} ${edge.to.y}, ${x2} ${edge.to.y}`;
            const isHighlighted =
              !selectedComponent ||
              edge.from.id === selectedComponent ||
              edge.to.id === selectedComponent;
            return (
              <path
                key={`${edge.from.id}->${edge.to.id}`}
                d={d}
                fill="none"
                stroke={edge.isPotential ? "#8f6419" : "#b44e2b"}
                strokeWidth={selectedComponent && isHighlighted ? "2.4" : "1.75"}
                strokeOpacity={isHighlighted ? 1 : 0.2}
                strokeDasharray={edge.isPotential ? "6 4" : undefined}
                markerEnd={edge.isPotential ? "url(#br-arrow-dashed)" : "url(#br-arrow-solid)"}
              >
                <title>
                  {edge.isPotential
                    ? `Unconfirmed propagation path: ${edge.from.id} → ${edge.to.id}`
                    : `Observed propagation path: ${edge.from.id} → ${edge.to.id}`}
                </title>
              </path>
            );
          })}

          {/* Nodes */}
          {nodes.map((node) => {
            const st = tierStyle(node.tier);
            const display = node.id.length > 24 ? `${node.id.slice(0, 23)}…` : node.id;
            const isSelected = selectedComponent === node.id;
            const isDimmed = connectedIds !== null && !connectedIds.has(node.id);
            return (
              <g
                key={node.id}
                role={onSelectComponent ? "button" : undefined}
                tabIndex={onSelectComponent ? 0 : undefined}
                aria-label={onSelectComponent ? `Inspect component ${node.id}` : undefined}
                onClick={
                  onSelectComponent
                    ? () => onSelectComponent(isSelected ? null : node.id)
                    : undefined
                }
                onKeyDown={
                  onSelectComponent
                    ? (ev) => {
                        if (ev.key === "Enter" || ev.key === " ") {
                          ev.preventDefault();
                          onSelectComponent(isSelected ? null : node.id);
                        }
                      }
                    : undefined
                }
                style={{ opacity: isDimmed ? 0.35 : 1 }}
                className={onSelectComponent ? "cursor-pointer" : undefined}
              >
                <title>{`${st.label}: ${node.id}`}</title>
                <rect
                  x={node.x - nodeW / 2}
                  y={node.y - nodeH / 2}
                  width={nodeW}
                  height={nodeH}
                  rx="3"
                  fill={st.fill}
                  stroke={st.stroke}
                  strokeWidth={isSelected ? "2.5" : "1.5"}
                  strokeDasharray={st.dash}
                />
                <text
                  x={node.x}
                  y={node.y + 4}
                  textAnchor="middle"
                  fill="#211f1b"
                  fontSize="11.5"
                  fontWeight={isSelected ? "600" : "500"}
                  fontFamily="ui-monospace, monospace"
                >
                  {display}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </Card>
  );
}
