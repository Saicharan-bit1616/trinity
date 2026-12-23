import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import { Badge, Button, Card, EmptyState } from "../components/ui";

function renderAt(route: string) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <App skipInitialHealthCheck />
    </MemoryRouter>,
  );
}

describe("AppShell and routes", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ scenarios: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json", "X-Request-ID": "req-shell-0" },
          }),
        ),
      ),
    );
  });

  it("renders TRINITY wordmark, primary nav, and backend status indicator", async () => {
    renderAt("/");

    expect(screen.getByRole("link", { name: "TRINITY home" })).toHaveTextContent("TRINITY");
    expect(screen.getByRole("link", { name: "Overview" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Scenarios" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Remediation" })).toBeInTheDocument();
    expect(screen.getByText("API: Checking...")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Don't guess. Investigate. Prove." }),
    ).toBeInTheDocument();
  });

  it("navigates to scenarios and remediation views", async () => {
    const user = userEvent.setup();
    renderAt("/");

    await user.click(screen.getByRole("link", { name: "Scenarios" }));
    expect(
      await screen.findByRole("heading", { name: "Investigation Scenarios" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("No scenarios returned")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Remediation" }));
    expect(
      await screen.findByRole("heading", { name: "Human-Controlled Remediation Architecture" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Not implemented in Level 1/i)).toBeInTheDocument();
  });

  it("renders all five investigation workspace tab routes", async () => {
    const user = userEvent.setup();
    renderAt("/investigate/example_scenario/progress");

    expect(await screen.findByRole("heading", { name: "example scenario" })).toBeInTheDocument();
    expect(screen.getByText("example_scenario")).toBeInTheDocument();
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(await screen.findByText("Investigation not started")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Evidence" }));
    expect(await screen.findByText("No evidence loaded yet")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Hypotheses" }));
    expect(await screen.findByText("No hypotheses evaluated yet")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Diagnosis & Timeline" }));
    expect(await screen.findByText("No diagnosis generated yet")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Replay" }));
    expect(await screen.findByText("Run an investigation before replaying")).toBeInTheDocument();
  });
});

describe("UI primitives", () => {
  it("renders Card, Button, Badge, and EmptyState cleanly", () => {
    render(
      <Card>
        <Badge tone="verified" mono>
          verified
        </Badge>
        <EmptyState
          title="No items"
          description="Nothing to display yet."
          action={<Button variant="primary">Action</Button>}
        />
      </Card>,
    );

    expect(screen.getByText("verified")).toBeInTheDocument();
    expect(screen.getByText("No items")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Action" })).toBeEnabled();
  });
});
