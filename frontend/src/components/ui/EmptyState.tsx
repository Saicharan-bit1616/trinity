import { type ReactNode } from "react";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className = "" }: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-[var(--radius-card-lg)] border border-dashed border-border-strong bg-surface-1/60 px-6 py-12 text-center ${className}`.trim()}
    >
      {icon ? (
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[var(--radius-card)] border border-border-subtle bg-surface-2 text-brand">
          {icon}
        </div>
      ) : null}
      <h2 className="text-base font-semibold tracking-tight text-text-primary">{title}</h2>
      <p className="mt-2 max-w-md text-sm leading-6 text-text-secondary">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
