/**
 * Safe client-side Blob download helpers for exporting real TRINITY reports.
 * Never fabricates data or mutates backend state.
 */

export function sanitizeDownloadFilename(name: string, fallback = "trinity-export"): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const safeName = sanitizeDownloadFilename(filename);
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = safeName;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function downloadJsonFile(data: unknown, filename: string): void {
  const finalName = filename.endsWith(".json") ? filename : `${filename}.json`;
  downloadTextFile(JSON.stringify(data, null, 2), finalName, "application/json;charset=utf-8");
}

export function downloadMarkdownFile(markdown: string, filename: string): void {
  const finalName = filename.endsWith(".md") ? filename : `${filename}.md`;
  downloadTextFile(markdown, finalName, "text/markdown;charset=utf-8");
}
