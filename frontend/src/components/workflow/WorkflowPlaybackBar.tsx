import { useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";

import type { InvestigationStep } from "../../api";
import { Badge, Button } from "../ui";

export const WORKFLOW_PLAYBACK_SPEEDS = [
  { label: "0.5x", intervalMs: 1800 },
  { label: "1x", intervalMs: 950 },
  { label: "2x", intervalMs: 480 },
] as const;

export interface WorkflowPlaybackBarProps {
  readonly steps: readonly InvestigationStep[];
  readonly selectedIndex: number;
  readonly isPlaying: boolean;
  readonly speedIndex: number;
  readonly onSelectIndex: (index: number) => void;
  readonly onPlayingChange: (playing: boolean) => void;
  readonly onSpeedChange: (speedIndex: number) => void;
  readonly onStepClick?: (step: InvestigationStep) => void;
}

/**
 * Synchronized client-side playback bar walking the real recorded trace.
 * Never triggers API calls or claims to stream live execution.
 */
export function WorkflowPlaybackBar({
  steps,
  selectedIndex,
  isPlaying,
  speedIndex,
  onSelectIndex,
  onPlayingChange,
  onSpeedChange,
  onStepClick,
}: WorkflowPlaybackBarProps) {
  const safeIndex = steps.length > 0 ? Math.min(selectedIndex, steps.length - 1) : 0;
  const currentStep = steps[safeIndex];
  const speed = WORKFLOW_PLAYBACK_SPEEDS[speedIndex] ?? WORKFLOW_PLAYBACK_SPEEDS[1];

  useEffect(() => {
    if (!isPlaying || steps.length === 0) {
      return;
    }
    if (safeIndex >= steps.length - 1) {
      onPlayingChange(false);
      return;
    }
    const timer = setTimeout(() => {
      const next = Math.min(steps.length - 1, safeIndex + 1);
      onSelectIndex(next);
      if (next >= steps.length - 1) {
        onPlayingChange(false);
      }
    }, speed.intervalMs);

    return () => {
      clearTimeout(timer);
    };
  }, [isPlaying, safeIndex, steps.length, speed.intervalMs, onSelectIndex, onPlayingChange]);

  if (steps.length === 0 || !currentStep) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-border-subtle bg-surface-1 px-4 py-3 text-xs text-text-muted">
        <span>Run the investigation to unlock recorded trace playback synchronized with workflow nodes.</span>
        <Badge tone="neutral" mono>
          Recorded playback · awaiting trace
        </Badge>
      </div>
    );
  }

  const handleTogglePlay = () => {
    if (isPlaying) {
      onPlayingChange(false);
      return;
    }
    if (safeIndex >= steps.length - 1) {
      onSelectIndex(0);
    }
    onPlayingChange(true);
  };

  return (
    <div
      aria-label="Workflow trace playback controls"
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border-subtle bg-surface-1 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            data-cursor-label={isPlaying ? "Pause" : "Play"}
            className="cursor-target"
            onClick={handleTogglePlay}
            disabled={steps.length <= 1 && !isPlaying}
            aria-label={isPlaying ? "Pause workflow playback" : "Play workflow trace"}
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Play trace
              </>
            )}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            data-cursor-label="Prev"
            className="cursor-target"
            disabled={safeIndex === 0}
            onClick={() => {
              onPlayingChange(false);
              onSelectIndex(Math.max(0, safeIndex - 1));
            }}
            aria-label="Previous recorded step"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Prev
          </Button>
          <Button
            variant="secondary"
            size="sm"
            data-cursor-label="Next"
            className="cursor-target"
            disabled={safeIndex >= steps.length - 1}
            onClick={() => {
              onPlayingChange(false);
              onSelectIndex(Math.min(steps.length - 1, safeIndex + 1));
            }}
            aria-label="Next recorded step"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-cursor-label="Reset"
            className="cursor-target"
            onClick={() => {
              onPlayingChange(false);
              onSelectIndex(0);
            }}
            aria-label="Restart playback"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Restart
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Playback speed" className="inline-flex border border-border-subtle bg-surface-2">
            {WORKFLOW_PLAYBACK_SPEEDS.map((s, idx) => (
              <button
                key={s.label}
                type="button"
                aria-pressed={speedIndex === idx}
                onClick={() => onSpeedChange(idx)}
                className={`transition-ui px-2 py-1 font-technical text-[11px] ${
                  speedIndex === idx
                    ? "bg-surface-1 font-semibold text-brand"
                    : "text-text-muted hover:text-text-primary"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <span className="font-technical text-xs text-text-secondary">
            Step {safeIndex + 1} / {steps.length}
          </span>
          <Badge tone="neutral" mono>
            Recorded trace · no live stream
          </Badge>
        </div>
      </div>

      {/* Synchronized active step strip */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-t border-border-subtle pt-3 text-xs">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">
            <span className="mr-2 font-technical text-brand">#{currentStep.sequence + 1}</span>
            {currentStep.name}
            {currentStep.tool_name ? (
              <span className="ml-2 font-technical text-[11px] font-normal text-text-muted">
                ({currentStep.tool_name})
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 leading-5 text-text-secondary">{currentStep.objective}</p>
        </div>
        {onStepClick ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onStepClick(currentStep)}
          >
            Inspect stage
          </Button>
        ) : null}
      </div>

      {/* Clickable step timeline pills */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Recorded trace steps">
        {steps.map((step, idx) => {
          const active = idx === safeIndex;
          return (
            <button
              key={step.step_id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                onPlayingChange(false);
                onSelectIndex(idx);
              }}
              className={`transition-ui inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-1 font-technical text-[11px] ${
                active
                  ? "border-brand bg-brand/10 font-semibold text-brand"
                  : idx < safeIndex
                    ? "border-verified/40 bg-verified/5 text-verified hover:border-verified"
                    : "border-border-subtle bg-surface-2 text-text-muted hover:border-border-active hover:text-text-primary"
              }`}
            >
              <span>{idx + 1}</span>
              <span className="max-w-[140px] truncate">{step.tool_name ?? step.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
