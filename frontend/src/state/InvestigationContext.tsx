import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from "react";

import {
  getHealth,
  getScenarioManifest,
  investigate,
  investigateLive,
  listScenarios,
  replay,
  replayRaw,
  toApiErrorInfo,
  verifyAttestation as verifyAttestationApi,
  type Evidence,
  type InvestigationBudget,
  type LiveInvestigateRequest,
  type ReplayRequest,
} from "../api";
import { appReducer } from "./reducer";
import {
  INITIAL_APP_STATE,
  type AppState,
  type AttestationCheckState,
  type InvestigationRunState,
  type ManifestState,
  type ReplayMode,
  type ReplayState,
} from "./types";

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

interface ActiveRequestToken {
  readonly token: number;
  readonly signal?: AbortSignal;
}

export interface RunInvestigationOptions {
  readonly budget?: InvestigationBudget;
  readonly randomSeed?: number;
}

export interface InvestigationContextValue {
  readonly state: AppState;
  readonly checkHealth: (signal?: AbortSignal) => Promise<void>;
  readonly loadScenarios: (options?: { force?: boolean; signal?: AbortSignal }) => Promise<void>;
  readonly selectScenario: (scenarioId: string | null) => void;
  readonly loadManifest: (
    scenarioId: string,
    options?: { force?: boolean; signal?: AbortSignal },
  ) => Promise<void>;
  readonly runInvestigation: (
    scenarioId: string,
    options?: RunInvestigationOptions,
  ) => Promise<void>;
  readonly runLiveInvestigation: (
    payload?: LiveInvestigateRequest,
  ) => Promise<string | null>;
  readonly runReplay: (scenarioId: string, mode?: ReplayMode) => Promise<void>;
  readonly checkAttestation: (scenarioId: string, trustedPublicKeyB64?: string) => Promise<void>;
  readonly openEvidence: (evidenceId: string, scenarioId?: string) => void;
  readonly closeEvidence: () => void;
}

const InvestigationContext = createContext<InvestigationContextValue | null>(null);

export interface InvestigationProviderProps {
  readonly children: ReactNode;
  readonly skipInitialHealthCheck?: boolean;
}

export function InvestigationProvider({
  children,
  skipInitialHealthCheck = false,
}: InvestigationProviderProps) {
  const [state, dispatch] = useReducer(appReducer, INITIAL_APP_STATE);

  // Refs keep synchronous guards against duplicate submissions and stale responses.
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  const healthSeqRef = useRef(0);
  const scenariosSeqRef = useRef(0);
  const activeScenariosRef = useRef<ActiveRequestToken | null>(null);
  const manifestSeqRef = useRef<Map<string, number>>(new Map());
  const activeManifestsRef = useRef<Map<string, ActiveRequestToken>>(new Map());
  const inFlightInvestigationsRef = useRef<Set<string>>(new Set());
  const inFlightReplaysRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
    const token = healthSeqRef.current + 1;
    healthSeqRef.current = token;
    dispatch({ type: "HEALTH_CHECKING" });
    try {
      const result = await getHealth({ signal });
      if (!mountedRef.current || signal?.aborted || healthSeqRef.current !== token) {
        return;
      }
      dispatch({
        type: "HEALTH_CONNECTED",
        data: result.data,
        requestId: result.requestId,
      });
    } catch (error) {
      if (
        !mountedRef.current ||
        isAbortError(error) ||
        signal?.aborted ||
        healthSeqRef.current !== token
      ) {
        return;
      }
      dispatch({
        type: "HEALTH_DISCONNECTED",
        error: toApiErrorInfo(error),
      });
    }
  }, []);

  const loadScenarios = useCallback(
    async (options?: { force?: boolean; signal?: AbortSignal }) => {
      const current = stateRef.current.scenarios;
      const active = activeScenariosRef.current;
      const hasLiveRequest = active !== null && !active.signal?.aborted;

      // Do not skip a request whose previous attempt was aborted (e.g., React StrictMode cleanup).
      if (!options?.force && (current.status === "loaded" || hasLiveRequest)) {
        return;
      }

      const token = scenariosSeqRef.current + 1;
      scenariosSeqRef.current = token;
      activeScenariosRef.current = { token, signal: options?.signal };
      dispatch({ type: "SCENARIOS_LOADING" });

      try {
        const result = await listScenarios({ signal: options?.signal });
        if (
          !mountedRef.current ||
          options?.signal?.aborted ||
          scenariosSeqRef.current !== token
        ) {
          return;
        }
        dispatch({
          type: "SCENARIOS_LOADED",
          scenarios: result.data.scenarios,
          requestId: result.requestId,
        });
      } catch (error) {
        if (
          !mountedRef.current ||
          isAbortError(error) ||
          options?.signal?.aborted ||
          scenariosSeqRef.current !== token
        ) {
          return;
        }
        dispatch({
          type: "SCENARIOS_ERROR",
          error: toApiErrorInfo(error),
        });
      } finally {
        if (activeScenariosRef.current?.token === token) {
          activeScenariosRef.current = null;
        }
      }
    },
    [],
  );

  const selectScenario = useCallback((scenarioId: string | null) => {
    dispatch({ type: "SELECT_SCENARIO", scenarioId });
  }, []);

  const loadManifest = useCallback(
    async (scenarioId: string, options?: { force?: boolean; signal?: AbortSignal }) => {
      if (!scenarioId) {
        return;
      }
      const existing = stateRef.current.manifestsById[scenarioId];
      const active = activeManifestsRef.current.get(scenarioId);
      const hasLiveRequest = active !== undefined && !active.signal?.aborted;

      // Allow remounts (including React StrictMode) to replace an aborted request cleanly.
      if (!options?.force && (existing?.status === "loaded" || hasLiveRequest)) {
        return;
      }

      const token = (manifestSeqRef.current.get(scenarioId) ?? 0) + 1;
      manifestSeqRef.current.set(scenarioId, token);
      activeManifestsRef.current.set(scenarioId, { token, signal: options?.signal });
      dispatch({ type: "MANIFEST_LOADING", scenarioId });

      try {
        const result = await getScenarioManifest(scenarioId, { signal: options?.signal });
        if (
          !mountedRef.current ||
          options?.signal?.aborted ||
          manifestSeqRef.current.get(scenarioId) !== token
        ) {
          return;
        }
        dispatch({
          type: "MANIFEST_LOADED",
          scenarioId,
          data: result.data,
          requestId: result.requestId,
        });
      } catch (error) {
        if (
          !mountedRef.current ||
          isAbortError(error) ||
          options?.signal?.aborted ||
          manifestSeqRef.current.get(scenarioId) !== token
        ) {
          return;
        }
        dispatch({
          type: "MANIFEST_ERROR",
          scenarioId,
          error: toApiErrorInfo(error),
        });
      } finally {
        if (activeManifestsRef.current.get(scenarioId)?.token === token) {
          activeManifestsRef.current.delete(scenarioId);
        }
      }
    },
    [],
  );

  const runInvestigation = useCallback(
    async (scenarioId: string, options?: RunInvestigationOptions) => {
      if (!scenarioId) {
        return;
      }
      if (inFlightInvestigationsRef.current.has(scenarioId)) {
        return;
      }
      const current = stateRef.current.investigationsById[scenarioId];
      if (current?.status === "running") {
        return;
      }

      inFlightInvestigationsRef.current.add(scenarioId);
      dispatch({ type: "INVESTIGATION_RUNNING", scenarioId });

      try {
        const result = await investigate({
          scenario_id: scenarioId,
          ...(options?.budget !== undefined ? { budget: options.budget } : {}),
          ...(options?.randomSeed !== undefined ? { random_seed: options.randomSeed } : {}),
        });
        if (!mountedRef.current) {
          return;
        }
        dispatch({
          type: "INVESTIGATION_COMPLETED",
          scenarioId,
          data: result.data,
          requestId: result.requestId,
          rawReplaySlices: result.rawReplaySlices,
        });
      } catch (error) {
        if (!mountedRef.current) {
          return;
        }
        dispatch({
          type: "INVESTIGATION_ERROR",
          scenarioId,
          error: toApiErrorInfo(error),
        });
      } finally {
        inFlightInvestigationsRef.current.delete(scenarioId);
      }
    },
    [],
  );

  const runReplay = useCallback(async (scenarioId: string, mode: ReplayMode = "full") => {
    if (!scenarioId) {
      return;
    }
    if (inFlightReplaysRef.current.has(scenarioId)) {
      return;
    }
    const investigationState = stateRef.current.investigationsById[scenarioId];
    if (investigationState?.status !== "completed") {
      return;
    }

    const { trace, report } = investigationState.data.outcome;
    const rawSlices = investigationState.rawReplaySlices;

    inFlightReplaysRef.current.add(scenarioId);
    dispatch({ type: "REPLAY_VERIFYING", scenarioId, mode });

    try {
      const result = rawSlices
        ? await replayRaw(
            rawSlices.traceJson,
            mode === "full" ? rawSlices.reportJson : undefined,
          )
        : await replay(
            (mode === "full" ? { trace, report } : { trace }) satisfies ReplayRequest,
          );
      if (!mountedRef.current) {
        return;
      }
      dispatch({
        type: "REPLAY_VERIFIED",
        scenarioId,
        mode,
        data: result.data,
        requestId: result.requestId,
      });
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      dispatch({
        type: "REPLAY_ERROR",
        scenarioId,
        mode,
        error: toApiErrorInfo(error),
      });
    } finally {
      inFlightReplaysRef.current.delete(scenarioId);
    }
  }, []);

  const runLiveInvestigation = useCallback(
    async (payload: LiveInvestigateRequest = {}): Promise<string | null> => {
      const result = await investigateLive(payload);
      if (!mountedRef.current) {
        return null;
      }
      const id = result.data.scenario_id;
      dispatch({
        type: "INVESTIGATION_COMPLETED",
        scenarioId: id,
        data: result.data,
        requestId: result.requestId,
        rawReplaySlices: null,
        sourceMode: result.data.source_mode,
        attestation: result.data.attestation,
      });
      dispatch({ type: "SELECT_SCENARIO", scenarioId: id });
      return id;
    },
    [],
  );

  const checkAttestation = useCallback(
    async (scenarioId: string, trustedPublicKeyB64?: string) => {
      const runState = stateRef.current.investigationsById[scenarioId];
      if (runState?.status !== "completed" || !runState.attestation) {
        return;
      }
      dispatch({ type: "ATTESTATION_VERIFYING", scenarioId });
      try {
        const result = await verifyAttestationApi({
          outcome: runState.data.outcome,
          attestation: runState.attestation,
          ...(trustedPublicKeyB64 ? { trusted_public_key_b64: trustedPublicKeyB64 } : {}),
        });
        if (!mountedRef.current) {
          return;
        }
        dispatch({ type: "ATTESTATION_VERIFIED", scenarioId, data: result.data });
      } catch (error) {
        if (!mountedRef.current) {
          return;
        }
        dispatch({ type: "ATTESTATION_ERROR", scenarioId, error: toApiErrorInfo(error) });
      }
    },
    [],
  );

  const openEvidence = useCallback((evidenceId: string, scenarioId?: string) => {
    const targetScenarioId = scenarioId ?? stateRef.current.selectedScenarioId;
    if (!targetScenarioId || !evidenceId) {
      return;
    }
    dispatch({
      type: "OPEN_EVIDENCE",
      scenarioId: targetScenarioId,
      evidenceId,
    });
  }, []);

  const closeEvidence = useCallback(() => {
    dispatch({ type: "CLOSE_EVIDENCE" });
  }, []);

  useEffect(() => {
    if (skipInitialHealthCheck) {
      return;
    }
    const controller = new AbortController();
    void checkHealth(controller.signal);
    return () => {
      controller.abort();
    };
  }, [checkHealth, skipInitialHealthCheck]);

  const value = useMemo<InvestigationContextValue>(
    () => ({
      state,
      checkHealth,
      loadScenarios,
      selectScenario,
      loadManifest,
      runInvestigation,
      runLiveInvestigation,
      runReplay,
      checkAttestation,
      openEvidence,
      closeEvidence,
    }),
    [
      state,
      checkHealth,
      loadScenarios,
      selectScenario,
      loadManifest,
      runInvestigation,
      runLiveInvestigation,
      runReplay,
      checkAttestation,
      openEvidence,
      closeEvidence,
    ],
  );

  return <InvestigationContext.Provider value={value}>{children}</InvestigationContext.Provider>;
}

const IDLE_MANIFEST: ManifestState = { status: "idle" };
const IDLE_INVESTIGATION: InvestigationRunState = { status: "idle" };
const IDLE_REPLAY: ReplayState = { status: "idle" };
const IDLE_ATTESTATION: AttestationCheckState = { status: "idle" };

// eslint-disable-next-line react-refresh/only-export-components
export function useInvestigation(): InvestigationContextValue {
  const ctx = useContext(InvestigationContext);
  if (ctx === null) {
    throw new Error("useInvestigation must be used within an InvestigationProvider.");
  }
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function selectManifestState(state: AppState, scenarioId: string): ManifestState {
  return state.manifestsById[scenarioId] ?? IDLE_MANIFEST;
}

// eslint-disable-next-line react-refresh/only-export-components
export function selectInvestigationState(
  state: AppState,
  scenarioId: string,
): InvestigationRunState {
  return state.investigationsById[scenarioId] ?? IDLE_INVESTIGATION;
}

// eslint-disable-next-line react-refresh/only-export-components
export function selectReplayState(state: AppState, scenarioId: string): ReplayState {
  return state.replaysById[scenarioId] ?? IDLE_REPLAY;
}

// eslint-disable-next-line react-refresh/only-export-components
export function selectAttestationState(
  state: AppState,
  scenarioId: string,
): AttestationCheckState {
  return state.attestationsById[scenarioId] ?? IDLE_ATTESTATION;
}

// eslint-disable-next-line react-refresh/only-export-components
export function selectSelectedEvidence(state: AppState, scenarioId: string): Evidence | null {
  if (
    state.selectedEvidenceId === null ||
    state.selectedEvidenceScenarioId !== scenarioId
  ) {
    return null;
  }
  const run = state.investigationsById[scenarioId];
  if (run?.status !== "completed") {
    return null;
  }
  return (
    run.data.outcome.report.evidence.find(
      (item) => item.evidence_id === state.selectedEvidenceId,
    ) ?? null
  );
}
