import { type ReactNode } from "react";

export type BadgeTone = "neutral" | "brand" | "verified" | "warning" | "danger";

export interface BadgeProps {
  tone?: BadgeTone;
  mono?: boolean;
  className?: string;
  children: ReactNode;
}

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral: "border-border-subtle bg-surface-2/80 text-text-secondary",
  brand: "border-brand/30 bg-brand/8 text-brand",
  verified: "border-verified/30 bg-verified/8 text-verified",
  warning: "border-warning/35 bg-warning/8 text-warning",
  danger: "border-danger/35 bg-danger/8 text-danger",
};

export function Badge({ tone = "neutral", mono = false, className = "", children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 text-[11px] font-medium leading-4 ${mono ? "font-technical" : ""} ${TONE_CLASS[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
