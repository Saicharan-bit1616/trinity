import type { AppAction, AppState } from "./types";

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "HEALTH_CHECKING":
      return {
        ...state,
        health: { status: "checking" },
      };
    case "HEALTH_CONNECTED":
      return {
        ...state,
        health: {
          status: "connected",
          data: action.data,
          requestId: action.requestId,
        },
      };
    case "HEALTH_DISCONNECTED":
      return {
        ...state,
        health: {
          status: "disconnected",
          error: action.error,
        },
      };
    case "SCENARIOS_LOADING":
      return {
        ...state,
        scenarios: { status: "loading" },
      };
    case "SCENARIOS_LOADED":
      return {
        ...state,
        scenarios: {
          status: "loaded",
          scenarios: action.scenarios,
          requestId: action.requestId,
        },
      };
    case "SCENARIOS_ERROR":
      return {
        ...state,
        scenarios: {
          status: "error",
          error: action.error,
        },
      };
    case "SELECT_SCENARIO":
      if (state.selectedScenarioId === action.scenarioId) {
        return state;
      }
      return {
        ...state,
        selectedScenarioId: action.scenarioId,
        selectedEvidenceId: null,
        selectedEvidenceScenarioId: null,
      };
    case "MANIFEST_LOADING":
      return {
        ...state,
        manifestsById: {
          ...state.manifestsById,
          [action.scenarioId]: { status: "loading" },
        },
      };
    case "MANIFEST_LOADED":
      return {
        ...state,
        manifestsById: {
          ...state.manifestsById,
          [action.scenarioId]: {
            status: "loaded",
            data: action.data,
            requestId: action.requestId,
          },
        },
      };
    case "MANIFEST_ERROR":
      return {
        ...state,
        manifestsById: {
          ...state.manifestsById,
          [action.scenarioId]: {
            status: "error",
            error: action.error,
          },
        },
      };
    case "INVESTIGATION_RUNNING": {
      const current = state.investigationsById[action.scenarioId];
      if (current?.status === "running") {
        return state;
      }
      const clearEvidence = state.selectedEvidenceScenarioId === action.scenarioId;
      return {
        ...state,
        selectedEvidenceId: clearEvidence ? null : state.selectedEvidenceId,
        selectedEvidenceScenarioId: clearEvidence ? null : state.selectedEvidenceScenarioId,
        investigationsById: {
          ...state.investigationsById,
          [action.scenarioId]: { status: "running" },
        },
        // Reset previous replay result so replay cannot refer to a superseded run.
        replaysById: {
          ...state.replaysById,
          [action.scenarioId]: { status: "idle" },
        },
      };
    }
    case "INVESTIGATION_COMPLETED":
      return {
        ...state,
        investigationsById: {
          ...state.investigationsById,
          [action.scenarioId]: {
            status: "completed",
            data: action.data,
            requestId: action.requestId,
            rawReplaySlices: action.rawReplaySlices,
            ...(action.sourceMode !== undefined ? { sourceMode: action.sourceMode } : {}),
            ...(action.attestation !== undefined ? { attestation: action.attestation } : {}),
          },
        },
        attestationsById: {
          ...state.attestationsById,
          [action.scenarioId]: { status: "idle" },
        },
      };
    case "INVESTIGATION_ERROR": {
      const clearEvidence = state.selectedEvidenceScenarioId === action.scenarioId;
      return {
        ...state,
        selectedEvidenceId: clearEvidence ? null : state.selectedEvidenceId,
        selectedEvidenceScenarioId: clearEvidence ? null : state.selectedEvidenceScenarioId,
        investigationsById: {
          ...state.investigationsById,
          [action.scenarioId]: {
            status: "error",
            error: action.error,
          },
        },
      };
    }
    case "REPLAY_VERIFYING": {
      const current = state.replaysById[action.scenarioId];
      if (current?.status === "verifying") {
        return state;
      }
      return {
        ...state,
        replaysById: {
          ...state.replaysById,
          [action.scenarioId]: { status: "verifying", mode: action.mode },
        },
      };
    }
    case "REPLAY_VERIFIED":
      return {
        ...state,
        replaysById: {
          ...state.replaysById,
          [action.scenarioId]: {
            status: "verified",
            mode: action.mode,
            data: action.data,
            requestId: action.requestId,
          },
        },
      };
    case "REPLAY_ERROR":
      return {
        ...state,
        replaysById: {
          ...state.replaysById,
          [action.scenarioId]: {
            status: "error",
            mode: action.mode,
            error: action.error,
          },
        },
      };
    case "ATTESTATION_VERIFYING":
      return {
        ...state,
        attestationsById: {
          ...state.attestationsById,
          [action.scenarioId]: { status: "verifying" },
        },
      };
    case "ATTESTATION_VERIFIED":
      return {
        ...state,
        attestationsById: {
          ...state.attestationsById,
          [action.scenarioId]: { status: "verified", data: action.data },
        },
      };
    case "ATTESTATION_ERROR":
      return {
        ...state,
        attestationsById: {
          ...state.attestationsById,
          [action.scenarioId]: { status: "error", error: action.error },
        },
      };
    case "OPEN_EVIDENCE":
      return {
        ...state,
        selectedEvidenceId: action.evidenceId,
        selectedEvidenceScenarioId: action.scenarioId,
      };
    case "CLOSE_EVIDENCE":
      if (state.selectedEvidenceId === null && state.selectedEvidenceScenarioId === null) {
        return state;
      }
      return {
        ...state,
        selectedEvidenceId: null,
        selectedEvidenceScenarioId: null,
      };
  }
}
