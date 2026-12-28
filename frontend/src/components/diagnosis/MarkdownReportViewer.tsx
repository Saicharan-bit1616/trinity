import { useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChevronDown, ChevronUp, Download, FileText } from "lucide-react";

import { downloadMarkdownFile } from "../../lib";
import { Button, Card, CopyButton, EmptyState } from "../ui";

export interface MarkdownReportViewerProps {
  readonly markdown: string;
  readonly filename?: string;
  readonly title?: string;
}

const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function sanitizeHref(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.startsWith("#")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    return SAFE_PROTOCOLS.has(parsed.protocol) ? parsed.toString() : "";
  } catch {
    return "";
  }
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mb-3 mt-1 border-b border-border-subtle pb-2 text-xl font-semibold tracking-tight text-text-primary">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2 mt-6 text-base font-semibold tracking-tight text-text-primary">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-1.5 mt-4 text-sm font-semibold text-text-primary">{children}</h3>
  ),
  p: ({ children }) => <p className="my-2 text-sm leading-6 text-text-secondary">{children}</p>,
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5 text-sm leading-6 text-text-secondary">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 text-sm leading-6 text-text-secondary">
      {children}
    </ol>
  ),
  li: ({ children }) => <li>{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-brand/50 bg-surface-2/40 px-4 py-2 text-sm italic text-text-secondary">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-5 border-border-subtle" />,
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-[var(--radius-control)] border border-border-subtle">
      <table className="w-full min-w-[540px] border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-border-subtle bg-surface-2 text-text-muted">{children}</thead>
  ),
  tbody: ({ children }) => <tbody className="divide-y divide-border-subtle/60">{children}</tbody>,
  th: ({ children }) => (
    <th scope="col" className="px-3 py-2 font-medium">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="px-3 py-2 text-text-secondary">{children}</td>,
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-3 font-technical text-xs leading-5 text-text-primary">
      {children}
    </pre>
  ),
  code: ({ className, children }) => {
    const isBlock = Boolean(className?.includes("language-"));
    if (isBlock) {
      return <code className="whitespace-pre">{children}</code>;
    }
    return (
      <code className="rounded bg-surface-2 px-1.5 py-0.5 font-technical text-xs text-brand">
        {children}
      </code>
    );
  },
  a: ({ href, children }) => {
    const safeUrl = sanitizeHref(href ?? "");
    if (!safeUrl) {
      // Never render dangerous protocols (javascript:, data:, vbscript:) as active links.
      return <span className="font-technical text-text-muted">{children}</span>;
    }
    const isExternal = safeUrl.startsWith("http:") || safeUrl.startsWith("https:");
    return (
      <a
        href={safeUrl}
        target={isExternal ? "_blank" : undefined}
        rel={isExternal ? "noopener noreferrer" : undefined}
        className="text-brand underline decoration-brand/40 underline-offset-2 hover:decoration-brand"
      >
        {children}
      </a>
    );
  },
};

/**
 * Renders untrusted investigation Markdown reports safely via `react-markdown` + `remark-gfm`.
 * Raw HTML is strictly disabled (no `rehype-raw`, no `dangerouslySetInnerHTML`).
 */
export function MarkdownReportViewer({
  markdown,
  filename = "trinity-investigation-report.md",
  title = "Full Investigation Report (Markdown)",
}: MarkdownReportViewerProps) {
  const [expanded, setExpanded] = useState(true);
  const trimmed = markdown.trim();

  if (!trimmed) {
    return (
      <section aria-labelledby="markdown-report-heading">
        <h2
          id="markdown-report-heading"
          className="mb-3 text-base font-semibold tracking-tight text-text-primary"
        >
          {title}
        </h2>
        <EmptyState
          icon={<FileText className="h-5 w-5" aria-hidden="true" />}
          title="No Markdown report available"
          description="The backend response did not include a Markdown report for this investigation."
        />
      </section>
    );
  }

  return (
    <section aria-labelledby="markdown-report-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2
            id="markdown-report-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="transition-ui inline-flex items-center gap-1 rounded-[var(--radius-control)] px-2 py-1 text-xs font-medium text-brand hover:bg-surface-2"
          >
            {expanded ? "Collapse" : "Expand"}
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CopyButton value={markdown} label="Copy Markdown" />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => downloadMarkdownFile(markdown, filename)}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download .md
          </Button>
        </div>
      </div>

      {expanded ? (
        <Card padding="lg" className="overflow-hidden">
          <article className="min-w-0">
            <Markdown
              remarkPlugins={[remarkGfm]}
              urlTransform={sanitizeHref}
              components={MARKDOWN_COMPONENTS}
            >
              {markdown}
            </Markdown>
          </article>
        </Card>
      ) : null}
    </section>
  );
}
