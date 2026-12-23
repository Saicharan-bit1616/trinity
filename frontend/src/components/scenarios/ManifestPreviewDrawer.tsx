import { useEffect } from "react";
import { ArrowRight, FileBox, Lock, PackageOpen } from "lucide-react";

import { formatBytes, formatIdentifierLabel, formatUtcTimestamp } from "../../lib";
import { selectManifestState, useInvestigation } from "../../state";
import {
  Badge,
  Button,
  CopyButton,
  Drawer,
  EmptyState,
  ErrorBanner,
  Skeleton,
} from "../ui";

export interface ManifestPreviewDrawerProps {
  readonly scenarioId: string | null;
  readonly scenarioName?: string;
  readonly onClose: () => void;
  readonly onStartInvestigation: (scenarioId: string) => void;
}

/**
 * Manifest preview drawer using the shared Task 3.1 Drawer primitive.
 * Fetches and caches real manifest metadata via `GET /api/scenarios/{id}/manifest`
 * without triggering an investigation.
 */
export function ManifestPreviewDrawer({
  scenarioId,
  scenarioName,
  onClose,
  onStartInvestigation,
}: ManifestPreviewDrawerProps) {
  const { state, loadManifest } = useInvestigation();
  const isOpen = scenarioId !== null;
  const manifestState = scenarioId ? selectManifestState(state, scenarioId) : null;

  useEffect(() => {
    if (!scenarioId) {
      return;
    }
    const controller = new AbortController();
    void loadManifest(scenarioId, { signal: controller.signal });
    return () => {
      controller.abort();
    };
  }, [scenarioId, loadManifest]);

  const title = scenarioName ?? "Bundle Manifest Preview";
  const subtitle = scenarioId ?? undefined;

  return (
    <Drawer
      open={isOpen}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      widthClass="max-w-2xl"
    >
      {scenarioId === null || manifestState === null ? null : (
        <div className="flex flex-col gap-5">
          {manifestState.status === "idle" || manifestState.status === "loading" ? (
            <div role="status" aria-label="Loading bundle manifest" className="flex flex-col gap-4">
              <div className="rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-2/40 p-4">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-3 h-3 w-1/2" />
                <Skeleton className="mt-2 h-3 w-3/4" />
              </div>
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : null}

          {manifestState.status === "error" ? (
            <ErrorBanner
              title="Unable to load bundle manifest"
              error={manifestState.error}
              onRetry={() => {
                void loadManifest(scenarioId, { force: true });
              }}
            />
          ) : null}

          {manifestState.status === "loaded" ? (
            <>
              <section
                aria-label="Manifest metadata"
                className="flex flex-col gap-3 rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-2/50 p-4"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {manifestState.data.synthetic ? (
                    <Badge tone="warning" mono>
                      synthetic
                    </Badge>
                  ) : null}
                  <Badge tone="verified" mono>
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    read_only
                  </Badge>
                  <Badge tone="neutral" mono>
                    schema {manifestState.data.schema_version}
                  </Badge>
                </div>

                {manifestState.data.description ? (
                  <p className="text-sm leading-6 text-text-secondary">
                    {manifestState.data.description}
                  </p>
                ) : null}

                <dl className="grid gap-3 border-t border-border-subtle pt-3 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-text-muted">Bundle ID</dt>
                    <dd className="mt-0.5 break-all font-technical text-text-primary">
                      {manifestState.data.bundle_id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Created At</dt>
                    <dd className="mt-0.5 font-technical text-text-primary">
                      {formatUtcTimestamp(manifestState.data.created_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Total Artifacts</dt>
                    <dd className="mt-0.5 font-technical text-text-primary">
                      {manifestState.data.artifact_count}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Total Size</dt>
                    <dd className="mt-0.5 font-technical text-text-primary">
                      {formatBytes(manifestState.data.total_size_bytes)}
                    </dd>
                  </div>
                  {manifestState.requestId ? (
                    <div className="sm:col-span-2">
                      <dt className="text-text-muted">Request ID</dt>
                      <dd className="mt-0.5 font-technical text-text-muted">
                        {manifestState.requestId}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </section>

              <section aria-label="Manifest artifacts" className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium uppercase tracking-[0.08em] text-text-muted">
                    Artifacts ({manifestState.data.artifacts.length})
                  </h3>
                  <span className="text-xs text-text-muted">
                    Metadata only — contents are redacted during investigation.
                  </span>
                </div>

                {manifestState.data.artifacts.length === 0 ? (
                  <EmptyState
                    icon={<PackageOpen className="h-5 w-5" aria-hidden="true" />}
                    title="No artifacts declared"
                    description="This manifest loaded successfully but declares zero artifacts."
                  />
                ) : (
                  <ul className="flex flex-col gap-3">
                    {manifestState.data.artifacts.map((artifact) => (
                      <li
                        key={artifact.artifact_id}
                        className="rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-2/40 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <FileBox
                                className="h-4 w-4 shrink-0 text-brand"
                                aria-hidden="true"
                              />
                              <span className="break-all font-technical text-sm font-medium text-text-primary">
                                {artifact.name}
                              </span>
                            </div>
                            <p className="mt-1 break-all font-technical text-xs text-text-muted">
                              id: {artifact.artifact_id} · path: {artifact.relative_path}
                            </p>
                          </div>
                          <Badge tone="neutral" mono>
                            {artifact.trust_level}
                          </Badge>
                        </div>

                        <dl className="mt-3 grid gap-2 border-t border-border-subtle/70 pt-3 text-xs sm:grid-cols-3">
                          <div>
                            <dt className="text-text-muted">Kind</dt>
                            <dd className="mt-0.5 font-technical text-text-secondary">
                              {formatIdentifierLabel(artifact.kind)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-text-muted">Media Type</dt>
                            <dd className="mt-0.5 break-all font-technical text-text-secondary">
                              {artifact.media_type}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-text-muted">Size</dt>
                            <dd className="mt-0.5 font-technical text-text-secondary">
                              {formatBytes(artifact.size_bytes)}
                            </dd>
                          </div>
                        </dl>

                        <div className="mt-3 flex flex-col gap-1 border-t border-border-subtle/70 pt-3 text-xs">
                          <span className="text-text-muted">SHA-256</span>
                          {artifact.sha256 ? (
                            <div className="flex flex-wrap items-center gap-2 font-technical text-text-primary">
                              <span className="break-all">{artifact.sha256}</span>
                              <CopyButton value={artifact.sha256} label="Copy" />
                            </div>
                          ) : (
                            <span className="font-technical text-text-muted">Not recorded</span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => onStartInvestigation(scenarioId)}
            >
              Start investigation
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  );
}
