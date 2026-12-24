import type {
  ApiErrorInfo,
  AttestationVerificationResult,
  HealthResponse,
  InvestigateResponse,
  RawReplaySlices,
  ReplayResponse,
  ReportAttestation,
  ScenarioManifestResponse,
  ScenarioSummary,
} from "../api";

export type ReplayMode = "full" | "trace_only";

export type HealthState =
  | { readonly status: "checking" }
  | {
      readonly status: "connected";
      readonly data: HealthResponse;
      readonly requestId: string | null;
    }
  | {
      readonly status: "disconnected";
      readonly error: ApiErrorInfo;
    };

export type ScenariosState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | {
      readonly status: "loaded";
      readonly scenarios: readonly ScenarioSummary[];
      readonly requestId: string | null;
    }
  | {
      readonly status: "error";
      readonly error: ApiErrorInfo;
    };

export type ManifestState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | {
      readonly status: "loaded";
      readonly data: ScenarioManifestResponse;
      readonly requestId: string | null;
    }
  | {
      readonly status: "error";
      readonly error: ApiErrorInfo;
    };

export type InvestigationRunState =
  | { readonly status: "idle" }
  | { readonly status: "running" }
  | {
      readonly status: "completed";
      readonly data: InvestigateResponse;
      readonly requestId: string | null;
      /** Verbatim server JSON slices for lossless replay SHA-256 verification. */
      readonly rawReplaySlices: RawReplaySlices | null;
      readonly sourceMode?: "offline_bundle" | "live_prometheus" | "custom_evidence";
      readonly attestation?: ReportAttestation;
    }
  | {
      readonly status: "error";
      readonly error: ApiErrorInfo;
    };

export type ReplayState =
  | { readonly status: "idle" }
  | { readonly status: "verifying"; readonly mode: ReplayMode }
  | {
      readonly status: "verified";
      readonly mode: ReplayMode;
      readonly data: ReplayResponse;
      readonly requestId: string | null;
    }
  | {
      readonly status: "error";
      readonly mode: ReplayMode;
      readonly error: ApiErrorInfo;
    };

export type AttestationCheckState =
  | { readonly status: "idle" }
  | { readonly status: "verifying" }
  | { readonly status: "verified"; readonly data: AttestationVerificationResult }
  | { readonly status: "error"; readonly error: ApiErrorInfo };

export interface AppState {
  readonly health: HealthState;
  readonly scenarios: ScenariosState;
  readonly selectedScenarioId: string | null;
  readonly selectedEvidenceId: string | null;
  readonly selectedEvidenceScenarioId: string | null;
  readonly manifestsById: Readonly<Record<string, ManifestState>>;
  /**
   * Holds the single authoritative `InvestigateResponse` per scenario.
   * Report, Markdown report, and trace are read directly from here (no redundant copies).
   */
  readonly investigationsById: Readonly<Record<string, InvestigationRunState>>;
  readonly replaysById: Readonly<Record<string, ReplayState>>;
  readonly attestationsById: Readonly<Record<string, AttestationCheckState>>;
}

export const INITIAL_APP_STATE: AppState = {
  health: { status: "checking" },
  scenarios: { status: "idle" },
  selectedScenarioId: null,
  selectedEvidenceId: null,
  selectedEvidenceScenarioId: null,
  manifestsById: {},
  investigationsById: {},
  replaysById: {},
  attestationsById: {},
};

export type AppAction =
  | { readonly type: "HEALTH_CHECKING" }
  | {
      readonly type: "HEALTH_CONNECTED";
      readonly data: HealthResponse;
      readonly requestId: string | null;
    }
  | { readonly type: "HEALTH_DISCONNECTED"; readonly error: ApiErrorInfo }
  | { readonly type: "SCENARIOS_LOADING" }
  | {
      readonly type: "SCENARIOS_LOADED";
      readonly scenarios: readonly ScenarioSummary[];
      readonly requestId: string | null;
    }
  | { readonly type: "SCENARIOS_ERROR"; readonly error: ApiErrorInfo }
  | { readonly type: "SELECT_SCENARIO"; readonly scenarioId: string | null }
  | { readonly type: "MANIFEST_LOADING"; readonly scenarioId: string }
  | {
      readonly type: "MANIFEST_LOADED";
      readonly scenarioId: string;
      readonly data: ScenarioManifestResponse;
      readonly requestId: string | null;
    }
  | {
      readonly type: "MANIFEST_ERROR";
      readonly scenarioId: string;
      readonly error: ApiErrorInfo;
    }
  | { readonly type: "INVESTIGATION_RUNNING"; readonly scenarioId: string }
  | {
      readonly type: "INVESTIGATION_COMPLETED";
      readonly scenarioId: string;
      readonly data: InvestigateResponse;
      readonly requestId: string | null;
      readonly rawReplaySlices: RawReplaySlices | null;
      readonly sourceMode?: "offline_bundle" | "live_prometheus" | "custom_evidence";
      readonly attestation?: ReportAttestation;
    }
  | {
      readonly type: "INVESTIGATION_ERROR";
      readonly scenarioId: string;
      readonly error: ApiErrorInfo;
    }
  | {
      readonly type: "REPLAY_VERIFYING";
      readonly scenarioId: string;
      readonly mode: ReplayMode;
    }
  | {
      readonly type: "REPLAY_VERIFIED";
      readonly scenarioId: string;
      readonly mode: ReplayMode;
      readonly data: ReplayResponse;
      readonly requestId: string | null;
    }
  | {
      readonly type: "REPLAY_ERROR";
      readonly scenarioId: string;
      readonly mode: ReplayMode;
      readonly error: ApiErrorInfo;
    }
  | { readonly type: "ATTESTATION_VERIFYING"; readonly scenarioId: string }
  | {
      readonly type: "ATTESTATION_VERIFIED";
      readonly scenarioId: string;
      readonly data: AttestationVerificationResult;
    }
  | {
      readonly type: "ATTESTATION_ERROR";
      readonly scenarioId: string;
      readonly error: ApiErrorInfo;
    }
  | {
      readonly type: "OPEN_EVIDENCE";
      readonly scenarioId: string;
      readonly evidenceId: string;
    }
  | { readonly type: "CLOSE_EVIDENCE" };
