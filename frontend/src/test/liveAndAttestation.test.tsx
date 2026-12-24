import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LivePrometheusStrip } from "../components/scenarios/LivePrometheusStrip";
import { InvestigationProvider } from "../state";

describe("LivePrometheusStrip", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows honest offline notice when Prometheus is not configured", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          configured: false,
          reachable: false,
          source: "prometheus",
          target_service_hint: "orders-api",
          fallback: "offline_bundles",
          message: "Prometheus is not configured in this deployment.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <MemoryRouter>
        <InvestigationProvider skipInitialHealthCheck>
          <LivePrometheusStrip />
        </InvestigationProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Live Observability \(Prometheus\)/i)).toBeInTheDocument();
    });
    expect(screen.getByText("offline")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Run Live Investigation/i })).not.toBeInTheDocument();
  });

  it("shows Run Live Investigation button when Prometheus is reachable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          configured: true,
          reachable: true,
          source: "prometheus",
          target_service_hint: "orders-api",
          fallback: "offline_bundles",
          message: "Connected to read-only Prometheus metrics endpoint.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <MemoryRouter>
        <InvestigationProvider skipInitialHealthCheck>
          <LivePrometheusStrip />
        </InvestigationProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Run Live Investigation/i })).toBeInTheDocument();
    });
    expect(screen.getByText("connected")).toBeInTheDocument();
  });
});
