export interface SkeletonProps {
  readonly className?: string;
}

export function Skeleton({ className = "h-4 w-full" }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-[var(--radius-control)] bg-surface-2/80 ${className}`.trim()}
    />
  );
}
