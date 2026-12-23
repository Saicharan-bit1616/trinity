import { type ReactNode } from "react";

export type BadgeTone = "neutral" | "brand" | "verified" | "warning" | "danger";

export interface BadgeProps {
  tone?: BadgeTone;
  mono?: boolean;
  className?: string;
  children: ReactNode;
}

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral: "border-border-subtle bg-surface-2 text-text-secondary",
  brand: "border-brand/35 bg-brand/10 text-brand",
  verified: "border-verified/35 bg-verified/10 text-verified",
  warning: "border-warning/35 bg-warning/10 text-warning",
  danger: "border-danger/35 bg-danger/10 text-danger",
};

export function Badge({ tone = "neutral", mono = false, className = "", children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 ${mono ? "font-technical" : ""} ${TONE_CLASS[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
