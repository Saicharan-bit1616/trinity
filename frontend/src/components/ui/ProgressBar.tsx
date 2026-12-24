export type ProgressTone = "brand" | "verified" | "warning" | "danger";

export interface ProgressBarProps {
  readonly value: number;
  readonly max?: number;
  readonly label: string;
  readonly valueText?: string;
  readonly tone?: ProgressTone;
  readonly showValue?: boolean;
  readonly className?: string;
}

const FILL_CLASS: Record<ProgressTone, string> = {
  brand: "bg-brand",
  verified: "bg-verified",
  warning: "bg-warning",
  danger: "bg-danger",
};

export function ProgressBar({
  value,
  max = 100,
  label,
  valueText,
  tone = "brand",
  showValue = false,
  className = "",
}: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const clampedValue = Math.max(0, Math.min(value, safeMax));
  const percent = (clampedValue / safeMax) * 100;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`.trim()}>
      {showValue || valueText ? (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-text-secondary">{label}</span>
          <span className="shrink-0 whitespace-nowrap font-technical text-text-primary">
            {valueText ?? `${Math.round(percent)}%`}
          </span>
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={clampedValue}
        aria-valuetext={valueText}
        className="h-2 w-full overflow-hidden rounded-[2px] border border-border-subtle bg-surface-2"
      >
        <div
          className={`transition-ui h-full rounded-[1px] ${FILL_CLASS[tone]}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
