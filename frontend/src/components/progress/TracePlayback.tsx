import { useEffect, useState } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";

import type { InvestigationTrace } from "../../api";
import { Badge, Button, Card, EmptyState, ProgressBar } from "../ui";
import { TraceStepCard } from "./TraceStepCard";
import { TraceStepDetails } from "./TraceStepDetails";

export interface TracePlaybackProps {
  readonly scenarioId: string;
  readonly trace: InvestigationTrace;
  readonly evidenceIdSet: ReadonlySet<string>;
}

const PLAYBACK_SPEEDS = [
  { label: "0.5x", intervalMs: 1800 },
  { label: "1x", intervalMs: 900 },
  { label: "2x", intervalMs: 450 },
] as const;

export function TracePlayback({ scenarioId, trace, evidenceIdSet }: TracePlaybackProps) {
  const { steps } = trace;
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(1);

  const safeIndex = steps.length > 0 ? Math.min(selectedIndex, steps.length - 1) : 0;
  const currentStep = steps[safeIndex];
  const speed = PLAYBACK_SPEEDS[speedIndex] ?? PLAYBACK_SPEEDS[1];

  useEffect(() => {
    if (!isPlaying || steps.length === 0) {
      return;
    }
    if (safeIndex >= steps.length - 1) {
      setIsPlaying(false);
      return;
    }

    const timer = setTimeout(() => {
      const next = Math.min(steps.length - 1, safeIndex + 1);
      setSelectedIndex(next);
      if (next >= steps.length - 1) {
        setIsPlaying(false);
      }
    }, speed.intervalMs);

    return () => {
      clearTimeout(timer);
    };
  }, [isPlaying, safeIndex, steps.length, speed.intervalMs]);

  if (steps.length === 0 || !currentStep) {
    return (
      <section aria-labelledby="trace-playback-heading">
        <h2
          id="trace-playback-heading"
          className="mb-3 text-base font-semibold tracking-tight text-text-primary"
        >
          Recorded Investigation Trace
        </h2>
        <EmptyState
          icon={<Activity className="h-5 w-5" aria-hidden="true" />}
          title="No recorded steps in trace"
          description="The completed investigation trace contains zero recorded steps."
        />
      </section>
    );
  }

  const handleTogglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (safeIndex >= steps.length - 1) {
      setSelectedIndex(0);
    }
    setIsPlaying(true);
  };

  const handleRestart = () => {
    setIsPlaying(false);
    setSelectedIndex(0);
  };

  const handlePrev = () => {
    setIsPlaying(false);
    setSelectedIndex((prev) => Math.max(0, prev - 1));
  };

  const handleNext = () => {
    setIsPlaying(false);
    setSelectedIndex((prev) => Math.min(steps.length - 1, prev + 1));
  };

  return (
    <section aria-labelledby="trace-playback-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="trace-playback-heading"
            className="text-base font-semibold tracking-tight text-text-primary"
          >
            Recorded Investigation Trace
          </h2>
          <p className="mt-1 text-xs text-text-muted">
            Client-side playback over the completed trace returned by the backend — does not
            trigger new API requests or stream live events.
          </p>
        </div>
        <Badge tone="neutral" mono>
          Recorded Trace Playback · {trace.events.length} events · {trace.tool_invocations.length}{" "}
          tool calls
        </Badge>
      </div>

      {/* Controls */}
      <Card padding="sm" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={handleTogglePlay}
              disabled={steps.length <= 1 && !isPlaying}
              aria-label={isPlaying ? "Pause playback" : "Play trace"}
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Play
                </>
              )}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handlePrev}
              disabled={safeIndex === 0}
              aria-label="Previous step"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleNext}
              disabled={safeIndex >= steps.length - 1}
              aria-label="Next step"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRestart}
              aria-label="Restart playback"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restart
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Playback speed"
              className="flex items-center gap-1"
            >
              <span className="mr-1 text-xs text-text-muted">Speed:</span>
              {PLAYBACK_SPEEDS.map((option, idx) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={speedIndex === idx}
                  onClick={() => setSpeedIndex(idx)}
                  className={`transition-ui rounded-[var(--radius-control)] border px-2 py-0.5 font-technical text-xs ${
                    speedIndex === idx
                      ? "border-brand/50 bg-brand/15 text-brand"
                      : "border-border-subtle bg-surface-2 text-text-secondary hover:border-border-active"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <span className="font-technical text-xs font-medium text-text-primary" aria-live="polite">
              Step {safeIndex + 1} / {steps.length}
            </span>
          </div>
        </div>

        <ProgressBar
          value={safeIndex + 1}
          max={steps.length}
          label="Trace playback progress"
          valueText={`Step ${safeIndex + 1} of ${steps.length}`}
          tone="brand"
        />
      </Card>

      {/* Step list + details split */}
      <div className="grid gap-4 lg:grid-cols-[minmax(280px,360px)_1fr]">
        <ol
          aria-label="Recorded investigation steps"
          className="flex flex-col gap-2.5 lg:max-h-[700px] lg:overflow-y-auto lg:pr-1"
        >
          {steps.map((step, idx) => (
            <li key={step.step_id}>
              <TraceStepCard
                step={step}
                index={idx}
                isSelected={idx === safeIndex}
                isVisited={idx <= safeIndex}
                onSelect={() => {
                  setIsPlaying(false);
                  setSelectedIndex(idx);
                }}
              />
            </li>
          ))}
        </ol>

        <div className="min-w-0">
          <TraceStepDetails
            scenarioId={scenarioId}
            step={currentStep}
            evidenceIdSet={evidenceIdSet}
          />
        </div>
      </div>
    </section>
  );
}
