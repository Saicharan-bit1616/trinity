import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { Menu, RefreshCw, ShieldCheck, X } from "lucide-react";

import { useInvestigation } from "../../state";
import { Badge, type BadgeTone } from "../ui";

export interface AppShellProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: "/", label: "Overview", end: true },
  { to: "/scenarios", label: "Scenarios", end: false },
  { to: "/remediation", label: "Remediation", end: false },
] as const;

function HealthStatusPill() {
  const { state, checkHealth } = useInvestigation();
  const { health } = state;

  let tone: BadgeTone = "neutral";
  let dotClass = "bg-text-muted";
  let label = "API: Checking...";
  let title = "Checking backend health";

  if (health.status === "connected") {
    tone = "verified";
    dotClass = "bg-verified";
    label = `API: Connected · v${health.data.engine_version}`;
    title = `Engine v${health.data.engine_version} · API v${health.data.api_version}${
      health.requestId ? ` · req ${health.requestId}` : ""
    }`;
  } else if (health.status === "disconnected") {
    tone = "danger";
    dotClass = "bg-danger";
    label = "API: Disconnected";
    title = `${health.error.message} (Click to retry)`;
  } else {
    tone = "warning";
    dotClass = "bg-warning animate-pulse";
  }

  return (
    <button
      type="button"
      onClick={() => {
        void checkHealth();
      }}
      title={title}
      aria-label={`Backend status: ${label}. Click to re-check health.`}
      className="transition-ui inline-flex shrink-0 items-center gap-1.5 rounded-full focus-visible:outline-offset-2"
    >
      <Badge tone={tone} mono className="whitespace-nowrap">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        {label}
        {health.status === "disconnected" ? (
          <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
        ) : null}
      </Badge>
    </button>
  );
}

export function AppShell({ children }: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileMenuOpen]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[var(--radius-control)] focus:border focus:border-brand focus:bg-elevated focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-text-primary focus:shadow-lg"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-border-subtle bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <NavLink
              to="/"
              className="transition-ui flex items-center gap-2.5 text-text-primary hover:opacity-90"
              aria-label="TRINITY home"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-brand/40 bg-brand/12 text-brand">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="flex flex-col leading-none">
                <span className="text-sm font-semibold tracking-[0.14em] text-text-primary">
                  TRINITY
                </span>
                <span className="mt-1 hidden text-[10px] font-medium tracking-[0.06em] text-text-muted lg:block">
                  Evidence-First Investigation
                </span>
              </span>
            </NavLink>

            <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `transition-ui rounded-[var(--radius-control)] px-3 py-1.5 text-sm font-medium ${
                      isActive
                        ? "bg-surface-2 text-text-primary"
                        : "text-text-secondary hover:bg-surface-1 hover:text-text-primary"
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block" aria-live="polite">
              <HealthStatusPill />
            </div>

            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              className="transition-ui inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-control)] border border-border-subtle bg-surface-1 text-text-secondary hover:border-border-active hover:text-text-primary md:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <nav
            id="mobile-navigation"
            aria-label="Mobile navigation"
            className="border-t border-border-subtle bg-surface-1 px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `transition-ui rounded-[var(--radius-control)] px-3 py-2.5 text-sm font-medium ${
                      isActive
                        ? "bg-surface-2 text-text-primary"
                        : "text-text-secondary hover:bg-surface-2/60 hover:text-text-primary"
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <div className="mt-2 border-t border-border-subtle pt-3" aria-live="polite">
                <HealthStatusPill />
              </div>
            </div>
          </nav>
        ) : null}
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-8 focus:outline-none sm:px-6 lg:px-8"
      >
        {children}
      </main>

      <footer className="border-t border-border-subtle bg-canvas/80">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-4 text-xs text-text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span className="font-technical">TRINITY · Read-Only Evidence Framework</span>
          <div className="flex flex-wrap items-center gap-4">
            <span>Heuristic confidence scores only.</span>
            <a
              href="https://github.com/Saicharan-bit1616/trinity"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-ui font-technical text-text-secondary hover:text-brand"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
