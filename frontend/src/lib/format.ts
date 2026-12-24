import type { ConfidenceBand } from "../api/types";

/**
 * Derive heuristic confidence band using the exact thresholds defined in
 * `UncertaintyAssessment.confidence_band` (src/trinity/domain/models.py).
 * Heuristic score band — not a calibrated probability.
 */
export function deriveConfidenceBand(confidence: number): ConfidenceBand {
  if (confidence >= 0.8) {
    return "high";
  }
  if (confidence >= 0.5) {
    return "medium";
  }
  return "low";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function formatDurationMs(durationMs: number): string {
  if (durationMs < 1000) {
    return `${durationMs.toFixed(1)} ms`;
  }
  return `${(durationMs / 1000).toFixed(2)} s`;
}

export function truncateHash(hash: string, prefix = 10, suffix = 6): string {
  if (hash.length <= prefix + suffix + 3) {
    return hash;
  }
  return `${hash.slice(0, prefix)}...${hash.slice(-suffix)}`;
}

export function formatUtcTimestamp(iso: string | null): string {
  if (!iso) {
    return "Unknown timestamp";
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toISOString().replace("T", " ").replace(".000Z", " UTC").replace("Z", " UTC");
}

export function formatIdentifierLabel(value: string): string {
  return value.replaceAll("_", " ");
}
