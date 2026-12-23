export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "sm" | "md";

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary:
    "border border-brand/50 bg-brand/15 text-brand hover:bg-brand/25 hover:border-brand/70",
  secondary:
    "border border-border-strong bg-surface-2 text-text-primary hover:bg-elevated hover:border-border-active",
  ghost:
    "border border-transparent bg-transparent text-text-secondary hover:bg-surface-2 hover:text-text-primary",
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-4 py-2 text-sm",
};

export function buttonClassName(
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "md",
  className = "",
): string {
  return `transition-ui inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] font-medium disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASS[variant]} ${SIZE_CLASS[size]} ${className}`.trim();
}
