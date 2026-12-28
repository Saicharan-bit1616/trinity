import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";

export interface CopyButtonProps {
  readonly value: string;
  readonly label?: string;
  readonly copiedLabel?: string;
  readonly failedLabel?: string;
  readonly className?: string;
}

type CopyState = "idle" | "copied" | "failed";

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  failedLabel = "Copy failed",
  className = "",
}: CopyButtonProps) {
  const [status, setStatus] = useState<CopyState>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const scheduleReset = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setStatus("idle");
      timerRef.current = null;
    }, 1800);
  };

  const handleCopy = async () => {
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!clipboard || typeof clipboard.writeText !== "function") {
      setStatus("failed");
      scheduleReset();
      return;
    }

    try {
      await clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    scheduleReset();
  };

  const currentLabel =
    status === "copied" ? copiedLabel : status === "failed" ? failedLabel : label;

  const toneClass =
    status === "copied"
      ? "border-verified/40 bg-verified/10 text-verified"
      : status === "failed"
        ? "border-danger/40 bg-danger/10 text-danger"
        : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active hover:text-text-primary";

  return (
    <button
      type="button"
      onClick={() => {
        void handleCopy();
      }}
      aria-label={currentLabel}
      aria-live="polite"
      className={`transition-ui inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border px-2 py-1 font-technical text-[11px] font-medium ${toneClass} ${className}`.trim()}
    >
      {status === "copied" ? (
        <Check className="h-3 w-3" aria-hidden="true" />
      ) : status === "failed" ? (
        <AlertCircle className="h-3 w-3" aria-hidden="true" />
      ) : (
        <Copy className="h-3 w-3" aria-hidden="true" />
      )}
      <span>{currentLabel}</span>
    </button>
  );
}
