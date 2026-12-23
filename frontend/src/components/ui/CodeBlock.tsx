import { CopyButton } from "./CopyButton";

export interface CodeBlockProps {
  readonly content: string | Readonly<Record<string, unknown>>;
  readonly label?: string;
  readonly showCopy?: boolean;
  readonly maxHeightClass?: string;
  readonly className?: string;
}

function serializeContent(content: CodeBlockProps["content"]): string {
  if (typeof content === "string") {
    return content;
  }
  try {
    return JSON.stringify(content, null, 2);
  } catch {
    return String(content);
  }
}

/**
 * Renders untrusted string or structured JSON content strictly as escaped text.
 * Never injects raw HTML or executes markup inside evidence/log payloads.
 */
export function CodeBlock({
  content,
  label,
  showCopy = true,
  maxHeightClass = "max-h-96",
  className = "",
}: CodeBlockProps) {
  const text = serializeContent(content);

  return (
    <div
      className={`overflow-hidden rounded-[var(--radius-card)] border border-border-subtle bg-canvas ${className}`.trim()}
    >
      {label || showCopy ? (
        <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-1/90 px-3 py-1.5">
          <span className="font-technical text-[11px] font-medium text-text-muted">
            {label ?? (typeof content === "string" ? "text" : "json")}
          </span>
          {showCopy ? <CopyButton value={text} label="Copy" /> : null}
        </div>
      ) : null}
      <pre
        className={`overflow-auto p-3 font-technical text-xs leading-5 text-text-primary ${maxHeightClass}`.trim()}
      >
        <code className="whitespace-pre-wrap break-words">{text}</code>
      </pre>
    </div>
  );
}
