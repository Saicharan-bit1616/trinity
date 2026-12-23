import { type HTMLAttributes, type ReactNode } from "react";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  surface?: "1" | "2" | "elevated";
  padding?: "sm" | "md" | "lg";
  children: ReactNode;
}

const SURFACE_CLASS: Record<NonNullable<CardProps["surface"]>, string> = {
  "1": "bg-surface-1",
  "2": "bg-surface-2",
  elevated: "bg-elevated",
};

const PADDING_CLASS: Record<NonNullable<CardProps["padding"]>, string> = {
  sm: "p-4",
  md: "p-5",
  lg: "p-6",
};

export function Card({
  surface = "1",
  padding = "md",
  className = "",
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={`rounded-[var(--radius-card-lg)] border border-border-subtle ${SURFACE_CLASS[surface]} ${PADDING_CLASS[padding]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
