import { Loader2 } from "lucide-react";
import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";

import { AppShell } from "./components/layout";
import { RouteErrorBoundary } from "./components/ui";
import { InvestigationProvider } from "./state";

const LandingPage = lazy(() =>
  import("./pages/LandingPage").then((m) => ({ default: m.LandingPage })),
);
const ScenariosPage = lazy(() =>
  import("./pages/ScenariosPage").then((m) => ({ default: m.ScenariosPage })),
);
const WorkspaceLayout = lazy(() =>
  import("./pages/WorkspaceLayout").then((m) => ({ default: m.WorkspaceLayout })),
);
const ProgressTab = lazy(() =>
  import("./pages/ProgressTab").then((m) => ({ default: m.ProgressTab })),
);
const EvidenceTab = lazy(() =>
  import("./pages/EvidenceTab").then((m) => ({ default: m.EvidenceTab })),
);
const HypothesesTab = lazy(() =>
  import("./pages/HypothesesTab").then((m) => ({ default: m.HypothesesTab })),
);
const DiagnosisTab = lazy(() =>
  import("./pages/DiagnosisTab").then((m) => ({ default: m.DiagnosisTab })),
);
const ReplayTab = lazy(() =>
  import("./pages/ReplayTab").then((m) => ({ default: m.ReplayTab })),
);
const WorkflowTab = lazy(() =>
  import("./pages/WorkflowTab").then((m) => ({ default: m.WorkflowTab })),
);
const MetricsTab = lazy(() =>
  import("./pages/MetricsTab").then((m) => ({ default: m.MetricsTab })),
);
const RemediationTab = lazy(() =>
  import("./pages/RemediationTab").then((m) => ({ default: m.RemediationTab })),
);
const RemediationPage = lazy(() =>
  import("./pages/RemediationPage").then((m) => ({ default: m.RemediationPage })),
);
const HttpStatusPage = lazy(() =>
  import("./pages/HttpStatusPage").then((m) => ({ default: m.HttpStatusPage })),
);
const RedirectTransitionPage = lazy(() =>
  import("./pages/RedirectTransitionPage").then((m) => ({ default: m.RedirectTransitionPage })),
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-1 items-center justify-center py-16 text-sm text-text-secondary"
    >
      <Loader2 className="mr-2.5 h-4 w-4 animate-spin text-brand" aria-hidden="true" />
      Loading view…
    </div>
  );
}

export interface AppProps {
  readonly skipInitialHealthCheck?: boolean;
}

export function App({ skipInitialHealthCheck = false }: AppProps) {
  const location = useLocation();

  return (
    <InvestigationProvider skipInitialHealthCheck={skipInitialHealthCheck}>
      <AppShell>
        <RouteErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/scenarios" element={<ScenariosPage />} />
              <Route path="/investigate/:scenarioId" element={<WorkspaceLayout />}>
                <Route index element={<Navigate to="diagnosis" replace />} />
                <Route path="workflow" element={<WorkflowTab />} />
                <Route path="metrics" element={<MetricsTab />} />
                <Route path="progress" element={<ProgressTab />} />
                <Route path="evidence" element={<EvidenceTab />} />
                <Route path="hypotheses" element={<HypothesesTab />} />
                <Route path="diagnosis" element={<DiagnosisTab />} />
                <Route path="replay" element={<ReplayTab />} />
                <Route path="remediation" element={<RemediationTab />} />
              </Route>
              <Route path="/remediation" element={<RemediationPage />} />
              <Route path="/redirect" element={<RedirectTransitionPage />} />
              <Route path="/status/:code" element={<HttpStatusPage />} />
              <Route path="*" element={<HttpStatusPage statusCode={404} />} />
            </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </AppShell>
    </InvestigationProvider>
  );
}

export default App;
