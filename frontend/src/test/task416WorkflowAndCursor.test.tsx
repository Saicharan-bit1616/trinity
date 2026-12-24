import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import { TargetCursor } from "../components/effects/TargetCursor";
import {
  buildWorkflowGraph,
  CANVAS_H,
  CANVAS_W,
  clampNodePosition,
  clearWorkflowPositions,
  cloneDefaultPositions,
  computeEdgeGeometry,
  DEFAULT_NODE_POSITIONS,
  layoutStorageKey,
  loadWorkflowPositions,
  saveWorkflowPositions,
  WORKFLOW_NODE_DIMENSIONS,
  WorkflowCanvas,
} from "../components/workflow";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
}

function mockMatchMedia(opts: { finePointer: boolean; reducedMotion: boolean }) {
  return vi.fn((query: string) => ({
    matches:
      query.includes("pointer: fine")
        ? opts.finePointer
        : query.includes("prefers-reduced-motion")
          ? opts.reducedMotion
          : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe("Task 4.16 — Workflow CTA & Sidebar navigation", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ scenarios: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders dedicated Explore Interactive Workflow CTA on landing page and direct Workflow sidebar link", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    const cta = await screen.findByRole("link", { name: /Explore Interactive Workflow/i });
    expect(cta).toHaveAttribute("href", "/investigate/auth_permission_failure/workflow");
    expect(cta).toHaveClass("cursor-target");
    expect(cta).toHaveAttribute("data-cursor-label", "Explore workflow");
    expect(screen.getByText(/Explore how an investigation unfolds/i)).toBeInTheDocument();

    expect(screen.queryByRole("complementary", { name: "Sidebar navigation" })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Open navigation menu" }));
    const wfNav = within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole(
      "link",
      { name: /Interactive Workflow/i },
    );
    expect(wfNav).toHaveAttribute("href", "/investigate/auth_permission_failure/workflow");
    expect(wfNav).toHaveClass("cursor-target");
  });
});

describe("Task 4.16 — Dynamic workflow layout & edge routing", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it("clamps dragged node positions safely inside canvas bounds", () => {
    const dim = WORKFLOW_NODE_DIMENSIONS.detection;
    const low = clampNodePosition("detection", { cx: -500, cy: -500 });
    expect(low.cx).toBeGreaterThanOrEqual(dim.w / 2);
    expect(low.cy).toBeGreaterThanOrEqual(dim.h / 2);

    const high = clampNodePosition("detection", { cx: 9999, cy: 9999 });
    expect(high.cx).toBeLessThanOrEqual(CANVAS_W - dim.w / 2);
    expect(high.cy).toBeLessThanOrEqual(CANVAS_H - dim.h / 2);
  });

  it("recomputes edge paths dynamically when a connected node moves and separates parallel loop edges", () => {
    const graph = buildWorkflowGraph(null, null);
    const edge = graph.edges.find((e) => e.id === "detection->evidence")!;
    const defaultPositions = cloneDefaultPositions();
    const geomBefore = computeEdgeGeometry(edge, defaultPositions);

    const movedPositions = {
      ...defaultPositions,
      detection: { cx: 180, cy: 140 },
    };
    const geomAfter = computeEdgeGeometry(edge, movedPositions);
    expect(geomAfter.d).not.toBe(geomBefore.d);

    const loopFwd = graph.edges.find((e) => e.id === "evidence->planner")!;
    const loopBack = graph.edges.find((e) => e.id === "planner->evidence")!;
    expect(computeEdgeGeometry(loopFwd, defaultPositions).d).not.toBe(
      computeEdgeGeometry(loopBack, defaultPositions).d,
    );
  });

  it("persists layouts per scenario and safely handles invalid localStorage JSON", () => {
    const custom = cloneDefaultPositions();
    custom.detection = { cx: 200, cy: 120 };
    saveWorkflowPositions("scenario_a", custom);

    expect(loadWorkflowPositions("scenario_a").detection).toEqual({ cx: 200, cy: 120 });
    expect(loadWorkflowPositions("scenario_b").detection).toEqual(DEFAULT_NODE_POSITIONS.detection);

    window.localStorage.setItem(layoutStorageKey("corrupt"), "{not valid json");
    expect(loadWorkflowPositions("corrupt").detection).toEqual(DEFAULT_NODE_POSITIONS.detection);

    clearWorkflowPositions("scenario_a");
    expect(loadWorkflowPositions("scenario_a").detection).toEqual(DEFAULT_NODE_POSITIONS.detection);
  });

  it("supports zoom, Reset Layout, keyboard nudging, and preserves node selection", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const graph = buildWorkflowGraph(null, null);

    render(
      <WorkflowCanvas
        scenarioId="test_scenario"
        graph={graph}
        selectedNodeId={null}
        activeNodeId={null}
        activeEdgeIds={new Set()}
        onSelectNode={onSelect}
      />,
    );

    expect(screen.getByText("100%")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("115%")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByText("100%")).toBeInTheDocument();

    const detectionBtn = document.querySelector<HTMLButtonElement>(
      'button[data-workflow-node="detection"]',
    )!;
    const beforeLeft = detectionBtn.style.left;

    fireEvent.keyDown(detectionBtn, { key: "ArrowRight", shiftKey: true });
    expect(detectionBtn.style.left).not.toBe(beforeLeft);
    expect(screen.getByText("Custom layout saved")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset workflow layout" }));
    expect(detectionBtn.style.left).toBe(beforeLeft);
    expect(screen.queryByText("Custom layout saved")).not.toBeInTheDocument();

    await user.click(detectionBtn);
    expect(onSelect).toHaveBeenCalledWith("detection");
  });
});

describe("Task 4.16 — TargetCursor accessibility and lifecycle", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.getElementById("tf-target-cursor-hide-style")?.remove();
    document.documentElement.removeAttribute("data-tf-cursor-active");
  });

  it("stays inactive on coarse/touch pointers without hiding system cursor", () => {
    vi.stubGlobal("matchMedia", mockMatchMedia({ finePointer: false, reducedMotion: false }));
    render(<TargetCursor />);
    expect(document.querySelector(".tf-target-cursor-root")).not.toBeInTheDocument();
    expect(document.getElementById("tf-target-cursor-hide-style")).not.toBeInTheDocument();
  });

  it("stays inactive when prefers-reduced-motion is enabled", () => {
    vi.stubGlobal("matchMedia", mockMatchMedia({ finePointer: true, reducedMotion: true }));
    render(<TargetCursor />);
    expect(document.querySelector(".tf-target-cursor-root")).not.toBeInTheDocument();
  });

  it("mounts non-interactive portal on fine pointer desktop and cleans up injected style on unmount", () => {
    vi.stubGlobal("matchMedia", mockMatchMedia({ finePointer: true, reducedMotion: false }));
    const { unmount } = render(<TargetCursor />);

    const root = document.querySelector(".tf-target-cursor-root");
    expect(root).toBeInTheDocument();
    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(document.getElementById("tf-target-cursor-hide-style")).toBeInTheDocument();

    unmount();
    expect(document.querySelector(".tf-target-cursor-root")).not.toBeInTheDocument();
    expect(document.getElementById("tf-target-cursor-hide-style")).not.toBeInTheDocument();
  });
});
