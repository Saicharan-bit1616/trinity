import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, ExternalLink, Lock } from "lucide-react";

import { EvidenceChip } from "../evidence";
import { Badge, buttonClassName, Drawer } from "../ui";
import type { WorkflowNodeData, WorkflowNodeId } from "./workflowModel";

export interface WorkflowNodeInspectorProps {
  readonly scenarioId: string;
  readonly node: WorkflowNodeData | null;
  readonly nodeMap: ReadonlyMap<WorkflowNodeId, WorkflowNodeData>;
  readonly evidenceIdSet: ReadonlySet<string>;
  readonly onSelectNode: (id: WorkflowNodeId) => void;
  readonly onClose: () => void;
}

function statusBadgeTone(status: WorkflowNodeData["status"]) {
  switch (status) {
    case "completed":
      return "verified" as const;
    case "warning":
    case "planned":
      return "warning" as const;
    case "active":
      return "brand" as const;
    default:
      return "neutral" as const;
  }
}

export function WorkflowNodeInspector({
  scenarioId,
  node,
  nodeMap,
  evidenceIdSet,
  onSelectNode,
  onClose,
}: WorkflowNodeInspectorProps) {
  const targetHref = node?.targetTab
    ? node.targetTab.startsWith("/")
      ? node.targetTab
      : `/investigate/${encodeURIComponent(scenarioId)}/${node.targetTab}`
    : null;

  return (
    <Drawer
      open={node !== null}
      title={node ? `${node.stepCode} · ${node.title}` : "Workflow stage"}
      subtitle={
        node
          ? node.level === 2
            ? "Level 2 · Non-executing approval gate"
            : "Level 1 · Read-only engine stage"
          : undefined
      }
      onClose={onClose}
      widthClass="max-w-lg"
    >
      {node ? (
        <div className="flex flex-col gap-5 text-sm">
          {/* Status row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusBadgeTone(node.status)} mono>
                {node.status}
              </Badge>
              <Badge tone={node.level === 1 ? "verified" : "warning"} mono>
                <Lock className="h-3 w-3" aria-hidden="true" />
                {node.level === 1 ? "read-only live" : "level 2 · non-executing"}
              </Badge>
            </div>
            {targetHref ? (
              <Link
                to={targetHref}
                onClick={onClose}
                className={buttonClassName("secondary", "sm")}
              >
                Open section
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          <p className="leading-6 text-text-secondary">{node.description}</p>

          {/* Metrics grid */}
          {node.metrics.length > 0 ? (
            <dl className="grid grid-cols-2 gap-px border border-border-subtle bg-border-subtle">
              {node.metrics.map((m) => (
                <div key={m.label} className="bg-surface-1 px-3 py-2.5">
                  <dt className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                    {m.label}
                  </dt>
                  <dd className="mt-0.5 break-all font-technical text-xs font-medium text-text-primary">
                    {m.value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {/* Inputs & Outputs */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-3">
              <h3 className="font-technical text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted">
                Inputs
              </h3>
              <ul className="space-y-1 text-xs leading-5 text-text-secondary">
                {node.inputs.map((item, i) => (
                  <li key={`${item}-${i}`} className="border-l-2 border-border-strong pl-2">
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-3">
              <h3 className="font-technical text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted">
                Outputs
              </h3>
              <ul className="space-y-1 text-xs leading-5 text-text-secondary">
                {node.outputs.map((item, i) => (
                  <li key={`${item}-${i}`} className="border-l-2 border-verified/50 pl-2">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Evidence IDs */}
          <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
            <h3 className="font-technical text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted">
              Linked Evidence IDs ({node.evidenceIds.length})
            </h3>
            {node.evidenceIds.length === 0 ? (
              <p className="text-xs text-text-muted">No evidence records linked to this stage.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {node.evidenceIds.map((id) =>
                  evidenceIdSet.has(id) ? (
                    <EvidenceChip
                      key={id}
                      evidenceId={id}
                      scenarioId={scenarioId}
                      tone={node.id === "branch_refute" ? "danger" : node.id === "branch_inconclusive" ? "warning" : "verified"}
                    />
                  ) : (
                    <span
                      key={id}
                      className="inline-flex items-center rounded-[3px] border border-dashed border-border-strong bg-surface-2 px-2 py-0.5 font-technical text-xs text-text-muted"
                    >
                      {id}
                    </span>
                  ),
                )}
              </div>
            )}
          </div>

          {/* Recorded steps */}
          {node.steps.length > 0 ? (
            <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
              <h3 className="font-technical text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted">
                Recorded Trace Steps ({node.steps.length})
              </h3>
              <ul className="flex flex-col gap-2">
                {node.steps.map((step) => (
                  <li
                    key={step.step_id}
                    className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-2 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-text-primary">
                        <span className="mr-1.5 font-technical text-brand">#{step.sequence + 1}</span>
                        {step.name}
                      </span>
                      <Badge tone={step.status === "completed" ? "verified" : step.status === "failed" ? "danger" : "neutral"} mono>
                        {step.status}
                      </Badge>
                    </div>
                    <p className="mt-1 leading-5 text-text-secondary">{step.objective}</p>
                    {step.error_message ? (
                      <p className="mt-1 font-technical text-danger">{step.error_message}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Notes & uncertainty disclosures */}
          {node.notes.length > 0 ? (
            <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-3">
              <h3 className="font-technical text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted">
                Disclosures &amp; Rationale
              </h3>
              <ul className="space-y-1.5 text-xs leading-5 text-text-muted">
                {node.notes.map((note, idx) => (
                  <li key={`${idx}-${note.slice(0, 12)}`}>{note}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Upstream / Downstream navigation */}
          <div className="grid gap-3 border-t border-border-subtle pt-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                Upstream
              </span>
              {node.upstreamIds.length === 0 ? (
                <span className="text-xs text-text-muted">Entry stage</span>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {node.upstreamIds.map((uid) => {
                    const target = nodeMap.get(uid);
                    return target ? (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => onSelectNode(uid)}
                        className="transition-ui inline-flex items-center gap-1 rounded-[3px] border border-border-strong bg-surface-1 px-2 py-1 text-xs text-text-secondary hover:border-brand hover:text-brand"
                      >
                        <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                        {target.title}
                      </button>
                    ) : null;
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-technical text-[10px] uppercase tracking-[0.08em] text-text-muted">
                Downstream
              </span>
              {node.downstreamIds.length === 0 ? (
                <span className="text-xs text-text-muted">Terminal gate</span>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {node.downstreamIds.map((did) => {
                    const target = nodeMap.get(did);
                    return target ? (
                      <button
                        key={did}
                        type="button"
                        onClick={() => onSelectNode(did)}
                        className="transition-ui inline-flex items-center gap-1 rounded-[3px] border border-border-strong bg-surface-1 px-2 py-1 text-xs text-text-secondary hover:border-brand hover:text-brand"
                      >
                        {target.title}
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null;
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}
