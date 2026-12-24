import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { App } from "../App";
import {
  HTTP_4XX_STATUS_SPECS,
  validateSafeRedirectTarget,
} from "../components/status";

describe("TRACEFORGE HTTP 4xx status pages", () => {
  const codes = ["400", "401", "403", "404", "405", "408", "409", "413", "422", "429", "4xx"] as const;

  for (const code of codes) {
    it(`renders branded status page for HTTP ${code} with safe retry rules`, async () => {
      const spec = HTTP_4XX_STATUS_SPECS[code]!;
      render(
        <MemoryRouter initialEntries={[`/status/${code}`]}>
          <App skipInitialHealthCheck />
        </MemoryRouter>,
      );

      expect(await screen.findByRole("heading", { name: spec.title })).toBeInTheDocument();
      expect(screen.getByText(`HTTP ${spec.code}`)).toBeInTheDocument();
      if (spec.retryable) {
        expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
      } else {
        expect(screen.queryByRole("button", { name: /Retry/i })).not.toBeInTheDocument();
      }
    });
  }

  it("renders branded 404 page for unknown application routes", async () => {
    render(
      <MemoryRouter initialEntries={["/this/route/does-not-exist"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Not Found" })).toBeInTheDocument();
    expect(screen.getByText("HTTP 404")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go to Overview/i })).toBeInTheDocument();
  });
});

describe("TRACEFORGE 3xx RedirectTransitionPage & safety", () => {
  it("validates redirect destinations and blocks open redirects and loops", () => {
    expect(validateSafeRedirectTarget("/scenarios")).toEqual({ safe: true, path: "/scenarios" });
    expect(validateSafeRedirectTarget("https://evil.example/x").safe).toBe(false);
    expect(validateSafeRedirectTarget("//evil.example/x").safe).toBe(false);
    expect(validateSafeRedirectTarget("javascript:alert(1)").safe).toBe(false);
    expect(validateSafeRedirectTarget("/redirect?to=/scenarios").safe).toBe(false);
    expect(validateSafeRedirectTarget(null).safe).toBe(false);
  });

  it("renders safe redirecting transition preview with accessible fallback link", async () => {
    render(
      <MemoryRouter initialEntries={["/redirect?code=302&to=/scenarios&preview=1"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Redirecting" })).toBeInTheDocument();
    expect(screen.getByText("/scenarios")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Continue now/i })).toHaveAttribute("href", "/scenarios");
  });

  it("renders 300 Multiple Choices with safe destination list", async () => {
    render(
      <MemoryRouter initialEntries={["/redirect?code=300"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Choose a Destination" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Demo Incident Registry/i })).toHaveAttribute(
      "href",
      "/scenarios",
    );
  });

  it("refuses unsafe external redirect targets with branded 400 Bad Request", async () => {
    render(
      <MemoryRouter initialEntries={["/redirect?code=302&to=https://evil.example"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Bad Request" })).toBeInTheDocument();
    expect(screen.getByText("HTTP 400")).toBeInTheDocument();
  });
});

describe("TRACEFORGE StaggeredMenu navigation", () => {
  it("opens/closes cleanly, locks body scroll, prevents tabbing when closed, closes on click-away, and preserves active scenario context", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/investigate/data_pipeline_failure/progress"]}>
        <App skipInitialHealthCheck />
      </MemoryRouter>,
    );

    // Old sidebar must NOT exist in DOM
    expect(screen.queryByRole("complementary", { name: "Sidebar navigation" })).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Open navigation menu" });
    expect(toggle).toHaveClass("cursor-target");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    // While closed, panel links must be inert (tabIndex = -1)
    const closedLinks = Array.from(document.querySelectorAll("#staggered-menu-panel a"));
    expect(closedLinks.length).toBeGreaterThanOrEqual(5);
    for (const a of closedLinks) {
      expect(a).toHaveAttribute("tabindex", "-1");
    }

    // Open menu -> scroll locked, links tabbable, scenario context preserved
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.body.style.overflow).toBe("hidden");

    const nav = within(screen.getByRole("navigation", { name: "Primary navigation" }));
    expect(nav.getByRole("link", { name: /Interactive Workflow/i })).toHaveAttribute(
      "href",
      "/investigate/data_pipeline_failure/workflow",
    );
    expect(nav.getByRole("link", { name: /Metrics/i })).toHaveAttribute(
      "href",
      "/investigate/data_pipeline_failure/metrics",
    );
    expect(nav.getByRole("link", { name: /GitHub repository/i })).toHaveAttribute(
      "href",
      "https://github.com/Saicharan-bit1616/trinity",
    );

    // Click-away backdrop closes menu and restores scroll
    const backdrop = document.querySelector(".sm-backdrop")!;
    await user.click(backdrop);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.body.style.overflow).toBe("");
  });
});
