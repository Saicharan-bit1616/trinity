import { useMemo, type ReactNode } from "react";
import { useLocation, useMatch } from "react-router-dom";
import { RefreshCw } from "lucide-react";

import { TargetCursor } from "../effects/TargetCursor";
import {
  StaggeredMenu,
  type StaggeredMenuItem,
  type StaggeredMenuSocialItem,
} from "../navigation/StaggeredMenu";
import { useInvestigation } from "../../state";

export interface AppShellProps {
  children: ReactNode;
}

const FEATURED_SCENARIO_ID = "auth_permission_failure";
const REPO_URL = "https://github.com/Saicharan-bit1616/trinity";

function HealthStatusIndicator({ compact = false }: { readonly compact?: boolean }) {
  const { state, checkHealth } = useInvestigation();
  const { health } = state;

  let dotClass = "bg-text-muted";
  let textClass = "text-text-muted";
  let label = "API: Checking...";
  let title = "Checking backend health";

  if (health.status === "connected") {
    dotClass = "bg-verified";
    textClass = "text-text-secondary";
    label = `API: Connected · v${health.data.engine_version}`;
    title = `Engine v${health.data.engine_version} · API v${health.data.api_version}${
      health.requestId ? ` · req ${health.requestId}` : ""
    }`;
  } else if (health.status === "disconnected") {
    dotClass = "bg-danger";
    textClass = "text-danger";
    label = "API: Disconnected";
    title = `${health.error.message} (Click to retry)`;
  } else {
    dotClass = "bg-warning animate-pulse";
    textClass = "text-warning";
  }

  return (
    <button
      type="button"
      onClick={() => {
        void checkHealth();
      }}
      title={title}
      aria-label={`Backend status: ${label}. Click to re-check health.`}
      data-cursor-label="Check"
      className={`cursor-target transition-ui items-center gap-2 font-technical text-[11px] hover:text-text-primary ${textClass} ${
        compact
          ? "hidden rounded-[var(--radius-control)] border border-border-subtle bg-surface-1 px-2.5 py-1.5 sm:inline-flex"
          : "inline-flex justify-start"
      }`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
      <span className="truncate">{label}</span>
      {health.status === "disconnected" ? (
        <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : null}
    </button>
  );
}

/** Minimal geometric monogram representing TRACEFORGE. */
function TraceforgeMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-text-primary"
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.5 8.5H17.5M12 8.5V16.5M8.5 16.5H15.5" stroke="#b44e2b" strokeWidth="1.7" strokeLinecap="square" />
      <circle cx="12" cy="8.5" r="1.6" fill="#211f1b" />
    </svg>
  );
}

const SOCIAL_ITEMS: readonly StaggeredMenuSocialItem[] = [
  {
    label: "GitHub Repository",
    link: REPO_URL,
    ariaLabel: "Open TRACEFORGE GitHub repository in a new tab",
  },
];

export function AppShell({ children }: AppShellProps) {
  const location = useLocation();
  const workspaceMatch = useMatch("/investigate/:scenarioId/*");
  const activeScenarioId = workspaceMatch?.params.scenarioId ?? null;
  const effectiveScenarioId = activeScenarioId ?? FEATURED_SCENARIO_ID;

  const menuItems: readonly StaggeredMenuItem[] = useMemo(() => {
    const encoded = encodeURIComponent(effectiveScenarioId);
    const workflowPath = `/investigate/${encoded}/workflow`;
    const metricsPath = `/investigate/${encoded}/metrics`;

    return [
      {
        label: "Home",
        ariaLabel: "Home — Overview",
        link: "/",
        cursorLabel: "Open",
        active: location.pathname === "/",
      },
      {
        label: "Scenarios",
        ariaLabel: "Scenarios — Incident registry",
        link: "/scenarios",
        cursorLabel: "Investigate",
        active: location.pathname.startsWith("/scenarios"),
      },
      {
        label: "Interactive Workflow",
        ariaLabel: activeScenarioId
          ? `Interactive Workflow for ${activeScenarioId}`
          : "Interactive Workflow (featured demo)",
        link: workflowPath,
        meta: activeScenarioId ? "active" : "demo",
        cursorLabel: "Explore workflow",
        active: location.pathname.endsWith("/workflow"),
      },
      {
        label: "Metrics",
        ariaLabel: activeScenarioId
          ? `Metrics for ${activeScenarioId}`
          : "Metrics (featured demo)",
        link: metricsPath,
        meta: activeScenarioId ? "active" : "demo",
        cursorLabel: "Inspect",
        active: location.pathname.endsWith("/metrics"),
      },
      {
        label: "Remediation",
        ariaLabel: "Remediation — Evidence-backed recommendations & human approval",
        link: "/remediation",
        meta: "L2 · gate",
        cursorLabel: "Review",
        active: location.pathname.startsWith("/remediation"),
      },
    ];
  }, [activeScenarioId, effectiveScenarioId, location.pathname]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-canvas">
      <TargetCursor
        targetSelector=".cursor-target"
        cursorColor="#B44E2B"
        cursorColorOnTarget="#963F22"
        spinDuration={2}
        hoverDuration={0.2}
        parallaxOn
        hideDefaultCursor
        size={36}
        cornerSize={12}
        thickness={2}
        padding={6}
        matchRadius
        dotSize={4}
        blendMode="normal"
        showLabel
        clickEffect
      />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[var(--radius-control)] focus:border focus:border-text-primary focus:bg-elevated focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-text-primary"
      >
        Skip to main content
      </a>

      <StaggeredMenu
        position="right"
        colors={["#E5E1D8", "#B44E2B", "#963F22"]}
        items={menuItems}
        socialItems={SOCIAL_ITEMS}
        displaySocials
        displayItemNumbering
        brandMark={<TraceforgeMark />}
        brandText="TRACEFORGE"
        headerRightSlot={
          <div aria-live="polite">
            <HealthStatusIndicator compact />
          </div>
        }
        contextSlot={
          activeScenarioId ? (
            <div className="sm-context-note">
              Active incident: <strong>{activeScenarioId}</strong>
              <br />
              Workflow and Metrics stay scoped to this scenario.
            </div>
          ) : null
        }
        footerSlot={
          <div aria-live="polite">
            <HealthStatusIndicator />
          </div>
        }
        menuButtonColor="#211F1B"
        openMenuButtonColor="#B44E2B"
        accentColor="#B44E2B"
        changeMenuColorOnOpen
        closeOnClickAway
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[1360px] flex-1 flex-col px-4 pb-8 pt-[84px] focus:outline-none sm:px-6 lg:px-8"
      >
        {children}
      </main>

      <footer className="border-t border-border-subtle bg-canvas">
        <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-2 px-4 py-4 text-[11px] text-text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span className="font-technical">
            TRACEFORGE · Evidence-First Incident Investigation · Read-Only
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <span>Heuristic confidence scores are not calibrated probabilities.</span>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-cursor-label="Open"
              className="cursor-target transition-ui font-technical text-text-secondary hover:text-text-primary"
            >
              github.com/Saicharan-bit1616/trinity
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
