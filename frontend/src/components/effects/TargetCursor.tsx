import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import "./TargetCursor.css";

export interface TargetCursorProps {
  readonly targetSelector?: string;
  readonly cursorColor?: string;
  readonly cursorColorOnTarget?: string;
  readonly spinDuration?: number;
  readonly hoverDuration?: number;
  readonly parallaxOn?: boolean;
  readonly hideDefaultCursor?: boolean;
  readonly size?: number;
  readonly cornerSize?: number;
  readonly thickness?: number;
  readonly padding?: number;
  readonly matchRadius?: boolean;
  readonly dotSize?: number;
  readonly blendMode?: React.CSSProperties["mixBlendMode"];
  readonly showLabel?: boolean;
  readonly clickEffect?: boolean;
}

const NATIVE_CURSOR_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""], [data-native-cursor="true"]';

const CURSOR_STYLE_ID = "tf-target-cursor-hide-style";

function isCoarseOrReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return !finePointer || reducedMotion;
}

function parseRadius(el: Element): number {
  const raw = window.getComputedStyle(el).borderTopLeftRadius;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 20) : 0;
}

/**
 * React Bits TargetCursor adapted to pure React + TypeScript + rAF for TRACEFORGE.
 * Renders via a portal with `pointer-events: none`, stays completely inactive on
 * touch/coarse pointers or when `prefers-reduced-motion: reduce` is enabled, and
 * preserves native cursors over form controls.
 */
export function TargetCursor({
  targetSelector = ".cursor-target",
  cursorColor = "#B44E2B",
  cursorColorOnTarget = "#963F22",
  spinDuration = 2,
  hoverDuration = 0.2,
  parallaxOn = true,
  hideDefaultCursor = true,
  size = 36,
  cornerSize = 12,
  thickness = 2,
  padding = 6,
  matchRadius = true,
  dotSize = 4,
  blendMode = "normal",
  showLabel = true,
  clickEffect = true,
}: TargetCursorProps) {
  const [enabled, setEnabled] = useState(false);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dotRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const cornerRefs = useRef<(HTMLDivElement | null)[]>([null, null, null, null]);

  // Monitor pointer capability and reduced-motion changes
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const pointerMq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");

    const update = () => {
      setEnabled(!isCoarseOrReducedMotion());
    };

    update();
    pointerMq.addEventListener("change", update);
    motionMq.addEventListener("change", update);
    return () => {
      pointerMq.removeEventListener("change", update);
      motionMq.removeEventListener("change", update);
    };
  }, []);

  // Inject and cleanly remove default-cursor hiding style only when active
  useEffect(() => {
    if (!enabled || !hideDefaultCursor) {
      document.getElementById(CURSOR_STYLE_ID)?.remove();
      return;
    }

    let styleEl = document.getElementById(CURSOR_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = CURSOR_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
      html[data-tf-cursor-active="true"],
      html[data-tf-cursor-active="true"] * {
        cursor: none !important;
      }
      html[data-tf-cursor-active="true"] input,
      html[data-tf-cursor-active="true"] textarea,
      html[data-tf-cursor-active="true"] select,
      html[data-tf-cursor-active="true"] [contenteditable="true"],
      html[data-tf-cursor-active="true"] [contenteditable=""] {
        cursor: auto !important;
      }
    `;

    return () => {
      document.documentElement.removeAttribute("data-tf-cursor-active");
      styleEl?.remove();
    };
  }, [enabled, hideDefaultCursor]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let angle = 0;

    let mouseX = -100;
    let mouseY = -100;
    let visible = false;
    let pressed = false;
    let onNativeControl = false;

    let activeTarget: Element | null = null;
    let activeLabel = "";

    // Smoothed corner coordinates (top, left, width, height, radius)
    const half = size / 2;
    const cornerState = [
      { x: -100, y: -100, r: 0 }, // top-left
      { x: -100, y: -100, r: 0 }, // top-right
      { x: -100, y: -100, r: 0 }, // bottom-right
      { x: -100, y: -100, r: 0 }, // bottom-left
    ];

    const setCursorActiveAttr = (active: boolean) => {
      if (hideDefaultCursor && active) {
        document.documentElement.setAttribute("data-tf-cursor-active", "true");
      } else {
        document.documentElement.removeAttribute("data-tf-cursor-active");
      }
    };

    const resolveTarget = (clientX: number, clientY: number): Element | null => {
      const el = document.elementFromPoint(clientX, clientY);
      if (!el) {
        return null;
      }
      if (el.closest(NATIVE_CURSOR_SELECTOR)) {
        onNativeControl = true;
        return null;
      }
      onNativeControl = false;
      return el.closest(targetSelector);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") {
        return;
      }
      mouseX = e.clientX;
      mouseY = e.clientY;
      visible = true;

      const el = document.elementFromPoint(mouseX, mouseY);
      if (el?.closest(NATIVE_CURSOR_SELECTOR)) {
        onNativeControl = true;
        activeTarget = null;
        activeLabel = "";
        setCursorActiveAttr(false);
      } else {
        onNativeControl = false;
        const found = el?.closest(targetSelector) ?? null;
        activeTarget = found;
        activeLabel = showLabel && found ? (found.getAttribute("data-cursor-label") ?? "") : "";
        setCursorActiveAttr(true);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") {
        return;
      }
      pressed = true;
    };

    const onPointerUp = () => {
      pressed = false;
    };

    const onPointerLeave = () => {
      visible = false;
      pressed = false;
      activeTarget = null;
      activeLabel = "";
      setCursorActiveAttr(false);
    };

    const onScroll = () => {
      if (!visible) {
        return;
      }
      activeTarget = resolveTarget(mouseX, mouseY);
      activeLabel = showLabel && activeTarget ? (activeTarget.getAttribute("data-cursor-label") ?? "") : "";
      if (onNativeControl) {
        setCursorActiveAttr(false);
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", onPointerLeave);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Clear stale targets if removed during route transitions
      if (activeTarget && !activeTarget.isConnected) {
        activeTarget = null;
        activeLabel = "";
      }

      const wrapper = wrapperRef.current;
      const dot = dotRef.current;
      const labelEl = labelRef.current;

      const show = visible && !onNativeControl;
      if (wrapper) {
        wrapper.setAttribute("data-visible", show ? "true" : "false");
      }

      const lerpAlpha = 1 - Math.exp(-dt / Math.max(hoverDuration * 0.32, 0.04));
      const scalePress = clickEffect && pressed ? 0.82 : 1;

      if (dot) {
        const dSize = clickEffect && pressed ? Math.max(dotSize - 1, 2) : activeTarget ? dotSize + 1 : dotSize;
        dot.style.width = `${dSize}px`;
        dot.style.height = `${dSize}px`;
        dot.style.backgroundColor = activeTarget ? cursorColorOnTarget : cursorColor;
        dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) translate3d(-50%, -50%, 0)`;
      }

      const color = activeTarget ? cursorColorOnTarget : cursorColor;
      const cTargets: { x: number; y: number; r: number }[] = [];

      if (activeTarget) {
        const rect = activeTarget.getBoundingClientRect();
        const radius = matchRadius ? parseRadius(activeTarget) : 0;

        // Restrained parallax shift toward pointer inside hovered target
        let px = 0;
        let py = 0;
        if (parallaxOn) {
          const rcx = rect.left + rect.width / 2;
          const rcy = rect.top + rect.height / 2;
          px = Math.max(-4, Math.min(4, ((mouseX - rcx) / Math.max(rect.width, 1)) * 7));
          py = Math.max(-4, Math.min(4, ((mouseY - rcy) / Math.max(rect.height, 1)) * 7));
        }

        const expand = clickEffect && pressed ? -2 : padding;
        const left = rect.left - expand + px;
        const top = rect.top - expand + py;
        const right = rect.right + expand + px;
        const bottom = rect.bottom + expand + py;

        cTargets.push(
          { x: left, y: top, r: radius },
          { x: right - cornerSize, y: top, r: radius },
          { x: right - cornerSize, y: bottom - cornerSize, r: radius },
          { x: left, y: bottom - cornerSize, r: radius },
        );

        // Update optional target label above (or below if near viewport top)
        if (labelEl) {
          const showLbl = show && showLabel && activeLabel.length > 0;
          labelEl.setAttribute("data-visible", showLbl ? "true" : "false");
          if (showLbl) {
            if (labelEl.textContent !== activeLabel) {
              labelEl.textContent = activeLabel;
            }
            const placeBelow = top < 44;
            const ly = placeBelow ? bottom + 10 : top - 28;
            const lx = Math.max(60, Math.min(window.innerWidth - 60, (left + right) / 2));
            labelEl.style.transform = `translate3d(${lx}px, ${ly}px, 0) translate3d(-50%, 0, 0)`;
          }
        }
      } else {
        angle = (angle + (360 / Math.max(spinDuration, 0.4)) * dt) % 360;
        const rad = (angle * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const rOff = (half - cornerSize / 2) * scalePress;

        const baseOffsets = [
          [-rOff, -rOff],
          [rOff, -rOff],
          [rOff, rOff],
          [-rOff, rOff],
        ] as const;

        for (const [ox, oy] of baseOffsets) {
          const rx = ox * cos - oy * sin;
          const ry = ox * sin + oy * cos;
          cTargets.push({
            x: mouseX + rx - cornerSize / 2,
            y: mouseY + ry - cornerSize / 2,
            r: 0,
          });
        }

        if (labelEl) {
          labelEl.setAttribute("data-visible", "false");
        }
      }

      for (let i = 0; i < 4; i += 1) {
        const el = cornerRefs.current[i];
        const target = cTargets[i];
        const st = cornerState[i];
        if (!el || !target || !st) {
          continue;
        }
        st.x += (target.x - st.x) * lerpAlpha;
        st.y += (target.y - st.y) * lerpAlpha;
        st.r += (target.r - st.r) * lerpAlpha;

        el.style.borderColor = color;
        el.style.transform = `translate3d(${st.x}px, ${st.y}px, 0)`;
        if (i === 0) {
          el.style.borderTopLeftRadius = `${st.r}px`;
        } else if (i === 1) {
          el.style.borderTopRightRadius = `${st.r}px`;
        } else if (i === 2) {
          el.style.borderBottomRightRadius = `${st.r}px`;
        } else {
          el.style.borderBottomLeftRadius = `${st.r}px`;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", onPointerLeave);
      window.removeEventListener("scroll", onScroll, { capture: true });
      setCursorActiveAttr(false);
    };
  }, [
    enabled,
    targetSelector,
    cursorColor,
    cursorColorOnTarget,
    spinDuration,
    hoverDuration,
    parallaxOn,
    hideDefaultCursor,
    size,
    cornerSize,
    padding,
    matchRadius,
    dotSize,
    showLabel,
    clickEffect,
  ]);

  if (!enabled || typeof document === "undefined") {
    return null;
  }

  const cornerBorderWidth = (i: number): React.CSSProperties => {
    if (i === 0) return { borderWidth: `${thickness}px 0 0 ${thickness}px` };
    if (i === 1) return { borderWidth: `${thickness}px ${thickness}px 0 0` };
    if (i === 2) return { borderWidth: `0 ${thickness}px ${thickness}px 0` };
    return { borderWidth: `0 0 ${thickness}px ${thickness}px` };
  };

  return createPortal(
    <div
      className="tf-target-cursor-root"
      aria-hidden="true"
      style={{ mixBlendMode: blendMode }}
    >
      <div
        ref={wrapperRef}
        className="tf-target-cursor-wrapper"
        data-visible="false"
      >
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            ref={(node) => {
              cornerRefs.current[i] = node;
            }}
            className="tf-target-cursor-corner"
            style={{
              width: cornerSize,
              height: cornerSize,
              ...cornerBorderWidth(i),
            }}
          />
        ))}
        <div
          ref={dotRef}
          className="tf-target-cursor-dot"
          style={{
            width: dotSize,
            height: dotSize,
            backgroundColor: cursorColor,
          }}
        />
        {showLabel ? (
          <div ref={labelRef} className="tf-target-cursor-label" data-visible="false" />
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
