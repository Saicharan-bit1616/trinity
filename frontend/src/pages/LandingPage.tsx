import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  EyeOff,
  FileCheck2,
  GitCompareArrows,
  History,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
} from "lucide-react";

import { useInvestigation } from "../state";
import { Badge, Button, buttonClassName, Card, type BadgeTone } from "../components/ui";

const REPO_URL = "https://github.com/Saicharan-bit1616/trinity";

const WORKFLOW_STAGES = [
  {
    step: "01",
    title: "Detect",
    description:
      "Identify anomalies and classify incident severity and candidate failure domains from supplied evidence.",
    icon: Activity,
  },
  {
    step: "02",
    title: "Plan & Gather",
    description:
      "Select read-only investigation actions based on evidence gaps, source novelty, and information gain within bounded budgets.",
    icon: Compass,
  },
  {
    step: "03",
    title: "Falsify",
    description:
      "Evaluate competing hypotheses and run counterfactual checks before accepting a leading explanation.",
    icon: Scale,
  },
  {
    step: "04",
    title: "Verify & Replay",
    description:
      "Reconstruct recorded decisions and verify investigation trace integrity against canonical digests.",
    icon: History,
  },
] as const;

const ENGINE_GUARANTEES = [
  {
    title: "Read-only investigation",
    description:
      "All investigation connectors and tools operate strictly read-only with no shell execution or source mutation.",
    icon: Lock,
  },
  {
    title: "Evidence provenance & content hashes",
    description:
      "Every finding references an immutable evidence ID with source location, timestamps, and SHA-256 content hashes.",
    icon: FileCheck2,
  },
  {
    title: "Secret redaction",
    description:
      "Sensitive credentials and tokens are masked before observations enter the append-only Evidence Ledger.",
    icon: EyeOff,
  },
  {
    title: "Competing hypotheses",
    description:
      "Tracks multiple candidate explanations with disjoint supporting, refuting, and inconclusive evidence IDs.",
    icon: GitCompareArrows,
  },
  {
    title: "Adaptive bounded budgets",
    description:
      "Prioritizes high-information actions while enforcing hard step, tool-call, and elapsed-time limits.",
    icon: Compass,
  },
  {
    title: "Counterfactual verification",
    description:
      "Challenges the leading hypothesis on temporal ordering, contradictions, alternatives, and corroboration.",
    icon: ShieldCheck,
  },
  {
    title: "Forensic replay",
    description:
      "Reconstructs ordered actions, hypothesis transitions, and config hashes with explicit verification-scope disclosures.",
    icon: History,
  },
] as const;

function LiveHealthBannerBadge() {
  const { state, checkHealth } = useInvestigation();
  const { health } = state;

  let tone: BadgeTone = "warning";
  let dotClass = "bg-warning animate-pulse";
  let label = "Checking backend health…";

  if (health.status === "connected") {
    tone = "verified";
    dotClass = "bg-verified";
    label = `Backend connected · engine v${health.data.engine_version} · api v${health.data.api_version}`;
  } else if (health.status === "disconnected") {
    tone = "danger";
    dotClass = "bg-danger";
    label = "Backend disconnected";
  }

  return (
    <button
      type="button"
      onClick={() => {
        void checkHealth();
      }}
      aria-label={`Live backend health: ${label}. Click to re-check.`}
      className="transition-ui inline-flex max-w-full items-center rounded-xl text-left focus-visible:outline-offset-2 sm:rounded-full"
    >
      <Badge tone={tone} mono className="rounded-xl text-left leading-5 sm:rounded-full">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        <span className="break-words">{label}</span>
        {health.status === "disconnected" ? (
          <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
        ) : null}
      </Badge>
    </button>
  );
}

export function LandingPage() {
  const handleScrollToWorkflow = () => {
    const target = document.getElementById("workflow");
    if (!target) {
      return;
    }
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
  };

  return (
    <div className="flex flex-col gap-16 pb-6">
      {/* Hero */}
      <motion.section
        aria-label="Product overview"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col items-start gap-6 pt-4 sm:pt-10"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge tone="brand" mono>
            <Lock className="h-3 w-3" aria-hidden="true" />
            TRINITY
          </Badge>
          <LiveHealthBannerBadge />
        </div>

        <div className="max-w-4xl">
          <p className="text-sm font-medium tracking-[0.04em] text-brand">
            Evidence-First Autonomous Incident Investigation Framework
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-text-primary sm:text-6xl">
            Don&apos;t guess. Investigate. Prove.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-text-secondary sm:text-lg sm:leading-8">
            Incident triage breaks down when teams jump from correlation to ungrounded guesses or
            give automated tools unsafe write access. TRINITY investigates portable, read-only
            incident bundles, weighs competing hypotheses, verifies contradictions, and reports
            uncertainty honestly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link to="/scenarios" className={buttonClassName("primary", "md")}>
            Explore Scenarios
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Button variant="secondary" onClick={handleScrollToWorkflow}>
            How It Works
            <ArrowDown className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </motion.section>

      {/* Investigation workflow */}
      <section
        id="workflow"
        aria-labelledby="workflow-heading"
        className="scroll-mt-24 flex flex-col gap-6"
      >
        <div className="max-w-2xl">
          <p className="font-technical text-xs uppercase tracking-[0.1em] text-brand">
            Investigation Workflow
          </p>
          <h2
            id="workflow-heading"
            className="mt-2 text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl"
          >
            Four auditable stages from signal to verified trace
          </h2>
        </div>

        <ol className="grid gap-4 lg:grid-cols-4">
          {WORKFLOW_STAGES.map(({ step, title, description, icon: Icon }, index) => (
            <motion.li
              key={step}
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.25, delay: index * 0.05 }}
              className="relative flex"
            >
              <Card className="flex w-full flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-brand/35 bg-brand/10 text-brand">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="font-technical text-xs font-medium text-text-muted">
                    {step}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-text-primary">{title}</h3>
                <p className="text-sm leading-6 text-text-secondary">{description}</p>
              </Card>

              {index < WORKFLOW_STAGES.length - 1 ? (
                <ArrowRight
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-3 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-text-muted lg:block"
                />
              ) : null}
            </motion.li>
          ))}
        </ol>
      </section>

      {/* Engine trust & capability guarantees */}
      <section aria-labelledby="guarantees-heading" className="flex flex-col gap-6">
        <div className="max-w-2xl">
          <p className="font-technical text-xs uppercase tracking-[0.1em] text-verified">
            Engine Guarantees
          </p>
          <h2
            id="guarantees-heading"
            className="mt-2 text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl"
          >
            Built around verifiability, not black-box confidence
          </h2>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            These capabilities are implemented in the Python investigation engine and exposed
            progressively through the workspace interface.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ENGINE_GUARANTEES.map(({ title, description, icon: Icon }) => (
            <Card key={title} padding="sm" className="flex flex-col gap-2">
              <div className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
              </div>
              <p className="text-sm leading-6 text-text-secondary">{description}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* Honest status split */}
      <section aria-labelledby="status-heading" className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-4 border-verified/25">
          <div className="flex items-center justify-between gap-2">
            <h2 id="status-heading" className="text-base font-semibold text-text-primary">
              Available now
            </h2>
            <Badge tone="verified" mono>
              Level 1
            </Badge>
          </div>
          <ul className="flex flex-col gap-2.5 text-sm text-text-secondary">
            {[
              "Real engine-backed incident investigation via FastAPI",
              "Seven synthetic, reproducible incident bundles with manifest inspection",
              "Append-only Evidence Ledger with provenance, hashes, and redaction metadata",
              "Competing hypothesis evaluation with supporting, refuting, and inconclusive links",
              "Forensic replay verification with explicit scope disclosures",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-verified"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="flex flex-col gap-4 border-warning/25">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text-primary">Planned for Level 2</h2>
            <Badge tone="warning" mono>
              Future Phase
            </Badge>
          </div>
          <ul className="flex flex-col gap-2.5 text-sm text-text-secondary">
            {[
              "Remediation recommendations linked directly to verified evidence IDs",
              "Human approval packages for reviewing proposed changes before action",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-auto border-t border-border-subtle pt-3 text-xs leading-5 text-text-muted">
            Remediation execution is not implemented. TRINITY operates strictly read-only.
          </p>
        </Card>
      </section>

      {/* Repository link band */}
      <section
        aria-label="Source repository"
        className="flex flex-col items-start justify-between gap-3 rounded-[var(--radius-card-lg)] border border-border-subtle bg-surface-1 px-5 py-4 sm:flex-row sm:items-center"
      >
        <div>
          <p className="text-sm font-medium text-text-primary">Open-source repository</p>
          <p className="font-technical text-xs text-text-muted">
            github.com/Saicharan-bit1616/trinity
          </p>
        </div>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="transition-ui inline-flex items-center gap-2 rounded-[var(--radius-control)] border border-border-strong bg-surface-2 px-3.5 py-2 text-xs font-medium text-text-primary hover:border-border-active hover:bg-elevated"
        >
          View on GitHub
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </section>
    </div>
  );
}
