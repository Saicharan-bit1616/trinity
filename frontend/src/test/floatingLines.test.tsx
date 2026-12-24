import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import { FloatingLines } from "../components/effects/FloatingLines";

describe("FloatingLines", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders warm-paper CSS fallback cleanly when WebGL2 is unavailable under StrictMode", () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

    const { container, unmount } = render(
      <StrictMode>
        <FloatingLines
          linesGradient={[]}
          enabledWaves={["top", "middle", "bottom"]}
          lineStyle="dashed"
          lightMode
        />
      </StrictMode>,
    );

    const root = container.querySelector(".tf-floating-lines");
    expect(root).toBeInTheDocument();
    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("floating-lines-fallback")).toBeInTheDocument();

    unmount();
    getContextSpy.mockRestore();
  });

  it("mounts only inside the landing page hero, keeps CTAs accessible, and never renders ParticleRays", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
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

    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    const hero = await screen.findByRole("region", { name: "Product overview" });
    expect(hero.querySelector(".tf-floating-lines")).toBeInTheDocument();
    expect(container.querySelectorAll(".tf-floating-lines")).toHaveLength(1);
    expect(container.querySelectorAll(".tf-particle-rays")).toHaveLength(0);
    expect(screen.getAllByRole("link", { name: /Start Investigation/i })[0]).toBeVisible();
    expect(screen.getByRole("link", { name: /Explore Interactive Workflow/i })).toBeVisible();
  });
});
