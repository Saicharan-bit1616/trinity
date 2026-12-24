import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";

import "./ContextMeter.css";

export interface ContextMeterItem {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly color?: string;
  readonly detail?: string;
}

export interface ContextMeterProps {
  readonly items: readonly ContextMeterItem[];
  readonly limit: number;
  readonly label?: string;
  readonly unit?: string;
  readonly formatValue?: (value: number) => string;
  readonly surfaceColor?: string;
  readonly color?: string;
  readonly radius?: number;
  readonly width?: number | string;
  readonly segments?: number;
  readonly duration?: number;
  readonly defaultOpen?: boolean;
  readonly open?: boolean;
  readonly showRemaining?: boolean;
  readonly selectedId?: string | null;
  readonly emptyMessage?: string;
  readonly onSelect?: (item: ContextMeterItem | null) => void;
  readonly onOpenChange?: (open: boolean) => void;
}

const DEFAULT_PALETTE = [
  "#3F6B4B", // sage (observed)
  "#B44E2B", // burnt copper (brand)
  "#8F6419", // ochre (warning)
  "#5C5850", // espresso stone
  "#963F22", // deep copper
  "#A83B35", // muted brick
] as const;

function sanitizePositive(n: number): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}

function defaultFormatValue(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 10_000) return `${(value / 1_000).toFixed(1)}k`;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatUnit(value: number, unit: string): string {
  if (!unit) return "";
  if (value === 1 && unit.endsWith("s") && unit.length > 2) {
    return ` ${unit.slice(0, -1)}`;
  }
  return ` ${unit}`;
}

/**
 * React Bits ContextMeter adapted to TypeScript for TRACEFORGE.
 * Renders an expandable segmented dial and interactive category breakdown with
 * hover preview, keyboard focus, pinned selection, Escape dismissal with focus
 * restoration, safe handling of empty/zero/over-limit values, and reduced motion.
 */
export function ContextMeter({
  items,
  limit,
  label = "Usage Breakdown",
  unit = "",
  formatValue = defaultFormatValue,
  surfaceColor = "#FFFFFF",
  color = "#211F1B",
  radius = 16,
  width = 360,
  segments = 48,
  duration = 360,
  defaultOpen = false,
  open: controlledOpen,
  showRemaining = true,
  selectedId: controlledSelectedId,
  emptyMessage = "No recorded items in this breakdown.",
  onSelect,
  onOpenChange,
}: ContextMeterProps) {
  const reducedMotion = useReducedMotion();
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [uncontrolledPinnedId, setUncontrolledPinnedId] = useState<string | null>(null);

  const isOpen = controlledOpen ?? uncontrolledOpen;
  const pinnedId = controlledSelectedId !== undefined ? controlledSelectedId : uncontrolledPinnedId;

  const setOpen = useCallback(
    (next: boolean, restoreFocus = false) => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
      if (!next && restoreFocus) {
        triggerRef.current?.focus();
      }
    },
    [controlledOpen, onOpenChange],
  );

  const safeLimit = sanitizePositive(limit);
  const segmentCount = Math.max(8, Math.min(96, Math.round(sanitizePositive(segments) || 48)));

  const normalizedItems = useMemo(
    () =>
      items.map((item, idx) => ({
        ...item,
        safeValue: sanitizePositive(item.value),
        resolvedColor: item.color ?? DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]!,
      })),
    [items],
  );

  const totalUsed = useMemo(
    () => normalizedItems.reduce((sum, item) => sum + item.safeValue, 0),
    [normalizedItems],
  );

  const isOverLimit = safeLimit > 0 && totalUsed > safeLimit;
  const remaining = safeLimit > 0 ? safeLimit - totalUsed : 0;
  const rawRatio = safeLimit > 0 ? totalUsed / safeLimit : 0;
  const percentDisplay =
    safeLimit > 0 ? `${Math.round(rawRatio * 100)}%` : "—";

  // Clear pinned/hover references if scenario changes remove the item
  useEffect(() => {
    const validIds = new Set(normalizedItems.map((i) => i.id));
    if (hoveredId && !validIds.has(hoveredId)) {
      setHoveredId(null);
    }
    if (focusedId && !validIds.has(focusedId)) {
      setFocusedId(null);
    }
    if (controlledSelectedId === undefined && uncontrolledPinnedId && !validIds.has(uncontrolledPinnedId)) {
      setUncontrolledPinnedId(null);
      onSelect?.(null);
    }
  }, [normalizedItems, hoveredId, focusedId, controlledSelectedId, uncontrolledPinnedId, onSelect]);

  // Escape closes the expanded breakdown and restores focus to the trigger
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false, true);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, setOpen]);

  const activeId = hoveredId ?? focusedId ?? pinnedId;
  const activeItem = activeId
    ? (normalizedItems.find((i) => i.id === activeId) ?? null)
    : null;

  // Map each filled segment cleanly to its contributing category
  const segmentAssignments = useMemo(() => {
    const list: ({ id: string; color: string } | null)[] = Array.from(
      { length: segmentCount },
      () => null,
    );
    if (safeLimit <= 0 || totalUsed <= 0) {
      return list;
    }

    const scaleDenominator = Math.max(safeLimit, totalUsed);
    let cursor = 0;

    for (const item of normalizedItems) {
      if (item.safeValue <= 0) continue;
      const exactCount = (item.safeValue / scaleDenominator) * segmentCount;
      const count = item.safeValue > 0 ? Math.max(1, Math.round(exactCount)) : 0;
      const segColor = isOverLimit ? "#A83B35" : item.resolvedColor;
      for (let j = 0; j < count && cursor < segmentCount; j += 1) {
        list[cursor] = { id: item.id, color: segColor };
        cursor += 1;
      }
    }

    // If over-limit filled everything, ensure all segments reflect filled status
    if (isOverLimit) {
      for (let i = 0; i < segmentCount; i += 1) {
        if (!list[i]) {
          list[i] = { id: normalizedItems[0]?.id ?? "over", color: "#A83B35" };
        }
      }
    }

    return list;
  }, [normalizedItems, safeLimit, segmentCount, totalUsed, isOverLimit]);

  const handleTogglePin = (item: ContextMeterItem) => {
    const nextId = pinnedId === item.id ? null : item.id;
    if (controlledSelectedId === undefined) {
      setUncontrolledPinnedId(nextId);
    }
    onSelect?.(nextId ? item : null);
  };

  const handleClearSelection = () => {
    setHoveredId(null);
    setFocusedId(null);
    if (controlledSelectedId === undefined) {
      setUncontrolledPinnedId(null);
    }
    onSelect?.(null);
  };

  const widthStyle = typeof width === "number" ? `${width}px` : width;
  const animDurationSec = reducedMotion ? 0 : Math.max(0.12, duration / 1000);
  const unitSuffix = unit ? ` ${unit}` : "";

  return (
    <div
      ref={rootRef}
      className="cm-root"
      style={
        {
          "--cm-surface": surfaceColor,
          "--cm-color": color,
          "--cm-radius": `${radius}px`,
          "--cm-width": widthStyle,
          "--cm-segments": String(segmentCount),
        } as React.CSSProperties
      }
    >
      <button
        ref={triggerRef}
        type="button"
        className="cursor-target cm-trigger"
        data-cursor-label={isOpen ? "Collapse" : "Breakdown"}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setOpen(!isOpen, false)}
      >
        <div className="cm-trigger-head">
          <div className="cm-trigger-title-group">
            <span className="cm-label">{label}</span>
            <div className="cm-summary">
              <span className="cm-summary-value" data-over={isOverLimit ? "true" : "false"}>
                {formatValue(totalUsed)}
                {unitSuffix}
              </span>
              {safeLimit > 0 ? (
                <span className="cm-summary-limit">
                  / {formatValue(safeLimit)}
                  {unitSuffix}
                </span>
              ) : (
                <span className="cm-summary-limit">(no bound configured)</span>
              )}
            </div>
          </div>

          <div className="cm-percent-group">
            <span
              className="cm-percent"
              data-over={isOverLimit ? "true" : "false"}
              aria-label={safeLimit > 0 ? `${Math.round(rawRatio * 100)} percent of limit` : "Limit unavailable"}
            >
              {percentDisplay}
            </span>
            <span className="cm-chevron" aria-hidden="true">
              <HugeiconsIcon icon={ArrowDown01Icon} size={16} strokeWidth={1.9} />
            </span>
          </div>
        </div>

        {/* Segmented dial bar */}
        <div
          className="cm-segments"
          role="img"
          aria-label={`${label}: ${formatValue(totalUsed)}${unitSuffix}${
            safeLimit > 0 ? ` of ${formatValue(safeLimit)}${unitSuffix} (${percentDisplay})` : ""
          }`}
        >
          {segmentAssignments.map((seg, idx) => {
            const filled = seg !== null;
            const matchesActive = activeId !== null && seg?.id === activeId;
            const dimmed = activeId !== null && filled && seg?.id !== activeId;
            return (
              <span
                key={`seg-${idx}`}
                className="cm-segment"
                data-filled={filled ? "true" : "false"}
                data-dim={dimmed ? "true" : "false"}
                data-highlight={matchesActive ? "true" : "false"}
                style={
                  filled
                    ? ({ "--cm-seg-color": seg.color } as React.CSSProperties)
                    : undefined
                }
              />
            );
          })}
        </div>

        <div className="cm-trigger-meta">
          <span className={activeItem ? "cm-trigger-meta-highlight" : undefined}>
            {activeItem
              ? `${activeItem.label}: ${formatValue(activeItem.safeValue)}${formatUnit(activeItem.safeValue, unit)}`
              : `${normalizedItems.filter((i) => i.safeValue > 0).length} active ${
                  normalizedItems.filter((i) => i.safeValue > 0).length === 1 ? "category" : "categories"
                }`}
          </span>
          <span>
            {isOverLimit
              ? `Over limit by ${formatValue(Math.abs(remaining))}${formatUnit(Math.abs(remaining), unit)}`
              : showRemaining && safeLimit > 0
                ? `${formatValue(remaining)}${formatUnit(remaining, unit)} remaining`
                : isOpen
                  ? "Esc to close"
                  : "Click to expand"}
          </span>
        </div>
      </button>

      {/* Expandable animated breakdown */}
      <AnimatePresence initial={false}>
        {isOpen ? (
          <motion.div
            key="cm-breakdown"
            id={panelId}
            role="region"
            aria-label={`${label} breakdown`}
            className="cm-panel-wrap"
            initial={reducedMotion ? { opacity: 1, height: "auto" } : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={reducedMotion ? { opacity: 0, height: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: animDurationSec, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="cm-panel">
              <div className="cm-panel-header">
                <h3 className="cm-panel-title">Breakdown · select to highlight</h3>
                {pinnedId ? (
                  <button
                    type="button"
                    className="cursor-target cm-clear-btn"
                    data-cursor-label="Clear"
                    onClick={handleClearSelection}
                  >
                    Clear selection
                  </button>
                ) : null}
              </div>

              {normalizedItems.length === 0 ? (
                <p className="cm-empty">{emptyMessage}</p>
              ) : (
                <ul className="cm-list">
                  {normalizedItems.map((item) => {
                    const isPinned = pinnedId === item.id;
                    const isActive = activeId === item.id;
                    const isDimmed = activeId !== null && activeId !== item.id;
                    const pct =
                      safeLimit > 0
                        ? `${Math.round((item.safeValue / safeLimit) * 100)}%`
                        : totalUsed > 0
                          ? `${Math.round((item.safeValue / totalUsed) * 100)}%`
                          : "0%";

                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="cursor-target cm-item-btn"
                          data-cursor-label={isPinned ? "Unpin" : "Select"}
                          data-active={isActive ? "true" : "false"}
                          data-pinned={isPinned ? "true" : "false"}
                          data-dim={isDimmed ? "true" : "false"}
                          aria-pressed={isPinned}
                          onMouseEnter={() => setHoveredId(item.id)}
                          onMouseLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                          onFocus={() => setFocusedId(item.id)}
                          onBlur={() => setFocusedId((prev) => (prev === item.id ? null : prev))}
                          onClick={() => handleTogglePin(item)}
                        >
                          <span className="cm-item-left">
                            <span
                              className="cm-swatch"
                              style={{ backgroundColor: item.resolvedColor }}
                              aria-hidden="true"
                            />
                            <span className="cm-item-label">{item.label}</span>
                          </span>
                          <span className="cm-item-right">
                            <span className="cm-item-value">
                              {formatValue(item.safeValue)}
                              {formatUnit(item.safeValue, unit)}
                            </span>
                            <span className="cm-item-share">{pct}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {showRemaining && safeLimit > 0 ? (
                <div className="cm-remaining-row" data-over={isOverLimit ? "true" : "false"}>
                  <span>{isOverLimit ? "Over configured limit" : "Remaining budget"}</span>
                  <span>
                    {isOverLimit
                      ? `+${formatValue(Math.abs(remaining))}${formatUnit(Math.abs(remaining), unit)}`
                      : `${formatValue(remaining)}${formatUnit(remaining, unit)}`}
                  </span>
                </div>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
