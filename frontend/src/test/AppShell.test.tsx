import { render, screen, within } from "@testing-library/react";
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

  it("renders TRACEFORGE wordmark, StaggeredMenu toggle, and backend status indicator", async () => {
    renderAt("/");

    const banner = within(screen.getByRole("banner"));
    expect(banner.getByRole("link", { name: "TRACEFORGE home" })).toHaveTextContent("TRACEFORGE");
    expect(banner.getByRole("button", { name: "Open navigation menu" })).toHaveAttribute(
      "aria-controls",
      "staggered-menu-panel",
    );
    expect(banner.getByText("API: Checking...")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Sidebar navigation" })).not.toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Don't guess. Investigate. Prove." }),
    ).toBeInTheDocument();
  });

  it("navigates to scenarios and remediation views via StaggeredMenu", async () => {
    const user = userEvent.setup();
    renderAt("/");

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    const nav = within(screen.getByRole("navigation", { name: "Primary navigation" }));
    await user.click(nav.getByRole("link", { name: /Scenarios/i }));
    expect(
      await screen.findByRole("heading", { name: "Investigation Scenarios" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("No scenarios returned")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open navigation menu" }));
    await user.click(
      within(screen.getByRole("navigation", { name: "Primary navigation" })).getByRole("link", {
        name: /Remediation/i,
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Human-Controlled Remediation Architecture" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Not implemented in Level 1/i)).toBeInTheDocument();
  });

  it("renders all five investigation workspace tab routes", async () => {
    const user = userEvent.setup();
    renderAt("/investigate/example_scenario/progress");

    expect(await screen.findByRole("heading", { name: "example scenario" })).toBeInTheDocument();
    expect(screen.getAllByText("example_scenario").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(await screen.findByText("Investigation not started")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Evidence" }));
    expect(await screen.findByText("No evidence loaded yet")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Hypotheses" }));
    expect(await screen.findByText("No hypotheses evaluated yet")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Diagnosis & Impact" }));
    expect(await screen.findByText("No diagnosis generated yet")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Forensic Replay" }));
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
